// The sign-out of both library instances (client and staff). Whoever signs out on a shared device must
// be able to rely on the answer: a refused or silently failed sign-out leaves them signed in for the
// next person. So:
//
// - a sign-out is never refused for a count of requests (`SIGN_OUT_UNCOUNTED` in `customRules`): one
//   count for each client address would let anybody behind the same address make the server refuse
//   everybody's. There is nothing to count: without a session cookie this server signed the library
//   answers without a statement, and with one the request ends that session;
// - the session is ended here, before the library, whose own route logs a failed deletion and answers
//   with success all the same. Here the failure is the answer (500, or 503 by ./unavailable.ts), and
//   the cookie stays, so the page can say so and try again.

export const SIGN_OUT_PATH = '/sign-out';

/** The entry of `rateLimit.customRules`: the sign-out has no count. */
export const SIGN_OUT_UNCOUNTED = { [SIGN_OUT_PATH]: false } as const;

/** What `endOwnSession` reads of the library's endpoint context. */
interface SignOutContext {
  path?: string;
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>;
  context: {
    secret: string;
    authCookies: { sessionToken: { name: string } };
  };
}

/**
 * Before the library, on `/sign-out`: ends the session of the request's own cookie with `end`, or
 * throws. The client's `end` is `signin_sign_out`: with the session goes the whole sign-in of that
 * browser, the one at the platform address and every workspace opened from it, so that nothing leads
 * the next person back in. Other browsers of the person stay signed in.
 */
export async function endOwnSession(
  ctx: unknown,
  end: (token: string) => Promise<unknown>,
): Promise<void> {
  const { path, context, getSignedCookie } = ctx as SignOutContext;
  if (path !== SIGN_OUT_PATH) return;
  const token = await getSignedCookie(context.authCookies.sessionToken.name, context.secret);
  if (token) await end(token);
}
