// The landing address of an ad. Google keeps it in two parts: the address, and the suffix with the
// parameters, which also holds the marker.
import { checkMarker } from '../ids.ts';
import { isUrl } from '../url.ts';

/** How the name of a tracking parameter begins. */
const TRACKING = 'utm_';

/** An address in three parts, cut at the first `#` and at the first `?` before it. */
function cut(whole: string): { address: string; query: string | null; fragment: string } {
  const hash = whole.indexOf('#');
  const before = hash < 0 ? whole : whole.slice(0, hash);
  const fragment = hash < 0 ? '' : whole.slice(hash);
  // Only the first `?` begins the parameters: a later one is part of a value, as in `?q=what?`.
  const at = before.indexOf('?');
  if (at < 0) return { address: before, query: null, fragment };
  return { address: before.slice(0, at), query: before.slice(at + 1), fragment };
}

/**
 * Parts the tracking parameters from the rest, each as it is written and in its order. What an ad
 * is found by is the marker in the suffix, so an address without it there throws.
 */
export function splitAddress(url: string, marker: string): { finalUrl: string; suffix: string } {
  checkMarker(marker);
  // `URL` would silently cut out spaces, line ends and control characters, so they are refused here.
  if (typeof url !== 'string' || !/^https:\/\/[^\s/?#]/i.test(url) || /[\s\p{Cc}]/u.test(url)) {
    throw new TypeError('finalUrl is not an https address');
  }
  if (!isUrl(url)) throw new TypeError('finalUrl is not an https address');
  const { address, query, fragment } = cut(url);
  const parameters = query === null ? [] : query.split('&');
  const suffix = parameters.filter((one) => one.startsWith(TRACKING)).join('&');
  if (!suffix.includes(marker)) {
    throw new TypeError('finalUrl does not have its marker in a tracking parameter');
  }
  const rest = parameters.filter((one) => !one.startsWith(TRACKING));
  const kept = rest.some((one) => one !== '') ? `?${rest.join('&')}` : '';
  return { finalUrl: `${address}${kept}${fragment}`, suffix };
}

/** Puts the suffix back as query parameters, before a `#`. */
export function joinAddress(finalUrl: string, suffix: string | null): string {
  if (suffix === null || suffix === '') return finalUrl;
  const { address, query, fragment } = cut(finalUrl);
  const between = query === null || query === '' || query.endsWith('&') ? '' : '&';
  return `${address}?${query ?? ''}${between}${suffix}${fragment}`;
}
