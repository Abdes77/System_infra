import { emitAppEvent, errorCode } from '../../api';

/** True when the API refused a call because nobody is signed in, or must do so again. */
export const mustSignIn = (error: unknown): boolean =>
  ['UNAUTHENTICATED', 'SIGNIN_REQUIRED'].includes(errorCode(error) ?? '');

/**
 * The id of the user whose session this browser holds: null when nobody is signed in, `undefined`
 * when there is no answer that says it. The platform address has no `me.get`, and `tenants.mine`
 * names no user, so the sign-in library's own route is asked, past every cache.
 */
export async function sessionUser(): Promise<string | null | undefined> {
  try {
    const res = await fetch('/api/auth/get-session', {
      cache: 'no-store',
      headers: { 'x-build-id': __BUILD_ID__ },
    });
    // The build check: this page is too old, and only the refresh prompt helps.
    if (res.status === 409) emitAppEvent('refresh-required');
    if (!res.ok) return undefined;
    const id = ((await res.json()) as { user?: { id?: unknown } } | null)?.user?.id;
    return typeof id === 'string' && id !== '' ? id : null;
  } catch {
    return undefined;
  }
}
