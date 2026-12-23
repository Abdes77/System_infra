// `finance`: the period locks of the legal entities (docs/design/part-15.md D9 and 4.4), feature
// `finance.periods` (else NOT_FOUND). Every member reads which months are closed; locking and
// reopening need the grant `customize` (else FORBIDDEN).
import { procedure } from '../meta.ts';
import {
  periodLockInputSchema,
  periodLockSchema,
  periodReopenInputSchema,
  periodsListInputSchema,
  periodsListSchema,
} from '../schemas/finance.ts';

const periodsAdmin = {
  feature: 'finance.periods',
  scope: 'tenant',
  grant: 'customize',
} as const;

export const finance = {
  periods: {
    list: procedure({ feature: 'finance.periods', scope: 'tenant', effect: 'read' })
      .input(periodsListInputSchema)
      .output(periodsListSchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is stale. */
    lock: procedure({ ...periodsAdmin, effect: 'change' })
      .input(periodLockInputSchema)
      .output(periodLockSchema),
    /** `NOT_FOUND` when the area of the company has no lock. */
    reopen: procedure({ ...periodsAdmin, effect: 'change' })
      .input(periodReopenInputSchema)
      .output(periodLockSchema),
  },
};
