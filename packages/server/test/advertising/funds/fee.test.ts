/** Our fee: the arithmetic, which percentage holds, and the tenant's own value (Q41.506). */
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  ForbiddenError,
  getTenantDb,
  OUTBOX_SOURCE,
  type PlatformApi,
  platformApi,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { readFunding } from '../../../src/advertising/funds/book.ts';
import {
  feeOf,
  feeOfTenant,
  resolveFee,
  setFeeOverride,
} from '../../../src/advertising/funds/index.ts';

const staff = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });
/** The platform with this fee on the plan `planKey`; every other plan has none. */
const withPlanFee = (planKey: string, feeBp: number | null): { platform: PlatformApi } => ({
  platform: {
    ...platformApi(),
    ads_fee_of: async (asked) => (asked === planKey ? feeBp : null),
  },
});
const auditOf = (tenantId: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query(
      `select a.actor_user_id, a.actor_staff_id, a.object_kind, a.object_id, a.detail
         from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'advertising.funds.fee_override' order by a.at, a.id`,
      [tenantId],
    ),
  );

describe('fee: resolving', () => {
  it.each([
    ['the tenant has its own', 700, 1500, { feeBp: 700, source: 'tenant' }],
    ['only the tenant has one', 700, null, { feeBp: 700, source: 'tenant' }],
    ['only the plan has one', null, 1500, { feeBp: 1500, source: 'plan' }],
    ['neither has one', null, null, null],
    ['the tenant has 0', 0, 1500, { feeBp: 0, source: 'tenant' }],
    ['the tenant has 0, the plan none', 0, null, { feeBp: 0, source: 'tenant' }],
    ['the plan has 0', null, 0, { feeBp: 0, source: 'plan' }],
  ] as const)('%s', (_name, overrideBp, planBp, expected) => {
    expect(resolveFee(overrideBp, planBp)).toEqual(expected);
  });

  it.each([
    [100_000, 1500, 15_000],
    [100_000, 0, 0],
    [0, 1500, 0],
    [12_345, 10_000, 12_345],
    // 0.5 and 1.5: away from zero, on both sides of it.
    [1, 5000, 1],
    [3, 5000, 2],
    [-1, 5000, -1],
    [-3, 5000, -2],
    // Just under and just over a half.
    [1, 4999, 0],
    [1, 5001, 1],
    [-1, 4999, 0],
    [-1, 5001, -1],
    [333, 1500, 50],
  ])('the fee on %i at %i basis points is %i', (mediaMinor, feeBp, expected) => {
    expect(feeOf(mediaMinor, feeBp)).toBe(expected);
  });

  it.each([
    [1, 900_719_925_474n],
    [3333, 3_002_099_511_605_172n],
    [5000, 4_503_599_627_370_496n],
    [9999, 9_006_298_534_815_517n],
    [10_000, 9_007_199_254_740_991n],
  ])('the largest safe amount at %i basis points is exact', (feeBp, expected) => {
    expect(BigInt(feeOf(Number.MAX_SAFE_INTEGER, feeBp))).toBe(expected);
    expect(BigInt(feeOf(-Number.MAX_SAFE_INTEGER, feeBp))).toBe(-expected);
  });

  it('a percentage or an amount that cannot be is refused', () => {
    for (const feeBp of [-1, 10_001, 1.5, Number.NaN]) {
      expect(() => feeOf(100, feeBp), String(feeBp)).toThrow(RangeError);
    }
    for (const mediaMinor of [0.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN]) {
      expect(() => feeOf(mediaMinor, 1500), String(mediaMinor)).toThrow(RangeError);
    }
  });

  it('of a tenant: its own, else its plan’s, else none; 0 at either level is a value', async () => {
    const { tenantId } = await createTestTenant();
    const other = await createTestTenant();
    const db = getTenantDb(tenantId);
    const planKey = (await platformApi().tenant_runtime(tenantId))?.planKey as string;
    const plan = (feeBp: number | null) => withPlanFee(planKey, feeBp);

    expect(await feeOfTenant(db, plan(null))).toBeNull();
    // Reading makes no funding row.
    expect(await db.read(readFunding)).toBeNull();
    expect(await feeOfTenant(db, plan(1500))).toEqual({ feeBp: 1500, source: 'plan' });
    expect(await feeOfTenant(db, plan(0))).toEqual({ feeBp: 0, source: 'plan' });

    await setFeeOverride(db, staff(), 0);
    expect(await feeOfTenant(db, plan(1500))).toEqual({ feeBp: 0, source: 'tenant' });
    await setFeeOverride(db, staff(), 700);
    expect(await feeOfTenant(db, plan(1500))).toEqual({ feeBp: 700, source: 'tenant' });
    // Another tenant of the same plan is not touched.
    expect(await feeOfTenant(getTenantDb(other.tenantId), plan(1500))).toEqual({
      feeBp: 1500,
      source: 'plan',
    });
    await setFeeOverride(db, staff(), null);
    expect(await feeOfTenant(db, plan(1500))).toEqual({ feeBp: 1500, source: 'plan' });
    expect(await feeOfTenant(db, plan(null))).toBeNull();
  });

  it('the override makes the missing row and is audited with the staff id, before and after', async () => {
    const { tenantId } = await createTestTenant();
    const db = getTenantDb(tenantId);
    const [first, second] = [staff(), staff()];
    await setFeeOverride(db, first, 0);
    expect(await db.read(readFunding)).toMatchObject({ feeBpOverride: 0, budgetMinor: null });
    await setFeeOverride(db, second, null);
    expect(await db.read(readFunding)).toMatchObject({ feeBpOverride: null });

    const row = (actor: Actor, before: number | null, after: number | null) => ({
      actor_user_id: null,
      actor_staff_id: actor.staffId,
      object_kind: 'ads_funding',
      object_id: tenantId,
      detail: { changes: { feeBp: [before, after] } },
    });
    expect(await auditOf(tenantId)).toEqual([row(first, null, 0), row(second, 0, null)]);
    // The event names what changed, never the percentage.
    const events = await db.read((tx) =>
      tx.query(
        `select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = 'advertising.funds.updated'`,
        [tenantId],
      ),
    );
    expect(events).toEqual([
      { payload: { what: 'fee_override' } },
      { payload: { what: 'fee_override' } },
    ]);
  });

  it('an override by a user, or with a bad number, is refused and writes nothing', async () => {
    const { tenantId } = await createTestTenant();
    const db = getTenantDb(tenantId);
    const user: Actor = { userId: newId(), staffId: null, requestId: newId() };
    await expect(setFeeOverride(db, user, 0)).rejects.toThrow(ForbiddenError);
    for (const feeBp of [-1, 10_001, 1.5]) {
      await expect(setFeeOverride(db, staff(), feeBp)).rejects.toThrow(RangeError);
    }
    expect(await db.read(readFunding)).toBeNull();
    expect(await auditOf(tenantId)).toEqual([]);
  });
});
