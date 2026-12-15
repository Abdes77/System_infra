// The gate for sockets (docs/design/part-36.md D6): IMAP and SMTP are not HTTPS, so the mail
// adapter cannot use `request`, but a tenant types its mail server's host. `resolveSocketTarget`
// applies the gate's own rules to a host and a port (no IP literal in any spelling, no private
// name, the block list, the platform's own hosts, the policy's hosts and ports), resolves the name
// once, refuses it unless every address is public, and returns the one address to connect to. The
// caller connects to that address, never to the name, with the name as TLS server name.
// The rule follows the owner's customer-support repository (`net/resolve.ts`, THIRD_PARTY.md),
// on the gate's own functions: one address table (ranges.ts), one host form (hosts.ts).
import dns from 'node:dns';
import { isIP } from 'node:net';
import { isPrivateName } from './check.ts';
import { hostMatches, isHostName, normalizeHost, normalizePattern } from './hosts.ts';
import { isPublicAddress } from './ranges.ts';
import { type CheckSettings, EgressError, type EgressErrorCode } from './types.ts';

/** Time for the one lookup of a socket target. */
export const SOCKET_RESOLVE_TIMEOUT_MS = 10_000;

/** Where a socket may go: the hosts (default: any host the other rules let through) and ports. */
export interface SocketPolicy {
  /** 'mail.example.com' or '*.example.com'; left out, a host typed by a tenant is checked only by
   * the platform's rules (private names, block list, own hosts, public addresses). */
  hosts?: readonly string[];
  /** The ports a socket may use; at least one. */
  ports: readonly number[];
}

/** The checked target: the normalized host (the TLS server name), the address and the port. */
export interface SocketTarget {
  host: string;
  address: string;
  port: number;
}

export type SocketTargetResolver = (
  host: string,
  port: number,
  policy: SocketPolicy,
) => Promise<SocketTarget>;

/**
 * Options of `createSocketResolver`. Only `blocked` and `selfDomains` are reachable from
 * production (`socketResolverFromEnv`); the rest is set by `@erp/egress/testing` alone.
 */
export interface SocketResolverOptions {
  blocked?: readonly string[];
  selfDomains?: readonly string[];
  /** Replaces `dns.lookup`; answers a list of addresses for a normalized host. */
  resolve?: (host: string) => Promise<string[]>;
  /** Addresses that count as public for this instance only. */
  allowAddresses?: readonly string[];
  /** Checked port to the port the socket uses (a local test server); the address stays. */
  ports?: Readonly<Record<number, number>>;
}

type HostCheck = { ok: true; host: string } | { ok: false; code: EgressErrorCode };

/** True when `raw` holds a character no host name holds: white space, a control character, or
 * one the URL parser would drop or read as a URL part (`/`, `\\`, `?`, `#`, `@`). */
function hasNonHostCharacter(raw: string): boolean {
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x21 || code === 0x7f || /\s/.test(ch) || '/\\?#@'.includes(ch)) return true;
  }
  return false;
}

/**
 * The host as the URL host parser reads it (IDNA mapped, percent-decoded, every IPv4 spelling in
 * dotted form), or the refusal. An IP in any spelling is `ip_literal`: dotted, decimal, octal,
 * hex, short ('127.1'), percent-encoded, full-width digits, IPv6 in or out of brackets, with a
 * zone, and IPv4 inside IPv6.
 */
function parseHost(raw: string): HostCheck {
  if (raw === '') return { ok: false, code: 'host_not_allowed' };
  if (raw.startsWith('[')) return { ok: false, code: 'ip_literal' };
  if (raw.includes(':')) {
    const withoutZone = raw.replace(/%.*$/, '');
    return { ok: false, code: isIP(withoutZone) !== 0 ? 'ip_literal' : 'host_not_allowed' };
  }
  if (isIP(raw) !== 0) return { ok: false, code: 'ip_literal' };
  if (hasNonHostCharacter(raw)) return { ok: false, code: 'host_not_allowed' };
  let hostname: string;
  try {
    const parsed = new URL(`https://${raw}/`);
    if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') {
      return { ok: false, code: 'host_not_allowed' };
    }
    hostname = parsed.hostname;
  } catch {
    // A name whose last label is a number is read as IPv4 and fails as one ('1.2.3.256').
    const labels = raw.toLowerCase().replace(/\.$/, '').split('.');
    const last = labels[labels.length - 1] ?? '';
    const numeric = /^(?:0x[0-9a-f]*|[0-9]+)$/.test(last) || /^[０-９]+$/.test(last);
    return { ok: false, code: numeric ? 'ip_literal' : 'host_not_allowed' };
  }
  if (hostname.startsWith('[') || isIP(hostname) !== 0) return { ok: false, code: 'ip_literal' };
  return { ok: true, host: normalizeHost(hostname) };
}

/** True when `host` is `domain` or a host under it. */
function underDomain(host: string, domain: string): boolean {
  const d = normalizeHost(domain);
  if (!isHostName(d)) return false;
  return host === d || host.endsWith(`.${d}`);
}

/**
 * Throws a TypeError naming every problem of a socket policy: a host pattern that is not
 * 'host.name' or '*.host.name', no port, a port outside 1..65535.
 */
export function validateSocketPolicy(policy: SocketPolicy): void {
  const problems: string[] = [];
  if (typeof policy !== 'object' || policy === null) {
    throw new TypeError('invalid socket policy: not an object');
  }
  if (policy.hosts !== undefined) {
    if (!Array.isArray(policy.hosts) || policy.hosts.length === 0) {
      problems.push('hosts, when given, must list at least one host pattern');
    } else {
      for (const h of policy.hosts) if (normalizePattern(h) === '') problems.push(`bad host ${h}`);
    }
  }
  if (!Array.isArray(policy.ports) || policy.ports.length === 0) {
    problems.push('ports must list at least one port');
  } else {
    for (const p of policy.ports) {
      if (!Number.isInteger(p) || p < 1 || p > 65_535) problems.push(`bad port ${String(p)}`);
    }
  }
  if (problems.length > 0) throw new TypeError(`invalid socket policy: ${problems.join('; ')}`);
}

/**
 * Whether a socket to `host`:`port` may be opened under `policy`, without any network (no DNS).
 * Order as `checkUrl`: IP literal; port; host name form; names of private networks; block list;
 * the platform's own domains; the hosts of the policy.
 */
export function checkSocketHost(
  host: string,
  port: number,
  policy: SocketPolicy,
  settings: CheckSettings,
): HostCheck {
  if (typeof host !== 'string') return { ok: false, code: 'host_not_allowed' };
  const parsed = parseHost(host.trim());
  if (!parsed.ok) return parsed;
  const name = parsed.host;
  if (!Number.isInteger(port) || !policy.ports.includes(port)) {
    return { ok: false, code: 'port' };
  }
  if (!isHostName(name)) return { ok: false, code: 'host_not_allowed' };
  if (isPrivateName(name)) return { ok: false, code: 'host_blocked' };
  if (settings.blocked.some((pattern) => hostMatches(name, pattern))) {
    return { ok: false, code: 'host_blocked' };
  }
  if (settings.selfDomains.some((domain) => underDomain(name, domain))) {
    return { ok: false, code: 'self_host' };
  }
  if (policy.hosts !== undefined && !policy.hosts.some((pattern) => hostMatches(name, pattern))) {
    return { ok: false, code: 'host_not_allowed' };
  }
  return { ok: true, host: name };
}

/** Waits for `work` at most `ms`; on time-out, an EgressError `timeout`. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new EgressError('timeout')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The socket resolver of a gate: every check, one lookup, every answer public, one address. */
export function createSocketResolver(opts: SocketResolverOptions = {}): SocketTargetResolver {
  const blocked = [...(opts.blocked ?? [])];
  for (const pattern of blocked) {
    if (normalizePattern(pattern) === '') {
      throw new TypeError(`invalid blocked host pattern: ${String(pattern)}`);
    }
  }
  const settings: CheckSettings = {
    blocked,
    selfDomains: (opts.selfDomains ?? []).filter((d) => typeof d === 'string' && d !== ''),
  };
  const allowed = new Set(opts.allowAddresses ?? []);
  const portMap = opts.ports ?? {};
  const lookup = async (host: string): Promise<string[]> => {
    if (opts.resolve) return opts.resolve(host);
    const answers = await dns.promises.lookup(host, { all: true });
    return answers.map((a) => a.address);
  };

  return async (host, port, policy) => {
    validateSocketPolicy(policy);
    const checked = checkSocketHost(host, port, policy, settings);
    if (!checked.ok) throw new EgressError(checked.code);
    // DNS, once.
    let answers: string[];
    try {
      answers = await within(lookup(checked.host), SOCKET_RESOLVE_TIMEOUT_MS);
    } catch (err) {
      if (err instanceof EgressError) throw err;
      throw new EgressError('dns_failed');
    }
    if (!Array.isArray(answers) || answers.length === 0) throw new EgressError('dns_failed');
    for (const address of answers) {
      if (typeof address !== 'string' || isIP(address) === 0) throw new EgressError('dns_failed');
      if (!(isPublicAddress(address) || allowed.has(address))) {
        throw new EgressError('address_not_public');
      }
    }
    const target = Object.hasOwn(portMap, port) ? portMap[port] : undefined;
    return { host: checked.host, address: answers[0] as string, port: target ?? port };
  };
}

/** Splits a comma list of host patterns; an invalid entry throws (as `egressFromEnv`). */
function blockedHosts(list: string | undefined): string[] {
  if (list === undefined) return [];
  const out: string[] = [];
  for (const entry of list.split(',')) {
    const pattern = entry.trim();
    if (pattern === '') continue;
    if (normalizePattern(pattern) === '') {
      throw new TypeError(`EGRESS_BLOCKED_HOSTS: invalid host pattern "${pattern}"`);
    }
    out.push(pattern);
  }
  return out;
}

function withoutPort(domain: string | undefined): string | undefined {
  if (domain === undefined) return undefined;
  const d = domain.trim();
  if (d.startsWith('[')) return undefined;
  return d.replace(/:\d*$/, '');
}

/**
 * The socket resolver of a process, from its environment: the block list and the platform's own
 * domains, as `egressFromEnv`. No variable can add a resolver, a port map or allowed addresses.
 */
export function socketResolverFromEnv(
  env: Record<string, string | undefined> = process.env,
): SocketTargetResolver {
  const selfDomains = [
    env.APP_DOMAIN,
    env.TENANT_DOMAIN,
    env.FALLBACK_EMAIL_DOMAIN,
    env.FILES_DOMAIN,
  ]
    .map(withoutPort)
    .filter((d): d is string => typeof d === 'string' && d !== '');
  return createSocketResolver({ blocked: blockedHosts(env.EGRESS_BLOCKED_HOSTS), selfDomains });
}

/**
 * Checks `host`:`port` under `policy` with the process's settings and returns the one address to
 * connect to. Every refusal is an `EgressError` with its code; nothing connects here.
 */
export function resolveSocketTarget(
  host: string,
  port: number,
  policy: SocketPolicy,
): Promise<SocketTarget> {
  let resolver: SocketTargetResolver;
  try {
    resolver = socketResolverFromEnv(process.env);
  } catch (err) {
    return Promise.reject(err);
  }
  return resolver(host, port, policy);
}
