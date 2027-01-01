// The way on after a finished sign-in (`goOnAfterSignIn`), into a workspace from the platform
// address (`openWorkspace`, also the picker's), and from a workspace to the methods that work on
// the platform only (`platformLink`). Part of the sign-in pages' chunks, never of the first load.
//
// A session on the platform address may be somebody else's: whoever calls `goOnAfterSignIn` with a
// workspace knows that the person signed in just now, or has asked them.
import { ownCache } from '@erp/runtime';
import type { RegisteredRouter } from '@tanstack/react-router';
import {
  api,
  errorCode,
  forgetFetched,
  forgetSession,
  meQuery,
  needsSecondFactor,
  queryClient,
  signsInThere,
} from './api';
import { redeemUrl } from './host';
import {
  type KeptPage,
  keptOf,
  LONG_NEXT_KEY,
  PASSWORD_PATH,
  PLATFORM_METHODS,
  type PlatformMethod,
  SECOND_FACTOR_PATH,
  type SigninSearch,
  signinSearch,
  wantedPath,
  withKept,
} from './next-path';
import { goTo } from './outgoing';
import { announceSession, ownerQuery } from './session-signal';
import { readOptions } from './signin-options';

/** Why a workspace did not open, as the picker says it. */
export interface WorkspaceRefusal {
  /**
   * `unknown`: no workspace has this address. `noAccess`: this person has none to it. `old`: the
   * sign-in is too old for its rules. `methods`: it accepts other ways of signing in. `failed`:
   * anything else, also no answer.
   */
  is: 'unknown' | 'noAccess' | 'old' | 'methods' | 'failed';
  host: string;
  /** The workspace's name; absent when it is not known. */
  name?: string;
  /** Where the person wanted to go in it. */
  next?: string;
  /** `methods`: those the workspace accepts; `old`: the one to sign in with again. */
  methods?: string[];
  /**
   * The sign-in of the platform address, signed and for two minutes only (`workspaceLogin`): for
   * the way on at once, never kept (`openSsoLogin` asks for a new one).
   */
  from?: string;
}

/** What came of opening a workspace; `dropped`: the session ended, or is another person's now. */
export type Opened = 'leaving' | 'dropped' | WorkspaceRefusal;

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The address to fill in on `/login` or `/login/password`; never in the address bar. */
    signinEmail?: string;
    /** On `/login`: a password was set just now. */
    signinPasswordSet?: boolean;
    /** On the picker: the workspace that did not open after a sign-in, and for whom (their id). */
    signinRefused?: Omit<WorkspaceRefusal, 'from'> & { user: string };
  }
}

/** `path` with the keys of `search` that a next page is told; `error` has been read by then. */
function signinHref(path: string, search: SigninSearch): string {
  const { next, shared, workspace, method, remember, again, setup, back } = search;
  const query = Object.entries({ next, shared, workspace, method, remember, again, setup, back })
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(value as string)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}

/** The address of the second-factor page that leads on as `search` says. */
export const secondFactorHref = (search: SigninSearch): string =>
  signinHref(
    SECOND_FACTOR_PATH,
    signinSearch({ ...search, again: undefined, back: undefined }, true),
  );

/** The address of the sign-in page that leads on as `search` says. */
export const loginHref = (search: SigninSearch): string =>
  signinHref('/login', signinSearch({ ...search, back: undefined }));

/** The address of the page that sets a password, with the same way on. */
export const passwordHref = (search: SigninSearch): string =>
  signinHref(PASSWORD_PATH, signinSearch({ ...search, back: undefined }));

/**
 * The link from a workspace that takes no passwords to the platform's page that sets one. It names
 * the workspace, without which `next` would mean a page of the platform.
 */
export const platformPasswordLink = (platformUrl: string, next: string | undefined): string =>
  `${platformUrl}${signinHref(PASSWORD_PATH, { workspace: window.location.hostname, next })}`;

/** The methods typed on the workspace's own page. */
const TYPED: readonly string[] = ['email-code', 'password'];

export const isPlatformMethod = (method: string | undefined): method is PlatformMethod =>
  PLATFORM_METHODS.some((known) => known === method);

/**
 * The address of a sign-in page of the workspace itself; null for one the browser is not sent to.
 * With `from` (the refusal of a hand-off brings it) the way leads through the route that takes the
 * caller's sign-in along, so that a sign-out there ends the session of the platform address too.
 */
export const workspaceLogin = (host: string, next?: string, from?: string): string | null =>
  redeemUrl(
    from === undefined
      ? `https://${host}${loginHref({ next })}`
      : `https://${host}${handoffSignin(from, signinSearch({ next }).next)}`,
  );

/** The route of a workspace that leads on to its sign-in page (`routes/handoff.ts`). */
const handoffSignin = (from: string, next: string | undefined): string =>
  `/api/handoff/signin?from=${encodeURIComponent(from)}${next ? `&next=${encodeURIComponent(next)}` : ''}`;

/** The account page that leads on into the workspace once a passkey was added there. */
export const accountHref = (workspace: string, next?: string): string =>
  signinHref('/account', signinSearch({ workspace, next }));

/** Follows or explains the refusal of a hand-off (TUI01B-DESIGN.md, section 2). */
async function refusedHandoff(
  error: unknown,
  router: RegisteredRouter,
  workspace: { host: string; name: string },
  next: string | undefined,
  mine: () => boolean,
): Promise<Opened> {
  const { host, name } = workspace;
  const why = { host, name, ...(next ? { next } : {}) };
  const code = errorCode(error);
  if (code === 'NOT_FOUND') return { is: 'noAccess', ...why };
  if (code !== 'SIGNIN_REQUIRED') return { is: 'failed', ...why };
  const { reason, methods, from } =
    (error as { data?: { reason?: string; methods?: string[]; from?: string } }).data ?? {};

  if (reason === 'second-factor') {
    const accepted = methods ?? (await readOptions(host))?.workspaceMethods;
    if (!mine()) return 'dropped';
    // Its own page asks for the authenticator, or sets one up.
    if (!accepted || accepted.some((method) => TYPED.includes(method))) {
      return goTo(workspaceLogin(host, next, from)) ? 'leaving' : { is: 'failed', ...why };
    }
    // Set up already, and still refused: this sign-in was made without it.
    if (router.state.location.pathname === SECOND_FACTOR_PATH) return { is: 'old', ...why };
    router.history.push(secondFactorHref({ workspace: host, next, setup: 1 }));
    return 'leaving';
  }

  if (!methods) return { is: 'failed', ...why };
  // Refused although one of its ways is accepted: the sign-in is too old, whatever way it was.
  const devices = await api.signin.devices().catch(() => null);
  const here = devices?.devices.find((device) => device.current);
  if (!here) return { is: 'failed', ...why };
  const used = here.methods.find((method) => methods.includes(method));
  const along = from === undefined ? why : { ...why, from };
  return used ? { is: 'old', methods: [used], ...along } : { is: 'methods', methods, ...along };
}

/**
 * Opens a workspace with the session of the platform address. The way in is for the person who
 * asked, never for the next one in this tab.
 */
export async function openWorkspace(
  router: RegisteredRouter,
  workspace: { tenantId: string; host: string; name: string },
  next?: string,
): Promise<Opened> {
  const { tenantId, host, name } = workspace;
  const { mine } = ownCache(queryClient);
  let opened: Opened;
  try {
    const { url } = await api.tenants.handoff({ tenantId, host, ...(next ? { next } : {}) });
    if (!mine()) return 'dropped';
    if (goTo(redeemUrl(url))) return 'leaving';
    opened = { is: 'failed', host, name, ...(next ? { next } : {}) };
  } catch (error) {
    if (!mine()) return 'dropped';
    opened = await refusedHandoff(error, router, workspace, next, mine);
  }
  return mine() ? opened : 'dropped';
}

/** The workspace a sign-in page names by its host, asked of the server. */
async function openNamed(
  router: RegisteredRouter,
  host: string,
  next: string | undefined,
): Promise<Opened> {
  const { mine } = ownCache(queryClient);
  const options = await readOptions(host);
  if (!mine()) return 'dropped';
  const why = { host, ...(next ? { next } : {}) };
  if (!options) return { is: 'failed', ...why };
  if (!options.workspace) return { is: 'unknown', ...why };
  return openWorkspace(router, options.workspace, next);
}

/**
 * A sign-in that leads on as `search` says, or a new password before it: everything of the person
 * before is dropped. On the way back to a page of the signup the entries its form kept stay, as they
 * do for who signs in there in one step: they are given to nobody but the user they name.
 */
export function forgetBefore({ workspace, next = '/' }: SigninSearch): void {
  const { pathname } = new URL(next, window.location.origin);
  if (!workspace && signsInThere(pathname)) forgetFetched();
  else forgetSession();
}

/**
 * The one way on after a finished sign-in: into the workspace, or to the wanted path, or to `/`.
 * A page this history entry keeps for one person opens when it is they who signed in.
 * What was read for the person before is forgotten and the other tabs are told. A workspace that
 * does not open leads to the picker, which says why. The route guard sends a session that still
 * needs its second factor on to that page. False when the session was gone, or somebody else's, by
 * the time the workspace was to open: the sign-in page starts anew.
 */
export async function goOnAfterSignIn(
  router: RegisteredRouter,
  search: SigninSearch,
): Promise<boolean> {
  forgetBefore(search);
  announceSession();
  let path = wantedPath(search);
  if (!search.workspace) {
    const { state } = router.state.location;
    if (state.signinFor) {
      try {
        // The guard of the page reads the same, so it is asked once.
        const me = await queryClient.fetchQuery({ ...meQuery(), networkMode: 'always' });
        path = wantedPath(withKept(search, state, me.user.id));
      } catch (error) {
        // Who it is will be known after the second factor.
        if (needsSecondFactor(error)) {
          router.history.replace(secondFactorHref(search), keptOf(state));
          return true;
        }
      }
    }
    if (path) router.history.replace(path);
    else await router.navigate({ to: '/' });
    return true;
  }
  const opened = await openNamed(router, search.workspace, path);
  if (opened === 'leaving') return true;
  if (opened === 'dropped') {
    router.history.replace(loginHref({ ...search, again: undefined }));
    return false;
  }
  await showRefused(router, opened);
  return true;
}

/** The picker says why the workspace did not open, to the person it was asked for. */
async function showRefused(
  router: RegisteredRouter,
  { from: _, ...opened }: WorkspaceRefusal,
): Promise<void> {
  // The guard of the picker reads the same, so it is asked once.
  const owner = await queryClient.fetchQuery(ownerQuery()).catch(() => null);
  // Without a name (an empty id) the reason is kept for nobody: the next one may be unnamed too.
  router.history.replace('/', owner?.id ? { signinRefused: { ...opened, user: owner.id } } : {});
}

/**
 * Into the workspace with the session that is there, for a person who was asked and pressed. A
 * workspace that does not open leads to the picker, as after a sign-in.
 */
export async function continueToWorkspace(
  router: RegisteredRouter,
  host: string,
  next: string | undefined,
): Promise<void> {
  const opened = await openNamed(router, host, next);
  if (opened !== 'leaving' && opened !== 'dropped') await showRefused(router, opened);
}

/**
 * To the company's own sign-in on the workspace's page, for a person who pressed it. The server is
 * asked anew: what it said before may be minutes or a reload old, and only its answer of now names
 * this sign-in so that it ends with the one made there. The answer may be another one by then: the
 * workspace opens, or refuses for another reason. Without an answer the way is open all the same: the
 * page there needs nothing of this sign-in, which then does not end with the one made there.
 */
export async function openSsoLogin(
  router: RegisteredRouter,
  host: string,
  next: string | undefined,
): Promise<Opened> {
  const opened = await openNamed(router, host, next);
  if (typeof opened === 'string') return opened;
  if (opened.is !== 'failed' && !opened.methods?.includes('sso')) return opened;
  if (!goTo(workspaceLogin(host, next, opened.from))) {
    router.history.push(loginHref({ workspace: host, next, again: 1 }));
  }
  return 'leaving';
}

/**
 * Where a sign-in on the platform address ends in a workspace whose page opened a tab for it: that
 * page waits, and this one only says so (login.tsx).
 */
export const SIGNED_IN_PATH = '/signed-in';

/** The longest path a provider or the platform page is given to come back with, once encoded. */
const CALLBACK_MAX_LENGTH = 512;

/**
 * The page a provider leads back to: `/login` with the workspace, the number of this start and the
 * wanted path, if it fits. Nobody but the provider's way back brings the number: a person who gave
 * up and came back another way has none in the address.
 */
export function callbackPath({ workspace, next, back }: SigninSearch): string {
  const to = (path?: string) => signinHref('/login', signinSearch({ next: path, workspace, back }));
  return to(next).length <= CALLBACK_MAX_LENGTH ? to(next) : to();
}

/**
 * The link from a workspace's page to a method that works on the platform address: the person signs
 * in there, whatever session that address holds (`again`), and comes back into the workspace.
 * `search` holds the kept path already (`withKept`). A wanted path that makes the link too long,
 * or that is kept for one person, stays in this tab's storage; the workspace's `/` leads on to it
 * (`takeLongNext`).
 */
export function platformLink(method: PlatformMethod, options: PlatformLinkOptions): string {
  const { href, long: tooLong } = platformHref(method, options);
  const { signinFor, signinNext } = options.kept ?? {};
  const long = signinFor ? `${signinFor}${signinNext}` : tooLong;
  if (long === undefined) return href;
  try {
    sessionStorage.setItem(LONG_NEXT_KEY, long);
  } catch {
    // A full or refused storage: the person arrives on the workspace's first page.
  }
  return href;
}

/** The address of `platformLink`, and the wanted path it has no room for; keeps nothing. */
export function platformHref(
  method: PlatformMethod,
  { platformUrl, search, remember }: PlatformLinkOptions,
): { href: string; long?: string } {
  const to = (next?: string) =>
    signinHref('/login', {
      next,
      workspace: window.location.hostname,
      method,
      remember: remember ? 1 : undefined,
      again: 1,
    });
  const next = wantedPath(search);
  const path = to(next);
  if (next === undefined || path.length <= CALLBACK_MAX_LENGTH) {
    return { href: `${platformUrl}${path}` };
  }
  return { href: `${platformUrl}${to()}`, long: next };
}

export interface PlatformLinkOptions {
  /** The platform address, as the options of the page name it. */
  platformUrl: string;
  search: SigninSearch;
  /** "Stay signed in" is ticked. */
  remember: boolean;
  /** What the history entry keeps: a page kept for one person is not in `search`. */
  kept?: KeptPage | undefined;
}
