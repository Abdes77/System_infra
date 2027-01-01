// The sign-out of both library instances (client and staff). Whoever signs out on a shared device must
// be able to rely on the answer: a refused or silently failed sign-out leaves them signed in for the
// next person. So:
//
// - a sign-out is never refused for a count of requests (`SIGN_OUT_UNCOUNTED` in `customRules`): one
//   count for each client address would let anybody behind the same address make the server refuse
//   everybody's. Without a session cookie this server signed the library answers without a statement;
//   with one the request ends that session, or costs its owner one read of it (409 below);
// - the session is ended here, before the library, whose own route logs a failed deletion and answers
//   with success all the same. Here the failure is the answer (500, or 503 by ./unavailable.ts), and
//   the cookie stays, so the page can say so and try again;
// - a page may name the sign-in it is for, by its person and by how long ago it was asked (`SIGN_OUT_OF`,
//   `SIGN_OUT_ASKED_AGO`). No other is ended: the answer is then 409 `ANOTHER_SESSION`, and the cookie
//   stays. Both only ever hold a sign-out back; without them it ends the cookie's session.
import { APIError } from 'better-auth/api';

export const SIGN_OUT_PATH = '/sign-out';

/** The entry of `rateLimit.customRules`: the sign-out has no count. */
export const SIGN_OUT_UNCOUNTED = { [SIGN_OUT_PATH]: false } as const;

/** The id of the user whose sign-in the page ends. */
export const SIGN_OUT_OF = 'x-erp-sign-out-of';
/** Milliseconds since the person asked for it; sent with every try but the first. */
export const SIGN_OUT_ASKED_AGO = 'x-erp-sign-out-asked-ago';
/** The `code` of the 409 when the cookie is of another sign-in than the one that was to end. */
export const ANOTHER_SESSION = 'ANOTHER_SESSION';

/** What `endOwnSession` reads of the library's endpoint context. */
interface SignOutContext {
  path?: string;
  request?: Request | undefined;
  headers?: Headers | undefined;
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>;
  context: {
    secret: string;
    authCookies: { sessionToken: { name: string } };
    internalAdapter: {
      findSession(token: string): Promise<{
        session: { userId: string; createdAt: Date | string };
      } | null>;
    };
  };
}

/** Whether the session of `token` is another sign-in than the one the request says it ends. */
async function isAnother(ctx: SignOutContext, token: string): Promise<boolean> {
  const headers = ctx.request?.headers ?? ctx.headers;
  const of = headers?.get(SIGN_OUT_OF);
  const ago = headers?.get(SIGN_OUT_ASKED_AGO);
  const askedAt = ago && /^\d{1,12}$/.test(ago) ? Date.now() - Number(ago) : null;
  if (!of && askedAt === null) return false;
  const session = (await ctx.context.internalAdapter.findSession(token))?.session;
  if (!session) return false;
  if (of && session.userId !== of) return true;
  return askedAt !== null && new Date(session.createdAt).getTime() > askedAt;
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
  if (!token) return;
  // The token found here is the one that is ended: nobody can come in between.
  if (await isAnother(ctx as SignOutContext, token)) {
    throw new APIError('CONFLICT', { message: 'another sign-in', code: ANOTHER_SESSION });
  }
  await end(token);
}
