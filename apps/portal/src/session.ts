// Who is signed in, and how everything about them goes (QU23.9 to QU23.11). The cookie of a session
// can neither be read nor deleted by a script, so the page knows a person only by what `portal.me`
// answers, and after a sign-out nobody answered it knows nothing: then it asks nothing either
// (`leaving`), for the answer could be the person who wanted to go.
import { clearRuntimeCache, endOwnWork, ownCache } from '@erp/runtime';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { createContext, useContext, useState, useSyncExternalStore } from 'react';
import { endTenure, onAppEvent, type PortalClient, portalApi, queryClient } from './api';
import { onEmpty } from './empty';
import { endSession } from './signin-api';

type PortalMe = Awaited<ReturnType<PortalClient['portal']['me']>>;

/** The signed-in person, as `portal.me` answers for a session. */
export type Person = PortalMe & { portalUser: NonNullable<PortalMe['portalUser']> };

/** Names the person and the company: what is drawn or kept for one of them is keyed by it. */
export const personKey = ({ tenant, portalUser }: Person): string =>
  `${tenant.id}:${portalUser.id}`;

// ---------- what the page knows of the session ----------

/** How the sign-out of this page went: none, asked, answered, or nobody knows. */
export type SignOutState = 'none' | 'asking' | 'done' | 'unknown';

/** `/signin?left…`: somebody signed out here and no answer has taken `left` out of the address. */
function leftInAddress(): boolean {
  const { pathname, search } = window.location;
  return /^\/signin\/?$/i.test(pathname) && new URLSearchParams(search).has('left');
}

// A page that is loaded with `left` knows as little as the one before it, on every address of it.
let signOutState: SignOutState = leftInAddress() ? 'unknown' : 'none';
/** How many sessions were dropped in this page. */
let dropped = 0;

const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
function setSignOut(next: SignOutState): void {
  signOutState = next;
  for (const notify of listeners) notify();
}

export const useSignOutState = (): SignOutState =>
  useSyncExternalStore(subscribe, () => signOutState);

/** What `signOutState` is now, for work outside a drawing. */
export const signOutStateNow = (): SignOutState => signOutState;

/** Changes whenever a session was dropped: what a view knew of its person is over then. */
export const useDropped = (): number => useSyncExternalStore(subscribe, () => dropped);

/** True when a session ended while this page was open, not before it was loaded. */
export const endedHere = (): boolean => dropped > 0;

/** True while it is not known that the last session ended: `portal.me` is not asked then. */
export const leaving = (): boolean =>
  signOutState === 'asking' ||
  signOutState === 'unknown' ||
  (signOutState === 'none' && leftInAddress());

// ---------- portal.me ----------

const ME_KEY = ['portal.me'] as const;
const POLL_MS = 30_000;
/** Under the poll, so that a tab that comes back to the front asks at once when it is due. */
const FRESH_MS = 25_000;

/** `portal.me` of the session; a refusal reaches the page by the app events of `api.ts`. */
export const meQuery = () =>
  queryOptions({
    queryKey: ME_KEY,
    queryFn: async ({ signal }): Promise<Person> => {
      const me = await portalApi.portal.me(undefined, { signal });
      const { portalUser } = me;
      if (!portalUser) throw new Error('portal.me: nobody is signed in');
      return { ...me, portalUser };
    },
    staleTime: FRESH_MS,
  });

/**
 * The person for the page runtime, which asks on a clock of its own: the answer that is under way or
 * still fresh, else a new one through the same query. So one call leaves the browser in each period,
 * a refusal reaches both, and the page and the runtime never know two different people. A failure
 * counts for a period as well. Nothing is asked while it is not known that the last session ended.
 */
export async function sharedMe(): Promise<Person> {
  if (leaving()) throw new Error('portal.me: nobody is signed in');
  const last = queryClient.getQueryState(ME_KEY);
  const failed = last && last.errorUpdatedAt > last.dataUpdatedAt && last.fetchStatus === 'idle';
  if (failed && Date.now() - last.errorUpdatedAt < FRESH_MS) throw last.error;
  return queryClient.fetchQuery(meQuery());
}

/** Whose data the page holds. */
let holder: string | null = null;

const forgetting = new Set<() => void>();

/**
 * Registers `fn`, which empties what was read for the person; it runs whenever the person goes, before
 * the runtime reads again what its blocks on screen lost.
 */
export function onForget(fn: () => void): void {
  forgetting.add(fn);
}

function forgetRuntime(): void {
  for (const fn of forgetting) fn();
  clearRuntimeCache();
}

// `portal.me` may name somebody else than before: another tab signed them in. In the same tick, and
// before anything is drawn, all that was read for the one before goes.
queryClient.getQueryCache().subscribe(({ type, query }) => {
  if (type !== 'updated' || query.queryKey[0] !== ME_KEY[0]) return;
  const person = query.state.data as Person | undefined;
  if (!person) return;
  const before = holder;
  holder = personKey(person);
  if (before === null || before === holder) return;
  endTenure();
  queryClient.removeQueries({ predicate: (other) => other !== query });
  queryClient.getMutationCache().clear();
  endOwnWork();
  forgetRuntime();
});

// ---------- the end of a session ----------

/**
 * Forgets everything that was read in the session: this app's client, the page runtime's, and what
 * their work still brings. What is on the screen of a session draws nothing from now on
 * (`useSession`); a call under way is given up, so its answer or refusal reaches nobody.
 */
export function dropSession(): void {
  dropped += 1;
  holder = null;
  // First: what emptying the caches sets off must find its work given up.
  endTenure();
  endOwnWork();
  queryClient.clear();
  forgetRuntime();
  for (const notify of listeners) notify();
}

onAppEvent('unauthenticated', dropSession);
onEmpty(dropSession);

/**
 * What a tab tells the others of this browser, which share its cookie and would hear of it with their
 * next poll only: somebody is signing out, the server has said that the session ended, a code was
 * taken. Nothing of a person is in it.
 */
type Word = 'left' | 'ended' | 'entered';
function openChannel(): BroadcastChannel | null {
  try {
    return new BroadcastChannel('erp.portal.session');
  } catch {
    // A browser that keeps nothing for this site may refuse it, as it refuses the storage; the
    // other tabs then find out with their next poll.
    return null;
  }
}
const tabs = openChannel();
const tell = (word: Word): void => tabs?.postMessage(word);
tabs?.addEventListener('message', ({ data }: MessageEvent<Word>) => {
  if (data === 'left') {
    // The other tab may be closed before it has an answer, so this one waits for none.
    setSignOut('unknown');
    // Not in a tab that never asked who is there: the page of a link has no part in the session.
    if (queryClient.getQueryState(ME_KEY)) dropSession();
    return;
  }
  // A new session is in the place of the one before too: signing out again here would end that one.
  if (signOutState === 'unknown') setSignOut('done');
  if (data === 'entered') void queryClient.invalidateQueries({ queryKey: ME_KEY });
});

let signingOut: Promise<'done' | 'unknown'> | undefined;

/**
 * Signs out: all of the person is gone from the page before the server is asked. `unknown` when no
 * answer says that the session ended. A second call while one is under way joins it.
 */
export function signOut(): Promise<'done' | 'unknown'> {
  signingOut ??= (async () => {
    setSignOut('asking');
    dropSession();
    tell('left');
    const outcome = (await endSession()) ? 'done' : 'unknown';
    signingOut = undefined;
    setSignOut(outcome);
    if (outcome === 'done') tell('ended');
    return outcome;
  })();
  return signingOut;
}

/**
 * After a good code: nothing of the one before is left, and `portal.me` is read anew. `refused` when
 * the API knows no session all the same (the browser did not keep the cookie), `unknown` when it
 * could not be asked.
 */
export async function enterSession(): Promise<Person | 'refused' | 'unknown'> {
  // The new cookie is in the place of the old one, whatever became of a sign-out before.
  setSignOut('none');
  dropSession();
  tell('entered');
  const mine = dropped;
  try {
    return await queryClient.fetchQuery(meQuery());
  } catch {
    return dropped === mine ? 'unknown' : 'refused';
  }
}

// A page the browser kept in its memory shows whoever was signed in when it was left: it is loaded
// anew, and it is hidden as it goes, for it would be seen until then.
window.addEventListener('pagehide', ({ persisted }) => {
  if (persisted) document.body.hidden = true;
});
window.addEventListener('pageshow', ({ persisted }) => {
  if (persisted) window.location.reload();
});

// ---------- in the views ----------

export interface Session {
  /** The session this view was opened in has ended: nothing of it may be drawn. */
  over: boolean;
  /** Undefined until `portal.me` has answered. */
  person: Person | undefined;
  /** `portal.me` could not be read, and nobody is known. */
  failed: boolean;
  asking: boolean;
  again: () => void;
}

/**
 * The session the layout of the signed-in pages stands on, for as long as it is mounted; it asks
 * `portal.me` every 30 s while the window is visible. Call it once: each call has its own clock.
 */
export function useSession(): Session {
  const now = useDropped();
  const [opened] = useState(now);
  const over = now !== opened || leaving();
  const me = useQuery({
    ...meQuery(),
    enabled: !over,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  });
  const person = over ? undefined : me.data;
  return {
    over,
    person,
    failed: !person && me.errorUpdateCount > 0,
    asking: me.isFetching,
    again: () => void me.refetch(),
  };
}

/** The person of the signed-in layout (`views/signed-in.tsx`). */
export const MeContext = createContext<Person | null>(null);

/** Who is signed in; only inside the signed-in layout. */
export function useMe(): Person {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe outside the signed-in pages');
  return me;
}

/** Saves the person's own name (`portal.profileSet`), for this page too; rejects when refused. */
export async function saveName(name: string): Promise<void> {
  // Finds nothing to write into once the session is over or somebody else's.
  const mine = ownCache(queryClient);
  const saved = await portalApi.portal.profileSet({ name });
  // An answer that was asked for before the change still has the old name.
  await mine.cancelQueries({ queryKey: ME_KEY });
  mine.setQueryData<Person>(ME_KEY, (me) =>
    me ? { ...me, portalUser: { ...me.portalUser, name: saved.name } } : me,
  );
}
