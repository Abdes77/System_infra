// The sites a website chat may stand on: exact `https://` origins, at most 10. What a person pastes
// is mostly the address of a page; `toOrigin` makes the site's origin of it and says what it did,
// or names why it cannot. The server's own rule (`packages/server/src/inbox/widget/origins.ts`)
// decides in the end and takes nothing but such an origin.

/** The most sites of one chat, as the server lets it have. */
export const MAX_SITES = 10;
/** The longest origin the server reads. */
export const MAX_SITE_LENGTH = 300;

/** Why a site was not taken; each has its words under `channels:errorsAt.website_site`. */
export type SiteProblem = 'http' | 'wildcard' | 'path' | 'address' | 'long' | 'duplicate' | 'full';

/** What became of the text: `same`, the origin of an address (`address`), or of a page (`page`). */
export type SiteFrom = 'same' | 'address' | 'page';

export type Site = { origin: string; from: SiteFrom } | { problem: SiteProblem };

const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;
/** A name or an IPv4 address: labels with a dot between them, or one label. */
const HOST = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;
const IPV6 = /^\[[0-9a-f:.]+\]$/;

/** The origin of the pasted `text`, apart from the list it is to join. */
export function toOrigin(text: string): Site {
  const typed = text.trim();
  const scheme = SCHEME.exec(typed)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== 'https') return { problem: 'http' };
  const rest = scheme === undefined ? typed : typed.slice('https://'.length);
  const authority = /^[^/\\?#]*/.exec(rest)?.[0] ?? '';
  // Only the path of a page: there is no site in it, and `new URL` would take one from the path.
  if (authority === '') return { problem: rest === '' ? 'address' : 'path' };
  if (authority.includes('*')) return { problem: 'wildcard' };
  if (/\s|@/.test(authority) || SCHEME.test(rest)) return { problem: 'address' };
  let url: URL;
  try {
    url = new URL(`https://${authority}`);
  } catch {
    return { problem: 'address' };
  }
  const host = url.hostname.replace(/\.$/, '');
  if (!HOST.test(host) && !IPV6.test(host)) return { problem: 'address' };
  // One word without `https://` is a slip of the pen, not the name of a site.
  if (scheme === undefined && !host.includes('.')) return { problem: 'address' };
  const origin = `https://${host}${url.port === '' ? '' : `:${url.port}`}`;
  if (origin.length > MAX_SITE_LENGTH) return { problem: 'long' };
  const page = rest.slice(authority.length);
  if (page !== '' && page !== '/') return { origin, from: 'page' };
  return { origin, from: typed === origin ? 'same' : 'address' };
}

/** `toOrigin` for a list: a site that stands in it, or an 11th one, is refused. */
export function siteFor(text: string, sites: readonly string[]): Site {
  const site = toOrigin(text);
  if ('problem' in site) return site;
  if (sites.includes(site.origin)) return { problem: 'duplicate' };
  return sites.length >= MAX_SITES ? { problem: 'full' } : site;
}

/**
 * The same site with `www.`, or without it: an exact origin does not cover the other. Null where
 * there is none (an IP address, one label alone).
 */
export function wwwTwin(origin: string): string | null {
  const [, host = '', port = ''] = /^https:\/\/([^:/]+)(:\d+)?$/.exec(origin) ?? [];
  if (!host.includes('.') || /^[\d.]+$/.test(host)) return null;
  const twin = host.startsWith('www.') ? host.slice('www.'.length) : `www.${host}`;
  return twin.includes('.') ? `https://${twin}${port}` : null;
}
