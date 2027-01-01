import { emitAppEvent, errorCode, sessionSignal } from '../../api';

/** True when the API refused a call because nobody is signed in, or must do so again. */
export const mustSignIn = (error: unknown): boolean =>
  ['UNAUTHENTICATED', 'SIGNIN_REQUIRED'].includes(errorCode(error) ?? '');

/** The user of a session. An address is there with every session the sign-in made. */
export type Account = { id: string; email: string | null };

/**
 * The user whose session this browser holds: null when nobody is signed in, `undefined`
 * when there is no answer that says it. The platform address has no `me.get`, and `tenants.mine`
 * names no user, so the sign-in library's own route is asked, past every cache.
 */
export async function sessionAccount(): Promise<Account | null | undefined> {
  try {
    const res = await fetch('/api/auth/get-session', {
      cache: 'no-store',
      headers: { 'x-build-id': __BUILD_ID__ },
    });
    // The build check: this page is too old, and only the refresh prompt helps.
    if (res.status === 409) emitAppEvent('refresh-required');
    if (!res.ok) return undefined;
    const user = ((await res.json()) as { user?: { id?: unknown; email?: unknown } } | null)?.user;
    if (typeof user?.id !== 'string' || user.id === '') return null;
    return { id: user.id, email: typeof user.email === 'string' && user.email ? user.email : null };
  } catch {
    return undefined;
  }
}

/** What the other tabs tell within this time of each other is one question to the server. */
const TOGETHER_MS = 50;

/**
 * Hears the other tabs of this address tell of a sign-in or a sign-out (`session-signal.ts`) and
 * runs `told`, with which the page asks the server who is signed in: the message itself is never
 * believed. `left`: one of them told of a sign-out. Answers the way to stop. Where that file cannot
 * be loaded nothing is heard, and the page asks when it is looked at again.
 */
export function onOtherTabs(told: (left: boolean) => void): () => void {
  let stop: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = false;
  let gone = false;
  void sessionSignal().then(
    ({ onSession }) => {
      if (gone) return;
      stop = onSession((user) => {
        left ||= user === null;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const out = left;
          left = false;
          told(out);
        }, TOGETHER_MS);
      });
    },
    () => {},
  );
  return () => {
    gone = true;
    clearTimeout(timer);
    stop?.();
  };
}
