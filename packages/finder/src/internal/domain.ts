// Who owns a web address. `tldts` in its default form: no private suffixes.
import { parse } from 'tldts';
import shared from '../data/shared-hosts.json' with { type: 'json' };

/** Hosts that nobody owns: the shared domains and some hosts under them. */
const SHARED = new Set(Object.values(shared).flatMap((hosts) => hosts.split('|')));

/** Domains where the path names the owner: no host under them is anybody's, `se.linkedin.com` neither. */
const OWNER_IN_PATH = new Set(
  [shared.social, shared.linkPages].flatMap((hosts) => hosts.split('|')),
);

/** The host in its ASCII spelling and its registered domain; null where there is none. */
function partsOf(urlOrHost: string): { host: string; domain: string } | null {
  const { hostname } = parse(urlOrHost);
  if (!hostname) return null;
  let host: string;
  try {
    // One spelling: lower case and punycode, so `å.se` and its `xn--` form are equal.
    host = new URL(`http://${hostname}`).hostname;
  } catch {
    return null;
  }
  const { domain, isIp, isIcann } = parse(host);
  // `isIcann` is false for `localhost` and for a suffix that is on no list.
  return domain && !isIp && isIcann ? { host, domain } : null;
}

export function registeredDomainOf(urlOrHost: string): string | null {
  return partsOf(urlOrHost)?.domain ?? null;
}

/** Do two web addresses or host names belong to one owner? */
export function sameOwnDomain(a: string, b: string): boolean {
  const first = partsOf(a);
  const second = partsOf(b);
  if (!first || !second || first.domain !== second.domain) return false;
  if (!SHARED.has(first.domain)) return true;
  if (OWNER_IN_PATH.has(first.domain)) return false;
  const own = first.host.replace(/^www\./, '');
  return own === second.host.replace(/^www\./, '') && !SHARED.has(own);
}
