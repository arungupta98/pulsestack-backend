import dns from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { AppError } from "./app-error.js";

const excluded = new BlockList();
for (const range of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
  "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3", "168.63.129.16/32",
  "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20",
]) {
  const [address, prefix] = range.split("/");
  excluded.addSubnet(address, Number(prefix), isIP(address) === 6 ? "ipv6" : "ipv4");
}

function publicAddress(address: string) {
  if (isIP(address) === 4) return !excluded.check(address);
  return isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address)
    && !excluded.check(address, "ipv6");
}

function invalid() {
  return new AppError("Use a public HTTP or HTTPS URL on port 80 or 443 without credentials, query or fragment.", 400);
}

async function answers(host: string, type: "A" | "AAAA") {
  try {
    return type === "A" ? await dns.resolve4(host) : await dns.resolve6(host);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENODATA") return [];
    throw new AppError("Unable to resolve the public hostname. Check the URL and try again.", 400);
  }
}

// Admission only. A saved hostname is never an authorization to connect to a future DNS answer.
export async function validatePublicUrl(raw: string) {
  if (!/^https?:\/\/[^/]/i.test(raw) || /[?#\\\s\x00-\x1f\x7f]/.test(raw)) throw invalid();
  const authority = raw.split("/")[2];
  if (/[@%]/.test(authority) || authority.endsWith(":")) throw invalid();
  let url: URL;
  try { url = new URL(raw); } catch { throw invalid(); }
  if (url.port && !["80", "443"].includes(url.port)) throw invalid();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (!publicAddress(host)) throw invalid();
  } else {
    const labels = host.split(".");
    if (labels.length < 2 || host.length > 253 ||
        labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
        /(?:^|\.)(localhost|local|internal|lan|home|corp|intranet|arpa|test|invalid|onion)$/.test(host)) throw invalid();
    const records = (await Promise.all([answers(host, "A"), answers(host, "AAAA")])).flat();
    if (!records.length || !records.every(publicAddress)) throw invalid();
  }
  if (url.href.length > 2048) throw invalid();
  return url.href;
}
