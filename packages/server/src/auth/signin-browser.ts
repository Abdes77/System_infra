// Which sign-in of this browser a new session belongs to (platform migration 1291, design part 5 2.9).
// A hand-off carries it from the platform address; a person who signs in again where an earlier sign-in
// of theirs still has sessions (the platform session ran out while a workspace was in use, say) names
// it with a cookie of that address (the last few, for people who take turns): without it, the sign-out of the one would leave the other.
//
// The cookie is a name, never a proof: `signin_browser_join` looks it up among the sessions of the
// person who has just signed in, so a made-up, stale or foreign one changes nothing. It is read after
// the sign-in succeeded and opens nothing.
import { ID_PATTERN } from '@erp/config';
import { platformApi } from '@erp/db';
import { cookieValues, hostCookie } from '../middleware/host-cookie.ts';
import { secureCookies } from './instance.ts';
import { type CookieWriter, openCookieValue, signCookieValue } from './signin-step.ts';

export const BROWSER_COOKIE = 'erp.browser';
/** Its name here (../middleware/host-cookie.ts). */
export const browserCookieName = (): string => hostCookie(BROWSER_COOKIE, secureCookies());
/** The prefix of the name asks for `/`; the routes that make sessions are all under `/api`. */
const path = (): string => (secureCookies() ? '/' : '/api');
/** As long as browsers keep a cookie: longer than any session lasts. */
const MAX_AGE = 400 * 24 * 60 * 60;

/**
 * `SameSite=None` where the cookie is `Secure`: a company's SAML page posts to us from its own site,
 * and a `Lax` cookie would stay away. It grants nothing to whoever sends it along.
 */
const sameSite = (): 'none' | 'lax' => (secureCookies() ? 'none' : 'lax');

const isId = (value: unknown): value is string =>
  typeof value === 'string' && ID_PATTERN.test(value);

/** How many sign-ins the cookie names, the newest first: of the people who take turns at a browser. */
const NAMES = 4;
/** What the values of `erp.browser` are joined with. */
const BETWEEN = '.';

/** The sign-ins a request's `Cookie` header names, each once, the newest first. */
export const browsersOf = (cookieHeader: string | null | undefined): string[] =>
  [
    ...new Set(
      cookieValues(cookieHeader, browserCookieName())
        .flatMap((value) => value.split(BETWEEN))
        .filter(isId),
    ),
  ].slice(0, 2 * NAMES);

/** The cookie's value once `browserId` is the newest. */
const naming = (browserId: string, cookieHeader: string | null | undefined): string =>
  [browserId, ...browsersOf(cookieHeader).filter((name) => name !== browserId)]
    .slice(0, NAMES)
    .join(BETWEEN);

/** The `Set-Cookie` line that names the sign-in `browserId`, and after it those of before. */
export function browserCookie(browserId: string, cookieHeader: string | null | undefined): string {
  const parts = [
    `${browserCookieName()}=${naming(browserId, cookieHeader)}`,
    `Path=${path()}`,
    `Max-Age=${MAX_AGE}`,
    'HttpOnly',
    `SameSite=${sameSite() === 'none' ? 'None' : 'Lax'}`,
  ];
  if (secureCookies()) parts.push('Secure');
  return parts.join('; ');
}

const LINK = 'erp.browser.link';
/** How long the picker's way to a workspace's sign-in page may take. */
const LINK_SECONDS = 120;

/**
 * The name of a sign-in for the address of `/api/handoff/signin`: signed and short-lived, so that an
 * old link opened in another browser of the same person does not make one sign-in of the two.
 */
export const browserLink = (browserId: string, now = Date.now()): string =>
  signCookieValue(LINK, { b: browserId, e: Math.floor(now / 1000) + LINK_SECONDS });

/** The sign-in `browserLink` named, or null for anything else and once it is old. */
export function browserOfLink(value: string | undefined, now = Date.now()): string | null {
  const { b, e } = openCookieValue(LINK, value) ?? {};
  return isId(b) && typeof e === 'number' && e * 1000 > now ? b : null;
}

/**
 * The sign-in the session of `token` belongs to, after it joined the newest one this browser names
 * that the same person still has a session of. When that fails, `drop` ends the new session, whose
 * cookie nobody gets.
 */
export async function joinBrowser(
  token: string,
  browserId: string | null | undefined,
  cookieHeader: string | null | undefined,
  drop: () => Promise<unknown>,
): Promise<string | null> {
  try {
    for (const named of browsersOf(cookieHeader)) {
      if (named === browserId) return named;
      if ((await platformApi().signin_browser_join(token, named)) === named) return named;
    }
  } catch (error) {
    await drop().catch(() => {});
    throw error;
  }
  return browserId ?? null;
}

/** What `browserAfter` reads of the library's endpoint context. */
interface BrowserHookContext {
  headers?: Headers | undefined;
  setCookie: CookieWriter['setCookie'];
  context: {
    internalAdapter: { deleteSession(token: string): Promise<unknown> };
    newSession?: {
      session: { token: string; browserId?: string | null; supportStaffId?: string | null };
    } | null;
  };
}

/** After each route of the library: a session it made joins this browser's sign-in, and names it. */
export async function browserAfter(rawCtx: unknown): Promise<void> {
  const ctx = rawCtx as BrowserHookContext;
  const made = ctx.context.newSession?.session;
  if (!made || made.supportStaffId) return;
  const cookies = ctx.headers?.get('cookie');
  const browserId = await joinBrowser(made.token, made.browserId, cookies, () =>
    ctx.context.internalAdapter.deleteSession(made.token),
  );
  if (!browserId) return;
  const attributes = { maxAge: MAX_AGE, path: path(), httpOnly: true, secure: secureCookies() };
  (ctx.setCookie as (name: string, value: string, options: object) => unknown)(
    browserCookieName(),
    naming(browserId, cookies),
    { ...attributes, sameSite: sameSite() },
  );
}
