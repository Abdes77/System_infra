// The return address of a sign-in (`?next=<path>`), and the way to the second-factor page. The page
// is named by its address, not by its typed route, so the callers do not depend on it.
import type { RouterHistory } from '@tanstack/react-router';
import { isAppHost } from './host';

/** The page that asks for the authenticator, or sets it up. */
export const SECOND_FACTOR_PATH = '/login/second-factor';

/** As the server's `LOCAL_PATH_MAX_LENGTH` (packages/server/src/auth/signin-hooks.ts). */
const NEXT_MAX_LENGTH = 512;

/**
 * What the sign-in page leaves in the history entry of the second-factor page: a challenge has no
 * session, so the server answers for it as for a stranger. No secret; it survives a reload.
 */
export interface SecondFactorMarker {
  secondFactor: 'challenge';
}
declare module '@tanstack/react-router' {
  interface HistoryState extends Partial<SecondFactorMarker> {}
}

/**
 * `value` when it is a path of this address a sign-in may return to, else undefined. The rule is
 * the server's `localPath`: one leading `/`, no `//`, no backslash, printable ASCII only, at most
 * 512 characters. The sign-in pages (a loop) and the API are refused too, however they are written.
 */
export function safeNext(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > NEXT_MAX_LENGTH) return undefined;
  if (!value.startsWith('/') || value.includes('//') || value.includes('\\')) return undefined;
  if (!/^[\x20-\x7e]*$/.test(value)) return undefined;
  try {
    const { origin } = window.location;
    const url = new URL(value, origin);
    if (url.origin !== origin) return undefined;
    // As the router matches it: decoded, whatever the case.
    if (/^\/(login|api)(\/|$)/i.test(decodeURIComponent(url.pathname))) return undefined;
  } catch {
    return undefined;
  }
  return value;
}

/** What the validated search of a sign-in page holds: its other keys stay as they are. */
export type NextSearch = Record<string, unknown> & { next?: string | undefined };

/**
 * `validateSearch` of the sign-in pages. `next` is always named, also when it was refused: the
 * router lays these keys over the raw ones, so a key left out would let the refused value through.
 */
export const nextSearch = (search: Record<string, unknown>): NextSearch => ({
  ...search,
  next: safeNext(search.next),
});

const withNext = (path: string, next: string | undefined): string => {
  const safe = safeNext(next);
  return safe ? `${path}?next=${encodeURIComponent(safe)}` : path;
};

/** The address of the second-factor page that leads on to `next`. */
export const secondFactorHref = (next?: string): string => withNext(SECOND_FACTOR_PATH, next);

/** The address of the sign-in page that leads on to `next`. */
export const loginHref = (next?: string): string => withNext('/login', next);

/**
 * `pathname` when it is the address of a shared screen (`/shared/<id>`, the id as the server writes
 * it, at most one slash behind it), else undefined: the one page that is asked for again after a
 * sign-in. Nothing on the app host, where no share opens. Give it to `loginHref`.
 */
export function sharedNext(pathname: string): string | undefined {
  const shared = /^\/shared\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/;
  return !isAppHost() && shared.test(pathname) ? pathname : undefined;
}

/** After a first factor the server answered with a challenge: on to the second-factor page. */
export function toChallenge(history: RouterHistory, next?: string): void {
  history.replace(secondFactorHref(next), {
    secondFactor: 'challenge',
  } satisfies SecondFactorMarker);
}
