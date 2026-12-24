import { MAX_URL_LENGTH, MONITOR_MESSAGE } from "../constants/monitor.js";
import { EXCLUDED_NETWORKS, PUBLIC_PORTS, DNS_RECORD, IP_FAMILY, NO_DNS_DATA } from "../constants/network.js";
import dns from "node:dns/promises";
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

function invalid() {
  return new AppError(MONITOR_MESSAGE.INVALID_URL, 400);
}

async function answers(host: string, type: (typeof DNS_RECORD)[keyof typeof DNS_RECORD]) {
  try {
    return type === DNS_RECORD.IPV4 ? await dns.resolve4(host) : await dns.resolve6(host);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === NO_DNS_DATA) return [];
    throw new AppError(MONITOR_MESSAGE.DNS_FAILED, 400);
  }
}

// Admission only. A saved hostname is never an authorization to connect to a future DNS answer.
export async function validatePublicUrl(raw: string) {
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
  const host = url.hostname.replace(/^\[|\]$/g, "");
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
      await Promise.all([answers(host, DNS_RECORD.IPV4), answers(host, DNS_RECORD.IPV6)])
    ).flat();
    if (!records.length || !records.every(publicAddress)) throw invalid();
  }
  if (url.href.length > MAX_URL_LENGTH) throw invalid();
  return url.href;
}
