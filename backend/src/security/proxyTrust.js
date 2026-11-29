import { isIP } from "node:net";

// Which proxies' X-Forwarded-For header to trust (task 12,
// docs/codebase-analysis-tasks.md).
//
// Why: behind the admin panel's nginx, every login arrives from the nginx
// container, so the per-client login throttle (auth.js, keyed on req.ip) was
// one bucket shared by everyone. Express can take the real client IP from
// X-Forwarded-For, but only headers added by trusted proxies may be believed:
// port 3000 is also published, and a direct caller can send any header.
//
// So only explicit addresses are accepted: IPs, CIDR subnets, or Express's
// named ranges. `true` (trust everything) and hop counts are refused, because
// they would believe a forged header from a direct caller.
const NAMED_RANGES = new Set(["loopback", "linklocal", "uniquelocal"]);

function isTrustEntry(entry) {
  if (NAMED_RANGES.has(entry)) return true;
  const [address, prefix, extra] = entry.split("/");
  const version = isIP(address);
  if (!version || extra !== undefined) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (version === 4 ? 32 : 128);
}

/**
 * Parses TRUST_PROXY ("172.18.0.0/16, 192.168.1.10") into the list for
 * Express's "trust proxy" setting, or false when unset (trust no proxy).
 * Throws on anything else so a typo fails at startup instead of silently
 * trusting too much or too little.
 * @param {string} value
 * @return {string[]|false}
 */
export function parseTrustProxy(value) {
  const entries = String(value ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  if (entries.length === 0) return false;
  const invalid = entries.filter((entry) => !isTrustEntry(entry));
  if (invalid.length > 0) {
    throw new Error(
      "TRUST_PROXY must be a comma-separated list of IP addresses, CIDR subnets, " +
      "or loopback/linklocal/uniquelocal (true and hop counts are not allowed)",
    );
  }
  return entries;
}
