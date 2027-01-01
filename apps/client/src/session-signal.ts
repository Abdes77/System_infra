// What the tabs of one address tell each other of sign-in and sign-out, over the `BroadcastChannel`
// `erp.session`, and what a tab does when it hears it. A message is the id of the user, `null`
// after a sign-out, or nothing when the sender does not know who it is: never an address, a name or
// a secret. It is never believed: a tab that hears of somebody else than it holds asks the server,
// and the answer decides. Without `BroadcastChannel` the window's focus does it.
//
// On the platform address no `me.get` says who is signed in: `ownerQuery` does, and the rule that
// nothing of one person stays for the next is kept here for it.
//
// Between the two factors of a sign-in the browser has no session, in every tab of the address. The
// tab in which somebody signs in again says so before the first factor goes out, and the tabs that
// hold a person rest until it is over (`beginRest`; TUI01B-DESIGN.md, sections 4 and 5).
//
// A chunk of its own (K6: not in the shell's first load). `Root` loads it at the start, and the
// guard of the platform's pages before it asks for anything of a person.
import { newId } from '@erp/db/id';
import { getI18n } from '@erp/i18n';
import { beginRest, endOwnWork, endRest, restedSince, restMark } from '@erp/runtime';
import { toast } from '@erp/ui';
import { askSignOutNow, stillSignedIn } from '@erp/ui/sign-out';
import { queryOptions } from '@tanstack/react-query';
import type { RegisteredRouter } from '@tanstack/react-router';
import { createElement, type ReactNode } from 'react';
import { emitAppEvent, errorCode, onAppEvent, personLeft, queryClient } from './api';
import type { SigninWanted } from './sign-in-again';

// ---------- between the tabs ----------

type Listener = (user: string | null | undefined) => void;
const listeners = new Set<Listener>();
/**
 * What was told while nothing listened: the page was still loading, and may by then have asked who
 * is signed in. `followSession` asks about it when it starts.
 */
const unheard = new Set<string | null | undefined>();

/**
 * "A second factor is being entered": it may begin now, or it is over, whatever came of it. `tab`
 * tells one such tab from another; it names nobody.
 */
interface FactorMessage {
  factor: 'begins' | 'ends';
  tab: string;
}
const isFactor = (data: unknown): data is FactorMessage => {
  const { factor, tab } = (data ?? {}) as Partial<FactorMessage>;
  return (factor === 'begins' || factor === 'ends') && typeof tab === 'string';
};

let channel: BroadcastChannel | undefined;
function opened(): BroadcastChannel | undefined {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel('erp.session');
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (isFactor(data)) return hearFactor(data);
    // Any other kind of message is not a sign-in or sign-out.
    if (data != null && typeof data !== 'string') return;
    const user = data as string | null | undefined;
    // A sign-out: no page is kept for its person here either. The message lets nobody in.
    if (user === null) {
      personLeft();
      // A sign-out of this tab that the server has not confirmed asks it now, not at its next try:
      // the cover says "still signed in" no longer than that is so.
      askSignOutNow();
    }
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
      // The person wanted to go: nothing is read for them under the cover, as by the API client.
      if (stillSignedIn()) throw new Error('signing out');
      const mark = restMark();
      const owner = await platformOwner();
      if (owner) return owner;
      if (owner === undefined) {
        // The server did not say. The page still opens, for somebody not known: whoever is named
        // later counts as another person. One who is known stays.
        if (known !== undefined) throw new Error('who is signed in could not be read');
        return { id: '', email: '' };
      }
      if (!restedSince(mark)) emitAppEvent('unauthenticated');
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

/** Whether the page of this tab is one of the sign-in; told by `followSession`. */
let onSigninPage = () => true;
let due = Number.POSITIVE_INFINITY;
let read = Number.NEGATIVE_INFINITY;

/** Asks the server whose session this browser has; false for nobody's. The answer decides. */
async function askWho(): Promise<boolean> {
  due = Number.POSITIVE_INFINITY;
  const held = known;
  if (held === undefined) return true;
  read = performance.now();
  const mark = restMark();
  // Not joined to a reading under way, which may have been answered before the change.
  await queryClient.refetchQueries({ predicate: isWho });
  // Whoever hears that the session ended takes the query away (`forgetSession`).
  if (known === undefined) return false;
  const [who] = cache.findAll({ predicate: isWho });
  if (known !== held || who?.state.status !== 'error') return true;
  if (errorCode(who.state.error) === 'UNAUTHENTICATED') return false;
  // Refused, but not for want of a session: perhaps somebody else, who may not come in here (yet).
  const now = await platformOwner();
  if (now === undefined || now?.id === held || known !== held || restedSince(mark)) return true;
  emitAppEvent('unauthenticated');
  return false;
}

/**
 * Reads who is signed in when another tab tells of somebody else than this one holds, and whenever
 * the user comes back to the window; the answer decides (the owner rule, or the way of an ended
 * session). A tab that holds nobody, or stands on a page of the sign-in, does nothing: somebody may
 * be about to sign in there. Nor does one that rests: it reads once afterwards. Answers the way to
 * stop.
 *
 * `page`: draws the window to sign in again over the page, once the server wants that.
 */
export function followSession(
  pathname: () => string,
  page?: { router: RegisteredRouter; setOver(window: ReactNode): void },
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  onSigninPage = () => /^\/login(\/|$)/.test(pathname());

  const askAt = (at: number) => {
    if (known === undefined || onSigninPage() || rests() || at >= due) return;
    due = at;
    clearTimeout(timer);
    timer = setTimeout(() => {
      due = Number.POSITIVE_INFINITY;
      if (!rests()) void askWho();
    }, at - performance.now());
  };
  const onFocus = () => {
    if (document.visibilityState === 'hidden') return;
    askAt(Math.max(performance.now() + TOGETHER_MS, read + FOCUS_GAP_MS));
  };
  const hear: Listener = (user) => {
    if (user !== known) askAt(performance.now() + TOGETHER_MS);
  };
  const stopHearing = onSession(hear);
  const stopAnswering = onAppEvent<SigninWanted>('signin-again', (wanted) => {
    if (!page) return;
    // Without its chunk the page's own message of the refusal stands (`vite:preloadError`).
    void import('./sign-in-again').then(
      (m) => {
        m.answerRefusal(page.router, wanted);
        page.setOver(createElement(m.SignInAgain));
      },
      () => {},
    );
  });
  // What another tab told while this page loaded: its answer may be older than that sign-in.
  const missed = [...unheard];
  unheard.clear();
  for (const user of missed) hear(user);
  // `visibilitychange` of the document, which bubbles.
  window.addEventListener('visibilitychange', onFocus);
  window.addEventListener('focus', onFocus);
  return () => {
    clearTimeout(timer);
    due = Number.POSITIVE_INFINITY;
    stopHearing();
    stopAnswering();
    window.removeEventListener('visibilitychange', onFocus);
    window.removeEventListener('focus', onFocus);
  };
}

// ---------- between the two factors ----------

/** The life of the server's challenge: a tab that never says that it is over is not waited for. */
const FACTOR_LIMIT_MS = 10 * 60_000;

const thisTab = newId();
/** This tab told the others that a second factor may be entered here, and not yet that it is over. */
let told = false;
/** The window over the page of this tab signs in again: the page behind it rests. */
let here = false;
/** The other tabs in which a second factor is being entered, each with its limit. */
const elsewhere = new Map<string, ReturnType<typeof setTimeout>>();
/** The end of a rest under way. */
let waking: Promise<void> | undefined;

const rests = (): boolean => here || elsewhere.size > 0 || waking !== undefined;

function hearFactor({ factor, tab }: FactorMessage): void {
  if (factor === 'ends') overElsewhere(tab);
  else if (known !== undefined && !onSigninPage()) {
    clearTimeout(elsewhere.get(tab));
    const limit = setTimeout(() => overElsewhere(tab), FACTOR_LIMIT_MS);
    elsewhere.set(tab, limit);
    beginRest();
  }
}

function overElsewhere(tab: string): void {
  if (!elsewhere.has(tab)) return;
  clearTimeout(elsewhere.get(tab));
  elsewhere.delete(tab);
  void wake();
}

/**
 * Ends the rest when nobody enters a second factor any more: who is signed in is read once, and the
 * answer decides. What is told at the same time (the sign-in itself) is part of that reading.
 */
function wake(): Promise<void> {
  waking ??= (async () => {
    await new Promise((resolve) => setTimeout(resolve, TOGETHER_MS));
    waking = undefined;
    if (rests()) return;
    await endRest(async () => onSigninPage() || askWho());
  })();
  return waking;
}

/**
 * Tells the other tabs that a first factor is about to go out, after which there may be no session
 * until the second one, or that this is over: signed in, refused, given up. Leaving the page is the
 * end as well.
 */
export function tellFactor(begins: boolean): void {
  if (!begins && !told) return;
  told = begins;
  opened()?.postMessage({ factor: begins ? 'begins' : 'ends', tab: thisTab });
  if (begins) window.addEventListener('pagehide', overHere);
  else window.removeEventListener('pagehide', overHere);
}
const overHere = () => tellFactor(false);

/** The window over this page is about to send a first factor: this tab and the others rest. */
export function restHere(): void {
  here = true;
  tellFactor(true);
  beginRest();
}

/** The sign-in in the window is over: resolves once it is read who is signed in. */
export function wakeHere(signedIn: boolean): Promise<void> {
  tellFactor(false);
  if (!here) return Promise.resolve();
  here = false;
  // This tab has a session now, whatever goes on in another one.
  if (signedIn) forgetElsewhere();
  return wake();
}

/** The person leaves the page without the second factor: what an ended session does. */
export function leaveHere(): void {
  tellFactor(false);
  here = false;
  forgetElsewhere();
  void endRest(async () => false);
  emitAppEvent('unauthenticated');
}

function forgetElsewhere(): void {
  for (const limit of elsewhere.values()) clearTimeout(limit);
  elsewhere.clear();
}

// A press in a tab that rests for another one: nothing was done, and nothing is lost.
onAppEvent('between-factors', () => {
  if (!here) toast.error(getI18n().t('auth:again.elsewhere'), { id: 'between-factors' });
});

// ---------- the place of the keyboard ----------

/** What had the keyboard last: a button that is busy with a request has lost it. */
let focused: WeakRef<HTMLElement> | undefined;
document.addEventListener('focusin', ({ target }) => {
  if (target instanceof HTMLElement) focused = new WeakRef(target);
});
export const lastFocused = (): HTMLElement | undefined => focused?.deref();
