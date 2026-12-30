// A restore never brings back an old ledger of prepaid advertising money (track TADY): what was paid,
// spent and given back since the point stands, and so do the charges and refunds at Stripe it names. A
// ledger of the past would pay the same money back a second time, or forget money we hold. One capture
// (tag `admin-restore-funds`), one dry run, one real run.
import { type SqlRunner, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant, tenantState } from './swap-support.ts';

const kit = restoreKit('admin-restore-funds');
const HOOK_MS = 120_000;
const CASE_MS = 180_000;
const TABLES = ['ads_charges', 'ads_funding', 'ads_funds', 'ads_refunds'];
const charge = newId();

let staff: RestoreStaff;
let t: RestoreTestTenant;
let at: Date;
let ahead = 0;

type Query = SqlRunner['query'];
const book = (q: Query, key: string, kind: string, media: number) =>
  q(
    `insert into tenant.ads_funds
       (tenant_id, id, source_key, kind, media_minor, fee_minor, tax_minor, currency, charge_id)
     values ($1::uuid, $2::uuid, $3, $4, $5, 0, 0, 'EUR', $6::uuid)`,
    [t.tenantId, newId(), key, kind, media, charge],
  );
/** The rows of the four tables: key to `xmin` and hash, so a row written anew differs too. */
const money = async () =>
  [...(await tenantState(t.tenantId))]
    .filter(([key]) => TABLES.includes(key.split('|')[0] as string))
    .map(([key, row]) => [key, row.print])
    .sort();
const left = () =>
  onTenant(t.tenantId, async (q) => {
    const [row] = await q(
      'select sum(media_minor)::int as n from tenant.ads_funds where tenant_id = $1::uuid',
      [t.tenantId],
    );
    return row?.n;
  });

async function runToEnd(runId: string) {
  for (let n = 0; n < 20; n++) {
    ahead += 61_000;
    const offset = ahead;
    const res = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (res.done || res.state === 'needs_command') break;
  }
  const run = await loadRestoreRun(runId);
  expect([run?.state, run?.errorCode]).toEqual(['done', null]);
  return run as NonNullable<typeof run>;
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, t] = await Promise.all([restoreStaffOwner(), seedRestoreTenant('ad')]);
  await onTenant(t.tenantId, async (query) => {
    const q = query as Query;
    await q(
      `insert into tenant.ads_funding (tenant_id, budget_minor, wanted_minor, currency, renew)
       values ($1::uuid, 100000, 100000, 'EUR', true)`,
      [t.tenantId],
    );
    await q(
      `insert into tenant.ads_charges (tenant_id, id, purpose, period, through_month, budget_minor,
         media_minor, fee_minor, fee_bp, tax_minor, currency, stripe_invoice_id, state, paid_at)
       values ($1::uuid, $2::uuid, 'first', '2026-12', '2026-12', 100000, 100000, 0, 0, 0, 'EUR',
         'in_restore', 'paid', now())`,
      [t.tenantId, charge],
    );
    await book(q, 'paid:in_restore', 'received', 100_000);
  });
  const now = Date.now();
  at = new Date(now - 150_000);
  await kit.capture(new Date(now - 180_000));
  // Since the point: spent, stopped, and the rest given back.
  await onTenant(t.tenantId, async (query) => {
    const q = query as Query;
    await book(q, 'spend:act_1:2026-12-10', 'spent', -30_000);
    await q(
      `update tenant.ads_funding set renew = false, budget_minor = null, wanted_minor = null,
         stopped_at = now() where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    await q(
      `insert into tenant.ads_refunds (tenant_id, id, charge_id, media_minor, fee_minor, tax_minor,
         currency, cause, via, refund_minor, credit_minor, state, stripe_credit_note_id,
         stripe_refund_id)
       values ($1::uuid, $2::uuid, $3::uuid, 70000, 0, 0, 'EUR', 'stopped', 'credit_note', 70000, 0,
         'done', 'cn_restore', 're_restore')`,
      [t.tenantId, newId(), charge],
    );
    await book(q, 'refund:restore', 'refunded', -70_000);
  });
}, HOOK_MS);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

it('all four tables are kept', () => {
  for (const table of TABLES) {
    expect(TENANT_TABLES[table as keyof typeof TENANT_TABLES], table).toMatchObject({
      restore: 'keep',
    });
  }
});

it(
  'back to a point before the money was spent and given back: the ledger stays as it is now',
  async () => {
    const before = await money();
    expect(before).toHaveLength(6);
    expect(await left()).toBe(0);
    const { runId: dryId } = await requestRun(
      { tenantId: t.tenantId, at: at.toISOString(), reason: 'advertising money test' },
      staff.actor(),
      { source: kit.source },
    );
    const dry = await runToEnd(dryId);
    const { runId } = await requestRun(
      { previewRunId: dry.id, confirmSubdomain: t.subdomain },
      staff.actor(),
      { source: kit.source },
    );
    await runToEnd(runId);
    expect(await money()).toEqual(before);
    expect(await left()).toBe(0);
  },
  CASE_MS,
);
