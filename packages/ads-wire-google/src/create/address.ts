// The landing address of an ad. Google keeps it in two parts: the address, and the suffix with the
// parameters, which also holds the marker.

/** Puts the suffix back as query parameters, before a `#`. */
export function joinAddress(finalUrl: string, suffix: string | null): string {
  if (suffix === null || suffix === '') return finalUrl;
  const hash = finalUrl.indexOf('#');
  const address = hash < 0 ? finalUrl : finalUrl.slice(0, hash);
  const fragment = hash < 0 ? '' : finalUrl.slice(hash);
  // Only the first `?` begins the parameters: a later one is part of a value, as in `?q=what?`.
  const query = address.indexOf('?');
  let between = query < 0 ? '?' : '&';
  if (query >= 0 && (query === address.length - 1 || address.endsWith('&'))) between = '';
  return `${address}${between}${suffix}${fragment}`;
}
