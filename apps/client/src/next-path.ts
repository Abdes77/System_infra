// The search of the sign-in pages (`SigninSearch`: where the sign-in leads and how it begins), the
// return address in it, and the way to the second-factor page. The pages are named by their
// addresses, not by their typed routes, so the callers do not depend on them. Part of the first
// load: the links that only a sign-in page builds are in `after-sign-in.ts`.
import type { RouterHistory } from '@tanstack/react-router';
import { isAppHost } from './host';

/** The page that asks for the authenticator, or sets it up. */
export const SECOND_FACTOR_PATH = '/login/second-factor';

/** The page that sets a password with an emailed code. */
export const PASSWORD_PATH = '/login/password';

/** As the server's `LOCAL_PATH_MAX_LENGTH` (packages/server/src/auth/signin-hooks.ts). */
const NEXT_MAX_LENGTH = 512;

/**
 * What the sign-in page leaves in the history entry of the second-factor page: a challenge has no
 * session, so the server answers for it as for a stranger. No secret; it survives a reload.
 */
export interface SecondFactorMarker {
  secondFactor: 'challenge';
}

/** What the history entry of a sign-in page keeps of the page somebody wanted (`keepWanted`). */
export interface KeptPage {
  /** That page, which the address does not name. */
  signinNext?: string;
  /** The id of the one person who is led there; without it whoever signs in is. */
  signinFor?: string;
}
declare module '@tanstack/react-router' {
  interface HistoryState extends Partial<SecondFactorMarker>, KeptPage {}
}

/** The page `state` keeps, for the entry of the next sign-in page: never without its person. */
export const keptOf = ({ signinNext, signinFor }: KeptPage): KeptPage => ({
  ...(signinNext ? { signinNext } : {}),
  ...(signinFor ? { signinFor } : {}),
});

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

/** The methods that work on the platform address only: a workspace has a link to it for each. */
export const PLATFORM_METHODS = ['passkey', 'google', 'microsoft'] as const;
export type PlatformMethod = (typeof PLATFORM_METHODS)[number];

/** The search that `/login` and the pages behind it share and pass on to each other. */
export interface SigninSearch {
  /** Where to go on this address, or in `workspace` when that is given. */
  next?: string | undefined;
  /** Workspace only: leads to `/shared/<id>` and wins over `next`. */
  shared?: string | undefined;
  /** Platform only: the host name of the workspace to open after signing in. */
  workspace?: string | undefined;
  /** Platform only: the method to begin with. */
  method?: PlatformMethod | undefined;
  /** A fresh sign-in is wanted: the page is shown although a session exists. */
  again?: 1 | undefined;
  /** Platform only: "Stay signed in" was ticked on the workspace's page. */
  remember?: 1 | undefined;
  /** Second-factor page only: a full session sets an authenticator up of its own free will. */
  setup?: 1 | undefined;
  /** Why a Google or Microsoft sign-in was refused. */
  error?: string | undefined;
  /** Platform only: the number of the start a provider leads back from (`social-calls.ts`). */
  back?: string | undefined;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const HOST_NAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i;

/** `value` when it is a text of that form. */
const text = (value: unknown, form: RegExp) =>
  typeof value === 'string' && form.test(value) ? value : undefined;
/** The router reads `1` in an address as a number. */
const flag = (value: unknown) => (value === 1 || value === '1' ? 1 : undefined);

/**
 * `validateSearch` of the sign-in pages (`setUp`: of the one that knows `setup`). Every key is
 * always named, also when its value was refused: the router lays these keys over the raw ones, so a
 * key left out would let the refused value through. Keys of others stay as they are.
 */
export function signinSearch(
  search: Record<string, unknown>,
  setUp = false,
): Record<string, unknown> & SigninSearch {
  const platform = isAppHost();
  const { error } = search;
  return {
    ...search,
    next: safeNext(search.next),
    shared: text(!platform && search.shared, UUID),
    workspace: text(platform && search.workspace, HOST_NAME),
    method: PLATFORM_METHODS.find((method) => platform && method === search.method),
    again: flag(search.again),
    remember: flag(platform && search.remember),
    setup: flag(setUp && search.setup),
    // A code of digits alone is a number to the router.
    error: text(typeof error === 'number' ? `${error}` : error, /^\w{1,64}$/),
    back: text(platform && search.back, UUID),
  };
}

/**
 * `validateSearch` of `/account`: `workspace` and `next` as `/login` takes them, for the way on into
 * a workspace after a passkey was added.
 */
export function accountSearch(
  search: Record<string, unknown>,
): Record<string, unknown> & Pick<SigninSearch, 'workspace' | 'next'> {
  const { workspace, next } = signinSearch(search);
  return { ...search, workspace, next };
}

/** Where a sign-in with this search leads on its address (or in `workspace`), if it says so. */
export const wantedPath = ({ shared, next }: SigninSearch): string | undefined =>
  shared ? `/shared/${shared}` : next;

/** The payment page of a workspace: the mails about its payment lead there. */
export const BILLING_PATH = '/billing';

/**
 * `pathname` when it is the address of a shared screen (`/shared/<id>`, the id as the server writes
 * it, at most one slash behind it) or exactly the payment page, else undefined: the pages that are
 * kept for their person when the session ends. Nothing on the app host, where neither opens.
 */
export function sharedNext(pathname: string): string | undefined {
  // The constant itself, and no form of it: nothing of what was asked for goes on.
  if (pathname === BILLING_PATH) return isAppHost() ? undefined : BILLING_PATH;
  const shared = /^\/shared\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/;
  return !isAppHost() && shared.test(pathname) ? pathname : undefined;
}

/**
 * `search` with the page the history entry keeps, when it keeps one. A page kept for one person is
 * left out unless `person` is the id of that one, who is signed in now.
 */
export const withKept = <S extends SigninSearch>(
  search: S,
  { signinNext, signinFor }: { signinNext?: unknown; signinFor?: unknown },
  person?: string,
): S => ({
  ...search,
  next: ((signinFor === undefined || signinFor === person) && safeNext(signinNext)) || search.next,
});

/** The address of the second-factor page that leads on to `next`. */
export const secondFactorTo = (next: string): string =>
  safeNext(next) ? `${SECOND_FACTOR_PATH}?next=${encodeURIComponent(next)}` : SECOND_FACTOR_PATH;

/** After a first factor the server answered with a challenge: on to `href` of that page. */
export function toChallenge(history: RouterHistory, href: string): void {
  history.replace(href, {
    ...keptOf(history.location.state),
    secondFactor: 'challenge',
  } satisfies SecondFactorMarker & KeptPage);
}

/** What a person who left this page for Google or Microsoft comes back to (`social-calls.ts`). */
export const LEFT_KEY = 'erp.signin.left';

/** Forgets that somebody left: whoever is at a sign-in page of this tab now has arrived. */
export function forgetLeft(): void {
  try {
    sessionStorage.removeItem(LEFT_KEY);
  } catch {
    // A refused storage holds nothing.
  }
}

/**
 * A wanted path the link to the platform does not name (`platformLink`), for this tab: too long, or
 * kept for one person, whose id then stands before its first slash.
 */
export const LONG_NEXT_KEY = 'erp.signin.next';

/** That path, once: it is gone afterwards, also when it is not for `person`, who is signed in. */
export function takeLongNext(person?: string): string | undefined {
  try {
    const [, signinFor, next] =
      /^([^/]*)(.*)$/s.exec(sessionStorage.getItem(LONG_NEXT_KEY) ?? '') ?? [];
    sessionStorage.removeItem(LONG_NEXT_KEY);
    return !signinFor || signinFor === person ? safeNext(next) : undefined;
  } catch {
    return undefined;
  }
}
