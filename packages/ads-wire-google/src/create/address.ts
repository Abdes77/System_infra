// The landing address of an ad. Google keeps it in two parts: the address, and the suffix with the
// parameters, which also holds the marker.

/** Puts the suffix back as query parameters, before a `#`. */
export function joinAddress(finalUrl: string, suffix: string | null): string {
  if (suffix === null || suffix === '') return finalUrl;
  const hash = finalUrl.indexOf('#');
  const address = hash < 0 ? finalUrl : finalUrl.slice(0, hash);
  const fragment = hash < 0 ? '' : finalUrl.slice(hash);
  let between = address.includes('?') ? '&' : '?';
  if (/[?&]$/.test(address)) between = '';
  return `${address}${between}${suffix}${fragment}`;
}
