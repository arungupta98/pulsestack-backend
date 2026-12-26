import { MAX_URL_LENGTH, MONITOR_MESSAGE } from "../constants/monitor.js";
import { EXCLUDED_NETWORKS, PUBLIC_PORTS, DNS_RECORD, IP_FAMILY, NO_DNS_DATA } from "../constants/network.js";
import dns, { type Resolver } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { AppError } from "./app-error.js";

const excluded = new BlockList();
for (const range of EXCLUDED_NETWORKS) {
  const [address, prefix] = range.split("/");
  excluded.addSubnet(address, Number(prefix), isIP(address) === 6 ? IP_FAMILY.IPV6 : IP_FAMILY.IPV4);
}

function publicAddress(address: string) {
  if (isIP(address) === 4) return !excluded.check(address);
  return (
    isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !excluded.check(address, IP_FAMILY.IPV6)
  );
}

export class DnsResolutionError extends AppError {}

function invalid() {
  return new AppError(MONITOR_MESSAGE.INVALID_URL, 400);
}

type AddressResolver = Pick<Resolver, "resolve4" | "resolve6">;

async function answers(resolver: AddressResolver, host: string, type: (typeof DNS_RECORD)[keyof typeof DNS_RECORD]) {
  try {
    return type === DNS_RECORD.IPV4 ? await resolver.resolve4(host) : await resolver.resolve6(host);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === NO_DNS_DATA) return [];
    throw new DnsResolutionError(MONITOR_MESSAGE.DNS_FAILED, 400);
  }
}

// The caller must connect directly to the returned address, without another DNS lookup.
export async function resolvePublicTarget(raw: string, resolver: AddressResolver = dns) {
  if (raw.length > MAX_URL_LENGTH) throw invalid();
  if (!/^https?:\/\/[^/]/i.test(raw) || /[?#\\\s\x00-\x1f\x7f]/.test(raw)) throw invalid();
  const authority = raw.split("/")[2];
  if (/[@%]/.test(authority) || authority.endsWith(":")) throw invalid();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalid();
  }
  if (url.port && !PUBLIC_PORTS.includes(url.port)) throw invalid();
  if (url.href.length > MAX_URL_LENGTH) throw invalid();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let address = host;
  if (isIP(host)) {
    if (!publicAddress(host)) throw invalid();
  } else {
    const labels = host.split(".");
    if (
      labels.length < 2 ||
      host.length > 253 ||
      labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /(?:^|\.)(localhost|local|internal|lan|home|corp|intranet|arpa|test|invalid|onion)$/.test(host)
    )
      throw invalid();
    const records = (
      await Promise.all([answers(resolver, host, DNS_RECORD.IPV4), answers(resolver, host, DNS_RECORD.IPV6)])
    ).flat();
    if (!records.length) throw new DnsResolutionError(MONITOR_MESSAGE.DNS_FAILED, 400);
    if (!records.every(publicAddress)) throw invalid();
    address = records[0];
  }
  return { url, host, address };
}

export async function validatePublicUrl(raw: string) {
  return (await resolvePublicTarget(raw)).url.href;
}
