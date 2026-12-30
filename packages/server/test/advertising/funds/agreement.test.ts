/** What a person agreed to, and the percentage a charge may use (Q41.507). */
import { type Actor, AUDIT_LOG_SOURCE, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { chargeableFee, recordAgreement } from '../../../src/advertising/funds/agreement.ts';
import { readFunding } from '../../../src/advertising/funds/book.ts';
import { changeFunds, fundsActor } from '../../../src/advertising/funds/deps.ts';
import { type FundsRig, type FundsTenant, fundsRig, START } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterAll(async () => {
  await rig.close();
});

const agree = ({ db }: FundsTenant, actor: Actor, feeBp: number, budgetMinor: number, at = START) =>
  changeFunds(db, actor, {
    action: 'advertising.funds.agreed',
    apply: (tx) => recordAgreement(tx, actor, { feeBp, budgetMinor }, at),
    audit: (changes) => ({ changes: { ...changes } }),
  });
const fundingOf = ({ db }: FundsTenant) => db.read((tx) => readFunding(tx));

describe('agreement', () => {
  it('is recorded with person, time, percentage and budget, and an audit row', async () => {
    const tenant = await rig.tenant();
    await agree(tenant, tenant.actor(), 1_500, 100_000);
    const later = new Date('2026-12-20T08:00:00Z');
    await agree(tenant, tenant.actor(), 1_800, 250_000, later);
    expect(await fundingOf(tenant)).toMatchObject({
      agreedAt: later,
      agreedBy: tenant.userId,
      agreedFeeBp: 1_800,
      agreedBudgetMinor: 250_000,
    });
    const audit = await getTenantDb(tenant.tenantId, 'admin').read((tx) =>
      tx.query(
        `select actor_user_id, detail from ${AUDIT_LOG_SOURCE} a
          where tenant_id = $1::uuid and action = 'advertising.funds.agreed' order by id`,
        [tenant.tenantId],
      ),
    );
    expect(audit).toEqual([
      {
        actor_user_id: tenant.userId,
        detail: { changes: { agreedFeeBp: [null, 1_500], agreedBudgetMinor: [null, 100_000] } },
      },
      {
        actor_user_id: tenant.userId,
        detail: {
          changes: { agreedFeeBp: [1_500, 1_800], agreedBudgetMinor: [100_000, 250_000] },
        },
      },
    ]);
  });

  it('is refused without a person of the tenant: the system, staff, staff in its workspace', async () => {
    const tenant = await rig.tenant();
    const staffId = newId();
    for (const actor of [
      fundsActor(),
      { userId: null, staffId, requestId: newId() },
      { ...tenant.actor(), staffId },
    ]) {
      await expect(agree(tenant, actor, 1_500, 100_000)).rejects.toMatchObject({
        name: 'FundsError',
        code: 'agreement_missing',
      });
    }
    expect(await fundingOf(tenant)).toMatchObject({ agreedAt: null, agreedFeeBp: null });
  });

  it('a higher fee waits for a new agreement, a lower one holds at once', async () => {
    const tenant = await rig.tenant();
    const feeFor = async (currentBp: number | null) => {
      const funding = await fundingOf(tenant);
      if (!funding) throw new Error('no funding row');
      return chargeableFee(funding, currentBp);
    };
    expect(await feeFor(1_500)).toBeNull();
    await agree(tenant, tenant.actor(), 1_500, 100_000);
    expect(await feeFor(1_800)).toBe(1_500);
    expect(await feeFor(1_500)).toBe(1_500);
    expect(await feeFor(1_000)).toBe(1_000);
    expect(await feeFor(0)).toBe(0);
    expect(await feeFor(null)).toBeNull();
    await agree(tenant, tenant.actor(), 1_800, 100_000);
    expect(await feeFor(1_800)).toBe(1_800);
    await agree(tenant, tenant.actor(), 0, 100_000);
    expect(await feeFor(1_800)).toBe(0);
  });
});
