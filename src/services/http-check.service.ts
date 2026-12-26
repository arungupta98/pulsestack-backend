import { Resolver } from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity, type PeerCertificate } from "node:tls";
import { performance } from "node:perf_hooks";
import {
  CHECK_ERROR, CHECK_MESSAGE, CHECK_POLICY, TRANSPORT, type CheckError,
} from "../constants/http-check.js";
import { MONITOR_METHODS } from "../constants/monitor.js";
import { AppError } from "../utils/app-error.js";
import { DnsResolutionError, resolvePublicTarget } from "../utils/public-url.js";
import type { MonitorInput } from "../validators/monitor.validator.js";

export type HttpCheckInput = Pick<MonitorInput,
  "url" | "method" | "timeoutMs" | "expectedStatusMin" | "expectedStatusMax"
>;

export interface HttpCheckResult {
  success: boolean;
  statusCode: number | null;
  responseTimeMs: number;
  checkedAt: Date;
  errorType: CheckError | null;
  errorMessage: string | null;
}

type Target = Awaited<ReturnType<typeof resolvePublicTarget>>;

class CheckFailure extends Error {
  constructor(readonly reason: CheckError) {
    super(CHECK_MESSAGE[reason]);
  }
}

function request(target: Target, method: HttpCheckInput["method"], signal: AbortSignal) {
  const { url, host, address } = target;
  const secure = url.protocol === CHECK_POLICY.HTTPS;
  const transport = secure ? https : http;
  return new Promise<IncomingMessage>((resolve, reject) => {
    // Pin the destination, but keep the original HTTP authority and TLS identity.
    const req = transport.request({
      hostname: address,
      port: url.port || undefined,
      path: url.pathname,
      method,
      headers: { Host: url.host, [TRANSPORT.USER_AGENT]: CHECK_POLICY.USER_AGENT },
      agent: false,
      signal,
      maxHeaderSize: CHECK_POLICY.MAX_HEADER_BYTES,
      ...(secure && {
        servername: isIP(host) ? "" : host,
        rejectUnauthorized: true,
        checkServerIdentity: (_name: string, cert: PeerCertificate) =>
          checkServerIdentity(host, cert),
      }),
    }, resolve);
    req.once(TRANSPORT.ERROR, reject);
    req.once(TRANSPORT.UPGRADE, (_response, socket) => {
      socket.destroy();
      reject(new CheckFailure(CHECK_ERROR.NETWORK_ERROR));
    });
    req.end();
  });
}

function redirectTarget(from: URL, location: string, hops: number) {
  if (hops >= CHECK_POLICY.MAX_REDIRECTS || /[\\\s\x00-\x1f\x7f]/.test(location)) {
    throw new CheckFailure(CHECK_ERROR.REDIRECT_ERROR);
  }
  let next: URL;
  try {
    next = new URL(location, from);
  } catch {
    throw new CheckFailure(CHECK_ERROR.REDIRECT_ERROR);
  }
  if (from.protocol === CHECK_POLICY.HTTPS && next.protocol !== CHECK_POLICY.HTTPS) {
    throw new CheckFailure(CHECK_ERROR.BLOCKED_URL);
  }
  return next.href;
}

async function consume(response: IncomingMessage) {
  if (Number(response.headers[TRANSPORT.CONTENT_LENGTH]) > CHECK_POLICY.MAX_BODY_BYTES) {
    throw new CheckFailure(CHECK_ERROR.RESPONSE_TOO_LARGE);
  }
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > CHECK_POLICY.MAX_BODY_BYTES) throw new CheckFailure(CHECK_ERROR.RESPONSE_TOO_LARGE);
  }
  if (!response.complete) throw new CheckFailure(CHECK_ERROR.NETWORK_ERROR);
}

async function run(input: HttpCheckInput, resolver: Resolver, signal: AbortSignal) {
  let raw = input.url;
  for (let hops = 0; ; hops++) {
    signal.throwIfAborted();
    const target = await resolvePublicTarget(raw, resolver);
    signal.throwIfAborted();
    const response = await request(target, input.method, signal);
    try {
      const status = response.statusCode;
      if (!status) throw new CheckFailure(CHECK_ERROR.NETWORK_ERROR);
      const location = response.headers.location;
      if (location && CHECK_POLICY.REDIRECT_CODES.includes(status)) {
        raw = redirectTarget(target.url, location, hops);
        continue;
      }
      // A HEAD response can declare the size of the corresponding GET representation.
      if (input.method === MONITOR_METHODS[0]) await consume(response);
      return status;
    } finally {
      response.destroy();
    }
  }
}

function classify(error: unknown): CheckError {
  if (error instanceof CheckFailure) return error.reason;
  if (error instanceof DnsResolutionError) return CHECK_ERROR.DNS_ERROR;
  if (error instanceof AppError) return CHECK_ERROR.BLOCKED_URL;
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === TRANSPORT.TIMED_OUT) return CHECK_ERROR.TIMEOUT;
  if (code === TRANSPORT.HEADER_OVERFLOW) return CHECK_ERROR.RESPONSE_TOO_LARGE;
  if (code && TRANSPORT.TLS_CODE.test(code)) return CHECK_ERROR.TLS_ERROR;
  return CHECK_ERROR.NETWORK_ERROR;
}

export async function executeHttpCheck(input: HttpCheckInput): Promise<HttpCheckResult> {
  const checkedAt = new Date();
  const started = performance.now();
  const result = (errorType: CheckError | null, statusCode: number | null = null): HttpCheckResult => ({
    success: errorType === null,
    statusCode,
    responseTimeMs: Math.round(performance.now() - started),
    checkedAt,
    errorType,
    errorMessage: errorType ? CHECK_MESSAGE[errorType] : null,
  });

  const { timeoutMs, expectedStatusMin: min, expectedStatusMax: max } = input;
  if (typeof input.url !== "string" || !MONITOR_METHODS.includes(input.method) || !Number.isInteger(timeoutMs) ||
      timeoutMs < CHECK_POLICY.MIN_TIMEOUT_MS || timeoutMs > CHECK_POLICY.MAX_TIMEOUT_MS ||
      !Number.isInteger(min) || !Number.isInteger(max) || min < 100 || max > 599 || min > max) {
    return result(CHECK_ERROR.INVALID_CONFIG);
  }

  const resolver = new Resolver();
  const controller = new AbortController();
  // Bound even a stalled DNS lookup. Cleanup cancels outstanding DNS and socket work.
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CheckFailure(CHECK_ERROR.TIMEOUT)), timeoutMs);
  });
  try {
    const status = await Promise.race([run(input, resolver, controller.signal), deadline]);
    if (performance.now() - started >= timeoutMs) return result(CHECK_ERROR.TIMEOUT);
    return result(status >= min && status <= max ? null : CHECK_ERROR.UNEXPECTED_STATUS, status);
  } catch (error) {
    return result(classify(error));
  } finally {
    clearTimeout(timer);
    controller.abort();
    resolver.cancel();
  }
}
