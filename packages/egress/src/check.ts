// The URL check of the gate, without any network (docs/design/part-08.md sections 2.7 and 4.1).
// Order: parse; scheme; user or password; IP literal host; port; names that exist only on
// private networks; block list; self domains; the hosts of the policy.
import { isIP } from 'node:net';
import { hostMatches, isHostName, normalizeHost, normalizePattern } from './hosts.ts';
import type { CheckResult, CheckSettings, EgressPolicy } from './types.ts';

export const DEFAULT_PORTS: readonly number[] = [443];
export const MAX_REDIRECTS = 5;
export const MAX_TIMEOUT_MS = 15_000;
/** The request body limit of a policy without `maxRequestBytes`. */
export const MAX_BODY_BYTES = 262_144;
/** The most a policy's `maxRequestBytes` may ask for. */
export const MAX_REQUEST_BYTES_CEILING = 6_291_456;

/**
 * Names that exist only on private networks (RFC 6761 `localhost`, RFC 6762 `local`, RFC 8375
 * `home.arpa`, ICANN's reserved `internal`, and the never-delegated names private networks use):
 * part of the platform's block list, refused before any lookup with `host_blocked`, whatever the
 * policy or `EGRESS_BLOCKED_HOSTS` say. A single-label name (no dot) is refused the same way:
 * a resolver completes it with its own search domains. The address check would refuse most of
 * them after the lookup; refusing them first keeps the lookup itself off internal resolvers.
 * The rule follows the owner's customer-support repository (THIRD_PARTY.md).
 */
export const PRIVATE_NAME_SUFFIXES: readonly string[] = [
  'localhost',
  'local',
  'internal',
  'intranet',
  'lan',
  'corp',
  'home',
  'home.arpa',
  'localdomain',
];

/** True for a normalized host name that only exists on private networks. */
export function isPrivateName(host: string): boolean {
  if (!host.includes('.')) return true;
  return PRIVATE_NAME_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/** True when `host` is `domain` or a host under it. */
function underDomain(host: string, domain: string): boolean {
  const d = normalizeHost(domain);
  if (!isHostName(d)) return false;
  return host === d || host.endsWith(`.${d}`);
}

/**
 * Whether `url` may be called under `policy`. Answers from the URL alone: no DNS, no socket.
 * A URL that does not parse has no host a policy could allow: `host_not_allowed`.
 */
export function checkUrl(url: string, policy: EgressPolicy, settings: CheckSettings): CheckResult {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, code: 'host_not_allowed' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, code: 'scheme' };
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, code: 'credentials_in_url' };
  }
  // The URL parser already turned decimal, octal and hex IPv4 spellings into dotted form.
  const raw = parsed.hostname;
  const host = normalizeHost(raw);
  if (raw.startsWith('[') || isIP(raw) !== 0 || isIP(host) !== 0) {
    return { ok: false, code: 'ip_literal' };
  }
  const port = parsed.port === '' ? 443 : Number(parsed.port);
  if (!(policy.ports ?? DEFAULT_PORTS).includes(port)) return { ok: false, code: 'port' };
  if (!isHostName(host)) return { ok: false, code: 'host_not_allowed' };
  if (isPrivateName(host)) return { ok: false, code: 'host_blocked' };
  if (settings.blocked.some((pattern) => hostMatches(host, pattern))) {
    return { ok: false, code: 'host_blocked' };
  }
  if (settings.selfDomains.some((domain) => underDomain(host, domain))) {
    return { ok: false, code: 'self_host' };
  }
  if (!policy.hosts.some((pattern) => hostMatches(host, pattern))) {
    return { ok: false, code: 'host_not_allowed' };
  }
  return { ok: true, host };
}

/**
 * Throws a TypeError naming every problem of a policy: a host pattern that is not
 * 'host.name' or '*.host.name', a port outside 1..65535, more than 5 redirects, a timeout above
 * 15 000 ms, a response limit that is not a positive whole number, a request limit that is not a
 * whole number from 1 to 6 291 456.
 */
export function validatePolicy(policy: EgressPolicy): void {
  const problems: string[] = [];
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
  if (!Array.isArray(policy.hosts) || policy.hosts.length === 0) {
    problems.push('hosts must list at least one host pattern');
  } else {
    for (const h of policy.hosts) if (normalizePattern(h) === '') problems.push(`bad host ${h}`);
  }
  if (policy.ports !== undefined) {
    if (!Array.isArray(policy.ports) || policy.ports.length === 0) {
      problems.push('ports must list at least one port');
    } else {
      for (const p of policy.ports) {
        if (!whole(p) || p < 1 || p > 65_535) problems.push(`bad port ${String(p)}`);
      }
    }
  }
  const r = policy.maxRedirects;
  if (r !== undefined && (!whole(r) || r < 0 || r > MAX_REDIRECTS)) {
    problems.push(`maxRedirects must be 0..${MAX_REDIRECTS}`);
  }
  const t = policy.timeoutMs;
  if (t !== undefined && (!whole(t) || t < 1 || t > MAX_TIMEOUT_MS)) {
    problems.push(`timeoutMs must be 1..${MAX_TIMEOUT_MS}`);
  }
  const m = policy.maxResponseBytes;
  if (m !== undefined && (!whole(m) || m < 1)) {
    problems.push('maxResponseBytes must be a positive whole number');
  }
  const b = policy.maxRequestBytes;
  if (b !== undefined && (!whole(b) || b < 1 || b > MAX_REQUEST_BYTES_CEILING)) {
    problems.push(`maxRequestBytes must be 1..${MAX_REQUEST_BYTES_CEILING}`);
  }
  if (problems.length > 0) throw new TypeError(`invalid egress policy: ${problems.join('; ')}`);
}
