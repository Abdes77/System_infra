// T06BS09: the billing sweep `billing-advance` and the job `billing.notice` (docs/design/part-06.md
// 3.3 and 4.3 "Background"; Q6.38 closing part, Q6.43, Q6.44). One sweep stores the computed
// billing states, closes a card-less trial whose read-only time is over (a failed payment never
// closes a tenant) and drops this process's cached tenant states; it runs at most once in ten
// minutes, also across two processes (two memories, one cursor). Each due notice (reminder days 0,
// 3, 7 and 12; seven and one day before a trial ends; entering `restricted`, `shut`, `closed`) is
// mailed once, with the texts of the catalog `billingMail`, to the person responsible for payment
// or, without one, to the admins; a notice paid meanwhile is marked sent without a mail; a closed
// trial tenant gets its `closed` mail without a link. The sweep runs on a narrowed platform and
// every assertion is on this file's tenants only (`advance-support.ts`).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince, type StoredEmail } from '../../src/adapters/email.ts';
import {
  BILLING_ADVANCE_JOB,
  billingAdvanceJob,
  billingAdvanceMemory,
  runBillingAdvance,
} from '../../src/billing/advance-job.ts';
import { billingChanges } from '../../src/billing/index.ts';
import { jobs } from '../../src/cron.ts';
import { billingNoticeMessage, emailText } from '../../src/emails/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { BILLING_NOTICE_JOB, noticeOf } from '../../src/jobs/billing-notice.ts';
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
  storedOf,
  sweepClock,
  usePolicy,
} from './advance-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-billing-advance-'));
delete process.env.RESEND_API_KEY;

const KINDS = ['payment_failed', 'trial_ending', 'restricted', 'shut', 'closed'] as const;
type Kind = (typeof KINDS)[number];
const subjectOf = (kind: Kind, workspace: string) =>
  emailText(`billingMail.${kind}.subject`, 'en', { workspace });

/** Overdue: its owner is responsible for payment. */
let p: BillingTenant;
/** A card-less trial: no one responsible for payment, one admin and one viewer. */
let t: BillingTenant;
let own: string[];
let clock: Awaited<ReturnType<typeof sweepClock>>;

/** One run of the sweep (a fresh memory unless given), then this file's tenants' jobs. */
async function sweep(memory = billingAdvanceMemory()) {
  const startedAt = Date.now();
  const result = await runBillingAdvance(FULL_BUDGET, {
    now: () => clock.next(),
    platform: narrowedPlatform(own),
    memory,
  });
  expect(result, 'the sweep ran').not.toBeNull();
  const ran = await runJobsUntilIdle({ tenantIds: own });
  // The queue skips the jobs of a closed tenant: the sweep mailed its notice itself.
  for (const r of ran.filter((x) => x.job === BILLING_NOTICE_JOB)) {
    const { status } = await storedOf(r.tenantId);
    expect(r.outcome, status).toBe(status === 'closed' ? 'skipped' : 'done');
  }
  return { result: result as NonNullable<typeof result>, startedAt };
}

const inbox = (email: string, since: number): Promise<StoredEmail[]> =>
  readFakeInboxSince(email, since);
const subjects = async (email: string, since: number) =>
  (await inbox(email, since)).map((m) => m.subject);
const keysOf = (claimed: { tenantId: string; key: string }[], tenantId: string) =>
  claimed.filter((n) => n.tenantId === tenantId).map((n) => n.key);

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  [p, t] = await Promise.all([billingUserTenant('bsp'), adminTenant('bst')]);
  own = [p.tenantId, t.tenantId];
  await usePolicy(own);
}, 60_000);

// Seeded first: the other files that sweep wait only for this one's sweeps.
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdSweep();
  clock = await sweepClock();
}, 120_000);

afterAll(async () => {
  try {
    await closeJobsHarness();
    if (own) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [own]);
        await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [own]);
      });
      await setBilling(p.tenantId, {});
    }
    resetJobs();
  } finally {
    await release?.();
  }
}, 30_000);

describe('billing-advance and billing.notice', () => {
  it('is in the cron list and billing.notice is registered; the catalog has billingMail texts for the five kinds', () => {
    expect(jobs.map((j) => j.name)).toContain(BILLING_ADVANCE_JOB);
    expect(billingAdvanceJob().name).toBe(BILLING_ADVANCE_JOB);
    for (const kind of KINDS) {
      for (const part of ['subject', 'preview', 'heading', 'intro', 'action']) {
        expect(emailText(`billingMail.${kind}.${part}`, 'en', { workspace: 'W' })).not.toBe('');
      }
      // English is the fallback of a language without a catalog.
      expect(subjectOf(kind, 'W')).toBe(
        emailText(`billingMail.${kind}.subject`, 'de-AT', { workspace: 'W' }),
      );
    }
  });

  it('one sweep stores the changed states and drops the cached states; two calls within ten minutes run once, across two memories; reminder day 0 and seven days before the end are mailed', async () => {
    const since = daysAgo(0);
    const trialEnd = new Date(Date.now() + 6.5 * 86_400_000);
    await setBilling(p.tenantId, { pastDueSince: since });
    await setBilling(t.tenantId, { trialEndsAt: trialEnd });
    const changes = billingChanges();
    const first = billingAdvanceMemory();
    const second = billingAdvanceMemory();

    const { result, startedAt } = await sweep(first);
    expect(result.advanced).toEqual(
      expect.arrayContaining([
        { tenantId: p.tenantId, fromState: 'active', toState: 'past_due' },
        { tenantId: t.tenantId, fromState: 'active', toState: 'trialing' },
      ]),
    );
    expect(billingChanges()).toBeGreaterThanOrEqual(changes + 2);
    expect(await storedOf(p.tenantId)).toEqual({ state: 'past_due', status: 'active' });
    expect(await storedOf(t.tenantId)).toEqual({ state: 'trialing', status: 'active' });
    const pKey = `past_due:${dayOf(since)}:d0`;
    const tKey = `trial:${dayOf(trialEnd)}:b7`;
    expect(keysOf(result.claimed, p.tenantId)).toEqual([pKey]);
    expect(keysOf(result.claimed, t.tenantId)).toEqual([tKey]);

    // The mail of P's owner is the message of the catalog, with the link to the billing page.
    const [mail] = await inbox(p.emails[0] as string, startedAt);
    const state = await withConn('migrator', 'platform', (c) =>
      c.query('select restricted_at from platform_api.billing_state($1::uuid)', [p.tenantId]),
    );
    const expected = await billingNoticeMessage(p.emails[0] as string, {
      kind: 'payment_failed',
      workspace: p.name,
      link: `https://${p.host}/billing`,
      date: state[0]?.restricted_at as Date,
      lang: 'en',
    });
    expect(mail).toMatchObject({
      subject: expected.subject,
      html: expected.html,
      text: expected.text,
    });
    expect(mail?.text).toContain(`https://${p.host}/billing`);
    expect(mail?.text).toContain(
      emailText('billingMail.payment_failed.intro', 'en', { workspace: p.name }),
    );
    // T has no one responsible for payment: its admin is mailed, its viewer is not.
    const trialMails = await inbox(t.emails[0] as string, startedAt);
    expect(trialMails.map((m) => m.subject)).toEqual([subjectOf('trial_ending', t.name)]);
    // Without a card it is asked for one.
    expect(trialMails[0]?.text).toContain(emailText('billingMail.trial_ending.action', 'en', {}));
    expect(await inbox(t.emails[1] as string, startedAt)).toEqual([]);
    expect((await noticesOf(p.tenantId)).find((n) => n.key === pKey)?.sent).toBe(true);
    expect((await noticesOf(t.tenantId)).find((n) => n.key === tKey)?.sent).toBe(true);

    // Five minutes later neither memory runs: the first remembers, the second reads the cursor.
    const later = clock.at(5 * 60_000);
    const noticesBefore = [await noticesOf(p.tenantId), await noticesOf(t.tenantId)];
    for (const memory of [first, second]) {
      expect(
        await runBillingAdvance(FULL_BUDGET, {
          now: () => later,
          platform: narrowedPlatform(own),
          memory,
        }),
      ).toBeNull();
    }
    expect([await noticesOf(p.tenantId), await noticesOf(t.tenantId)]).toEqual(noticesBefore);
    // After ten minutes the second runs, and finds nothing new of this file's tenants.
    const again = await sweep(second);
    expect(again.result.advanced).toEqual([]);
    expect(again.result.claimed).toEqual([]);
    expect(await inbox(p.emails[0] as string, again.startedAt)).toEqual([]);
  });

  it('a notice paid meanwhile is marked sent without a mail', async () => {
    const since = daysAgo(5);
    await setBilling(p.tenantId, { pastDueSince: since });
    const startedAt = Date.now();
    const result = await runBillingAdvance(FULL_BUDGET, {
      now: () => clock.next(),
      platform: narrowedPlatform(own),
      memory: billingAdvanceMemory(),
    });
    // Only the newest passed day is claimed; the older one is stored as sent.
    const key = `past_due:${dayOf(since)}:d3`;
    expect(keysOf(result?.claimed ?? [], p.tenantId)).toEqual([key]);
    await setBilling(p.tenantId, {});
    await runJobsUntilIdle({ tenantIds: own });
    expect(await inbox(p.emails[0] as string, startedAt)).toEqual([]);
    const notices = await noticesOf(p.tenantId);
    expect(notices.filter((n) => n.key.startsWith(`past_due:${dayOf(since)}:`))).toEqual([
      { key: `past_due:${dayOf(since)}:d0`, kind: 'payment_failed', attempts: 1, sent: true },
      { key, kind: 'payment_failed', attempts: 1, sent: true },
    ]);
  });

  it('each reminder, the trial reminders, restricted and shut are mailed once; a failed payment never closes; the closed trial gets its closed mail without the link', async () => {
    const owner = p.emails[0] as string;
    const admin = t.emails[0] as string;
    const step = async (billing: { p: Date; t: Date | null }, want: { p: Kind[]; t: Kind[] }) => {
      await setBilling(p.tenantId, { pastDueSince: billing.p });
      if (billing.t) await setBilling(t.tenantId, { trialEndsAt: billing.t });
      const { startedAt } = await sweep();
      const sorted = async (email: string) => (await subjects(email, startedAt)).sort();
      expect(await sorted(owner), 'P').toEqual(want.p.map((k) => subjectOf(k, p.name)).sort());
      expect(await sorted(admin), 'T').toEqual(want.t.map((k) => subjectOf(k, t.name)).sort());
      return startedAt;
    };
    // Reminder day 3; one day before the trial's end.
    await step(
      { p: daysAgo(3), t: new Date(Date.now() + 0.5 * 86_400_000) },
      {
        p: ['payment_failed'],
        t: ['trial_ending'],
      },
    );
    // Reminder day 7; the trial ended a day ago: read-only.
    await step({ p: daysAgo(7), t: daysAgo(1) }, { p: ['payment_failed'], t: ['restricted'] });
    expect(await storedOf(t.tenantId)).toEqual({ state: 'restricted', status: 'active' });
    // Reminder day 12; the trial's 30 read-only days are over: closed, mailed without a link.
    const closedAt = await step(
      { p: daysAgo(12), t: daysAgo(31) },
      {
        p: ['payment_failed'],
        t: ['closed'],
      },
    );
    expect(await storedOf(t.tenantId)).toEqual({ state: 'closed', status: 'closed' });
    const [closed] = await inbox(admin, closedAt);
    expect(closed?.text).toContain(emailText('billingMail.closedNoLink', 'en', {}));
    expect(closed?.text).not.toContain(t.host);
    expect(closed?.html).not.toContain(t.host);
    expect(closed?.text).not.toContain('/billing');
    expect(await inbox(t.emails[1] as string, closedAt)).toEqual([]);
    // Past the grace: read-only (and the day-12 reminder of that start).
    await step({ p: daysAgo(15), t: null }, { p: ['payment_failed', 'restricted'], t: [] });
    expect(await storedOf(p.tenantId)).toEqual({ state: 'restricted', status: 'active' });
    // Past the shut days: shut.
    await step({ p: daysAgo(31), t: null }, { p: ['payment_failed', 'shut'], t: [] });
    // A failed payment never closes the tenant, however long it stays unpaid.
    await step({ p: daysAgo(400), t: null }, { p: ['payment_failed'], t: [] });
    expect(await storedOf(p.tenantId)).toEqual({ state: 'shut', status: 'active' });

    // Nothing is mailed twice: a sweep with nothing new mails nothing, and every notice is sent.
    const { result, startedAt } = await sweep();
    expect(result.claimed).toEqual([]);
    expect(await inbox(owner, startedAt)).toEqual([]);
    expect(await inbox(admin, startedAt)).toEqual([]);
    for (const tenantId of own) {
      for (const n of await noticesOf(tenantId))
        expect(n, n.key).toMatchObject({ sent: true, attempts: 1 });
    }
    // Each kind was claimed, for its tenant, under the key of its rule.
    const keys = [...(await noticesOf(p.tenantId)), ...(await noticesOf(t.tenantId))].map(
      (n) => n.key,
    );
    for (const prefix of ['past_due:', 'trial:', 'restricted:', 'shut:', 'closed:']) {
      expect(
        keys.some((k) => k.startsWith(prefix)),
        prefix,
      ).toBe(true);
    }
  });

  it('a tenant closed by staff (no trial) gets its closed mail, which names no trial', async () => {
    // `billing_state` computes `closed` for any closed tenant, so the staff close
    // (`tenants.close`) of P, a paying tenant, is stored and noticed like a trial's close.
    await platformSql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [p.tenantId],
    );
    const { result, startedAt } = await sweep();
    expect(keysOf(result.claimed, p.tenantId)).toEqual([
      expect.stringMatching(/^closed:\d{4}-\d{2}-\d{2}$/),
    ]);
    expect(await storedOf(p.tenantId)).toEqual({ state: 'closed', status: 'closed' });
    const mail = await inbox(p.emails[0] as string, startedAt);
    expect(mail.map((m) => m.subject)).toEqual([subjectOf('closed', p.name)]);
    expect(mail[0]?.text).toContain(
      emailText('billingMail.closed.intro', 'en', { workspace: p.name }),
    );
    expect(mail[0]?.text.toLowerCase()).not.toContain('trial');
    expect(mail[0]?.text).not.toContain(p.host);
  });
});

describe('the reminder of a trial with a card', () => {
  const end = new Date(Date.now() + 6.5 * 86_400_000);
  const addsPayment = /add a payment|choose a plan|read-only/i;

  /** A workspace on a trial with a card, cancelled or not, and the mail its payer gets of it. */
  async function mailOf(cancelled: boolean): Promise<StoredEmail> {
    const c = await billingUserTenant('bsc');
    await usePolicy([c.tenantId]);
    await platformSql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
          trial_start, trial_end, cancel_at_period_end)
       values (gen_random_uuid(), 'standard', $1::uuid, $2, 'trialing', 1, now(), $3, now(), $3, $4)`,
      [c.tenantId, `sub_${c.tenantId}`, end, cancelled],
    );
    own = [...own, c.tenantId];
    const { result, startedAt } = await sweep();
    expect(keysOf(result.claimed, c.tenantId)).toEqual([`trial:${dayOf(end)}:b7`]);
    const mails = await inbox(c.emails[0] as string, startedAt);
    expect(mails.map((m) => m.subject)).toEqual([subjectOf('trial_ending', c.name)]);
    return mails[0] as StoredEmail;
  }

  it('that goes on: the card is charged at its end, and no payment method is asked for', async () => {
    const { text, html } = await mailOf(false);
    expect(text).toContain(`${dayOf(end)} (UTC). The paid subscription starts then`);
    expect(text).toContain('the card is charged');
    for (const said of [text, html]) expect(said).not.toMatch(addsPayment);
  });

  it('that was cancelled: when it ends, and that nothing is charged', async () => {
    const { text, html } = await mailOf(true);
    expect(text).toContain('is cancelled.');
    expect(text).toContain(`It ends on ${dayOf(end)} (UTC), and nothing is charged.`);
    for (const said of [text, html]) {
      expect(said).not.toMatch(addsPayment);
      expect(said).not.toContain('card');
    }
  });
});

describe('the payload of billing.notice', () => {
  it('is a known kind with a key of its own rule; anything else is no notice', () => {
    expect(noticeOf({ key: 'past_due:2026-01-02:d3', kind: 'payment_failed' })).toEqual({
      key: 'past_due:2026-01-02:d3',
      kind: 'payment_failed',
    });
    expect(noticeOf({ key: 'trial:2026-01-02:b1', kind: 'trial_ending', tenantId: 'x' })).toEqual({
      key: 'trial:2026-01-02:b1',
      kind: 'trial_ending',
    });
    for (const payload of [
      null,
      'closed:2026-01-02',
      { key: 'closed:2026-01-02', kind: 'shut' },
      { key: 'past_due:2026-01-02:d3', kind: 'trial_ending' },
      { key: 'restricted:2026-01-02', kind: 'restricted_x' },
      { key: 'shut:2026-01-02:x', kind: 'shut' },
      { key: 7, kind: 'closed' },
    ]) {
      expect(noticeOf(payload), JSON.stringify(payload)).toBeNull();
    }
  });
});

describe('the sweep and other tenants', () => {
  it('the cron entry ignores the tenant id it is called with', async () => {
    // Its guards come first: within ten minutes of the last run it returns at once for any tenant.
    const memory = billingAdvanceMemory();
    const at = clock.next();
    const job = billingAdvanceJob({ now: () => at, platform: narrowedPlatform(own), memory });
    await job.run(p.tenantId, FULL_BUDGET);
    expect(memory.lastRunAt).toBe(at.getTime());
    const rows = await platformSql('select platform_api.job_cursor_get($1) as c', [
      'billing.advance',
    ]);
    expect(rows[0]?.c).toBe(at.toISOString());
    const before = memory.lastRunAt;
    await job.run(t.tenantId, FULL_BUDGET);
    expect(memory.lastRunAt).toBe(before);
  });
});
