// Passkeys in the browser: the only importer of `@simplewebauthn/browser` in the console. Loaded when
// a passkey is asked for, never with a page (`import('../passkey')`).
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { passkeyCall, post } from './api';

/** The options are a small answer; without one there is no dialog to wait for. */
const OPTIONS_LIMIT_MS = 20_000;

/**
 * Signs in with a passkey, which counts as both steps. False for every refusal: the browser's
 * dialog was closed, no answer came, or the server did not take the passkey.
 */
export async function signInWithPasskey(): Promise<boolean> {
  try {
    const options = await fetch('/api/auth/passkey/generate-authenticate-options', {
      cache: 'no-store',
      signal: AbortSignal.timeout(OPTIONS_LIMIT_MS),
    });
    if (!options.ok) return false;
    const response = await startAuthentication({ optionsJSON: await options.json() });
    return (await post('/api/auth/passkey/verify-authentication', { response })).ok;
  } catch {
    return false;
  }
}

/**
 * Adds a passkey of this device to the signed-in staff member, under `name`. `closed`: the browser's
 * dialog was closed or ran out. `exists`: this device has one for the account already. `old`: the
 * sign-in is not recent enough.
 */
export async function addPasskey(
  name: string,
): Promise<'ok' | 'closed' | 'exists' | 'old' | 'failed'> {
  const options = await passkeyCall('/api/auth/passkey/generate-register-options');
  if (typeof options === 'string') return options;
  let response: unknown;
  try {
    response = await startRegistration({ optionsJSON: await options.res.json() });
  } catch (error) {
    const { name: why } = error as { name?: unknown };
    if (why === 'InvalidStateError') return 'exists';
    return why === 'NotAllowedError' || why === 'AbortError' ? 'closed' : 'failed';
  }
  const added = await passkeyCall('/api/auth/passkey/verify-registration', { response, name });
  return typeof added === 'string' ? added : 'ok';
}
