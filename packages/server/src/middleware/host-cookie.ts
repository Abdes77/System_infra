// The names of our cookies (keeper repairs 16, SR-8). A cookie without a `Domain` goes only to the host
// that set it, but nothing in a request says so: another name of the same domain can set one of the same
// name for the whole domain, and the server cannot tell the two apart. The prefix `__Host-` can: a
// browser takes such a cookie only from the host itself, over https, for `Path=/` and without a `Domain`.
// A plain-http local stack keeps the bare name, since browsers want `Secure` with the prefix.
//
// That holds only while we read a name as the browser does. To a browser a name that begins with, say, a
// no-break space is another name, free for every host; a reader that trims it away would take it for
// ours. So `cookieNamesStage` stands in front of everything that reads a cookie.
import type { MiddlewareHandler } from 'hono';

/** The prefix by which a browser vouches that the host itself set the cookie. */
export const HOST_PREFIX = '__Host-';

/** The name a cookie of ours goes by: with the prefix where the site runs on https. */
export const hostCookie = (name: string, secure: boolean): string =>
  secure ? `${HOST_PREFIX}${name}` : name;

const isBlank = (code: number): boolean => code === 32 || code === 9;

/**
 * Without the spaces and tabs around it, the only ones a `Cookie` header may hold there. One walk from
 * each end: this runs before every limit, and a pattern would take a long run of spaces again from each
 * of them.
 */
function trimmed(text: string): string {
  let from = 0;
  let to = text.length;
  while (from < to && isBlank(text.charCodeAt(from))) from += 1;
  while (to > from && isBlank(text.charCodeAt(to - 1))) to -= 1;
  return text.slice(from, to);
}

/** The pairs of a `Cookie` request header, in order; what has no `=` is none. */
function pairsOf(header: string): [name: string, value: string][] {
  return header.split(';').flatMap((part) => {
    const at = part.indexOf('=');
    return at < 0 ? [] : [[trimmed(part.slice(0, at)), trimmed(part.slice(at + 1))]];
  });
}

/** The values of the cookie `name` in a `Cookie` request header, in order. */
export function cookieValues(header: string | null | undefined, name: string): string[] {
  return header ? pairsOf(header).flatMap(([n, value]) => (n === name ? [value] : [])) : [];
}

/** The names a cookie may have (RFC 6265: a token). */
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * A `Cookie` header with the pairs whose name is one, as it is when all are. A browser holds one cookie of
 * a `__Host-` name; of two, nobody can say which is the host's own, so neither is left. Nor is a name of `old`, which nobody reads any more.
 */
export function soundCookies(header: string, old: readonly string[] = []): string {
  const pairs = pairsOf(header);
  const count = new Map<string, number>();
  for (const [name] of pairs) count.set(name, (count.get(name) ?? 0) + 1);
  const sound = pairs.filter(
    ([name]) =>
      TOKEN.test(name) &&
      !old.includes(name) &&
      !(name.startsWith(HOST_PREFIX) && (count.get(name) ?? 0) > 1),
  );
  return sound.length === pairs.length ? header : sound.map((pair) => pair.join('=')).join('; ');
}

/** The answers that may say something about a cookie: no cache keeps them. */
const UNCACHED = /^\/api\/(?:rpc|auth|portal\/sign\w+)(?:\/|$)/;

/**
 * First in each app: the request goes on with `soundCookies`. A session cookie of `old`, the names of
 * before, is never read as one; seen, it is cleared, so that it does not lie in the browser for the
 * rest of its time.
 */
export function cookieNamesStage(
  old: readonly string[],
  // biome-ignore lint/suspicious/noExplicitAny: the three apps have variables of their own.
): MiddlewareHandler<any> {
  return async (c, next) => {
    const given = c.req.header('cookie');
    if (given === undefined) return next();
    const sound = soundCookies(given, old);
    if (sound !== given) {
      const headers = new Headers(c.req.raw.headers);
      if (sound) headers.set('cookie', sound);
      else headers.delete('cookie');
      c.req.raw = new Request(c.req.raw, { headers });
    }
    await next();
    if (!UNCACHED.test(c.req.path)) return;
    for (const name of old) {
      if (cookieValues(given, name).length === 0) continue;
      const flags = 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
      c.res.headers.append('set-cookie', `${name}=; ${flags}`);
      if (!c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-store');
    }
  };
}
