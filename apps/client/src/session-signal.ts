// What the tabs of one address tell each other of sign-in and sign-out, over the `BroadcastChannel`
// `erp.session`, and what a tab does when it hears it. A message is the id of the user, `null`
// after a sign-out, or nothing when the sender does not know who it is: never an address, a name or
// a secret. It is never believed: a tab that hears of somebody else than it holds asks the server,
// and the answer decides. Without `BroadcastChannel` the window's focus does it.
//
// On the platform address no `me.get` says who is signed in: `ownerQuery` does, and the rule that
// nothing of one person stays for the next is kept here for it.
//
// A chunk of its own (K6: not in the shell's first load). `Root` loads it at the start, and the
// guard of the platform's pages before it asks for anything of a person.
import { endOwnWork } from '@erp/runtime';
import { queryOptions } from '@tanstack/react-query';
import { emitAppEvent, errorCode, queryClient } from './api';

// ---------- between the tabs ----------

type Listener = (user: string | null | undefined) => void;
const listeners = new Set<Listener>();
/**
 * What was told while nothing listened: the page was still loading, and may by then have asked who
 * is signed in. `followSession` asks about it when it starts.
 */
const unheard = new Set<string | null | undefined>();

let channel: BroadcastChannel | undefined;
function opened(): BroadcastChannel | undefined {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel('erp.session');
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    // Any other kind of message is not a sign-in or sign-out.
    if (data != null && typeof data !== 'string') return;
    const user = data as string | null | undefined;
    if (listeners.size === 0) unheard.add(user);
    for (const listener of [...listeners]) listener(user);
  };
  return channel;
}
// From the moment this code is there: on the platform address that is before the first question.
opened();

/** Tells the other tabs who is signed in now: `null` nobody, nothing when it is not known. */
export function announceSession(user?: string | null): void {
  opened()?.postMessage(user);
}

/** Hears the other tabs (never this one); answers the way to stop. */
export function onSession(listener: Listener): () => void {
  opened();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// ---------- the platform address ----------

export interface PlatformOwner {
  id: string;
  email: string;
}

export interface PlatformSession {
  /** The id of the session, never its token; undefined when the answer names none. */
  id: string | undefined;
  owner: PlatformOwner;
}

/**
 * The session this browser has here: null for none, undefined when the server did not say. Nothing
 * else of the answer, which holds the token too, is kept.
 */
export async function platformSession(): Promise<PlatformSession | null | undefined> {
  try {
    const res = await fetch('/api/auth/get-session', {
      cache: 'no-store',
      headers: { 'x-build-id': __BUILD_ID__ },
    });
    if (res.status === 401) return null;
    const answer = res.ok ? await res.json() : undefined;
    if (answer === null) return null;
    const { id, email } = answer.user;
    if (typeof id !== 'string' || typeof email !== 'string') return undefined;
    const session: unknown = answer.session?.id;
    return { id: typeof session === 'string' ? session : undefined, owner: { id, email } };
  } catch {
    return undefined;
  }
}

/** Whose session this browser has here, answered like `platformSession`. */
export async function platformOwner(): Promise<PlatformOwner | null | undefined> {
  const now = await platformSession();
  return now ? now.owner : now;
}

/** Who is signed in, on the platform address: read before anything of theirs (`hasSession`). */
export const ownerQuery = () =>
  queryOptions({
    queryKey: ['owner'],
    queryFn: async () => {
      const owner = await platformOwner();
      if (owner) return owner;
      if (owner === undefined) {
        // The server did not say. The page still opens, for somebody not known: whoever is named
        // later counts as another person. One who is known stays.
        if (known !== undefined) throw new Error('who is signed in could not be read');
        return { id: '', email: '' };
      }
      emitAppEvent('unauthenticated');
      throw Object.assign(new Error('nobody is signed in'), { code: 'UNAUTHENTICATED' });
    },
    staleTime: 30_000,
    // Nothing need watch it: it stays as long as what was read for that person may be there.
    gcTime: Number.POSITIVE_INFINITY,
  });

// ---------- whom this tab holds ----------

/** The query that says who is signed in: `me`, on the platform address `owner`. */
const isWho = ({ queryKey: [key] }: { queryKey: readonly unknown[] }) =>
  key === 'me' || key === 'owner';

/** Whom that query names, empty for somebody unknown; undefined once its answer is gone. */
let known: string | undefined;

/** `data` of that query was read. */
function learn(
  data: { id?: unknown; user?: { id?: unknown } } | undefined,
  onPlatform: boolean,
): void {
  const now = onPlatform ? data?.id : data?.user?.id;
  const before = known;
  if (typeof now !== 'string' || now === before) return;
  known = now;
  // A workspace has the runtime's owner rule (`followOwner` in api.ts), which needs a `me`. Here
  // the client is emptied, but for the platform's own look, in the tick in which it is known.
  if (onPlatform && before !== undefined) {
    endOwnWork();
    queryClient.removeQueries({ predicate: (q) => !isWho(q) && q.queryKey[0] !== 'branding' });
    queryClient.getMutationCache().clear();
    emitAppEvent('other-person');
  }
  if (now) announceSession(now);
}

const cache = queryClient.getQueryCache();
cache.subscribe((event) => {
  if (!isWho(event.query)) return;
  if (event.type === 'removed') known = undefined;
  if (event.type === 'updated' && event.action.type === 'success') {
    learn(event.query.state.data, event.query.queryKey[0] === 'owner');
  }
});
// `me` may have been read before this chunk was there.
learn(queryClient.getQueryData(['me']), false);

// ---------- asking again ----------

/** The least time between a reading and the next one the window's focus asks for. */
const FOCUS_GAP_MS = 5000;
/** What comes within this time of each other (a burst of messages) gives one reading. */
const TOGETHER_MS = 50;

/**
 * Reads who is signed in when another tab tells of somebody else than this one holds, and whenever
 * the user comes back to the window; the answer decides (the owner rule, or the way of an ended
 * session). A tab that holds nobody, or stands on a page of the sign-in, does nothing: somebody may
 * be about to sign in there. Answers the way to stop.
 */
export function followSession(pathname: () => string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Number.POSITIVE_INFINITY;
  let read = Number.NEGATIVE_INFINITY;

  const ask = async () => {
    due = Number.POSITIVE_INFINITY;
    const held = known;
    if (held === undefined) return;
    read = performance.now();
    // Not joined to a reading under way, which may have been answered before the change.
    await queryClient.refetchQueries({ predicate: isWho });
    const [who] = cache.findAll({ predicate: isWho });
    if (known !== held || who?.state.status !== 'error') return;
    if (errorCode(who.state.error) === 'UNAUTHENTICATED') return;
    // Refused, but not for want of a session: perhaps somebody else, who may not come in here (yet).
    const now = await platformOwner();
    if (now !== undefined && now?.id !== held && known === held) emitAppEvent('unauthenticated');
  };
  const askAt = (at: number) => {
    if (known === undefined || /^\/login(\/|$)/.test(pathname()) || at >= due) return;
    due = at;
    clearTimeout(timer);
    timer = setTimeout(ask, at - performance.now());
  };
  const onFocus = () => {
    if (document.visibilityState === 'hidden') return;
    askAt(Math.max(performance.now() + TOGETHER_MS, read + FOCUS_GAP_MS));
  };
  const hear: Listener = (user) => {
    if (user !== known) askAt(performance.now() + TOGETHER_MS);
  };
  const stopHearing = onSession(hear);
  // What another tab told while this page loaded: its answer may be older than that sign-in.
  const missed = [...unheard];
  unheard.clear();
  for (const user of missed) hear(user);
  // `visibilitychange` of the document, which bubbles.
  window.addEventListener('visibilitychange', onFocus);
  window.addEventListener('focus', onFocus);
  return () => {
    clearTimeout(timer);
    stopHearing();
    window.removeEventListener('visibilitychange', onFocus);
    window.removeEventListener('focus', onFocus);
  };
}
