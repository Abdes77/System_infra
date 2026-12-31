// The secret of a public link (QU23.21). This is the first import of `main.tsx` and imports nothing:
// before the router or a request reads the address, what stands behind its `#` is gone from it,
// whatever it is. A token is kept for this tab only, under one key of `sessionStorage`, or in memory
// where the browser refuses that; it is written nowhere else and never into an error or the console.

/** The one key of `sessionStorage`. */
const KEY = 'erp.portal.link';
/** 32 bytes as base64url, as the server makes them. */
const FORM = /^[A-Za-z0-9_-]{43}$/;
/**
 * Whether the router draws the page of a link for this path, however it is written. It decodes the
 * path as `decodeURI` does, so a slash written as `%2F` is none, and what cannot be decoded keeps its
 * `%` and is another page.
 */
function isLinkPage(pathname: string): boolean {
  try {
    return /^\/+l\/*$/i.test(decodeURI(pathname));
  } catch {
    return false;
  }
}

export interface HeldLink {
  token: string;
  /** When the link ends (ISO 8601); null until the server has said it. */
  expiresAt: string | null;
}

/** Undefined until `sessionStorage` was read. */
let held: HeldLink | null | undefined;
const listeners = new Set<() => void>();

/** What the tab kept over a reload; anything that is not a token counts as none. */
function stored(): HeldLink | null {
  try {
    const { token, expiresAt } = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
    if (typeof token !== 'string' || !FORM.test(token)) return null;
    const ends = typeof expiresAt === 'string' && !Number.isNaN(Date.parse(expiresAt));
    return { token, expiresAt: ends ? expiresAt : null };
  } catch {
    return null;
  }
}

function keep(next: HeldLink | null): void {
  held = next;
  try {
    // First: when the new one cannot be written, the one before must not be there after a reload.
    sessionStorage.removeItem(KEY);
    if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Kept in memory.
  }
}

/** The link this tab holds; null without one. */
export function readToken(): HeldLink | null {
  if (held === undefined) {
    held = stored();
    if (!held) keep(null);
  }
  return held;
}

/** Keeps the end of the link beside its token. */
export function setEnd(expiresAt: string): void {
  const link = readToken();
  if (link && link.expiresAt !== expiresAt) keep({ ...link, expiresAt });
}

/** The link is over: nothing of it is kept. */
export const forgetToken = (): void => keep(null);

/** Calls `listener` whenever a link is opened in this tab; answers the way to stop it. */
export function onToken(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Takes what stands behind the `#` out of the address of a link's page; true when it is a token. */
function takeFromAddress(): boolean {
  const { href, pathname, search } = window.location;
  const at = href.indexOf('#');
  if (at < 0 || !isLinkPage(pathname)) return false;
  // With one slash: `//l` would name another site.
  window.history.replaceState(window.history.state, '', pathname.replace(/^\/+/, '/') + search);
  const token = href.slice(at + 1);
  if (!FORM.test(token)) return false;
  if (readToken()?.token !== token) keep({ token, expiresAt: null });
  return true;
}

takeFromAddress();
// Another link in the same tab changes nothing but the `#`, so the page is not loaded anew. The
// browser says so twice: `popstate` first, which the router reads the address at, so it is taken
// out there already.
for (const name of ['popstate', 'hashchange']) {
  window.addEventListener(name, () => {
    if (takeFromAddress()) for (const notify of listeners) notify();
  });
}
