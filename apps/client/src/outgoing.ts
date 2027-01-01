// The addresses the API answers and the browser is sent to: the payment pages of the payment
// service, the hand-off into a workspace and the sign-in at Google or Microsoft. Only our own API
// answers them, and still nothing is followed that is not a page of the web: a `javascript:` address
// would run in this page, and plain `http:` would carry the one-time hand-off token in clear text.

/** `URL.canParse` is younger than some browsers this app opens in; `@erp/egress` is for servers. */
function parsed(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** Local stacks and the browser suites, with their stand-ins, run on `http` and a port. */
const isLocal = (hostname: string): boolean =>
  ['localhost', '127.0.0.1'].includes(hostname) || hostname.endsWith('.localhost');

/**
 * `address` as the browser may be sent there: a full `https:` address, or `http:` on this machine:
 * `localhost`, the names under it and `127.0.0.1`. Null for everything else, which the page says with its "Try again".
 */
export function allowedAddress(address: unknown): string | null {
  const url = typeof address === 'string' ? parsed(address) : null;
  if (!url) return null;
  if (url.protocol === 'https:' || (url.protocol === 'http:' && isLocal(url.hostname))) {
    return url.href;
  }
  return null;
}

/** Sends the browser to `address`; false, and nothing happens, when it may not go there. */
export function goTo(address: unknown): boolean {
  const allowed = allowedAddress(address);
  if (allowed === null) return false;
  window.location.assign(allowed);
  return true;
}
