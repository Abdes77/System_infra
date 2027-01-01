// When a sign-in is too old or too weak for what was asked (`SIGNIN_REQUIRED`; TUI01B-DESIGN.md,
// section 4): one window over the page in which the person signs in again, for the refusals of the
// API client (`answerRefusal`, called by session-signal.ts) and for calls outside it (`signInAgain`). The
// window itself is views/sign-in-again.tsx. A chunk of its own, loaded with the first refusal.
import { getI18n } from '@erp/i18n';
import { toast } from '@erp/ui';
import type { RegisteredRouter } from '@tanstack/react-router';
import { emitAppEvent, meQuery, queryClient } from './api';
import { secondFactorTo } from './next-path';
import { lastFocused } from './session-signal';

/** What a refusal says of the sign-in it wants (the data of `SIGNIN_REQUIRED`). */
export interface SigninWanted {
  reason?: 'fresh' | 'policy' | 'second-factor';
  /** `policy`: what the workspace accepts. */
  methods?: string[];
  /** From `signInAgain`: whoever asked goes on by itself. */
  asked?: true;
  /** From the offline queue, which sends its changes by itself: nobody is told to save again. */
  queue?: true;
}

/** The window that is open. */
export interface AgainWindow {
  reason: 'fresh' | 'policy';
  methods: string[] | undefined;
  /** What had the keyboard before. */
  focus: HTMLElement | undefined;
}

/**
 * For so long after a sign-in in the window another refusal does not open it again: signing in once
 * more would not help, so the page's own message stands. The server counts a sign-in as fresh for 15
 * minutes (`SIGNIN_FRESH_SECONDS`).
 */
const HELPED_MS = 10 * 60_000;

let open: AgainWindow | null = null;
const listeners = new Set<() => void>();
let waiting: ((done: boolean) => void)[] = [];
/** A page's change was refused: the person is told to save again. */
let saves = false;
/** The last sign-in in the window: when, and as whom. */
let helped: { at: number; user: string | undefined } | undefined;

export const againWindow = (): AgainWindow | null => open;
export function onAgainWindow(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const show = (next: AgainWindow | null): void => {
  open = next;
  for (const listener of [...listeners]) listener();
};

/** The person this page holds: `me`, on the platform address `owner`. */
export const heldUser = (): string | undefined =>
  queryClient.getQueryData<{ user: { id: string } }>(['me'])?.user.id ??
  queryClient.getQueryData<{ id: string }>(['owner'])?.id;

/** True when the window is open now, whoever opened it. */
function opened({ reason, methods }: SigninWanted): boolean {
  if (open) return true;
  if (queryClient.getQueryData(meQuery().queryKey)?.support) {
    // The window would show the member's address and send that member a code.
    toast.error(getI18n().t('auth:again.support'), { id: 'signin-again' });
    return false;
  }
  if (helped && helped.user === heldUser() && Date.now() - helped.at < HELPED_MS) return false;
  show({ reason: reason === 'policy' ? 'policy' : 'fresh', methods, focus: lastFocused() });
  return true;
}

/** Closes the window; `done`: the person signed in again. */
export function closeAgain(done: boolean): void {
  if (!open) return;
  if (done) {
    helped = { at: Date.now(), user: heldUser() };
    if (saves) toast.success(getI18n().t('auth:again.done'), { id: 'signin-again' });
  }
  saves = false;
  const answered = waiting;
  waiting = [];
  show(null);
  for (const answer of answered) answer(done);
}

/**
 * Asks the person to sign in again over the page, for a call that is not one of the API client and
 * was refused with `SIGNIN_REQUIRED`, `fresh`. True once they have; false when they closed the
 * window, or when they signed in there a moment ago and another time would not help.
 */
export function signInAgain(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!opened({ reason: 'fresh' })) return resolve(false);
    waiting.push(resolve);
    // Has the window drawn (session-signal.ts).
    emitAppEvent('signin-again', { asked: true } satisfies SigninWanted);
  });
}

/** This page was led to the second factor once; again only after its person was let in. */
let led = false;
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== 'updated' || event.query.queryKey[0] !== 'me') return;
  if (event.action.type === 'success') led = false;
});

/** What a refusal of the API client leads to; several at once lead to one thing. */
export function answerRefusal(router: RegisteredRouter, wanted: SigninWanted): void {
  if (wanted.asked) return;
  const { location, status } = router.state;
  // The pages of the sign-in are the way on themselves.
  if (/^\/login(\/|$)/.test(location.pathname)) return;
  if (wanted.reason !== 'second-factor') {
    if (opened(wanted) && !wanted.queue) saves = true;
    return;
  }
  // Another tab made a session that is good for the set-up alone. While a page is being opened its
  // guard sends the person on.
  if (led || status === 'pending' || heldUser() === undefined) return;
  led = true;
  router.history.push(secondFactorTo(location.publicHref));
}

/** The window (its code comes with this module, both on the first refusal). */
export { SignInAgain } from './views/sign-in-again';
