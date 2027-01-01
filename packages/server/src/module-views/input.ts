// What a view answers when its input is refused (autobuild/SPEC.md Q60.20): `VALIDATION` with the
// place and the code of each fault, where oRPC by itself answers `BAD_REQUEST`. The handler is not
// called. It is done on the router of the views and not in the request path, so that the request
// path and the assistant's door (`../assistant/run.ts`) give the same answer and every other
// procedure keeps the one it has.
import { ERRORS } from '@erp/api-contract';
import { type AnyRouter, ORPCError, os, ValidationError } from '@orpc/server';

/** The issues as the contract has them: never a message, which may quote what was sent. */
function issuesOf(error: ValidationError): { path: string; code: string }[] {
  return error.issues.map((issue) => {
    const code = 'code' in issue && typeof issue.code === 'string' ? issue.code : 'invalid';
    return {
      path: (issue.path ?? [])
        .map((part) => String(typeof part === 'object' ? part.key : part))
        .join('.'),
      // A rule of our own is told by the short token that is its message (`f` of
      // @erp/settings-registry, and `too_large`).
      code: code === 'custom' && /^[a-z]+(_[a-z]+)*$/.test(issue.message) ? issue.message : code,
    };
  });
}

/** Runs before the input is checked, because it stands on the router and not on the procedure. */
const refusedInput = os.middleware(async ({ next }, input: unknown) => {
  try {
    return await next();
  } catch (error) {
    // Only the refusal of this input: a procedure the handler calls keeps its own.
    if (
      !(error instanceof ORPCError) ||
      error.code !== 'BAD_REQUEST' ||
      !(error.cause instanceof ValidationError) ||
      error.cause.data !== input
    ) {
      throw error;
    }
    const { status, message } = ERRORS.VALIDATION;
    throw new ORPCError('VALIDATION', {
      defined: true,
      status,
      message,
      data: { issues: issuesOf(error.cause) },
    });
  }
});

/** The handlers of views, each answering `VALIDATION` for a refused input. */
export function viewRouter<const T extends AnyRouter>(group: T): T {
  // The handlers keep their types: the middleware adds nothing to the context or the answer.
  return os.use(refusedInput).router(group) as unknown as T;
}
