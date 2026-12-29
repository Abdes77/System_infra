// Passkeys in the browser: the only importer of `@simplewebauthn/browser` in the client. Loaded
// when a passkey is asked for, never with a page (`import('../passkey')`).
import { startAuthentication } from '@simplewebauthn/browser';
import { ask, type SigninRefusal, signedIn, signinRefusal } from './api';

/** The options are a small answer; without one there is no dialog to wait for. */
const OPTIONS_LIMIT_MS = 20_000;

/**
 * Signs in with a passkey on the platform address, answering like `signInWithCode`. `closed`: the
 * person closed the browser's dialog, or let it run out. `refused`: the browser or the server did
 * not take the passkey.
 */
export async function signInWithPasskey(
  remember = false,
): Promise<'session' | 'challenge' | 'closed' | SigninRefusal> {
  const res = await fetch('/api/auth/passkey/generate-authenticate-options', {
    cache: 'no-store',
    headers: { 'x-build-id': __BUILD_ID__ },
    signal: AbortSignal.timeout(OPTIONS_LIMIT_MS),
  }).catch(() => null);
  if (!res) return 'lost';
  if (!res.ok) return signinRefusal(res);
  let response: unknown;
  try {
    response = await startAuthentication({ optionsJSON: await res.json() });
  } catch (error) {
    const { name } = error as { name?: unknown };
    return name === 'NotAllowedError' || name === 'AbortError' ? 'closed' : 'refused';
  }
  const headers = remember ? { 'x-erp-remember': '1' } : undefined;
  return signedIn(await ask('/api/auth/passkey/verify-authentication', { response }, headers));
}
