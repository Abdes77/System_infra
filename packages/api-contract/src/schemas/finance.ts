// The Zod forms of `finance.*` (docs/design/part-15.md 4.4): the period locks. Days, areas and
// reasons are plain strings here; their rules stay in the server
// (`packages/server/src/finance/periods.ts`), which answers them as `VALIDATION` with a code.
import { z } from 'zod';

/** One lock: the days of the company up to and including `lockedThrough` are closed for `area`. */
export const periodLockSchema = z.object({
  legalEntityId: z.string(),
  area: z.string(),
  lockedThrough: z.string(),
  /** Why it was last reopened; empty after a lock. */
  reason: z.string(),
  version: z.number().int(),
});

/** `finance.periods.list`: every company's locks, or one's; an unknown company has none. */
export const periodsListInputSchema = z
  .strictObject({ legalEntityId: z.string().optional() })
  .optional();
export const periodsListSchema = z.object({
  locks: z.array(periodLockSchema),
  /** What a lock may name: the known areas, then any other the tenant's locks hold. */
  areas: z.array(z.string()),
});

/** `expectedVersion`: the version the caller saw, 0 for "no lock yet"; left out, it is not checked. */
export const periodLockInputSchema = z.strictObject({
  legalEntityId: z.string(),
  area: z.string(),
  through: z.string(),
  expectedVersion: z.number().int().optional(),
});
export const periodReopenInputSchema = z.strictObject({
  legalEntityId: z.string(),
  area: z.string(),
  through: z.string(),
  reason: z.string(),
  expectedVersion: z.number().int(),
});

export type PeriodLockJson = z.infer<typeof periodLockSchema>;
