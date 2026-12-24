// `finance` (docs/design/part-15.md 4.4): the period locks of the legal entities. The request path
// has already checked the feature `finance.periods` (else NOT_FOUND) and, for the two changes, the
// grant `customize` (else FORBIDDEN) from the procedure's `meta`. The handlers only map: the rules
// live in `../finance/periods.ts`, and what those refuse becomes the contract's code (`VALIDATION`
// with issues, `CONFLICT` with `reason`, `NOT_FOUND`), as `money.*` does.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import {
  areasOf,
  lockPeriod,
  type PeriodCallContext,
  PeriodConflict,
  type PeriodLock,
  PeriodNotFound,
  periodLocks,
  reopenPeriod,
} from '../finance/periods.ts';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the lock of `periods.ts` fits `periodLockSchema`. */
const lockJson = (lock: PeriodLock): schemas.PeriodLockJson => lock;

function callContext(context: RequestContext): PeriodCallContext {
  const t = tenantContext(context);
  return { db: t.db, actor: t.actor };
}

/** Runs a handler and raises the contract error for what the period functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof PeriodNotFound) throw raise.NOT_FOUND?.();
    if (error instanceof PeriodConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const finance = {
  periods: {
    list: impl.finance.periods.list.handler(async ({ input, context }) => {
      const { db } = callContext(context);
      const all = await periodLocks(db);
      const entityId = input?.legalEntityId;
      const locks = entityId === undefined ? all : await periodLocks(db, entityId);
      return { locks: locks.map(lockJson), areas: areasOf(all) };
    }),

    lock: impl.finance.periods.lock.handler(({ input, context, errors }) =>
      mapped(errors, async () => lockJson(await lockPeriod(callContext(context), input))),
    ),

    reopen: impl.finance.periods.reopen.handler(({ input, context, errors }) =>
      mapped(errors, async () => lockJson(await reopenPeriod(callContext(context), input))),
    ),
  },
};
