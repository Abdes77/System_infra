// What a page shows when the server has not confirmed a sign-out. The cookie of a session can neither
// be read nor deleted by a script, so until the server has said so the person is still signed in, and
// whoever uses the device next would be them. `untilSignedOut` asks again until the server says so: by
// itself, when the connection or the page is back and whenever the button is pressed; `SignOutGuard`, around every page,
// meanwhile shows that in the place of the page. Used by the client and the staff app; the portal has
// the same idea on its sign-in page (apps/portal/src/session.ts).
// Each try names the sign-in it is for, and the server ends no other (`other`,
// packages/server/src/auth/sign-out.ts). The page is then loaded anew, as whoever is signed in now.
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from './components/ui/button';
import { AuthLayout } from './layout/auth-layout';

/**
 * The server said the session ended, it refused, or there is no answer. `other`: the browser holds
 * another sign-in by now, which was not ended.
 */
export type SignOutAnswer = 'done' | 'refused' | 'unknown' | 'other';
/**
 * `left`: the server has said it, and the app is on its way to the page that follows. `other`: the
 * page is being loaded anew.
 */
type State = 'none' | 'refused' | 'unknown' | 'offline' | 'left' | 'other';

/** How long it waits before it asks again by itself; the last of them without end. */
export const SIGN_OUT_RETRIES_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000];

/** What this page knows of a sign-out. */
interface Leaving {
  state: State;
  asking: boolean;
  /** Ends the wait for the next try. */
  wake: (() => void) | null;
  /** Until the server has said it. */
  running: Promise<void> | null;
}
const leaving: Leaving = { state: 'none', asking: false, wake: null, running: null };
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
function show(next: State, now = false): void {
  leaving.state = next;
  leaving.asking = now;
  for (const notify of [...listeners]) notify();
}

/**
 * Waits for the next try: `ms`, the button, or the connection or the page coming back. True when it
 * was not the time: the waits then begin anew.
 */
function turn(ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const go = (early: boolean) => {
      leaving.wake = null;
      clearTimeout(timer);
      window.removeEventListener('online', back);
      window.removeEventListener('pageshow', back);
      document.removeEventListener('visibilitychange', seen);
      resolve(early);
    };
    const back = () => go(true);
    const seen = () => {
      if (document.visibilityState === 'visible') go(true);
    };
    const timer = setTimeout(() => go(false), ms);
    leaving.wake = back;
    window.addEventListener('online', back);
    window.addEventListener('pageshow', back);
    document.addEventListener('visibilitychange', seen);
  });
}

const shownFor = (answer: SignOutAnswer): State =>
  navigator.onLine === false ? 'offline' : answer === 'refused' ? 'refused' : 'unknown';

/** True from the first answer that was not `done` until the server has said it. */
export const stillSignedIn = (): boolean => leaving.running !== null;

/** Loads the start page in the place of this one, which cannot be gone back to. */
export function loadAnew(): void {
  // Kept whole by the browser all the same, and shown again: loaded then.
  window.addEventListener('pageshow', (event) => event.persisted && window.location.reload());
  window.location.replace('/');
}

/**
 * Asks now when a sign-out waits for its next try: another tab of the address heard the server say
 * that the session ended. Nothing is believed: the server's answer to this page decides, as ever.
 */
export const askSignOutNow = (): void => leaving.wake?.();

/**
 * Keeps asking with `ask` after a first answer that was not `done`; resolves once it is. The pages are
 * covered from the first line on. A second sign-out meanwhile joins the first. `drop` forgets once more
 * what was on its way when the cover came, before the next page is led to. At `other` it does not run, as
 * what the device keeps may not be this person's: `anew` loads the page, and this never resolves, so
 * nothing goes on here for them.
 */
export function untilSignedOut(
  ask: () => Promise<SignOutAnswer>,
  first: SignOutAnswer,
  drop: () => unknown,
  anew: () => unknown = loadAnew,
): Promise<void> {
  leaving.running ??= (async () => {
    let answer = first;
    let n = 0;
    while (answer !== 'done' && answer !== 'other') {
      show(shownFor(answer));
      const last = SIGN_OUT_RETRIES_MS.length - 1;
      const early = await turn(SIGN_OUT_RETRIES_MS[Math.min(n, last)] as number);
      n = early ? 0 : n + 1;
      show(leaving.state, true);
      answer = await ask();
    }
    if (answer === 'other') {
      show('other');
      // `running` is set first: nothing is asked for from here on.
      await null;
      await anew();
      return new Promise<never>(() => {});
    }
    try {
      await drop();
    } finally {
      leaving.running = null;
      show('left');
    }
  })();
  return leaving.running;
}

/**
 * The headers that say which sign-in is to end, for each try of one sign-out: the one of `userId` (when
 * the page knows it), and, from the second try on, none that began after the first.
 */
export function signOutOf(userId: string | undefined): () => Record<string, string> {
  let since: { date: number; run: number } | null = null;
  return () => {
    const now = { date: Date.now(), run: performance.now() };
    // The longer of the two: a clock that was set back, or one that stood still while the device slept.
    const ago = since && Math.round(Math.max(now.date - since.date, now.run - since.run));
    since ??= now;
    return {
      ...(userId ? { 'x-erp-sign-out-of': userId } : {}),
      ...(ago === null ? {} : { 'x-erp-sign-out-asked-ago': String(ago) }),
    };
  };
}

const isOther = async (res: Response): Promise<boolean> =>
  res.status === 409 && (await res.json().catch(() => null))?.code === 'ANOTHER_SESSION';

/** Posts a sign-out with `send`, which gets the signal that gives it up after `limitMs`. */
export async function askSignOut(
  send: (signal: AbortSignal) => Promise<Response>,
  limitMs = 10_000,
): Promise<SignOutAnswer> {
  const late = new AbortController();
  const limit = setTimeout(() => late.abort(), limitMs);
  try {
    const res = await send(late.signal);
    if (res.ok) return 'done';
    return (await isOther(res)) ? 'other' : 'refused';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(limit);
  }
}

/** The texts of the page, under these keys of the catalog's `auth.left`. */
export type SignOutTextKey =
  | `title.${'refused' | 'unknown' | 'offline'}`
  | `text.${'refused' | 'unknown' | 'offline'}`
  | 'asking'
  | 'again';

/**
 * Around every page of an app. `onLeft` leads to the page that follows a sign-out; what it covers is
 * drawn again once that has resolved.
 */
export function SignOutGuard({
  text,
  onLeft,
  children,
}: {
  text: (key: SignOutTextKey) => string;
  onLeft: () => unknown;
  children: ReactNode;
}) {
  const now = useSyncExternalStore(subscribe, () => leaving.state);
  const busy = useSyncExternalStore(subscribe, () => leaving.asking);
  const follow = useRef(onLeft);
  useEffect(() => {
    follow.current = onLeft;
  });
  useEffect(() => {
    if (now !== 'left') return;
    const open = () => show('none');
    void Promise.resolve(follow.current()).then(open, open);
  }, [now]);
  // The focus was on what the page before had; the button is the only thing to do here.
  const button = useRef<HTMLButtonElement>(null);
  const covered = now !== 'none' && now !== 'left' && now !== 'other';
  useEffect(() => {
    if (covered) button.current?.focus();
  }, [covered]);

  if (now === 'none') return children;
  if (now === 'left' || now === 'other') return null;
  return (
    <main data-slot="still-signed-in">
      <AuthLayout title={<h1>{text(`title.${now}`)}</h1>}>
        <div className="flex flex-col gap-4">
          <p role="alert" className="text-sm">
            {text(`text.${now}`)}
          </p>
          <p role="status" className="min-h-5 text-sm text-muted-foreground">
            {busy ? text('asking') : null}
          </p>
          {/* Not `disabled` while it waits: the focus stays on it. */}
          <Button
            ref={button}
            type="button"
            className="max-md:h-11"
            aria-disabled={busy}
            onClick={() => (busy ? undefined : leaving.wake?.())}
          >
            {text('again')}
          </Button>
        </div>
      </AuthLayout>
    </main>
  );
}
