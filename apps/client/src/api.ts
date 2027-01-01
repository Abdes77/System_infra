// The client of the tenant API (`/api/rpc`) with TanStack Query. Every request carries the build
// id; an answer of `REFRESH_REQUIRED` or `UNAUTHENTICATED` becomes an app event that the shell
// listens to (the refresh prompt, the way back to the sign-in page). Signing out and any
// `UNAUTHENTICATED` answer wipe what this address keeps on the device (docs/design/part-13.md 2.9,
// part-21.md 2.16).
import type { TenantContract } from '@erp/api-contract';
import { DEFAULT_DESIGN_PACK_KEY, isDesignPackKey } from '@erp/config/design';
import {
  endOwnWork,
  followOwner,
  leaveTo,
  onOtherUser,
  ownCache,
  ownerOf,
  readsByItself,
  restedSince,
  restMark,
  restReads,
  wipeOnSignOut,
  wipeOnUnauthenticated,
} from '@erp/runtime';
import { errorCode } from '@erp/ui/problem';
import { askSignOut, loadAnew, signOutOf, stillSignedIn, untilSignedOut } from '@erp/ui/sign-out';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { MutationCache, QueryClient, type QueryKey, queryOptions } from '@tanstack/react-query';
import { isAppHost } from './host';
import { type ModuleCall, withCall } from './module-call';
import { type KeptPage, sharedNext } from './next-path';
import { offlineView, profileOf } from './offline-view';

export type AppEventName =
  | 'refresh-required'
  | 'unauthenticated'
  /** `device.open` refused the user while the app is open (device.ts). */
  | 'user-refused'
  /** A request was answered while the person is between the two factors of a sign-in. */
  | 'between-factors'
  /** The server wants another sign-in for what was asked; the detail is the refusal's data. */
  | 'signin-again'
  | 'signed-out'
  /** The platform address learned that somebody else is signed in; the client is emptied. */
  | 'other-person'
  | 'read-only-refused'
  | 'service-unavailable'
  | 'limits-refused'
  /** A call of the personal layer (`personal.*`) was refused: a part of it may be off by now. */
  | 'personal-refused'
  /** A setting of a module was saved or taken back (`settings.module.set`, `.reset`). */
  | 'settings-saved'
  /** A call of a module's settings was refused: `me` or the list of modules may be out of date. */
  | 'settings-refused'
  /** The workspace's choice about copies on devices was saved (`device.settingsSet`). */
  | 'device-mode';

/** What a `settings-refused` event carries; `module` as the call named it (the list names none). */
export interface SettingsRefusal {
  code: 'NOT_FOUND' | 'FORBIDDEN' | 'TENANT_READ_ONLY';
  module: string | undefined;
}

/** What a `device-mode` event carries: the mode the server answered. */
export interface DeviceMode {
  mode: 'device' | 'memory';
}

/** What a `limits-refused` event carries: the refusal's code and, for a quota, its key. */
export interface LimitsRefusal {
  code: 'RATE_LIMITED' | 'TENANT_BUSY' | 'QUOTA_EXCEEDED';
  /** The quota key (`records.count`) of `QUOTA_EXCEEDED`; absent for the two rate codes. */
  key?: string;
}

const events = new EventTarget();

/** Tells every listener that `name` happened; with `detail` the event is a `CustomEvent`. */
export function emitAppEvent(name: AppEventName, detail?: unknown): void {
  events.dispatchEvent(detail === undefined ? new Event(name) : new CustomEvent(name, { detail }));
}

/** Listens to an app event; returns the function that stops listening. */
export function onAppEvent<T = undefined>(
  name: AppEventName,
  listener: (detail: T) => void,
): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<T>).detail);
  events.addEventListener(name, handler);
  return () => events.removeEventListener(name, handler);
}

/** The error code of an API answer; its importers find it here, beside the client. */
export { errorCode };

/** Hears how the requests of the API client end: what the page's connection is told (offline.ts). */
export interface RequestWatcher {
  /** The server answered after `ms` milliseconds. */
  answered(ms: number): void;
  failed(error: unknown): void;
}
let watcher: RequestWatcher | null = null;

export function watchRequests(next: RequestWatcher): void {
  watcher = next;
}

/** True when the app itself gave the request up; one past its time limit is a failure. */
const givenUp = (signal: AbortSignal | undefined): boolean =>
  signal?.aborted === true && (signal.reason as { name?: unknown } | null)?.name !== 'TimeoutError';

/** The data of an API error, when it has some. */
function errorData(error: unknown): Record<string, unknown> {
  const data = (error as { data?: unknown } | null)?.data;
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
}

/**
 * True for the refusal of a session without the second factor it needs (`SIGNIN_REQUIRED`): the
 * second-factor page, or a new sign-in, is the way on.
 */
export const needsSecondFactor = (error: unknown): boolean =>
  errorCode(error) === 'SIGNIN_REQUIRED' && errorData(error).reason === 'second-factor';

/** The refusal of a limit (rate, busy, quota) an API error stands for; `undefined` for any other. */
export function limitsRefusalOf(error: unknown): LimitsRefusal | undefined {
  const code = errorCode(error);
  if (code === 'RATE_LIMITED' || code === 'TENANT_BUSY') return { code };
  if (code === 'QUOTA_EXCEEDED') {
    const { key } = errorData(error);
    return typeof key === 'string' ? { code, key } : { code };
  }
  return undefined;
}

/**
 * The catalog key of the text a refused write shows: `limits:rate.write` for the two rate codes,
 * `limits:quota.<key>` for a quota.
 */
export function limitsTextKey(refusal: LimitsRefusal): string {
  return refusal.code === 'QUOTA_EXCEEDED'
    ? `limits:quota.${refusal.key ?? 'other'}`
    : 'limits:rate.write';
}

/** How many times a read refused by a rate limit is tried again. */
const RATE_RETRIES = 2;

/** A read refused with RATE_LIMITED or TENANT_BUSY is tried again, twice at most; no other error is. */
function retryRead(failureCount: number, error: unknown): boolean {
  const code = errorCode(error);
  return (code === 'RATE_LIMITED' || code === 'TENANT_BUSY') && failureCount < RATE_RETRIES;
}

/** The wait before the next try: the `retryAfterSeconds` the refusal named (one second without). */
function retryAfter(_failureCount: number, error: unknown): number {
  const seconds = errorData(error).retryAfterSeconds;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? seconds * 1000
    : 1000;
}

/**
 * The calls whose QUOTA_EXCEEDED raises no event: they change nothing (they count a call to an
 * outside system), and the block or the editor that asked shows the refusal itself.
 */
const QUOTA_SHOWN_BY_CALLER: readonly string[] = ['dataSources.rows', 'importSchedules.preview'];

/** Whether the server knew this document's session once, or the person signed out here. */
let hadSession = false;
/** The id of the last person `me` named here; undefined once they signed out. */
let lastPerson: string | undefined;
/** Grows with each sign-out of this address: an answer of `me` asked for before it names nobody. */
let signOuts = 0;

/**
 * Somebody signed out of this address, here or in another tab that said so: no page is kept for
 * them (`keepWanted`), also when an answer of `me` from before the sign-out arrives after it. It
 * only ever takes a kept page away: who is signed in is what the server says next.
 */
export function personLeft(): void {
  lastPerson = undefined;
  signOuts += 1;
}

/**
 * The state of the `/login` entry that a page asked for without a session leads to: it keeps that
 * page. Once this document has had a session the next person need not be the same: then only a
 * shared screen is kept, and for the person of that session alone. A shared screen is kept by its
 * path, without what stands behind it. The platform address has no page to keep here.
 */
export function keepWanted(to: { pathname: string; publicHref: string }): KeptPage {
  const shared = sharedNext(to.pathname);
  if (hadSession) {
    return shared && lastPerson ? { signinNext: shared, signinFor: lastPerson } : {};
  }
  return isAppHost() || to.publicHref === '/' ? {} : { signinNext: shared ?? to.publicHref };
}

/** One call as the link hands it to an interceptor; `path` is the procedure's (`me.get`: two). */
interface InterceptedCall {
  next: () => Promise<unknown>;
  signal?: AbortSignal | undefined;
  path?: readonly string[];
  input?: unknown;
}

/** What the app is told of a call that succeeded, whichever query client sent it. */
function tellSaved(procedure: string, answer: unknown): void {
  if (procedure === 'settings.module.set' || procedure === 'settings.module.reset') {
    emitAppEvent('settings-saved');
  }
  if (procedure === 'device.settingsSet') {
    const mode = (answer as { mode?: unknown } | null)?.mode;
    if (mode === 'device' || mode === 'memory') {
      emitAppEvent('device-mode', { mode } satisfies DeviceMode);
    }
  }
}

/** What the app is told of a refused call of a module's settings. */
function tellRefused(procedure: string, code: unknown, input: unknown): void {
  if (!procedure.startsWith('settings.module.')) return;
  if (code !== 'NOT_FOUND' && code !== 'FORBIDDEN' && code !== 'TENANT_READ_ONLY') return;
  const named = (input as { module?: unknown } | null | undefined)?.module;
  const module = typeof named === 'string' ? named : undefined;
  emitAppEvent('settings-refused', { code, module } satisfies SettingsRefusal);
}

/** `window`: a refusal for the sign-in raises `signin-again`; the offline queue asks by itself. */
const interceptorsFor = (window: boolean) => [
  async ({ next, signal, path, input }: InterceptedCall) => {
    // The person wanted to go: nothing is read for them under the cover.
    if (stillSignedIn() && path?.[0] !== 'branding') throw new Error('signing out');
    const began = Date.now();
    const mark = restMark();
    const pressed = !readsByItself();
    const round = signOuts;
    const procedure = path?.join('.') ?? '';
    // A setting's call that ends after somebody else signed in tells the app nothing: what it says
    // is about the session of the user before.
    const own = procedure.startsWith('settings.module.') ? ownCache(queryClient) : undefined;
    try {
      const answer = await next();
      watcher?.answered(Date.now() - began);
      // Every procedure but this one asks for a session. (A start from the device copy asks none.)
      if (path?.[0] !== 'branding') hadSession = true;
      if (procedure === 'me.get' && round === signOuts) {
        lastPerson = (answer as { user?: { id?: string } }).user?.id;
      }
      if (own?.mine() !== false) tellSaved(procedure, answer);
      return answer;
    } catch (error) {
      if (!givenUp(signal)) watcher?.failed(error);
      const code = errorCode(error);
      if (code === 'REFRESH_REQUIRED') emitAppEvent('refresh-required');
      if (code === 'UNAUTHENTICATED') {
        if (!restedSince(mark)) emitAppEvent('unauthenticated');
        else if (pressed) emitAppEvent('between-factors');
      }
      // Whoever opens a workspace explains its refusal in the same place (after-sign-in.ts), and so
      // do the pages of the signup, which have their own sign-in.
      const explained = path?.[1] === 'handoff' || path?.[0] === 'signup';
      if (window && code === 'SIGNIN_REQUIRED' && !explained) {
        emitAppEvent('signin-again', errorData(error));
      }
      // A change refused because the workspace is read-only (non-payment): one toast, see Root.
      if (code === 'TENANT_READ_ONLY') emitAppEvent('read-only-refused');
      // The database refused the connection for a moment (design part 31, 2.10): one toast.
      if (code === 'SERVICE_UNAVAILABLE') emitAppEvent('service-unavailable');
      // A QUOTA_EXCEEDED is a refused write, but for the calls named above: raised here, where
      // every write passes, also those of the page runtime (its own QueryClient). A call without
      // a path is unknown and raises it.
      if (code === 'QUOTA_EXCEEDED' && !QUOTA_SHOWN_BY_CALLER.includes(procedure)) {
        emitAppEvent('limits-refused', limitsRefusalOf(error));
      }
      // Switched off, or the thing is gone: the shell reads the configuration again either way.
      // That reading (`config.resolved`) is no such call, so it can never ask for another.
      if (path?.[0] === 'personal' && (code === 'NOT_FOUND' || code === 'FORBIDDEN')) {
        emitAppEvent('personal-refused');
      }
      if (own?.mine()) tellRefused(procedure, code, input);
      throw error;
    }
  },
];

const linkFor = (interceptors: ReturnType<typeof interceptorsFor>) =>
  new RPCLink({
    url: () => `${window.location.origin}/api/rpc`,
    headers: () => ({ 'x-build-id': __BUILD_ID__ }),
    interceptors,
  });
const interceptors = interceptorsFor(true);
const link = linkFor(interceptors);

/** The client of the tenant API, with the `call` that takes a name of the module catalogue. */
export type AppApi = ContractRouterClient<TenantContract> & { call: ModuleCall };

export const api: AppApi = withCall(
  createORPCClient<ContractRouterClient<TenantContract>>(link),
  link,
);

/**
 * The same API for the offline queue: its refusal for the sign-in opens nothing here. The queue
 * asks once for all the changes that wait (`onSignin` in offline.ts).
 */
export const queueApi = (): ContractRouterClient<TenantContract> =>
  createORPCClient(linkFor(interceptorsFor(false)));

/**
 * `schedule.settings.bind` and `inbox.settings.bind`, each a client of its own, called by its path:
 * the oRPC client gives the names `bind`, `valueOf`, `toString` and `toJSON` to JavaScript's own
 * functions, so `api.schedule.settings.bind()` sends no request and hands back a function.
 */
export const bindSchedule: typeof api.schedule.settings.bind = createORPCClient(link, {
  path: ['schedule', 'settings', 'bind'],
});
export const bindInbox: typeof api.inbox.settings.bind = createORPCClient(link, {
  path: ['inbox', 'settings', 'bind'],
});

/** What a preview client asks for (configuration.md §8.3). */
export interface PreviewRequest {
  /** Live actions: `x-config-preview: live`; the server honours it only for `config.publish`. */
  live?: boolean;
  /**
   * Preview as these roles: `x-config-preview-roles`, the ids separated by commas. The server
   * honours it only with the feature `builder.role_preview`; such a preview is always read-only.
   */
  roles?: readonly string[];
}

const previewClients = new Map<string, AppApi>();

/**
 * The same API with `x-config-preview: 1` (read-only) or `live`, and with `roles` the header
 * `x-config-preview-roles`: the server draws the app from the draft and answers records from the
 * published version (§8.3). One client per kind
 * and set of roles, so a component that depends on it draws once.
 */
export function previewApiFor({ live, roles = [] }: PreviewRequest): AppApi {
  const value = live === true ? 'live' : '1';
  const asRoles = [...new Set(roles)].sort().join(',');
  const cacheKey = `${value}|${asRoles}`;
  let client = previewClients.get(cacheKey);
  if (!client) {
    const previewLink = new RPCLink({
      url: () => `${window.location.origin}/api/rpc`,
      headers: (): Record<string, string> => ({
        'x-build-id': __BUILD_ID__,
        'x-config-preview': value,
        ...(asRoles ? { 'x-config-preview-roles': asRoles } : {}),
      }),
      interceptors,
    });
    client = withCall(
      createORPCClient<ContractRouterClient<TenantContract>>(previewLink),
      previewLink,
    );
    previewClients.set(cacheKey, client);
  }
  return client;
}

/** The read-only preview client: `previewApiFor({})`. */
export const previewApi: AppApi = previewApiFor({});

export const queryClient = new QueryClient({
  // A write refused by a rate limit shows one toast (see Root); a write is never tried again by
  // itself. QUOTA_EXCEEDED belongs to the interceptor above, for every client.
  mutationCache: new MutationCache({
    onError: (error) => {
      const refusal = limitsRefusalOf(error);
      if (refusal && refusal.code !== 'QUOTA_EXCEEDED') emitAppEvent('limits-refused', refusal);
    },
  }),
  defaultOptions: {
    queries: {
      retry: retryRead,
      retryDelay: retryAfter,
      refetchOnWindowFocus: false,
    },
    // A save without a connection fails at once and the page says so. Held back, it would be sent
    // when the connection returns, by then perhaps under the session of somebody else. (Saves kept
    // on the device on purpose are in the offline queue, which is bound to its user.)
    mutations: { retry: false, networkMode: 'always' },
  },
});

// Between the two factors of a sign-in nothing is read (session-signal.ts).
restReads(queryClient);

/** Keeps `me`, and the branding, which is the workspace's. */
const isUsers = ({ queryKey: [key] }: { queryKey: QueryKey }) => key !== 'me' && key !== 'branding';

// A saved setting can change the menu, the rights or the stage: `me` is read again. A module's page
// that is not open reads anew when it is next shown; an open one reads for itself (form.tsx).
onAppEvent('settings-saved', () => {
  void queryClient.invalidateQueries({ queryKey: ['me'], exact: true });
  void queryClient.invalidateQueries({ queryKey: ['settings-module'], refetchType: 'none' });
});

// A refused setting: `me` says why. One reading for the refusals that arrive while it is under way;
// it drops a reading asked before them, which may not know yet. The list is only marked old: read
// here, a refused list would ask for itself for ever.
let readingAfterRefusal = false;
onAppEvent('settings-refused', () => {
  void queryClient.invalidateQueries({ queryKey: ['settings-modules'], refetchType: 'none' });
  if (readingAfterRefusal) return;
  readingAfterRefusal = true;
  void queryClient.invalidateQueries({ queryKey: ['me'], exact: true }).finally(() => {
    readingAfterRefusal = false;
  });
});

// Somebody else signed in in another tab: what was read for the user before goes in the tick in
// which `me` names the new one, before the shell draws them. What is on screen is read again.
followOwner(queryClient, {
  forget: (client) => {
    client.removeQueries({ type: 'inactive', predicate: isUsers });
    void client.resetQueries({ type: 'active', predicate: isUsers });
  },
});

// The page's runtime may learn it first, by its own reading of `me.get` (the window's focus): this
// client goes with it in the same tick and reads `me` itself, so no name, menu or list of the user
// before stands beside the records of the next.
onOtherUser((now) => leaveTo(queryClient, now));

/** Everything fetched for a user is dropped; the tenant's branding is not the user's. */
export function forgetFetched(): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'branding' });
}

/** Everything fetched or kept for a user is dropped. */
export function forgetSession(): void {
  forgetSignup();
  forgetFetched();
}

/**
 * Whether the visitor signs in on this page itself and goes on there. `/login` leads to the picker,
 * which knows nothing of a signup until its workspace is made, also when it is paid. What the form
 * kept stays for the user it names.
 */
export const signsInThere = (pathname: string): boolean =>
  isAppHost() && ['/signup', '/signup/done'].includes(pathname);

/** What tells the tabs of a sign-in and a sign-out, and who is signed in on the platform (K6). */
export const sessionSignal = () => import('./session-signal');

/** Tells the other tabs of a sign-in (nothing) or a sign-out (`null`). */
const announce = (user?: null) =>
  void sessionSignal()
    .then((m) => m.announceSession(user))
    .catch(() => {});

// A chunk that fails to load means the build changed under the open page.
window.addEventListener('vite:preloadError', () => emitAppEvent('refresh-required'));

/** The longest a sign-out waits for one of its parts: the network or IndexedDB may hang. */
const WIPE_LIMIT_MS = 2000;

/** `work`, never rejecting and never waited for longer than `WIPE_LIMIT_MS` (then undefined). */
async function bounded<T>(work: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), WIPE_LIMIT_MS);
  });
  return Promise.race([work.catch(() => undefined), limit]).finally(() => clearTimeout(timer));
}

// A refused session: the copy was sealed under it and is of no use to anyone now. Unsent changes
// stay, sealed, for the same user's next sign-in. What a screen of that session still does is given
// up: the next to sign in here may be somebody else.
onAppEvent('unauthenticated', () => {
  endOwnWork();
  void bounded(wipeOnUnauthenticated());
});

/**
 * Reads `me`. When it names somebody else than before, `followOwner` above empties this client in
 * the tick the answer is kept. A configuration held while nobody was known is not covered there (no
 * user before, so nothing to leave), and it may hold what somebody made for themselves
 * (`personal`): it is dropped before anybody is told who is signed in, and read anew where shown.
 */
async function readMe() {
  const me = await api.me.get();
  if (!ownerOf(queryClient)) {
    void queryClient.resetQueries({ queryKey: ['config'], exact: true });
  }
  return me;
}

export const meQuery = () => queryOptions({ queryKey: ['me'], queryFn: readMe, staleTime: 30_000 });
export const configQuery = () =>
  queryOptions({ queryKey: ['config'], queryFn: () => api.config.resolved(), staleTime: 30_000 });
export const myTenantsQuery = () =>
  queryOptions({ queryKey: ['tenants'], queryFn: () => api.tenants.mine(), staleTime: 30_000 });

export type Branding = {
  name: string;
  logoUrl: string | null;
  /** `/api/files/<id>` of the 192 pixel app icon, when the theme has icons. */
  iconUrl?: string;
  colors: { primary?: string; accent?: string };
  /** Key of the design pack the workspace shows (`default` when the answer names no known pack). */
  design: string;
  /** The workspace's fixed mode of the pack (Settings, Design); null: the pack's own appearance. */
  mode: 'light' | 'dark' | null;
};

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * What a workspace's sign-in page shows: name and logo from `branding.get`, the colours from the
 * client server's `/api/branding/colors` (the contract's `branding.get` carries no colours).
 * Only plain hex colours are accepted.
 */
async function loadBranding(): Promise<Branding> {
  type Answer = { colors?: Record<string, unknown>; design?: unknown; mode?: unknown };
  const [base, answer] = await Promise.all([
    api.branding.get(),
    fetch('/api/branding/colors', { headers: { 'x-build-id': __BUILD_ID__ } })
      .then((r) => (r.ok ? (r.json() as Promise<Answer>) : {}))
      .catch(() => ({}) as Answer),
  ]);
  const given = (answer as Answer).colors ?? {};
  const pick = (key: string): string | undefined => {
    const value = given[key];
    return typeof value === 'string' && COLOR.test(value) ? value : undefined;
  };
  return {
    ...base,
    colors: { primary: pick('primary'), accent: pick('accent') },
    design: designKeyOf(answer),
    mode: modeOf(answer),
  };
}

export const brandingQuery = () =>
  queryOptions({ queryKey: ['branding'], queryFn: loadBranding, staleTime: 5 * 60_000 });

/** The mode of an answer `{ mode }`: `light` or `dark`, null for anything else. */
function modeOf(answer: unknown): 'light' | 'dark' | null {
  const mode = (answer as { mode?: unknown } | null)?.mode;
  return mode === 'light' || mode === 'dark' ? mode : null;
}

/** The pack key of an answer `{ design }`; `default` for anything that is not a known pack. */
function designKeyOf(answer: unknown): string {
  const design = (answer as { design?: unknown } | null)?.design;
  return isDesignPackKey(design) ? design : DEFAULT_DESIGN_PACK_KEY;
}

/**
 * The platform's default design pack, for the app host (where no workspace's branding is read):
 * `GET /api/design/default`. A failed or late read, or an unknown key, gives `default`.
 */
async function loadDesignDefault(): Promise<string> {
  try {
    const res = await fetch('/api/design/default', {
      headers: { 'x-build-id': __BUILD_ID__ },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? designKeyOf(await res.json()) : DEFAULT_DESIGN_PACK_KEY;
  } catch {
    return DEFAULT_DESIGN_PACK_KEY;
  }
}

/**
 * Under the `branding` key, so a sign-out keeps it (`forgetSession`) and invalidating `['branding']`
 * reads it again too.
 */
export const designDefaultQuery = () =>
  queryOptions({
    queryKey: ['branding', 'design-default'],
    queryFn: loadDesignDefault,
    staleTime: 5 * 60_000,
  });

// ---------- sign-in (the email-code endpoints of the client instance) ----------

async function post(
  path: string,
  body: unknown,
  signal?: AbortSignal,
  headers?: Record<string, string>,
): Promise<Response> {
  return fetch(path, {
    ...(signal ? { signal } : {}),
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-build-id': __BUILD_ID__, ...headers },
    body: JSON.stringify(body),
  });
}

/** Longer than any answer to a sign-in takes; a call that hangs is one without an answer. */
const SIGN_IN_LIMIT_MS = 20_000;

/** The answer of a sign-in call, or null without one. */
export const ask = (path: string, body: unknown, headers?: Record<string, string>) =>
  post(path, body, AbortSignal.timeout(SIGN_IN_LIMIT_MS), headers).catch(() => null);

/**
 * Asks for a sign-in code to be emailed; false when it was not, whatever the reason: before the
 * code is proven nothing may differ between a known and an unknown address.
 */
export async function sendCode(email: string): Promise<boolean> {
  const body = { email, type: 'sign-in' };
  return (await ask('/api/auth/email-otp/send-verification-otp', body))?.ok === true;
}

/**
 * Why a sign-in did not come about (autobuild/archive/TUI01/steps/TUI01B-DESIGN.md, section 3): the code was not
 * accepted (`refused`), the workspace's network rule, the method is not accepted any more, company
 * sign-on is asked for, the rules changed meanwhile (`again`), too many tries, no answer.
 */
export type SigninRefusal = 'refused' | 'network' | 'method' | 'sso' | 'again' | 'wait' | 'lost';

/** What an answer that is no sign-in means, read from its status and `code`, never from its text. */
export async function signinRefusal(res: Response): Promise<SigninRefusal> {
  if (res.status >= 500) return 'lost';
  if (res.status === 429) return 'wait';
  if (res.status === 404) return 'method';
  // The sign-in routes name the code at the top; what stands before every route, under `json`.
  const said = await res.json().catch(() => null);
  switch (`${res.status} ${said?.code ?? said?.json?.code}`) {
    case '403 NETWORK_NOT_ALLOWED':
      return 'network';
    case '403 method_not_allowed':
    case '401 method_switched_off':
      return 'method';
    case '403 sso_required':
      return 'sso';
    case '403 policy_changed':
    case '403 sign_in_again':
      return 'again';
    case '409 REFRESH_REQUIRED':
      // This build is too old: nothing was done, and the app offers the reload.
      emitAppEvent('refresh-required');
      return 'lost';
  }
  return 'refused';
}

/**
 * Signs in with the emailed code. `challenge`: the person has an authenticator, there is no session
 * yet (`toChallenge` of next-path.ts). The answer holds the raw session token of a finished
 * sign-in: nothing of it is kept but whether it is a challenge. `remember`: "Stay signed in" is
 * ticked; the server grants it only where the rules of this address allow it.
 */
export async function signInWithCode(
  email: string,
  otp: string,
  remember = false,
): Promise<'session' | 'challenge' | SigninRefusal> {
  const headers = remember ? { 'x-erp-remember': '1' } : undefined;
  return signedIn(await ask('/api/auth/sign-in/email-otp', { email, otp }, headers));
}

/** What the answer of a sign-in route means, as `signInWithCode` says it. */
export async function signedIn(
  res: Response | null,
): Promise<'session' | 'challenge' | SigninRefusal> {
  if (!res) return 'lost';
  if (!res.ok) return signinRefusal(res);
  try {
    const { twoFactorRedirect } = await res.json();
    if (twoFactorRedirect === true) return 'challenge';
    announce();
    return 'session';
  } catch {
    return 'refused';
  }
}

/** Drops what the signup form kept of a user (`views/signup/rules.ts`): not for the next one. */
export function forgetSignup(): void {
  try {
    window.sessionStorage.removeItem('signup.asked');
  } catch {
    // Without a storage nothing was kept; whatever follows a sign-out goes on.
  }
}

/**
 * Everything of the person in this browser goes: the cache, and all this address keeps on the device;
 * with `profile` only that one's part of it.
 */
async function dropKept(profile?: string): Promise<void> {
  queryClient.clear();
  forgetSignup();
  emitAppEvent('signed-out');
  // The binding first: what it is still writing would land after the wipe.
  await bounded(Promise.resolve(offlineView().ending?.ended).then(() => wipeOnSignOut(profile)));
}

/** The sign-out under way. */
let leavingNow: Promise<boolean> | undefined;

/**
 * Ends the session and forgets everything fetched while it lasted (`dropKept`), whatever the server
 * answers. True only once the server has said that the session ended: until then `SignOutGuard` (Root)
 * stands in the place of the page and says that the person is still signed in, and this asks again.
 * With unsent changes the user is asked first (`setAskSignOut` in offline.ts): false, and nothing is
 * done, when they decline. `before` runs once it is certain; then the device's enrolment is revoked,
 * best effort, while the session lasts. A second press meanwhile joins the first: the server is asked
 * by one of them, and the other tabs are told once. Never resolves when the browser holds another
 * sign-in: that one is left alone, no tab is told, and the page is loaded anew (`untilSignedOut`).
 */
export function signOut(options: { before?: () => Promise<void> } = {}): Promise<boolean> {
  leavingNow ??= leave(options).finally(() => {
    leavingNow = undefined;
  });
  return leavingNow;
}

/** The person the platform address read (`ownerQuery`), which asks no `me`; undefined when unknown. */
const ownerHere = () => queryClient.getQueryData<{ id: string }>(['owner'])?.id || undefined;

async function leave({ before }: { before?: () => Promise<void> }): Promise<boolean> {
  // Whom this page shows, and so whom the press is about.
  const who = ownerOf(queryClient);
  const which = signOutOf(who?.user.id ?? ownerHere());
  const view = offlineView();
  const held = view.held ?? (await bounded(view.onDevice()));
  if (held && !(await held.maySignOut())) return false;
  hadSession = true;
  personLeft();
  await before?.();
  if (held) await bounded(api.offline.deviceRevoke({ deviceId: held.deviceId }));
  const ask = async () => {
    const answer = await askSignOut((signal) => post('/api/auth/sign-out', {}, signal, which()));
    // Only now: until the server says so the person is still signed in, in every tab.
    if (answer === 'done') announce(null);
    return answer;
  };
  const drop = (profile?: string) => {
    // What was asked while the sign-out ran may still name the person.
    personLeft();
    return dropKept(profile);
  };
  const answer = await ask();
  endOwnWork();
  // Another sign-in: what this person left on the device goes, and what is not theirs stays.
  if (answer === 'other') {
    await untilSignedOut(ask, answer, drop, async () => {
      await drop(who ? profileOf(who) : '').finally(loadAnew);
    });
  }
  // First the cover, so that no page of the person asks anew for what is dropped.
  const left = answer === 'done' ? undefined : untilSignedOut(ask, answer, () => drop());
  await drop();
  await left;
  return true;
}
