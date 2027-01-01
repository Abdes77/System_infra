// TUI26S02b: what the customer is told of the end of a cancelled subscription (autobuild/SPEC.md D6, D10):
// until when the workspace is open, that access ended, how long the data is kept. Each row of D10 that is a
// billing notice is mailed once per day it names. The day that was mailed is the day that counts: it is
// stored after every mail went out and before the notice is marked as sent, and while one failed, or with
// nobody to mail, the workspace stays open without a day. The mail service is a stand-in that behaves as the
// real one: the same key sends once, and other words under a used key are refused. Days pass by moving back
// every time that is known of a workspace (`ended-support.ts`).
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { billingAdvanceMemory, runBillingAdvance } from '../../src/billing/advance-job.ts';
import type { BillingNoticeEmailProps } from '../../src/emails/billing-notice.tsx';
import { billingNoticeMessage } from '../../src/emails/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { BILLING_NOTICE_JOB, noticeOf, sendBillingNotice } from '../../src/jobs/billing-notice.ts';
import {
  adminTenant,
  type BillingTenant,
  billingUserTenant,
  dayOf,
  FULL_BUDGET,
  holdSweep,
  narrowedPlatform,
  noticesOf,
  platformSql,
  setBilling,
  sweepClock,
  usePolicy,
} from './advance-support.ts';
import { DAY, daysPass, endOf, holdOf, inFourteenDays, stateOf } from './ended-support.ts';
import { type BillingRig, billingRig, ensureStandardPlan, paidTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

// ---------- the mail service ----------

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
const mails: Mail[] = [];
const usedKeys = new Map<string, string>();
/** The addresses the service refuses. */
const refused = new Set<string>();
const realFetch = globalThis.fetch;
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith('https://api.resend.com/')) return realFetch(input, init);
  const body = String(init?.body);
  const { to, subject, text, html } = JSON.parse(body) as Omit<Mail, 'to'> & { to: string[] };
  const address = String(to[0]);
  if (refused.has(address)) return answer(503, {});
  const key = new Headers(init?.headers).get('idempotency-key') ?? '';
  const used = usedKeys.get(key);
  if (used !== undefined && used !== body) {
    return answer(409, { name: 'invalid_idempotent_request' });
  }
  if (used === undefined) mails.push({ to: address, subject, text, html });
  usedKeys.set(key, body);
  return answer(200, { id: `mail_${usedKeys.size}` });
}) as typeof fetch;
process.env.RESEND_API_KEY = 're_stand_in';

const mailsTo = (email: string | undefined) => mails.filter((m) => m.to === email);
/** What a mail says, without its heading and what every mail ends with. */
const saysOf = (mail: Mail | undefined): string[] => {
  const parts = (mail?.text ?? '').split('\n\n');
  return parts.slice(
    1,
    parts.findIndex((p) => /^(Open the billing page|This email has no link)/.test(p)),
  );
};

// ---------- the workspaces ----------

let rig: BillingRig;
let clock: Awaited<ReturnType<typeof sweepClock>>;
let release: (() => Promise<void>) | undefined;
const all: string[] = [];

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  await ensureStandardPlan();
  rig = await billingRig();
}, 60_000);
beforeAll(async () => {
  release = await holdSweep();
  clock = await sweepClock();
}, 120_000);
beforeEach(() => refused.clear());
afterAll(async () => {
  try {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [all]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [all]);
    });
    await platformSql('delete from auth.subscription where reference_id = any($1::uuid[])', [all]);
    resetJobs();
  } finally {
    await release?.();
  }
  await rig?.close();
  globalThis.fetch = realFetch;
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, 60_000);

const inDays = (days: number): Date => new Date(Date.now() + days * DAY);
const plus = (at: Date | null, days: number): string =>
  dayOf(new Date((at as Date).getTime() + days * DAY));

interface Life {
  /** Its status at Stripe; default `canceled`. */
  status?: string;
  /** Days from now: the end of the paid period; when it ended (default that end, once `canceled`). */
  end: number;
  ended?: number;
  /** Cancelled to this day of its own; without it, to the end of the period. */
  cancelAt?: number;
  /** It runs on: nobody cancelled it. */
  runsOn?: boolean;
  /** Days from now the hold is open until; `infinity`: until he was told. */
  hold?: number | 'infinity';
  /** Days from now of the date staff gave. */
  staff?: number;
  /** Days from now a debt began. */
  debt?: number;
}

/** Writes the one subscription of `t` and what stands beside it, as events and staff leave them. */
async function live(t: { tenantId: string }, life: Life): Promise<void> {
  const status = life.status ?? 'canceled';
  const end = inDays(life.end);
  const cancelAt = life.cancelAt === undefined ? null : inDays(life.cancelAt);
  await platformSql('delete from auth.subscription where reference_id = $1::uuid', [t.tenantId]);
  await platformSql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
        trial_start, trial_end, cancel_at_period_end, cancel_at, ended_at)
     values (gen_random_uuid(), 'standard', $1::uuid, 'sub_' || $1::text, $2, 1,
             $3::timestamptz - interval '30 days', $3::timestamptz,
             case when $2 = 'trialing' then now() end,
             case when $2 = 'trialing' then $3::timestamptz end, $4, $5::timestamptz, $6::timestamptz)`,
    [
      t.tenantId,
      status,
      end,
      !life.runsOn && cancelAt === null,
      cancelAt,
      status === 'canceled' ? inDays(life.ended ?? life.end) : null,
    ],
  );
  await setBilling(t.tenantId, {
    pastDueSince: life.debt === undefined ? null : inDays(life.debt),
  });
  // (The clock was not written just now, as the row above has it: the data's days count from the end.)
  const until = typeof life.hold === 'number' ? inDays(life.hold).toISOString() : life.hold;
  await platformSql(
    `update platform.tenant_billing
        set end_hold_for = case when $2::text is not null then $3::timestamptz end,
            end_hold_at = case when $2::text is not null then now() end,
            end_hold_until = $2::text::timestamptz, clock_event_at = null
      where tenant_id = $1::uuid`,
    [t.tenantId, until ?? null, inDays(Math.max(life.end, 14))],
  );
  await staffGive(t, life.staff);
}
const staffGive = (t: { tenantId: string }, days: number | undefined) =>
  platformSql('update platform.tenant_overrides set shut_until = $2 where tenant_id = $1::uuid', [
    t.tenantId,
    days === undefined ? null : inDays(days),
  ]);

/** A workspace whose billing user is its one member. */
async function workspace(life: Life): Promise<BillingTenant> {
  const t = await billingUserTenant('ben');
  return known(t, life);
}
async function known<T extends { tenantId: string }>(t: T, life?: Life): Promise<T> {
  all.push(t.tenantId);
  await usePolicy([t.tenantId]);
  if (life) await live(t, life);
  return t;
}

/** One run of the sweep: the keys it claimed, by workspace. */
async function sweep(...own: { tenantId: string }[]): Promise<Record<string, string[]>> {
  const result = await runBillingAdvance(FULL_BUDGET, {
    now: () => clock.next(),
    platform: narrowedPlatform(own.map((t) => t.tenantId)),
    memory: billingAdvanceMemory(),
    stripe: rig.stripe,
    report: () => {},
  });
  if (!result) throw new Error('the sweep did not run');
  expect(result.failed).toBe(0);
  const keys: Record<string, string[]> = {};
  for (const n of result.claimed) keys[n.tenantId] = [...(keys[n.tenantId] ?? []), n.key];
  return keys;
}
/** The sweep, and the jobs of what it claimed; answers the mails of this run. */
async function told(...own: { tenantId: string }[]): Promise<Mail[]> {
  await sweep(...own);
  return jobs(...own);
}
async function jobs(...own: { tenantId: string }[]): Promise<Mail[]> {
  const before = mails.length;
  const ran = await runJobsUntilIdle({ tenantIds: own.map((t) => t.tenantId) });
  for (const r of ran.filter((x) => x.job === BILLING_NOTICE_JOB)) expect(r.outcome).toBe('done');
  return mails.slice(before);
}
/** The one notice a sweep claims for `t`. */
async function claimed(t: { tenantId: string }): Promise<string> {
  const keys = (await sweep(t))[t.tenantId] ?? [];
  expect(keys).toHaveLength(1);
  return keys[0] as string;
}
const KINDS: Record<string, string> = { past_due: 'payment_failed', trial: 'trial_ending' };
/** The job of one notice, without the queue; `api` replaces functions of the platform. */
function send(t: { tenantId: string }, key: string, api: Partial<PlatformApi> = {}) {
  const sort = key.split(':')[0] as string;
  const notice = noticeOf({ key, kind: KINDS[sort] ?? sort });
  if (!notice) throw new Error(`${key} is no notice`);
  return sendBillingNotice(t.tenantId, notice, { platform: { ...platformApi(), ...api } });
}
const lapses = { outcome: 'lapsed', recipients: [] };
/** Every open claim of `t` was made more than an hour ago, or `hours`. */
const age = (t: { tenantId: string }, hours = 1.1) =>
  platformSql(
    `update platform.billing_notices set claimed_at = claimed_at - make_interval(secs => $2::float8)
      where tenant_id = $1::uuid and sent_at is null`,
    [t.tenantId, hours * 3600],
  );
const sentOf = async (t: { tenantId: string }, key: string) =>
  (await noticesOf(t.tenantId)).find((n) => n.key === key)?.sent;
const passes = (t: { tenantId: string }, days: number) => daysPass(rig, t.tenantId, [], days);

const KEPT = (day: string) =>
  `The data of the workspace is kept until ${day} (UTC); after that it can be deleted.`;
const TAKE_BACK =
  'If you change your mind: while the subscription still runs, you can take the cancellation back on the billing page. After that, a new plan keeps the workspace open, or opens it again with everything in it.';
const PAY_OPENS =
  'The subscription is over. Paying opens the workspace for 14 days; after that, a new plan has to be bought on the billing page.';

describe('each point of an end is told once, to the billing user', () => {
  /** What the mail of `t` about `day` says. */
  const cancelledSays = (t: BillingTenant, day: Date) => [
    `The subscription of ${t.name} is cancelled.`,
    `The workspace can be used until ${dayOf(day)} (UTC). Access stops on that day.`,
    KEPT(plus(day, 90)),
    TAKE_BACK,
  ];
  const openSays = (t: BillingTenant, day: Date) => [
    `The subscription of ${t.name} is over.`,
    `The workspace stays open until ${dayOf(day)} (UTC). Access stops on that day.`,
    'To keep it open, buy a new plan on the billing page before that day.',
  ];
  const endedSays = (t: BillingTenant, day: Date) => [
    `The subscription of ${t.name} is over, and the workspace can no longer be used.`,
    `Access ended on ${dayOf(day)} (UTC).`,
    KEPT(plus(day, 90)),
    'While the data is kept, a new plan bought on the billing page opens the workspace again with everything in it. If you want a copy of your data, contact support, and we send it to you.',
  ];
  type Says = (t: BillingTenant, day: Date) => string[];
  const rows: [string, Life, string, Says][] = [
    [
      'cancelled to the end of its period',
      { status: 'active', end: 20 },
      'Your subscription of W is cancelled',
      cancelledSays,
    ],
    [
      'cancelled to a day of its own',
      { status: 'active', end: 20, cancelAt: 50 },
      'Your subscription of W is cancelled',
      cancelledSays,
    ],
    [
      'cancelled, and open longer than it is paid: the day it is open until',
      { status: 'active', end: 3, hold: 14 },
      'Your subscription of W is cancelled',
      cancelledSays,
    ],
    [
      'ended, open until a day of staff',
      { end: -5, staff: 30 },
      'The subscription of W is over',
      openSays,
    ],
    [
      'cancelled at once, paid for longer',
      { end: 8, ended: -1 },
      'The subscription of W is over',
      openSays,
    ],
    [
      'ended before the release',
      { end: -5, hold: 'infinity' },
      'The subscription of W is over',
      openSays,
    ],
    ['access ended', { end: -5 }, 'Access to W has ended', endedSays],
    [
      'access ended, and a last invoice is owed: not that a payment is missing',
      { end: -5, debt: -4 },
      'Access to W has ended',
      endedSays,
    ],
  ];

  it('every row of the decision that is ours, with its words, its day and the link', async () => {
    const seeded = await Promise.all(rows.map(([, life]) => workspace(life)));
    const keys = await sweep(...seeded);
    await jobs(...seeded);
    for (const [n, [name, , subject, says]] of rows.entries()) {
      const t = seeded[n] as BillingTenant;
      const { openUntil } = await endOf(t.tenantId);
      expect(openUntil, name).not.toBeNull();
      const [mail, ...more] = mailsTo(t.emails[0]);
      expect(more, name).toEqual([]);
      expect(mail?.subject, name).toBe(subject.replace('W', t.name));
      expect(saysOf(mail), name).toEqual(says(t, openUntil as Date));
      expect(mail?.text, name).toContain(`https://${t.host}/billing`);
      expect(mail?.html, name).toContain(dayOf(openUntil as Date));
    }
    expect(await told(...seeded), 'a second sweep').toEqual([]);
    for (const t of seeded) {
      for (const n of await noticesOf(t.tenantId)) expect(n, n.key).toMatchObject({ sent: true });
      // Claimed again by whatever fault: the keys of the mails send nothing twice.
      await platformSql(
        `update platform.billing_notices set sent_at = null
          where tenant_id = $1::uuid and key = any($2::text[])`,
        [t.tenantId, keys[t.tenantId]],
      );
      await age(t);
    }
    expect(await told(...seeded), 'claimed again').toEqual([]);
  }, 60_000);

  it('the admins, when nobody is responsible for payment; no other member', async () => {
    const t = await known(await adminTenant('ben', 2), { end: -5, staff: 30 });
    const got = await told(t);
    expect(got.map((m) => m.to).sort()).toEqual(t.emails.slice(0, 2).sort());
  }, 60_000);

  it('a trial with a card that was cancelled: also how long the data is kept, and the way back', async () => {
    const t = await workspace({ status: 'trialing', end: 5 });
    const [mail, ...more] = await told(t);
    expect(more).toEqual([]);
    const { endsAt } = await endOf(t.tenantId);
    expect(mail?.subject).toBe(`The trial of ${t.name} ends soon`);
    expect(saysOf(mail)).toEqual([
      `The free trial of ${t.name} is cancelled.`,
      `It ends on ${dayOf(endsAt as Date)} (UTC), and nothing is charged.`,
      KEPT(plus(endsAt, 90)),
      'You do not need to do anything.',
      'To keep using the workspace after the trial, take the cancellation back on the billing page before it ends.',
    ]);
  });

  it('a trial with a card that is cancelled to a day after its end is charged then, and reads so', async () => {
    const t = await workspace({ status: 'trialing', end: 5, cancelAt: 60 });
    const [mail, ...more] = await told(t);
    expect(more).toEqual([]);
    expect(saysOf(mail)[1]).toMatch(
      /The paid subscription starts then, and the card is charged\.$/,
    );
    // Paid for longer by an earlier subscription: the trial itself ends, and nothing is charged.
    const again = await workspace({ status: 'trialing', end: 5 });
    await platformSql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end, ended_at)
       values (gen_random_uuid(), 'standard', $1::uuid, 'sub_first_' || $1::text, 'canceled', 1,
               now() - interval '165 days', now() + interval '200 days', now() - interval '5 days')`,
      [again.tenantId],
    );
    expect(saysOf((await told(again))[0])[1]).toContain('nothing is charged');
  });

  it('a debt that decides after the end: its own mails, and that paying opens it for 14 days; not while a subscription runs', async () => {
    const [shut, restricted, late, runs] = [
      await workspace({ end: -5, debt: -60 }),
      await workspace({ end: -5, debt: -20 }),
      await workspace({ end: -1, debt: -3.1 }),
      await workspace({ status: 'past_due', end: 20, runsOn: true, debt: -60 }),
    ];
    await told(shut, restricted, late, runs);
    const subjects = (t: BillingTenant) => mailsTo(t.emails[0]).map((m) => m.subject);
    const failed = (t: BillingTenant) => `Payment failed for ${t.name}`;
    expect(subjects(shut).sort()).toEqual(
      [failed(shut), `${shut.name} can no longer be used`].sort(),
    );
    expect(subjects(restricted).sort()).toEqual(
      [failed(restricted), `${restricted.name} is now read-only`].sort(),
    );
    expect(subjects(late)).toEqual([failed(late)]);
    for (const t of [shut, restricted, late]) {
      for (const mail of mailsTo(t.emails[0])) expect(saysOf(mail).at(-1)).toBe(PAY_OPENS);
    }
    expect(subjects(runs)).toHaveLength(2);
    for (const mail of mailsTo(runs.emails[0])) expect(mail.text).not.toContain(PAY_OPENS);
  });
});

describe('what is no longer so when it is sent is not mailed', () => {
  const D: Life = { status: 'active', end: 20 };
  const bought: Life = { status: 'active', end: 30, runsOn: true };
  it.each<[string, Life, Life]>([
    ['cancelled, then taken back', D, { ...D, runsOn: true }],
    ['cancelled, then to another day', D, { ...D, end: 25 }],
    ['cancelled, then a payment failed', D, { ...D, debt: -1 }],
    ['cancelled, then ended and shut', D, { end: -1 }],
    ['cancelled, then ended and open until another day', D, { end: 20, staff: 40 }],
    ['held, then bought again', { end: -5, hold: 'infinity' }, bought],
    ['held, then staff gave a day', { end: -5, hold: 'infinity' }, { end: -5, staff: 30 }],
    [
      'held, then ended on another day',
      { end: -5, hold: 'infinity' },
      { end: -2, hold: 'infinity' },
    ],
    ['open until a day, then bought again', { end: -5, staff: 30 }, bought],
    ['open until a day, then until another', { end: -5, staff: 30 }, { end: -5, staff: 40 }],
    ['open until a day, then shut', { end: -5, staff: 30 }, { end: -5 }],
    ['ended, then bought again', { end: -5 }, bought],
    ['ended, then staff gave a day', { end: -5 }, { end: -5, staff: 30 }],
    ['ended, then a debt decides', { end: -5 }, { end: -5, debt: -60 }],
  ])('%s', async (_, before, after) => {
    const t = await workspace(before);
    const key = await claimed(t);
    await live(t, after);
    const hold = await holdOf(t.tenantId);
    expect(await send(t, key)).toEqual(lapses);
    expect(mailsTo(t.emails[0])).toEqual([]);
    expect(await sentOf(t, key)).toBe(true);
    expect(await holdOf(t.tenantId), 'nobody was told a day').toEqual(hold);
  });

  it('the mails of a debt, when the workspace is shut by the end by now: nobody who left reads that a payment is missing', async () => {
    const t = await workspace({ end: -5, debt: -60 });
    const keys = (await sweep(t))[t.tenantId] ?? [];
    expect(keys.map((k) => k.split(':')[0])).toEqual(['past_due', 'shut']);
    // The invoice was voided; or it is owed, and was only due once everything was over.
    await live(t, { end: -5 });
    for (const key of keys) expect(await send(t, key)).toEqual(lapses);
    await live(t, { end: -61, debt: -60 });
    await platformSql('update platform.billing_notices set sent_at = null where tenant_id = $1', [
      t.tenantId,
    ]);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', restrictedAt: null });
    for (const key of keys) expect(await send(t, key)).toEqual(lapses);
    expect(mailsTo(t.emails[0])).toEqual([]);
  });

  it('cancelled to a day, then ended at once and open until that very day: mailed, for the claim sends no other', async () => {
    const t = await workspace(D);
    const key = await claimed(t);
    // The same end: only the subscription is over now.
    await platformSql(
      `update auth.subscription set status = 'canceled', ended_at = now() where reference_id = $1::uuid`,
      [t.tenantId],
    );
    expect(await sweep(t)).toEqual({});
    expect(await send(t, key)).toMatchObject({ outcome: 'mailed' });
    expect(saysOf(mailsTo(t.emails[0])[0])[1]).toContain(key.slice('ending:'.length));
    expect(await told(t)).toEqual([]);
  });
});

/** The day a mail says the workspace is open until. */
const mailedDay = (mail: Mail | undefined): Date =>
  new Date(`${/open until (\d{4}-\d{2}-\d{2}) \(UTC\)/.exec(mail?.text ?? '')?.[1]}T00:00:00Z`);

describe('one that ended before the release', () => {
  const HELD: Life = { end: -5, hold: 'infinity' };
  const staysOpen = async (t: { tenantId: string }) => {
    expect(await holdOf(t.tenantId)).toBe(Infinity);
    expect(await endOf(t.tenantId)).toMatchObject({ held: true, openUntil: null });
    await passes(t, 400);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
  };

  it('is told a day at least 14 full days on, and is open until exactly that day; then that it ended', async () => {
    const t = await workspace(HELD);
    const [mail, ...more] = await told(t);
    expect(more).toEqual([]);
    const day = mailedDay(mail);
    expect(day.getTime()).toBeGreaterThanOrEqual(inDays(14).getTime());
    expect(day.getTime()).toBeLessThanOrEqual(inDays(15).getTime());
    expect((await endOf(t.tenantId)).openUntil).toEqual(day);

    const MINUTE = 60_000;
    await passes(t, (day.getTime() - Date.now() - MINUTE) / DAY);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    await passes(t, (2 * MINUTE) / DAY);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
    expect((await told(t)).map((m) => m.subject)).toEqual([`Access to ${t.name} has ended`]);
    expect(await told(t)).toEqual([]);
  });

  it('nobody has an address: it stays open without a day', async () => {
    const t = await workspace(HELD);
    await platformSql(
      'update platform.tenant_billing set billing_user_id = null where tenant_id = $1::uuid',
      [t.tenantId],
    );
    const key = await claimed(t);
    expect(await send(t, key)).toEqual({ outcome: 'none', recipients: [] });
    expect(await sentOf(t, key)).toBe(true);
    await staysOpen(t);
  });

  it('one of two mails is refused: no day; when it goes out, both have read the same day once', async () => {
    const t = await known(await adminTenant('ben', 2), HELD);
    const [first, second] = t.emails as [string, string];
    refused.add(second);
    const key = await claimed(t);
    await expect(send(t, key)).rejects.toThrow('1 of 2 emails failed');
    expect(mailsTo(first)).toHaveLength(1);
    expect(await sentOf(t, key)).toBe(false);
    expect(await holdOf(t.tenantId)).toBe(Infinity);

    refused.clear();
    await age(t);
    expect(await claimed(t)).toBe(key);
    expect(await send(t, key)).toMatchObject({ outcome: 'mailed' });
    expect([mailsTo(first).length, mailsTo(second).length]).toEqual([1, 1]);
    const day = mailedDay(mailsTo(first)[0]);
    expect(mailedDay(mailsTo(second)[0])).toEqual(day);
    expect((await endOf(t.tenantId)).openUntil).toEqual(day);
  }, 60_000);

  it('three sends fail: no day, and no fourth', async () => {
    const t = await workspace(HELD);
    refused.add(t.emails[0] as string);
    for (const attempt of [1, 2, 3]) {
      const key = await claimed(t);
      await expect(send(t, key), `attempt ${attempt}`).rejects.toThrow('emails failed');
      await age(t);
    }
    expect(await sweep(t)).toEqual({});
    expect(mailsTo(t.emails[0])).toEqual([]);
    await staysOpen(t);
  });

  it('a notice whose day passed, or that has none, is not mailed: it fails, and it stays open', async () => {
    const t = await workspace(HELD);
    const key = await claimed(t);
    for (const day of [inDays(-0.1), null]) {
      const billing_notice_day = async () => day;
      await expect(send(t, key, { billing_notice_day })).rejects.toThrow('no day to come');
    }
    expect(mailsTo(t.emails[0])).toEqual([]);
    expect(await sentOf(t, key)).toBe(false);
    await staysOpen(t);
  });
});

describe('the order of telling, when the process dies', () => {
  const dies = async (): Promise<never> => {
    throw new Error('the process died');
  };

  it('first the mails, then the day, then the notice', async () => {
    const t = await workspace({ end: -5, hold: 'infinity' });
    const key = await claimed(t);
    const real = platformApi();
    const steps: string[] = [];
    await send(t, key, {
      billing_end_told: async (...args) => {
        steps.push(`day after ${mailsTo(t.emails[0]).length} mail`);
        return real.billing_end_told(...args);
      },
      billing_notice_sent: async (...args) => {
        steps.push('notice');
        return real.billing_notice_sent(...args);
      },
    });
    expect(steps).toEqual(['day after 1 mail', 'notice']);
  });

  it.each<[string, keyof PlatformApi, boolean]>([
    ['between the mails and the day', 'billing_end_told', false],
    ['between the day and the notice', 'billing_notice_sent', true],
  ])(
    '%s; the repeat comes on the next UTC day',
    async (_, at, dated) => {
      const t = await known(await adminTenant('ben', 2), { end: -5, hold: 'infinity' });
      const key = await claimed(t);
      // Claimed and mailed late yesterday: the day it names was counted from then.
      await platformSql(
        `update platform.billing_notices set names_day = names_day - interval '1 day' where tenant_id = $1::uuid`,
        [t.tenantId],
      );
      await expect(send(t, key, { [at]: dies })).rejects.toThrow('the process died');
      const day = mailedDay(mailsTo(t.emails[0] as string)[0]);
      expect(day).toEqual(await platformApi().billing_notice_day(t.tenantId, key));
      expect(await sentOf(t, key)).toBe(false);
      const before = await endOf(t.tenantId);
      expect([before.held, inFourteenDays(before.openUntil)]).toEqual([!dated, dated]);

      await age(t);
      expect(await claimed(t)).toBe(key);
      // Other words under the used keys would be refused.
      expect(await send(t, key)).toMatchObject({ outcome: dated ? 'lapsed' : 'mailed' });
      expect(t.emails.map((e) => mailsTo(e).length)).toEqual([1, 1, 0]);
      expect(mailedDay(mailsTo(t.emails[1] as string)[0])).toEqual(day);
      const { openUntil } = await endOf(t.tenantId);
      expect((openUntil as Date).getTime()).toBeGreaterThanOrEqual(day.getTime());
      expect(dayOf(openUntil as Date)).toBe(dayOf(day));
      expect(await told(t), 'no second mail about that day').toEqual([]);
    },
    60_000,
  );

  it('a day that stands already, the same: one mail, the same day', async () => {
    for (const at of ['billing_end_told', 'billing_notice_sent'] as const) {
      const t = await workspace({ end: -5, staff: 30 });
      const { openUntil } = await endOf(t.tenantId);
      const key = await claimed(t);
      await expect(send(t, key, { [at]: dies })).rejects.toThrow('the process died');
      await age(t);
      // The day is stored with the key of this very notice, so after it there is no repeat.
      if (at === 'billing_end_told') expect(await told(t)).toEqual([]);
      else expect(await sweep(t)).toEqual({});
      expect(await sentOf(t, key)).toBe(true);
      expect(mailsTo(t.emails[0])).toHaveLength(1);
      expect((await endOf(t.tenantId)).openUntil).toEqual(openUntil);
    }
  });

  it('cancelled and open longer than paid: after the end no second mail names that day', async () => {
    const t = await workspace({ status: 'active', end: 3, hold: 14 });
    expect(await told(t)).toHaveLength(1);
    await platformSql(
      `update auth.subscription set status = 'canceled', ended_at = period_end where reference_id = $1::uuid`,
      [t.tenantId],
    );
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    expect((await endOf(t.tenantId)).endedAt).not.toBeNull();
    expect(await told(t)).toEqual([]);
  });
});

describe('a date of staff while a cancelled subscription still runs', () => {
  it('is told once it is over, not before: what takes the date away leaves nobody shut before a mailed day', async () => {
    const t = await workspace({ status: 'active', end: 20, staff: 40 });
    const { endsAt, openUntil } = await endOf(t.tenantId);
    const [mail, ...more] = await told(t);
    expect(more).toEqual([]);
    expect(saysOf(mail).slice(1, 3)).toEqual([
      `The workspace can be used until ${dayOf(endsAt as Date)} (UTC). Access stops on that day.`,
      KEPT(plus(endsAt, 90)),
    ]);
    // A payment fails and is made: the clock that stops clears the dates of staff (migration 5985).
    await setBilling(t.tenantId, { pastDueSince: inDays(-1) });
    await setBilling(t.tenantId, { pastDueSince: null });
    expect((await endOf(t.tenantId)).openUntil).toEqual(endsAt);

    // Still there when the subscription is over: that day is told then.
    await staffGive(t, 40);
    await platformSql(
      `update auth.subscription set status = 'canceled', ended_at = now() where reference_id = $1::uuid`,
      [t.tenantId],
    );
    const [open, ...rest] = await told(t);
    expect(rest).toEqual([]);
    expect(dayOf(mailedDay(open))).toBe(dayOf(openUntil as Date));
    expect(await told(t)).toEqual([]);
  });
});

describe('never told of an earlier end, bought again and cancelled again', () => {
  it('the mail of the new end gives the workspace that day, and no second one follows', async () => {
    // The first one is paid for 200 days more, so its hold without a day still counts.
    const t = await workspace({ end: 200, ended: -5, hold: 'infinity' });
    await platformSql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
          cancel_at_period_end)
       values (gen_random_uuid(), 'standard', $1::uuid, 'sub_again_' || $1::text, 'active', 1, now(),
               now() + interval '20 days', true)`,
      [t.tenantId],
    );
    const { endsAt, held } = await endOf(t.tenantId);
    expect(held).toBe(true);
    const [mail, ...more] = await told(t);
    expect(more).toEqual([]);
    expect(saysOf(mail)[1]).toContain(`can be used until ${dayOf(endsAt as Date)} (UTC)`);
    expect(await endOf(t.tenantId)).toMatchObject({ held: false, openUntil: endsAt });
    await platformSql(
      `update auth.subscription set status = 'canceled', ended_at = now()
        where reference_id = $1::uuid and status = 'active'`,
      [t.tenantId],
    );
    expect((await endOf(t.tenantId)).openUntil).toEqual(endsAt);
    expect(await told(t)).toEqual([]);
  });
});

describe('a debt paid after the end, by events', () => {
  it('its own mails say what paying does; paid: one mail with the 14 days, then that it ended', async () => {
    const paid = await paidTenant(rig);
    const t = await known(paid);
    const invoice = (await rig.mock.renew(t.subscriptionId, 'failed')).id as string;
    await rig.mock.cancel(t.subscriptionId);
    const later = (days: number) => daysPass(rig, t.tenantId, [t.subscriptionId], days);
    await later(100);
    const debt = await told(t);
    expect(debt).toHaveLength(2);
    for (const mail of debt) expect(saysOf(mail).at(-1)).toBe(PAY_OPENS);

    await rig.mock.payInvoice(invoice);
    const { openUntil } = await endOf(t.tenantId);
    expect(inFourteenDays(openUntil)).toBe(true);
    const [mail, ...more] = await told(t);
    expect(more).toEqual([]);
    expect([mail?.to, mail?.subject]).toEqual([
      t.ownerEmail,
      expect.stringMatching(/^The subscription of .* is over$/),
    ]);
    expect(dayOf(mailedDay(mail))).toBe(dayOf(openUntil as Date));
    expect(await told(t)).toEqual([]);

    await later(14.1);
    expect((await told(t)).map((m) => m.subject)).toEqual([
      expect.stringMatching(/^Access to .* has ended$/),
    ]);
    expect(await told(t)).toEqual([]);
  }, 60_000);
});

describe('the words of the mails of before', () => {
  it('are the same, word for word, where nothing new is to be said', async () => {
    const date = new Date('2027-01-15T12:00:00Z');
    const foot =
      'You get this email because you are responsible for payment, or manage the members, of Acme.';
    const link =
      'Open the billing page https://acme.erp.test/billing\n\nOr open this link: https://acme.erp.test/billing';
    const before: [BillingNoticeEmailProps['kind'], string, string[]][] = [
      [
        'payment_failed',
        'Payment failed for Acme',
        [
          'YOUR PAYMENT FAILED',
          'We could not take the latest payment for Acme.',
          'If it stays unpaid, the workspace becomes read-only on 2027-01-15 (UTC).',
          'Please check the payment method on the billing page of the workspace.',
          link,
        ],
      ],
      [
        'trial_ending',
        'The trial of Acme ends soon',
        [
          'YOUR TRIAL ENDS SOON',
          'The trial of Acme is coming to an end.',
          'It ends on 2027-01-15 (UTC). After that the workspace becomes read-only.',
          'To keep working without a break, choose a plan and add a payment method on the billing page.',
          link,
        ],
      ],
      [
        'trial_card',
        'The trial of Acme ends soon',
        [
          'YOUR TRIAL ENDS SOON',
          'The trial of Acme is coming to an end.',
          'It ends on 2027-01-15 (UTC). The paid subscription starts then, and the card is charged.',
          'You do not need to do anything. Whoever manages billing can change how you pay on the billing page of the workspace.',
          link,
        ],
      ],
      [
        'restricted',
        'Acme is now read-only',
        [
          'YOUR WORKSPACE IS READ-ONLY',
          'Acme is now read-only because no payment was received. You can still see your data, but not change it.',
          'If nothing is paid, the workspace can no longer be used from 2027-01-15 (UTC).',
          'Pay on the billing page of the workspace to restore full access at once.',
          link,
        ],
      ],
      [
        'shut',
        'Acme can no longer be used',
        [
          'YOUR WORKSPACE IS SHUT',
          'Acme can no longer be used because no payment was received. Nothing has been deleted.',
          'Pay on the billing page of the workspace to open it again.',
          link,
        ],
      ],
      [
        'closed',
        'Acme was closed',
        [
          'YOUR WORKSPACE WAS CLOSED',
          'Acme was closed and can no longer be used.',
          'To use it again, or if you think this is a mistake, contact support.',
          'The workspace is closed, so this email has no link to it.',
        ],
      ],
    ];
    for (const [kind, subject, text] of before) {
      const mail = await billingNoticeMessage('payer@example.test', {
        kind,
        workspace: 'Acme',
        link: kind === 'closed' ? null : 'https://acme.erp.test/billing',
        date: kind === 'shut' || kind === 'closed' ? null : date,
        // Known of every workspace that is kept: only the kinds that say it name it.
        keepUntil: date,
        payOpensDays: null,
      });
      expect([mail.subject, mail.text], kind).toEqual([subject, [...text, foot].join('\n\n')]);
    }
  });
});

describe('the payload of the two kinds', () => {
  it('is a notice with a key of its own rule only', () => {
    const E = 'ending:2026-01-02';
    for (const key of [E, `${E}:held`, `${E}:open:2026-02-03`]) {
      expect(noticeOf({ key, kind: 'ending' })).toEqual({ key, kind: 'ending' });
      expect(noticeOf({ key, kind: 'ended' })).toBeNull();
    }
    const ended = { key: 'ended:2026-01-02', kind: 'ended' };
    expect(noticeOf(ended)).toEqual(ended);
    for (const key of [`${E}:open:`, `${E}:open`, `${E}:held:open:2026-02-03`, 'ending:held']) {
      expect(noticeOf({ key, kind: 'ending' }), key).toBeNull();
    }
    expect(noticeOf({ key: 'ended:2026-01-02:held', kind: 'ended' })).toBeNull();
  });
});
