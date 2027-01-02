// What the answers of a website say about themselves (track TWS1; autobuild/SPEC.md Q45.106 to
// Q45.108): which of them the hosting network and browsers may keep, the plain answers without a
// word of ours, and the security headers, which `sealAnswer` puts on every answer of the site app.
import { domainOf } from '../domain.ts';
import { sitesDomain } from './host.ts';

/** The directives a part may add a source to; the rest is `'none'` on every page. */
export type PartDirective =
  | 'script-src'
  | 'style-src'
  | 'img-src'
  | 'font-src'
  | 'connect-src'
  | 'form-action';

/** One source for one directive, by the key of the part whose pages need it. */
export type PartSources = Readonly<
  Record<string, { readonly directive: PartDirective; readonly source: string }>
>;

/** Every source from outside that a page may name. A document or a tenant never adds one. */
export const PART_SOURCES: PartSources = {};

const DIRECTIVES: readonly (readonly [string, string])[] = [
  ['default-src', "'none'"],
  ['script-src', "'self'"],
  ['style-src', "'self'"],
  ['img-src', "'self'"],
  ['font-src', "'self'"],
  ['connect-src', "'self'"],
  ['form-action', "'self'"],
  ['base-uri', "'none'"],
  ['frame-ancestors', "'none'"],
];

/** The content security policy of a page that holds these parts (their keys). */
export function contentPolicy(
  parts: Iterable<string> = [],
  sources: PartSources = PART_SOURCES,
): string {
  const added = [...new Set(parts)].flatMap((key) =>
    Object.hasOwn(sources, key) ? [sources[key]] : [],
  );
  return DIRECTIVES.map(([directive, own]) => {
    const more = added.filter((a) => a?.directive === directive).map((a) => a?.source);
    return [directive, own, ...new Set(more)].join(' ');
  }).join('; ');
}

/** What no page of a website may ask the browser for; the portal's `vercel.json` says the same. */
const NO_DEVICES = 'camera=(), microphone=(), geolocation=()';

/** The one header the network reads for itself; browsers never see it. */
export const NETWORK_CACHE = 'Vercel-CDN-Cache-Control';

/** A browser keeps the answer and asks each time whether it still holds. */
const ASK_AGAIN = 'public, max-age=0, must-revalidate';

/** For an answer the network keeps for a minute, and shows ten more while we answer errors. */
export const KEPT_HEADERS: Readonly<Record<string, string>> = {
  [NETWORK_CACHE]: 'max-age=60, stale-if-error=600',
  'Cache-Control': ASK_AGAIN,
};

/** For an "off" and an address sent on: kept for a minute, and gone after it. */
export const KEPT_MINUTE_HEADERS: Readonly<Record<string, string>> = {
  [NETWORK_CACHE]: 'max-age=60',
  'Cache-Control': ASK_AGAIN,
};

const NO_STORE: Readonly<Record<string, string>> = { 'Cache-Control': 'no-store' };

/** An answer that is its status and nothing else. Kept nowhere unless `headers` say otherwise. */
export const plainAnswer = (
  status: number,
  headers: Readonly<Record<string, string>> = {},
): Response =>
  new Response(String(status), {
    status,
    headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8', ...headers },
  });

/**
 * The one answer to everything that is off, unknown or not meant for this address: it does not say
 * which. `keep: false` where another visitor may find something at the same address.
 */
export const notFound = (keep = true): Response =>
  plainAnswer(404, keep ? KEPT_MINUTE_HEADERS : {});

/** Sends a visitor on to `location`. */
export const sentOn = (status: 302 | 308, location: string, keep: boolean): Response =>
  new Response(null, {
    status,
    headers: { ...(keep ? KEPT_MINUTE_HEADERS : NO_STORE), Location: location },
  });

/** Whether the browser that asks holds the answer `etag` names already. */
export function holdsAlready(request: Request, etag: string): boolean {
  const held = request.headers.get('if-none-match') ?? '';
  // The network may have made the tag a weak one: what it names is the same (RFC 9110, 8.8.3.2).
  return held.trim() === '*' || held.match(/"[^"]*"/g)?.some((tag) => tag === etag) === true;
}

/**
 * An answer a browser keeps under `etag`, or 304 when it holds that one already. `headers` say how
 * long it is kept, and what it is.
 */
export function keptAnswer(
  request: Request,
  etag: string,
  body: string | Uint8Array<ArrayBuffer>,
  headers: Readonly<Record<string, string>>,
): Response {
  const all = new Headers({ ...headers, ETag: etag });
  if (!holdsAlready(request, etag)) return new Response(body, { headers: all });
  all.delete('Content-Type');
  return new Response(null, { status: 304, headers: all });
}

/**
 * The answer as it leaves the app, with the headers every one carries. Its own content policy and
 * its own words on keeping stay; without any it is `no-store`. An answer the network keeps goes to
 * everybody and so never sets a cookie. `secretAddress`: the address itself opens something (a
 * private link), so a browser never names it to the next page, one of the same site included, and
 * whatever is answered there, a 404 too, is kept by nobody (the network keeps an answer under its
 * address) and not for search engines.
 */
export function sealAnswer(
  answer: Response,
  { hostname, secretAddress }: { hostname: string; secretAddress: boolean },
): Response {
  // A copy: the headers of an answer that came from elsewhere may not be writable.
  const headers = new Headers(answer.headers);
  if (!headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', contentPolicy());
  }
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Permissions-Policy', NO_DEVICES);
  headers.set('Referrer-Policy', secretAddress ? 'no-referrer' : 'strict-origin-when-cross-origin');
  const sites = sitesDomain();
  const ours = sites !== '' && `.${domainOf(hostname)}`.endsWith(`.${sites}`);
  // A year for our own names. What else lies under a tenant's own domain is not ours to decide, and
  // the tenant may take it elsewhere: 30 days there, for that name alone.
  headers.set(
    'Strict-Transport-Security',
    ours ? 'max-age=31536000; includeSubDomains' : 'max-age=2592000',
  );
  if (secretAddress) {
    headers.delete(NETWORK_CACHE);
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  const kept = headers.has(NETWORK_CACHE);
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', kept ? ASK_AGAIN : 'no-store');
  if (kept) headers.delete('Set-Cookie');
  return new Response(answer.body, { status: answer.status, headers });
}
