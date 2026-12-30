// T06BS09, the sweep run often (docs/design/part-06.md 3.3 and 4.3 "Background"; Q6.43, Q6.44;
// KB3 at small size, the full size is T06BS12's): ten sweeps on five tenants mail each notice
// once; a claim that is never sent is claimed again after an hour (`claimed_at` moved back as the
// migrator), at most twice; a job that stopped between the send and `billing_notice_sent` (the
// mail went out with its key, the notice stayed unsent) is claimed again after an hour and the
// next job mails nothing: exactly one mail per notice and recipient. Left out of `pnpm verify`;
// `ERP_SLOW_TESTS=1` runs it. The sweep runs on a narrowed platform (`advance-support.ts`).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { billingAdvanceMemory, runBillingAdvance } from '../../src/billing/advance-job.ts';
import { registerServerJobs } from '../../src/index.ts';
import { BILLING_NOTICE_JOB } from '../../src/jobs/billing-notice.ts';
import {
  adminTenant,
  type BillingTenant,
  billingUserTenant,
  dayOf,
  daysAgo,
  FULL_BUDGET,
  holdSweep,
  narrowedPlatform,
  noticesOf,
  platformSql,
  setBilling,
  sweepClock,
  usePolicy,
} from './advance-support.ts';

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-billing-advance-slow-'));
delete process.env.RESEND_API_KEY;

/** Five overdue tenants: four with a person responsible for payment, one with two admins. */
let tenants: BillingTenant[];
let own: string[];
let clock: Awaited<ReturnType<typeof sweepClock>>;
let started: number;

/** The recipients of a tenant's mail: the owner, or the admins (every user but the viewer). */
const recipientsOf = (t: BillingTenant): string[] =>
  t.emails.length === 1 ? t.emails : t.emails.slice(0, -1);

/** One run of the sweep with a fresh memory; then the jobs of `jobsOf` (default all of the file). */
async function sweep(jobsOf: readonly string[] = own) {
  const result = await runBillingAdvance(FULL_BUDGET, {
    now: () => clock.next(),
    platform: narrowedPlatform(own),
    memory: billingAdvanceMemory(),
  });
  expect(result, 'the sweep ran').not.toBeNull();
  if (jobsOf.length > 0) {
    const ran = await runJobsUntilIdle({ tenantIds: [...jobsOf] });
    for (const r of ran.filter((x) => x.job === BILLING_NOTICE_JOB)) expect(r.outcome).toBe('done');
  }
  return result as NonNullable<typeof result>;
}

/** Moves the claims of `tenantId` without `sent_at` two hours back, as the migrator. */
const ageClaims = (tenantId: string) =>
  platformSql(
    `update platform.billing_notices set claimed_at = claimed_at - interval '2 hours'
      where tenant_id = $1::uuid and sent_at is null`,
    [tenantId],
  );

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  tenants = await Promise.all([
    billingUserTenant('bss1'),
    billingUserTenant('bss2'),
    billingUserTenant('bss3'),
    billingUserTenant('bss4'),
    adminTenant('bss5', 2),
  ]);
  own = tenants.map((t) => t.tenantId);
  await usePolicy(own);
}, 120_000);

// Seeded first: the other files that sweep wait only for this one's sweeps.
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdSweep();
  clock = await sweepClock();
  started = Date.now();
}, 120_000);

afterAll(async () => {
  try {
    await closeJobsHarness();
    if (own) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [own]);
        await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [own]);
      });
      for (const tenantId of own) await setBilling(tenantId, {});
    }
    resetJobs();
  } finally {
    await release?.();
  }
}, 60_000);

describe('billing-advance run often', () => {
  it('ten sweeps on five tenants mail each notice once, to each recipient', async () => {
    const since = daysAgo(0);
    for (const t of tenants) await setBilling(t.tenantId, { pastDueSince: since });
    const claims: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const result = await sweep();
      claims.push(...result.claimed.map((n) => `${n.tenantId} ${n.key}`));
    }
    const key = `past_due:${dayOf(since)}:d0`;
    expect(claims.sort()).toEqual(own.map((id) => `${id} ${key}`).sort());
    for (const t of tenants) {
      for (const email of recipientsOf(t)) {
        expect(await readFakeInboxSince(email, started), email).toHaveLength(1);
      }
      expect(await noticesOf(t.tenantId)).toEqual([
        { key, kind: 'payment_failed', attempts: 1, sent: true },
      ]);
    }
    // The viewer of the admin tenant is no recipient.
    const viewer = tenants[4]?.emails.at(-1) as string;
    expect(await readFakeInboxSince(viewer, started)).toEqual([]);
  }, 120_000);

  it('a claim never sent is claimed again after an hour, at most twice; the jobs then mail it once', async () => {
    const t = tenants[0] as BillingTenant;
    const since = daysAgo(3);
    await setBilling(t.tenantId, { pastDueSince: since });
    const key = `past_due:${dayOf(since)}:d3`;
    const from = Date.now();
    const others = own.filter((id) => id !== t.tenantId);
    // Its jobs are held back: the claim stays without `sent_at`.
    const claimed: string[][] = [];
    for (let i = 0; i < 4; i += 1) {
      const result = await sweep(others);
      claimed.push(result.claimed.filter((n) => n.tenantId === t.tenantId).map((n) => n.key));
      await ageClaims(t.tenantId);
    }
    expect(claimed).toEqual([[key], [key], [key], []]);
    expect((await noticesOf(t.tenantId)).find((n) => n.key === key)).toMatchObject({
      attempts: 3,
      sent: false,
    });
    // Three events wait; their jobs mail once (the key of the mail) and mark the notice sent.
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === BILLING_NOTICE_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
      'done',
    ]);
    expect(await readFakeInboxSince(t.emails[0] as string, from)).toHaveLength(1);
    expect((await noticesOf(t.tenantId)).find((n) => n.key === key)?.sent).toBe(true);
    // Sent: no further sweep claims it.
    await ageClaims(t.tenantId);
    expect((await sweep()).claimed).toEqual([]);
  }, 120_000);

  it('a job stopped between the send and billing_notice_sent: claimed again, exactly one mail per notice and recipient', async () => {
    const from = Date.now();
    const since = daysAgo(7);
    for (const t of tenants) await setBilling(t.tenantId, { pastDueSince: since });
    const key = `past_due:${dayOf(since)}:d7`;
    const first = await sweep();
    expect(first.claimed.map((n) => n.key)).toEqual(own.map(() => key));
    // The state a worker leaves when it dies after the mails went out and before
    // `billing_notice_sent`: the mails are in the inbox, the notice is unsent.
    await platformSql(
      `update platform.billing_notices set sent_at = null
        where tenant_id = any($1::uuid[]) and key = $2`,
      [own, key],
    );
    for (const t of tenants) await ageClaims(t.tenantId);
    const again = await sweep();
    expect(again.claimed.map((n) => `${n.tenantId} ${n.key}`).sort()).toEqual(
      own.map((id) => `${id} ${key}`).sort(),
    );
    for (const t of tenants) {
      for (const email of recipientsOf(t)) {
        expect(await readFakeInboxSince(email, from), email).toHaveLength(1);
      }
      expect((await noticesOf(t.tenantId)).find((n) => n.key === key)).toMatchObject({
        attempts: 2,
        sent: true,
      });
    }
  }, 120_000);
});
