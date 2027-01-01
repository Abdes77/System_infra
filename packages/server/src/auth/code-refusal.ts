// One refusal for every emailed code that is not taken, on the routes that mail a code to a known
// address only (setting a password; the staff sign-in). There an unknown address has no stored
// code, so it is refused as a wrong code each time, while a known one that asked for a code was
// told apart: "expired" once the code was old, and 403 "too many attempts" after the last try.
//
// On the answer, not in the library's after hook: a hook changes the body of a refusal but not
// its status, which would tell the same.

/** The library's codes that only an address with a stored code is given. */
const TELLING: ReadonlySet<unknown> = new Set(['OTP_EXPIRED', 'TOO_MANY_ATTEMPTS']);
/** The library's refusal of a wrong code, byte for byte. */
const WRONG_CODE = JSON.stringify({ message: 'Invalid OTP', code: 'INVALID_OTP' });

/**
 * `answer` of the sign-in handler to `request`; on `route` (a path under the handler's base) a
 * refusal that tells of a stored code becomes the one of a wrong code, status and body. The tries
 * are counted and the code is spent as before.
 */
export async function sameCodeRefusal(
  request: Request,
  route: string,
  answer: Response,
): Promise<Response> {
  if (answer.ok || !new URL(request.url).pathname.replace(/\/+$/, '').endsWith(route)) {
    return answer;
  }
  const body = (await answer
    .clone()
    .json()
    .catch(() => null)) as { code?: unknown } | null;
  if (!TELLING.has(body?.code)) return answer;
  return new Response(WRONG_CODE, { status: 400, headers: answer.headers });
}
