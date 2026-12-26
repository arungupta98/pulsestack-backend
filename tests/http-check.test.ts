import assert from "node:assert/strict";
import { Resolver } from "node:dns/promises";
import { once } from "node:events";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { CHECK_POLICY } from "../src/constants/http-check.js";
import { executeHttpCheck, type HttpCheckInput } from "../src/services/http-check.service.js";

const defaults: HttpCheckInput = {
  url: "http://status.example.org/health", method: "GET", timeoutMs: 2000,
  expectedStatusMin: 200, expectedStatusMax: 299,
};
const check = (options: Partial<HttpCheckInput> = {}) => executeHttpCheck({ ...defaults, ...options });

function mockDns(t: TestContext) {
  const a = t.mock.method(Resolver.prototype, "resolve4", async () => ["1.1.1.1"]);
  const aaaa = t.mock.method(Resolver.prototype, "resolve6", async (): Promise<string[]> => []);
  return { a, aaaa };
}

// Intercept the transport only in tests. Run real Node HTTP parsing against a loopback fixture.
async function fixture(t: TestContext, handler: http.RequestListener) {
  const dns = mockDns(t);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address() as AddressInfo;
  const original = http.request;
  const sent: https.RequestOptions[] = [];
  const send = (options: https.RequestOptions, callback: (res: http.IncomingMessage) => void) => {
    sent.push(options);
    return original({ ...options, hostname: "127.0.0.1", port }, callback);
  };
  t.mock.method(http, "request", send);
  t.mock.method(https, "request", send);
  return { sent, ...dns };
}

test("invalid inputs and private destinations never reach the transport", async t => {
  const { sent, aaaa } = await fixture(t, (_, res) => res.end());
  for (const url of ["http://127.0.0.1", "http://10.0.0.1", "http://169.254.169.254",
    "http://[::1]", "http://[::ffff:127.0.0.1]", "http://localhost", "file:///tmp/example",
    "https://user@1.1.1.1", "https://1.1.1.1:8080", "http://1.1.1.1/?id=1"]) {
    assert.equal((await check({ url })).errorType, "BLOCKED_URL", url);
  }
  aaaa.mock.mockImplementation(async () => ["fd00::1"]);
  assert.equal((await check()).errorType, "BLOCKED_URL");
  for (const config of [{ timeoutMs: 0 }, { expectedStatusMin: 500 }, { method: "POST" as never }]) {
    assert.equal((await check(config)).errorType, "INVALID_CONFIG");
  }
  assert.equal(sent.length, 0);
});

test("fresh DNS verification, pinning and Host preservation on each check", async t => {
  const { sent, a } = await fixture(t, (req, res) => {
    assert.equal(req.headers.host, "status.example.org");
    assert.equal(req.url, "/health");
    res.writeHead(299).end("healthy");
  });
  const result = await check();
  assert.equal(result.success, true);
  assert.equal(result.statusCode, 299);
  assert.equal(result.errorType, null);
  assert.equal(result.errorMessage, null);
  assert.ok(result.checkedAt instanceof Date && result.responseTimeMs >= 0);
  assert.equal(sent[0].hostname, "1.1.1.1");
  assert.equal(sent[0].agent, false);
  a.mock.mockImplementation(async () => ["192.168.0.1"]);
  assert.equal((await check()).errorType, "BLOCKED_URL");
  assert.equal(sent.length, 1);
});

test("HEAD uses original TLS identity and ignores representation length", async t => {
  const { sent, a, aaaa } = await fixture(t, (req, res) => {
    assert.equal(req.method, "HEAD");
    res.writeHead(200, { "Content-Length": CHECK_POLICY.MAX_BODY_BYTES + 1 }).end();
  });
  a.mock.mockImplementation(async () => []);
  aaaa.mock.mockImplementation(async () => ["2606:4700:4700::1111"]);
  assert.equal((await check({ url: "https://status.example.org", method: "HEAD" })).success, true);
  assert.equal(sent[0].hostname, "2606:4700:4700::1111");
  assert.equal(sent[0].servername, "status.example.org");
  assert.equal(sent[0].rejectUnauthorized, true);
});

test("status evaluation uses the final response and inclusive expected range", async t => {
  const { sent } = await fixture(t, (req, res) => {
    if (req.url === "/health") res.writeHead(302, { Location: "/ready" }).end();
    else res.writeHead(503).end();
  });
  const failed = await check();
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.errorType, "UNEXPECTED_STATUS");
  assert.equal(sent[1].path, "/ready");
  assert.equal((await check({ expectedStatusMin: 503, expectedStatusMax: 503 })).success, true);
});

test("redirects recheck DNS even for the same hostname and reject unsafe destinations", async t => {
  let location = "/ready";
  const { sent, a } = await fixture(t, (_, res) => res.writeHead(307, { Location: location }).end());
  a.mock.mockImplementationOnce(async () => ["1.1.1.1"]);
  a.mock.mockImplementation(async () => ["10.0.0.1"]);
  assert.equal((await check()).errorType, "BLOCKED_URL");
  assert.equal(sent.length, 1);
  location = "http://127.0.0.1";
  assert.equal((await check({ url: "http://1.1.1.1" })).errorType, "BLOCKED_URL");
  location = "http://1.1.1.1";
  assert.equal((await check({ url: "https://1.1.1.1" })).errorType, "BLOCKED_URL");
  assert.equal(sent.length, 3);
});

test("redirect loops are bounded", async t => {
  const { sent } = await fixture(t, (_, res) => res.writeHead(301, { Location: "/loop" }).end());
  assert.equal((await check()).errorType, "REDIRECT_ERROR");
  assert.equal(sent.length, CHECK_POLICY.MAX_REDIRECTS + 1);
});

test("limits declared and streamed bodies and rejects incomplete responses", async t => {
  await fixture(t, (req, res) => {
    if (req.url === "/large") return res.writeHead(200, { "Content-Length": 2000000 }).end();
    if (req.url === "/headers") return res.writeHead(200, { "X-Large": "x".repeat(18000) }).end();
    if (req.url === "/short") return res.writeHead(200, { "Content-Length": 10 }).end("x");
    res.write(Buffer.alloc(CHECK_POLICY.MAX_BODY_BYTES));
    res.end("x");
  });
  for (const path of ["large", "chunked", "headers"]) {
    assert.equal((await check({ url: "http://1.1.1.1/" + path })).errorType, "RESPONSE_TOO_LARGE");
  }
  assert.equal((await check({ url: "http://1.1.1.1/short" })).errorType, "NETWORK_ERROR");
});

test("one timeout covers the entire response even while bytes are arriving", async t => {
  await fixture(t, (_, res) => {
    const timer = setInterval(() => res.write("x"), 40);
    res.once("close", () => clearInterval(timer));
  });
  const result = await check({ timeoutMs: 1000 });
  assert.equal(result.errorType, "TIMEOUT");
  assert.ok(result.responseTimeMs >= 900 && result.responseTimeMs < 3000);
});

test("DNS and TLS failures return safe structured errors", async t => {
  const { aaaa } = mockDns(t);
  aaaa.mock.mockImplementation(async () => { throw new Error("private resolver detail"); });
  assert.equal((await check()).errorType, "DNS_ERROR");
  t.mock.method(https, "request", () => {
    throw Object.assign(new Error("private TLS detail"), { code: "CERT_HAS_EXPIRED" });
  });
  const result = await check({ url: "https://1.1.1.1/" });
  assert.equal(result.errorType, "TLS_ERROR");
  assert.equal(result.statusCode, null);
  assert.doesNotMatch(result.errorMessage!, /private/);
});

test("a stalled DNS lookup cannot outlive the check deadline or send a late request", async t => {
  const { a, sent } = await fixture(t, (_, res) => res.end());
  let release!: (addresses: string[]) => void;
  a.mock.mockImplementation(async () => new Promise<string[]>(resolve => { release = resolve; }));
  const result = await check({ timeoutMs: 1000 });
  assert.equal(result.errorType, "TIMEOUT");
  release(["1.1.1.1"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 0);
});
