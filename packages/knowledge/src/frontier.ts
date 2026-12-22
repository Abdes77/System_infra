// Which pages of a business's website the crawler visits, and in which order. The crawler stays
// on the business's own host (with or without "www."), skips files and pages that hold nothing
// about the business (carts, log-ins, tag archives), and visits the pages most likely to state
// facts first: services, service area, about, financing, warranties, reviews, FAQ, hours.
// Adapted from packages/knowledge/src/crawl/frontier.ts of the owner's repository (THIRD_PARTY.md).

/** The crawl stops after this many pages of one site. */
export const MAX_PAGES = 60;
/** Links are followed this many steps from the start page. */
export const MAX_DEPTH = 3;
/** At most this many links of one page join the frontier. */
export const MAX_LINKS_PER_PAGE = 60;

const FILE_EXTENSION =
  /\.(?:pdf|jpe?g|png|gif|webp|svg|ico|bmp|tiff?|mp[34]|mov|avi|wmv|webm|zip|rar|gz|tar|7z|docx?|xlsx?|pptx?|csv|xml|json|rss|atom|css|js|map|woff2?|ttf|eot|exe|dmg|apk)$/i;

const SKIPPED_PATH =
  /\/(?:wp-admin|wp-login|wp-json|wp-content|wp-includes|cart|checkout|basket|login|log-in|signin|sign-in|signup|register|account|my-account|admin|search|feed|tag|tags|author|cdn-cgi|privacy|privacy-policy|terms|terms-of-service|cookie|cookies|sitemap|print|share)(?:\/|$)/i;

const PRIORITY: readonly (readonly [RegExp, number])[] = [
  [/service-?area|areas?-?(?:we-?)?serve|locations?|coverage|cities/i, 9],
  [/services?|what-we-do|repair|install|replace|maintenance/i, 8],
  [/about|our-(?:story|team)|who-we-are|why-(?:choose-)?us|meet/i, 8],
  [/financ|payment/i, 7],
  [/warrant|guarantee/i, 7],
  [/licen[sc]|insur|certif|accredit/i, 6],
  [/reviews?|testimonials?/i, 6],
  [/faqs?|questions/i, 6],
  [/get-in-touch|reach-us|hours/i, 5],
  [/pricing|prices|specials?|offers?|coupons?/i, 5],
  [/brands?|products?|manufacturers?/i, 4],
  [/blog|news|articles?|posts?|press|careers?|jobs?|gallery|photos?|portfolio|projects?/i, -4],
];

const siteHost = (hostname: string) => hostname.toLowerCase().replace(/^www\./, '');

/** The key a page is remembered by: host and path, without "www.", a trailing slash or tracking. */
export function pageKey(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const params = [...url.searchParams.entries()]
    .filter(([name]) => !/^(?:utm_|fbclid$|gclid$|msclkid$|mc_|ref$|source$)/i.test(name))
    .sort(([a], [b]) => a.localeCompare(b));
  const query = params.map(([name, value]) => `${name}=${value}`).join('&');
  const path = url.pathname.replace(/\/+$/, '').replace(/\/index\.(?:html?|php|aspx?)$/i, '');
  return `${siteHost(url.hostname)}${path}${query.length > 0 ? `?${query}` : ''}`;
}

/** True when both addresses are on the same website. */
export function sameSite(a: string, b: string): boolean {
  try {
    return siteHost(new URL(a).hostname) === siteHost(new URL(b).hostname);
  } catch {
    return false;
  }
}

/** Whether a link found on the site is a page worth fetching. */
export function isCrawlable(raw: string, startUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (!sameSite(raw, startUrl)) return false;
  if (url.port.length > 0 && url.port !== new URL(startUrl).port) return false;
  if (FILE_EXTENSION.test(url.pathname) || SKIPPED_PATH.test(url.pathname)) return false;
  // A page reached only through several parameters is usually a filter or a calendar.
  if ([...url.searchParams.keys()].length > 2) return false;
  return url.pathname.split('/').length <= 7 && raw.length <= 300;
}

/** How promising a page is; higher first. The path decides, shallow pages win ties. */
export function pagePriority(raw: string): number {
  let path: string;
  try {
    path = new URL(raw).pathname;
  } catch {
    return -100;
  }
  let score = 0;
  for (const [pattern, weight] of PRIORITY) {
    if (pattern.test(path)) score = score === 0 ? weight : Math.max(score, weight);
  }
  const depth = path.split('/').filter((part) => part.length > 0).length;
  return score - depth * 0.5;
}

/** The host without "www.", in lower case. */
const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, '');

/** The host of a site and its "www." twin, in that order: both are the same site. */
export function siteHosts(host: string): [string, string] {
  const bare = bareHost(host);
  return [bare, `www.${bare}`];
}

/** An `http:` address as `https:` (the outgoing gate calls `https:` only); anything else as given. */
export function toHttps(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  if (url.protocol !== 'http:') return raw;
  url.protocol = 'https:';
  return url.toString();
}

/**
 * The visiting order: highest priority first, then the page nearer the start, then the address.
 * Deterministic: the same entries give the same order, which a durable job needs when it replays
 * its steps. `priority` defaults to `pagePriority`; a caller may rank pages its own way.
 */
export function orderFrontier<T extends { readonly url: string; readonly depth: number }>(
  entries: readonly T[],
  priority: (url: string) => number = pagePriority,
): T[] {
  const scored = entries.map((entry) => ({ entry, score: priority(entry.url) }));
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.depth - b.entry.depth ||
      (a.entry.url < b.entry.url ? -1 : a.entry.url > b.entry.url ? 1 : 0),
  );
  return scored.map((s) => s.entry);
}
