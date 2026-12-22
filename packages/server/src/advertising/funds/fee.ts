/**
 * Our fee on advertising money (track TADY, Q41.506, contract section 6), in basis points of the
 * media amount. The tenant's own value (`tenant.ads_funding.fee_bp_override`) holds before the one
 * of its plan (`platform.ads_fees`). Null is "not set": nothing can be charged then. 0 is a value:
 * staff chose no fee. Each charge stores the `fee_bp` it used, so a change here reaches none that
 * exists.
 */
import { type Actor, commitChange, ForbiddenError, platformApi, type TenantDb } from '@erp/db';
import { roundHalfAway } from '@erp/money';
import type { BillingDeps } from '../../billing/types.ts';
import { lockFunding, readFunding, saveFunding } from './book.ts';
import { toMinor } from './ledger.ts';

/** The whole amount in basis points: a fee of 100%. */
const WHOLE_BP = 10_000;

/** The percentage that holds for a tenant, and who has it. */
export interface FeeSource {
  feeBp: number;
  source: 'tenant' | 'plan';
}

function checkBp(feeBp: number): void {
  if (!Number.isInteger(feeBp) || feeBp < 0 || feeBp > WHOLE_BP) {
    throw new RangeError(`a fee is a whole number of basis points from 0 to ${WHOLE_BP}`);
  }
}

/** The fee on `mediaMinor`, in whole minor units; half a unit goes away from zero. */
export function feeOf(mediaMinor: number, feeBp: number): number {
  checkBp(feeBp);
  if (!Number.isSafeInteger(mediaMinor)) throw new RangeError('the amount is no safe integer');
  return toMinor(roundHalfAway(BigInt(mediaMinor) * BigInt(feeBp), BigInt(WHOLE_BP)));
}

/** The tenant's own percentage, else its plan's, else null (not set). */
export function resolveFee(overrideBp: number | null, planBp: number | null): FeeSource | null {
  if (overrideBp !== null) return { feeBp: overrideBp, source: 'tenant' };
  if (planBp !== null) return { feeBp: planBp, source: 'plan' };
  return null;
}

/** The percentage that holds for the tenant now; null when neither it nor its plan has one. */
export async function feeOfTenant(
  db: TenantDb,
  deps: Pick<BillingDeps, 'platform'> = {},
): Promise<FeeSource | null> {
  const platform = deps.platform ?? platformApi();
  const funding = await db.read(readFunding);
  const runtime = await platform.tenant_runtime(db.tenantId);
  const planBp = runtime ? await platform.ads_fee_of(runtime.planKey) : null;
  return resolveFee(funding?.feeBpOverride ?? null, planBp);
}

/**
 * Gives the tenant its own percentage; null returns it to its plan's. Staff only: a tenant never
 * sets what it pays us, so an actor without a staff id is refused.
 */
export async function setFeeOverride(
  db: TenantDb,
  actor: Actor,
  feeBp: number | null,
): Promise<void> {
  await commitChange(db, {
    actor,
    action: 'advertising.funds.fee_override',
    object: { kind: 'ads_funding', id: db.tenantId },
    authorize: async () => {
      if (!actor.staffId) throw new ForbiddenError('only staff set the advertising fee');
    },
    validate: async () => {
      if (feeBp !== null) checkBp(feeBp);
    },
    apply: async (tx) => {
      const { feeBpOverride: before } = await lockFunding(tx);
      await saveFunding(tx, { feeBpOverride: feeBp });
      return before;
    },
    audit: (before) => ({ changes: { feeBp: [before, feeBp] } }),
    events: () => [{ topic: 'advertising.funds.updated', payload: { what: 'fee_override' } }],
  });
}
