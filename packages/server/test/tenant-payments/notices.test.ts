// Telling the admins of a payment (step TWS9S13; autobuild/SPEC.md Q45.905): the job
// `payments.tell`, run by the real runner. A tenant as it is made has no notification centre, and
// each admin gets one platform mail, however often the job runs and whoever's address fails; with
// `notifications.inbox` each gets one notice. Where no mail can leave, or nobody is an admin, the
// operators get one alarm and nobody is told. That a fact of a payment queues the job is proven in
// apply.test.ts and hook.test.ts.
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { jobByName, type RunOutcome } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { renderMany } from '../../src/notifications/render.ts';
import { PAYMENTS_TELL_JOB } from '../../src/tenant-payments/jobs.ts';
import {
  type AdminNotice,
  type AdminNoticeCode,
  tellAdmins,
} from '../../src/tenant-payments/notices.ts';
import { adminTenant, type BillingTenant } from '../billing/advance-support.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { rowsOf } from '../notifications/support.ts';
import { asMigrator } from '../schedule/support.ts';
import { setStatus } from './closing.ts';
import { type AppRig, runOnce, startPaymentsRig, storedPayment } from './payments-rig.ts';
import { giveAccount, type PayingTenant, setPayments, withoutIds } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const DAY = '2027-01-08';
let rig: AppRig;
/** As a tenant is made: two admins, one who is none, and no notification feature. */
let plain: BillingTenant;
/** The same with the notification centre. */
let centre: BillingTenant;
let nobody: string;
const logged: string[] = [];

beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  resetJobs();
  registerServerJobs();
  [plain, centre] = await Promise.all([adminTenant('ptp', 2), adminTenant('ptc', 2)]);
  await grantFeatures(centre.tenantId, ['notifications.inbox', 'notifications.email']);
  nobody = (await createTestTenant({ planKey: 'standard' })).tenantId;
}, 120_000);
afterAll(async () => {
  await rig.close();
  await closeJobsHarness();
  resetJobs();
  const ids = [plain, centre].filter(Boolean).map((t) => t.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 30_000);
beforeEach(async () => {
  rig.use();
  logged.length = 0;
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-payments-tell-')));
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(logged.join('\n')).not.toMatch(/@example\.test|acct_/);
});

/** What is reported to the operators is a line of the log too. */
const alarmsOf = (code: string) => logged.filter((line) => line.startsWith(`payments: ${code} `));

/** A payment of the tenant: only that it is there counts here. */
async function plant(tenantId: string): Promise<string> {
  const id = newId();
  await asMigrator(
    tenantId,
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
        automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, email, state)
     values ($1::uuid, $2::uuid, 'test.tell', 'order-7', $2::uuid, 98765, 'SEK',
             '[{"name": "Chair", "quantity": 1, "unitMinor": 98765}]', false,
             'https://shop.example.test/', 'https://shop.example.test/', 'acct_tell',
             encode(sha256($2::text::bytea), 'hex'), now(), 'payer@example.test', 'started')`,
    [tenantId, id],
  );
  return id;
}

/** Queues what a payment tells, in a change as ./apply.ts makes it, and answers its outbox id. */
async function queue(tenantId: string, notice: AdminNotice): Promise<string> {
  await inChange(getTenantDb(tenantId), (tx) => tellAdmins(tx, notice));
  const [row] = await asMigrator<{ id: string }>(
    tenantId,
    `select id from (
       select id, topic, payload from tenant.outbox where tenant_id = $1::uuid
       union all
       select id, topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid) o
      where topic = 'job.payments.tell' and payload->>'paymentId' = $2 order by id desc limit 1`,
    [tenantId, notice.paymentId],
  );
  return row?.id as string;
}
const run = (tenantId: string, ref: string): Promise<RunOutcome> =>
  runOnce({ tenantId } as PayingTenant, PAYMENTS_TELL_JOB, ref);
/** A new payment and its notice, run once. */
async function told(tenantId: string, code: AdminNoticeCode, day: string | null = null) {
  const paymentId = await plant(tenantId);
  const ref = await queue(tenantId, { paymentId, code, day });
  return { paymentId, ref, outcome: await run(tenantId, ref) };
}

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
const mails = async (): Promise<Mail[]> => {
  const dir = process.env.FAKE_INBOX_DIR as string;
  const names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  return Promise.all(names.map(async (n) => JSON.parse(await readFile(join(dir, n), 'utf8'))));
};
const adminsOf = (t: BillingTenant) => t.emails.slice(0, 2).sort();
const noticesOf = (tenantId: string, paymentId: string) =>
  rowsOf<{ user_id: string; kind: string; subject: unknown; email_state: string; id: string }>(
    tenantId,
    `select id, user_id, kind, subject, email_state from tenant.notifications
      where tenant_id = $1::uuid and subject->>'paymentId' = $2 order by user_id`,
    [tenantId, paymentId],
  );

it('runs for every tenant, also for one whose payments were switched off', () => {
  expect(jobByName(PAYMENTS_TELL_JOB)).toMatchObject({ queue: 'interactive', feature: 'core' });
});

describe('a tenant as it is made, without the notification centre', () => {
  it.each<[AdminNoticeCode, string | null, RegExp]>([
    ['differs', null, /not what was agreed/],
    ['dispute_open', DAY, /asks for the money .*back/],
    ['dispute_won', null, /in your favour/],
    ['dispute_lost', null, /went back to the payer/],
    ['refund_failed', null, /did not reach the payer/],
    ['refund_unclear', null, /cannot find out whether it was/],
  ])(
    '%s: each admin gets one mail, and it says what, of what, and where to look',
    async (code, day, what) => {
      const { paymentId, ref, outcome } = await told(plain.tenantId, code, day);
      expect(outcome).toBe('done');
      // It runs again: a worker was killed after the last mail.
      expect(['done', 'skipped']).toContain(await run(plain.tenantId, ref));
      const sent = await mails();
      expect(sent.map((m) => m.to).sort()).toEqual(adminsOf(plain));
      for (const { subject, text, html } of sent) {
        expect(subject).toContain(plain.name);
        const flat = text.replace(/\s+/g, ' ');
        expect(flat).toMatch(what);
        expect(flat).toContain(plain.name);
        expect(flat).toContain(paymentId);
        expect(flat).toMatch(/[Ll]ook in Stripe/);
        expect(flat.includes('The last day to answer is')).toBe(day !== null);
        if (day !== null) expect(flat).toContain(`The last day to answer is ${day} (UTC).`);
        // No name, no address and no sum of the payer; no placeholder left.
        const said = withoutIds(`${subject} ${flat} ${html}`, plain.name, plain.host, paymentId);
        expect(said).not.toMatch(/payer@|98[.,]?765|987|SEK|Chair|acct_|\{\{/);
      }
      expect(await noticesOf(plain.tenantId, paymentId)).toEqual([]);
      expect(logged.filter((line) => line.startsWith('payments: '))).toEqual([]);
    },
  );

  it('one address fails first: the others have their mail, and the repeat sends only what is missing', async () => {
    const [bad] = adminsOf(plain) as [string, string];
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    let fails = 1;
    const asked: { to: string; key: string | null; ok: boolean }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const { to } = JSON.parse(String(init.body)) as { to: string | string[] };
        const key = new Headers(init.headers).get('idempotency-key');
        const address = String(to);
        const ok = address !== bad || fails === 0;
        if (!ok) fails -= 1;
        asked.push({ to: address, key, ok });
        return new Response(JSON.stringify(ok ? { id: newId() } : { message: 'no' }), {
          status: ok ? 200 : 503,
        });
      }),
    );
    const paymentId = await plant(plain.tenantId);
    const ref = await queue(plain.tenantId, { paymentId, code: 'differs', day: null });
    expect(await run(plain.tenantId, ref)).toBe('failed');
    expect(asked.map((a) => a.to).sort()).toEqual(adminsOf(plain));
    expect(asked.filter((a) => a.ok).map((a) => a.to)).toEqual([adminsOf(plain)[1]]);
    expect(await run(plain.tenantId, ref)).toBe('done');
    // The provider sends one mail for each key: one a person, whatever was asked twice.
    const keys = new Map(asked.filter((a) => a.ok).map((a) => [a.key, a.to]));
    expect([...keys.values()].sort()).toEqual(adminsOf(plain));
    for (const [key, to] of keys) {
      const userId = plain.userIds[plain.emails.indexOf(to)];
      expect(key).toBe(`payments-tell:${plain.tenantId}:payments.tell:${ref}:${userId}`);
    }
  });

  it('two payments, and two facts of one payment, are told apart', async () => {
    const paymentId = await plant(plain.tenantId);
    for (const code of ['dispute_open', 'dispute_won'] as const) {
      expect(
        await run(plain.tenantId, await queue(plain.tenantId, { paymentId, code, day: null })),
      ).toBe('done');
    }
    expect(await mails()).toHaveLength(4);
  });

  it('no mail can leave: nothing is sent or said to be, and the operators get one alarm', async () => {
    vi.stubEnv('FAKE_INBOX_DIR', undefined);
    const { paymentId, outcome } = await told(plain.tenantId, 'differs');
    expect(outcome).toBe('done');
    const lines = alarmsOf('mail_not_configured');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(paymentId);
    expect(lines[0]).toContain(plain.tenantId);
    const said = await asMigrator(
      plain.tenantId,
      `select 1 from tenant.audit_log where tenant_id = $1::uuid and action = 'payments.tell'
       union all
       select 1 from tenant.audit_log_v2 where tenant_id = $1::uuid and action = 'payments.tell'`,
      [plain.tenantId],
    );
    expect(said).toEqual([]);
  });

  it('nobody is an admin: one alarm of its own', async () => {
    expect((await told(nobody, 'differs')).outcome).toBe('done');
    expect(alarmsOf('no_admin')).toHaveLength(1);
    expect(await mails()).toEqual([]);
  });
});

describe('a tenant with the notification centre', () => {
  it.each<[AdminNoticeCode, string, string | null, string]>([
    ['differs', 'payments.differs', null, 'not what was agreed'],
    ['dispute_open', 'payments.dispute', DAY, `The last day to answer: ${DAY}.`],
    ['dispute_open', 'payments.dispute', null, 'The last day to answer: none given.'],
    ['dispute_lost', 'payments.dispute_closed', null, 'has decided'],
    ['refund_failed', 'payments.refund_failed', null, 'did not reach the payer'],
    ['refund_unclear', 'payments.refund_failed', null, 'we could not find out whether it did'],
  ])(
    '%s: one notice for each admin (%s, %s), and no second mail',
    async (code, kind, day, says) => {
      const { paymentId, ref, outcome } = await told(centre.tenantId, code, day);
      expect(outcome).toBe('done');
      expect(await run(centre.tenantId, ref)).toBe('skipped');
      const notices = await noticesOf(centre.tenantId, paymentId);
      expect(notices.map((n) => n.user_id)).toEqual(centre.userIds.slice(0, 2).sort());
      for (const n of notices) {
        expect(n.kind).toBe(kind);
        expect(n.subject).toEqual({ paymentId, code, ...(day === null ? {} : { day }) });
        expect(n.email_state).toBe('queued');
      }
      // None from here; the notification centre sends its own, one each.
      expect(await mails()).toEqual([]);
      await runJobsUntilIdle({ tenantIds: [centre.tenantId] });
      const sent = await mails();
      expect(sent.map((m) => m.to).sort()).toEqual(adminsOf(centre));
      for (const { text } of sent) expect(text.replace(/\s+/g, ' ')).toContain(says);
      const [first] = notices;
      const [read] = await renderMany(
        [
          {
            id: String(first?.id),
            kind,
            actorUserId: null,
            typeId: null,
            recordId: null,
            subject: first?.subject,
            text: null,
          },
        ],
        {} as never,
        'en',
        centre.tenantId,
      );
      expect(read?.body).toContain(says);
    },
  );
});

it('a closed workspace that has the notification centre is told by mail: nobody can open its centre', async () => {
  const t = await adminTenant('ptx', 2);
  await grantFeatures(t.tenantId, ['notifications.inbox', 'notifications.email']);
  const paymentId = await plant(t.tenantId);
  const ref = await queue(t.tenantId, { paymentId, code: 'dispute_open', day: DAY });
  await setStatus(t.tenantId, 'closed');
  expect(await run(t.tenantId, ref)).toBe('done');
  expect(await run(t.tenantId, ref)).toBe('skipped');
  const sent = await mails();
  expect(sent.map((m) => m.to).sort()).toEqual(adminsOf(t));
  for (const { text } of sent) expect(text).toContain(paymentId);
  expect(await noticesOf(t.tenantId, paymentId)).toEqual([]);
});

it('takes nothing for a payload that is none, or for a payment of another tenant', async () => {
  const theirs = await plant(centre.tenantId);
  const own = await plant(plain.tenantId);
  const commit = vi.fn();
  for (const payload of [
    {},
    null,
    { paymentId: own },
    { paymentId: own, code: 'constructor' },
    { paymentId: "x' or true", code: 'differs' },
    { paymentId: theirs, code: 'differs', day: null },
    { paymentId: newId(), code: 'differs', day: null },
  ]) {
    await jobByName(PAYMENTS_TELL_JOB)?.handler({
      ...{ job: PAYMENTS_TELL_JOB, tenantId: plain.tenantId, attempt: 1, lastAttempt: false },
      ...{ signal: new AbortController().signal, db: getTenantDb(plain.tenantId), commit },
      ...{ actor: { userId: null, staffId: null, requestId: 'job:test' }, idempotencyKey: newId() },
      event: { id: newId(), topic: 'job.payments.tell', payload, createdAt: new Date() },
    } as never);
  }
  expect(commit).not.toHaveBeenCalled();
  expect(await mails()).toEqual([]);
  expect(logged).toEqual([]);
});

it('from the event of Stripe to the mail: a payment of a new tenant that differs, and its dispute', async () => {
  const t = await adminTenant('pte');
  await setPayments(t.tenantId, true);
  const accountId = await giveAccount(rig, t.tenantId);
  const db = getTenantDb(t.tenantId);
  const p = await rig.opened({ tenantId: t.tenantId, host: t.host, db, accountId });
  const events = await rig.during(async () => {
    await rig.connect.paySession(p.sessionId, { amount: 300 });
    await rig.connect.openDispute(rig.intentOf(p.sessionId), { dueBy: Date.parse(DAY) / 1000 });
  });
  for (const event of [...events, ...events]) expect(await rig.send(event)).toBe(200);
  expect(await storedPayment(p)).toMatchObject({ state: 'differs', dispute: 'open' });
  await runJobsUntilIdle({ tenantIds: [t.tenantId] });
  const sent = await mails();
  expect(sent.map((m) => m.to)).toEqual([t.emails[0], t.emails[0]]);
  expect(sent.map((m) => /is disputed|agreed sum/.exec(m.subject)?.[0]).sort()).toEqual([
    'agreed sum',
    'is disputed',
  ]);
  for (const { text } of sent) expect(text).toContain(p.paymentId);
  expect(sent.some((m) => m.text.includes(DAY))).toBe(true);
});
