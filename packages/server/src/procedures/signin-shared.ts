// What the procedures of `signin` share (`signin.ts`, `signin-network.ts`): the issues of a
// refused input, the stale version of a form, the contract error for it and for what the sign-in
// library refused, and the step-up of design 2.7.
import { assertFreshSignIn, MemberError, SIGNIN_FRESH_SECONDS } from '../auth/index.ts';
import type { TenantContext } from '../middleware/context.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

export interface Issue {
  path: string;
  code: string;
}

/** The version the caller read is no longer the stored one. */
export class StaleVersion extends Error {}

/** The contract error for what the sign-in library refused; else rethrown. */
export async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof StaleVersion) throw raise.CONFLICT?.({ data: { reason: 'version' } });
    if (error instanceof MemberError) {
      if (error.reason === 'forbidden') throw raise.FORBIDDEN?.();
      throw raise.NOT_FOUND?.();
    }
    throw error;
  }
}

/**
 * Throws `SIGNIN_REQUIRED` (`reason: 'fresh'`) for a sign-in older than `SIGNIN_FRESH_SECONDS`;
 * an absent sign-in time (a context without a sign-in) is stale.
 */
export function assertFreshAdmin(t: TenantContext): void {
  assertFreshSignIn(
    { authenticatedAt: t.session.authenticatedAt ?? new Date(0) },
    SIGNIN_FRESH_SECONDS,
  );
}
