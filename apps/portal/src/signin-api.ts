// The sign-in routes of the portal API (`/api/portal/signin/*`, `/api/portal/signout`; SPEC fact 3).
// They are plain routes, not procedures, so nothing here passes the client of `api.ts`: each refusal
// has a sentence of its own at the field, no toast, and nothing is tried again by itself.
import { emitAppEvent, errorCode } from './api';

/**
 * Why the server did not take it: the address is none, the code was not accepted, too many tries,
 * not reachable for a moment, or no answer (or one nobody expects).
 */
export type SignInRefusal = 'address' | 'code' | 'busy' | 'unavailable' | 'unreachable';

/** How long an answer may take. A sign-out is given up then, so that its answer cannot end the
 *  session of whoever signed in after it. */
const LIMIT_MS = 20_000;
const SIGN_OUT_LIMIT_MS = 10_000;

const post = (
  path: string,
  body: unknown,
  { headers, ...more }: RequestInit & { headers?: Record<string, string> },
): Promise<Response> =>
  fetch(`/api/portal/${path}`, {
    ...more,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

type Body = Record<string, unknown>;

/** The code of a refusal; one that is about the whole page is told to it. */
function refusalCode(body: Body): string | undefined {
  // The sign-in routes write their own refusals plainly, the rest of the API under `json`.
  const code = errorCode(body) ?? errorCode(body.json);
  if (code === 'REFRESH_REQUIRED') emitAppEvent('refresh-required');
  // There is no portal here any more, or it is shut: the root view asks and says which.
  if (code === 'NOT_FOUND' || code === 'TENANT_LOCKED') emitAppEvent('gone');
  return code;
}

/** Posts to a sign-in route: the body of a `200`, or why there is none. */
async function ask(path: string, sent: Body): Promise<Body | SignInRefusal> {
  let response: Response;
  let body: Body;
  try {
    response = await post(path, sent, {
      headers: { 'x-build-id': __BUILD_ID__ },
      signal: AbortSignal.timeout(LIMIT_MS),
    });
    body = Object(await response.json().catch(() => null));
  } catch {
    return 'unreachable';
  }
  if (response.ok) return body;
  const code = refusalCode(body);
  if (code === 'BAD_REQUEST') return 'address';
  if (code === 'CODE_INVALID') return 'code';
  if (response.status === 429) return 'busy';
  return response.status === 503 ? 'unavailable' : 'unreachable';
}

/** Asks for a code. The answer is the same for every address: it says nothing about any person. */
export async function startSignIn(
  email: string,
): Promise<{ challengeId: string } | { refused: SignInRefusal }> {
  const answer = await ask('signin/start', { email });
  if (typeof answer === 'string') return { refused: answer };
  const { challengeId } = answer;
  return typeof challengeId === 'string' ? { challengeId } : { refused: 'unreachable' };
}

/** Sends the code; undefined when it was right, and the browser then holds the session's cookie. */
export async function verifyCode(sent: {
  challengeId: string;
  code: string;
  remember: boolean;
}): Promise<SignInRefusal | undefined> {
  const answer = await ask('signin/verify', sent);
  if (typeof answer === 'string') return answer;
  return answer.ok === true ? undefined : 'unreachable';
}

/** Ends the session of the cookie; false when it is not known that the server did. */
export async function endSession(): Promise<boolean> {
  try {
    // Without the build's id: a page of an old build may still sign out, for its person may leave the
    // device without loading the new one. `keepalive`: it goes on when the page is closed right after
    // the press.
    const more = { keepalive: true, signal: AbortSignal.timeout(SIGN_OUT_LIMIT_MS) };
    const response = await post('signout', {}, more);
    if (!response.ok) refusalCode(Object(await response.json().catch(() => null)));
    return response.ok;
  } catch {
    return false;
  }
}
