// The outbound Worker of the dispatch namespace `erp-scripts` (docs/design/part-19.md 2.5 and
// 4.1). Every `fetch` a user Worker (a script) makes passes here first. A run may reach exactly
// one host, the tenant's own API host, which the dispatch Worker passes as the outbound parameter
// `apiHost` (`env.apiHost`); anything else is answered `403` without a call. Outside systems are
// reached only through the platform's connector procedure, never from here.
//
// It runs on Cloudflare Workers as it is: it loads no other module and no Node built-in.

/** A host name as the platform's API hosts are written: lower-case labels, no trailing dot. */
const HOST_NAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
/** The authority of an absolute https URL as written: up to the first `/`, `\`, `?` or `#`. */
const AUTHORITY = /^https:\/\/([^/\\?#]*)/;
const IPV4 = /^[0-9.]+$/;

/**
 * True only when `url` is an absolute `https:` URL whose host is `apiHost`: no user name or
 * password, no explicit port (not even `:443`), not an IP literal, the host written exactly as the
 * parsed host (so no percent-encoding, no IDN form, no trailing dot, no stray characters the URL
 * parser would drop), compared without case.
 */
export function allowed(url, apiHost) {
  if (typeof url !== 'string' || typeof apiHost !== 'string' || !HOST_NAME.test(apiHost)) {
    return false;
  }
  const written = AUTHORITY.exec(url);
  if (written === null) return false;
  const authority = written[1].toLowerCase();
  // `@` is user-info, `:` a port or an IPv6 literal, `[` an IPv6 literal, `%` an encoded character.
  if (/[@:[\]%]/.test(authority)) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') return false;
  const host = parsed.hostname;
  if (host !== authority) return false;
  if (IPV4.test(host) || host.startsWith('[')) return false;
  return host === apiHost;
}

export default {
  async fetch(request, env) {
    const apiHost = env === null || typeof env !== 'object' ? undefined : env.apiHost;
    if (!allowed(request.url, apiHost)) {
      return new Response('', { status: 403 });
    }
    // A redirect is not followed here: its answer goes back to the script's own fetch in
    // core.mjs, which also asks for `manual` and refuses any 3xx.
    return fetch(request, { redirect: 'manual' });
  },
};
