/**
 * What a person of the tenant agreed to (track TADY, Q41.507): later charges without asking again,
 * up to a percentage and a monthly budget. Without an agreement nothing is charged.
 */
import type { Actor, TenantWriteTx } from '@erp/db';
import { type FundingRow, lockFunding, saveFunding } from './book.ts';
import { FundsError } from './deps.ts';

/** What changed, before and after, for the audit row of the caller's change. */
export interface AgreementChange {
  agreedFeeBp: [before: number | null, after: number];
  agreedBudgetMinor: [before: number | null, after: number];
}

/**
 * Records that this person agrees, in the caller's change, whose audit row names the person; the
 * answer belongs in its details. Neither the system nor staff can agree for a tenant.
 */
export async function recordAgreement(
  tx: TenantWriteTx,
  actor: Actor,
  { feeBp, budgetMinor }: { feeBp: number; budgetMinor: number },
  now: Date,
): Promise<AgreementChange> {
  if (!actor.userId || actor.staffId) throw new FundsError('agreement_missing');
  const before = await lockFunding(tx);
  await saveFunding(tx, {
    agreedAt: now,
    agreedBy: actor.userId,
    agreedFeeBp: feeBp,
    agreedBudgetMinor: budgetMinor,
  });
  return {
    agreedFeeBp: [before.agreedFeeBp, feeBp],
    agreedBudgetMinor: [before.agreedBudgetMinor, budgetMinor],
  };
}

/**
 * The percentage a charge made now may use: the lower of the agreed and the current one, so a
 * higher fee waits for a new agreement and a lower one holds at once. Null: nothing may be charged,
 * because nobody agreed or no fee is set.
 */
export function chargeableFee(
  { agreedAt, agreedFeeBp }: Pick<FundingRow, 'agreedAt' | 'agreedFeeBp'>,
  currentBp: number | null,
): number | null {
  if (agreedAt === null || agreedFeeBp === null || currentBp === null) return null;
  return Math.min(agreedFeeBp, currentBp);
}
