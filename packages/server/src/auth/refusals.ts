// What the sign-in library refused as the codes of `@erp/api-contract`: for `members.*` and for the
// module views, which refuse as the procedure they stand for does.
import { ForbiddenError, ValidationError } from '@erp/db';
import { MemberError } from './index.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The contract error for what the sign-in library or the role store refused; else rethrown. */
export async function mappedMember<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof MemberError) {
      if (error.reason === 'forbidden') throw raise.FORBIDDEN?.();
      if (error.reason === 'not_found') throw raise.NOT_FOUND?.();
      throw raise.VALIDATION?.({
        data: { issues: [{ path: error.field, code: error.code }] },
      });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    if (error instanceof ForbiddenError) throw raise.FORBIDDEN?.();
    throw error;
  }
}
