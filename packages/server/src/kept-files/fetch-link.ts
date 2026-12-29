// The one way to fetch a file from an address in a platform's answer: from a fixed host, through
// the gate for outgoing calls (docs/design/part-40-settings.md 4.2). The address may hold a
// signature: it is in no answer, error or log line.
import {
  EgressError,
  type EgressErrorCode,
  isHostName,
  MAX_TIMEOUT_MS,
  normalizeHost,
} from '@erp/egress';
import { egress } from '../adapters/egress.ts';

/** A host files may come from: no `*`; `pathPrefix` starts and ends with `/`. */
export interface LinkHost {
  host: string;
  pathPrefix?: string;
}

export type LinkRefusal = 'not_allowed' | 'refused' | 'too_large' | 'timeout' | 'unreachable';

const MAX_ADDRESS_LENGTH = 4096;
/** Braces could name a secret of the gate; the rest the URL parser rewrites or drops. */
const NOT_IN_AN_ADDRESS = /[{}\\\s\p{Cc}]/u;
/**
 * Under a `pathPrefix`: what a server could read as another path than the one compared. `..;` is a
 * name to the URL parser and "one up" to a server that cuts path parameters off (`;x=1`) first;
 * `%3b` is that `;` once a proxy in front of it has decoded the path.
 */
const TWO_WAY_PATH = /%2f|%5c|%2e|\/\/|\/\.{1,2}(?:;|%3b)/i;

/** Every code of the gate has its word here: a new code fails the type check. */
const REFUSALS: Record<EgressErrorCode, LinkRefusal> = {
  response_too_large: 'too_large',
  timeout: 'timeout',
  dns_failed: 'unreachable',
  connect_failed: 'unreachable',
  tls: 'unreachable',
  too_many_redirects: 'refused',
  body_too_large: 'refused',
  scheme: 'not_allowed',
  credentials_in_url: 'not_allowed',
  ip_literal: 'not_allowed',
  port: 'not_allowed',
  host_not_allowed: 'not_allowed',
  host_blocked: 'not_allowed',
  self_host: 'not_allowed',
  address_not_public: 'not_allowed',
  header_not_allowed: 'not_allowed',
  secret_unknown: 'not_allowed',
};

/** The bounds are the caller's code: a wrong one is an error of the program, not an answer. */
function checkSettings(q: {
  hosts: readonly LinkHost[];
  maxBytes: number;
  timeoutMs: number;
}): void {
  const fail = (what: string): never => {
    throw new TypeError(`fetchLink: ${what}`);
  };
  for (const { host, pathPrefix } of q.hosts) {
    // A `*` is in no host name, so a pattern of the gate is refused here too.
    if (!isHostName(host) || normalizeHost(host) !== host) {
      fail('hosts holds a host that is not a normalised host name');
    }
    if (pathPrefix !== undefined && !(pathPrefix.startsWith('/') && pathPrefix.endsWith('/'))) {
      fail('hosts holds a pathPrefix that does not start and end with "/"');
    }
  }
  if (!Number.isInteger(q.timeoutMs) || q.timeoutMs < 1 || q.timeoutMs > MAX_TIMEOUT_MS) {
    fail(`timeoutMs must be 1..${MAX_TIMEOUT_MS}`);
  }
  if (!Number.isInteger(q.maxBytes) || q.maxBytes < 1) {
    fail('maxBytes must be a positive whole number');
  }
}

/** The address as it will be compared and called, or null when no host could allow it. */
function parseAddress(url: string): URL | null {
  if (typeof url !== 'string' || url.length > MAX_ADDRESS_LENGTH || NOT_IN_AN_ADDRESS.test(url)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // The error holds the address (`input`): nothing of it is kept.
    return null;
  }
  const { protocol, username, password, port } = parsed;
  // The parser writes port 443 of https as ''.
  if (protocol !== 'https:' || username !== '' || password !== '' || port !== '') return null;
  return parsed;
}

function allows({ host, pathPrefix }: LinkHost, url: URL): boolean {
  if (url.hostname !== host) return false;
  if (pathPrefix === undefined) return true;
  return url.pathname.startsWith(pathPrefix) && !TWO_WAY_PATH.test(url.pathname);
}

/** The bytes behind `q.url`, when it is an address on one of `q.hosts` that answers with a file. */
export async function fetchLink(q: {
  url: string;
  hosts: readonly LinkHost[];
  maxBytes: number;
  timeoutMs: number;
}): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: LinkRefusal }> {
  checkSettings(q);
  const target = parseAddress(q.url);
  const link = target && q.hosts.find((entry) => allows(entry, target));
  if (!target || !link) return { ok: false, reason: 'not_allowed' };
  try {
    const res = await egress().request(
      { method: 'GET', url: target.href },
      {
        hosts: [link.host],
        ports: [443],
        maxRedirects: 0,
        timeoutMs: q.timeoutMs,
        maxResponseBytes: q.maxBytes,
      },
    );
    // The gate judges no status: a redirect, a part or an error page is no file.
    if (res.status !== 200) return { ok: false, reason: 'refused' };
    return { ok: true, bytes: res.body };
  } catch (error) {
    // An error of the gate carries host and path: only its code is read, and none is passed on.
    if (error instanceof EgressError) return { ok: false, reason: REFUSALS[error.code] };
    throw new Error('fetchLink: the gate for outgoing calls failed');
  }
}
