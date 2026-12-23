// What may be kept of a web address a person came by (autobuild/SPEC.md Q41.1606). The query and the
// fragment can hold a person's data and a user name is one, so none of them ever leaves this file.
// Neither function throws or logs: an address comes from outside and may be anything.

const LANDING_MAX = 500;
/** The longest `referrer_host` the table takes; a real host name has at most 253 characters. */
const HOST_MAX = 255;

function webAddress(text: string | null): URL | null {
  if (typeof text !== 'string') return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/** Host and path, without port, at most 500 characters; null for what is no http(s) address. */
export function landingText(url: string | null): string | null {
  const address = webAddress(url);
  return address && `${address.hostname}${address.pathname}`.slice(0, LANDING_MAX);
}

/** The host alone, without port; null for what is no http(s) address. */
export function referrerHost(url: string | null): string | null {
  const host = webAddress(url)?.hostname;
  return host !== undefined && host.length <= HOST_MAX ? host : null;
}
