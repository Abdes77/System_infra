// An account that does not pay: what the schedules and the runner do per billing stage (the rule
// of `@erp/jobs` `account.ts` and the list `src/jobs/accounts.ts`; review I,
// autobuild/reviews/chain-f/I-unpaid-accounts.md, findings I1 to I3). Through the real schedule
// (`runSchedules`), dispatcher and runner (`runJob`, `runJobsUntilIdle`), with this file's own
// tenants put in each stage. On main before the rule every case below sent the mail and made the
// model call (the review's run).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { scratchQueue, withConn } from '@erp/db/testing';
import {
  namedAccountOf,
  registeredJobs,
  registeredSchedules,
  runJob,
  runSchedules,
  syncSchedules,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { modelHooks } from '../../src/adapters/model.ts';
import { EXPERIMENTS_TENANT_TICK_JOB } from '../../src/experiments/tenant-tick.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { sendHooks } from '../../src/inbox/send/job.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { sweepInbox } from '../../src/inbox/sweep.ts';
import { registerServerJobs } from '../../src/index.ts';
import { SERVER_JOB_ACCOUNTS } from '../../src/jobs/accounts.ts';
import { NOTIFICATIONS_DIGEST_JOB } from '../../src/jobs/notifications-digest.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import { commitNotify } from '../../src/notifications/notify.ts';
import { seedTenant } from '../../src/testing.ts';
import { callTools } from '../inbox/ai/conversations.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
} from '../inbox/support.ts';

const fakeInbox = mkdtempSync(join(tmpdir(), 'jobs-account-'));
process.env.FAKE_INBOX_DIR = fakeInbox;
delete process.env.RESEND_API_KEY;

const DAILY = defineNotificationKind({
  key: 'jobsaccount.daily',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});
const MAILED = defineNotificationKind({
  key: 'jobsaccount.mailed',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});

const NOTIFY = ['notifications.inbox', 'notifications.email', 'notifications.push'];
const seedActor = { userId: null, staffId: null, requestId: 'jobs-account-test' };
const days = (n: number) => new Date(Date.now() - n * 86_400_000);

type Kind =
  | 'ok'
  | 'alert'
  | 'restricted'
  | 'shut'
  | 'trial_ended'
  | 'trial_features_off'
  | 'closed';

async function setStage(tenantId: string, kind: Kind): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    if (kind === 'alert' || kind === 'restricted' || kind === 'shut') {
      const since = days(kind === 'alert' ? 3 : kind === 'restricted' ? 20 : 40);
      await c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, $2)
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since, updated_at = now()`,
        [tenantId, since],
      );
    }
    if (kind === 'trial_ended' || kind === 'trial_features_off') {
      const offer = newId();
      await c.query(
        `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by, features_off)
         values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3::uuid, $4::text[])`,
        [offer, `jba-${offer.slice(-12)}`, newId(), ['domains.custom', 'notifications.email']],
      );
      const ends = kind === 'trial_ended' ? days(5) : days(-5);
      await c.query(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id) values ($1::uuid, $2, $3::uuid)
         on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at,
           trial_offer_id = excluded.trial_offer_id, updated_at = now()`,
        [tenantId, ends, offer],
      );
    }
    if (kind === 'closed') {
      await c.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
        tenantId,
      ]);
    }
  });
}

interface T {
  kind: Kind;
  tenantId: string;
  users: { id: string; email: string }[];
}

async function notifyTenant(kind: Kind): Promise<T> {
  const name = `jba${newId().replaceAll('-', '').slice(-10)}`;
  const emails = [`owner.${name}@example.test`, `member.${name}@example.test`];
  const seeded = await seedTenant({ subdomain: name, plan: 'standard', users: emails });
  await grantFeatures(seeded.tenantId, NOTIFY);
  return {
    kind,
    tenantId: seeded.tenantId,
    users: emails.map((email) => ({ id: seeded.users[email] as string, email })),
  };
}

const stateOf = async (tenantId: string) => {
  const billing = await platformApi().billing_state(tenantId);
  const runtime = await platformApi().tenant_runtime(tenantId);
  const request = await runtimeReader().fresh(tenantId);
  return {
    status: runtime?.status ?? null,
    state: billing?.state ?? null,
    stage: billing?.stage ?? null,
    runnerSeesDigestFeature: runtime?.features.includes('notifications.email') ?? null,
    requestSeesDigestFeature: request?.features.includes('notifications.email') ?? null,
  };
};

let scratch: Awaited<ReturnType<typeof scratchQueue>> | null = null;
let queue: Queue;

beforeAll(async () => {
  registerServerJobs();
  scratch = await scratchQueue({ retryDelay: 0 });
  queue = scratch.queue;
}, 120_000);

afterAll(async () => {
  await scratch?.drop();
  await closeJobsHarness();
  resetJobs();
  rmSync(fakeInbox, { recursive: true, force: true });
}, 60_000);

describe('the list of job accounts', () => {
  it('names every registered tenant job, and only registered jobs', () => {
    const jobs = registeredJobs().filter((j) => j.queue !== 'staff');
    const unnamed = jobs.filter((j) => namedAccountOf(j) === undefined).map((j) => j.name);
    expect(unnamed).toEqual([]);
    const names = new Set(jobs.map((j) => j.name));
    expect(Object.keys(SERVER_JOB_ACCOUNTS).filter((name) => !names.has(name))).toEqual([]);
  });

  it('exactly these jobs wait and exactly these are dropped; every other tenant job records', () => {
    // What each job named, in the list or at `defineJob`.
    const of = (account: string) =>
      registeredJobs()
        .filter((job) => job.queue !== 'staff' && namedAccountOf(job) === account)
        .map((job) => job.name)
        .sort();
    // A waiting event stays open in the outbox as long as the account is shut: only these three.
    expect(of('waits')).toEqual(['auth.invitation.email', 'knowledge.crawl', 'workflows.leave']);
    expect(of('drops')).toEqual([
      'automations.results',
      'comments.notify',
      'inbox.leads.assess',
      'inbox.reply',
      'inbox.send',
      'inbox.whatsapp.templates.sync',
      'intake.collect',
      'intake.load',
      'intake.preview',
      'intake.propose',
      'notifications.deliver',
      'notifications.digest',
      'schedule.calendars.sync',
    ]);
    expect(of('settles')).toEqual([
      'advertising.funds-closeout',
      'payments.daily',
      'payments.look',
      'payments.refund.send',
      'payments.tell',
      'sites.visits-clean',
    ]);
    // A job that deletes by date or minimises personal data runs in every stage.
    for (const name of [
      'experiments.tenant-tick',
      'lifecycle.sweep',
      'files.sweep',
      'assistant.files.sweep',
      'ai.conversations.expire',
      'notifications.cleanup',
      'print.outputs.cleanup',
      'records.commands.sweep',
      'records.import.sweep',
      'webhooks.cleanup',
      'workflows.cleanup',
      'billing.notice',
    ]) {
      expect(SERVER_JOB_ACCOUNTS[name], name).toBe('records');
    }
  });
});

/**
 * The only jobs that also run in a closed workspace, until its deletion began to remove rows, and
 * why. A new one needs its reason here: it must end what is owed or what happened outside already,
 * and start nothing (`account.ts` of `@erp/jobs`).
 */
const SETTLES: Record<string, string> = {
  'advertising.funds-closeout':
    'ends the collection of prepaid advertising money and pays back what is left; charges nothing',
  'payments.refund.send': 'sends a refund that was asked for: money owed to a person (Q45.913)',
  'payments.look': 'stores what the provider says of a payment made before the closing',
  'payments.tell': 'tells the admins of a dispute or a refund that did not arrive, by mail',
  'payments.daily': 'finds the looks and refunds above whose job was lost',
  'sites.visits-clean':
    'deletes what a website kept of its visitors when the time they were told is over; starts nothing',
};

it('exactly these jobs settle in a closed workspace, each with its reason', () => {
  const settling = registeredJobs().filter((j) => namedAccountOf(j) === 'settles');
  expect(settling.map((j) => j.name).sort()).toEqual(Object.keys(SETTLES).sort());
  expect(
    registeredSchedules()
      .filter((s) => namedAccountOf(s.job) === 'settles')
      .map((s) => s.name)
      .sort(),
  ).toEqual(['advertising.funds-closeout', 'payments.daily', 'sites.visits-clean']);
});

describe('jobs for an account that does not pay', () => {
  it('notifications.digest: who gets the daily summary by e-mail', async () => {
    const kinds: Kind[] = [
      'ok',
      'alert',
      'restricted',
      'shut',
      'trial_ended',
      'trial_features_off',
      'closed',
    ];
    const tenants: T[] = [];
    for (const kind of kinds) {
      const t = await notifyTenant(kind);
      const made = await commitNotify(getTenantDb(t.tenantId), seedActor, {
        kind: DAILY.key,
        userIds: t.users.map((u) => u.id),
        actorUserId: null,
        text: { title: { en: `SECRET deal of ${kind}: 50,000 EUR` } },
      });
      expect(made.created).toBe(2);
      await inChange(getTenantDb(t.tenantId), (tx) =>
        tx.query(
          `insert into tenant.notification_users (tenant_id, user_id, digest_hour, time_zone, locale, last_digest_on)
           select $1::uuid, u, 0, 'UTC', null, null from unnest($2::uuid[]) as u
           on conflict (tenant_id, user_id) do update set digest_hour = 0, time_zone = 'UTC', last_digest_on = null`,
          [tx.tenantId, t.users.map((u) => u.id)],
        ),
      );
      await setStage(t.tenantId, kind);
      tenants.push(t);
    }
    const tenantIds = tenants.map((t) => t.tenantId);
    await syncSchedules(queue, { scheduleNames: [NOTIFICATIONS_DIGEST_JOB] });
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [NOTIFICATIONS_DIGEST_JOB],
      ),
    );
    const counts = await runSchedules(queue, {
      tenantIds,
      scheduleNames: [NOTIFICATIONS_DIGEST_JOB],
    });
    const fetched = await queue.fetch('interactive', { batchSize: 20 });
    const outcome = new Map<string, string>();
    for (const job of fetched) {
      const data = job.data as { tenantId: string };
      outcome.set(data.tenantId, await runJob(job, { queue }));
    }
    const table = [];
    for (const t of tenants) {
      let mails = 0;
      let withContent = 0;
      for (const u of t.users) {
        const inbox = await readFakeInbox(u.email);
        mails += inbox.length;
        withContent += inbox.filter((m) => m.text.includes(`SECRET deal of ${t.kind}`)).length;
      }
      table.push({
        kind: t.kind,
        ...(await stateOf(t.tenantId)),
        scheduled: outcome.has(t.tenantId),
        runOutcome: outcome.get(t.tenantId) ?? null,
        mails,
        mailsWithRecordText: withContent,
      });
    }
    expect(counts).toMatchObject({ claimed: 1, sent: 2 });
    const got = Object.fromEntries(table.map((r) => [r.kind, r]));
    // Open accounts get their summary, with the text of the notification.
    for (const kind of ['ok', 'alert'] as Kind[]) {
      expect(got[kind], kind).toMatchObject({ scheduled: true, runOutcome: 'done', mails: 2 });
      expect(got[kind]?.mailsWithRecordText, kind).toBe(2);
    }
    expect(got.alert).toMatchObject({ status: 'active', stage: 'past_due' });
    // Read-only, shut and closed accounts, and a trial whose offer switches the feature off, get
    // none: the schedule passes them by.
    expect(got.restricted).toMatchObject({ status: 'active', stage: 'restricted' });
    expect(got.shut).toMatchObject({ status: 'active', stage: 'shut' });
    expect(got.trial_ended).toMatchObject({ status: 'active', stage: 'restricted' });
    expect(got.trial_features_off).toMatchObject({
      state: 'trialing',
      runnerSeesDigestFeature: true,
      requestSeesDigestFeature: false,
    });
    for (const kind of [
      'restricted',
      'shut',
      'trial_ended',
      'trial_features_off',
      'closed',
    ] as Kind[]) {
      expect(got[kind], kind).toMatchObject({ scheduled: false, runOutcome: null, mails: 0 });
    }
    // A job queued before the stage changed is stopped by the runner too.
    for (const kind of ['shut', 'trial_features_off'] as Kind[]) {
      const t = tenants.find((x) => x.kind === kind) as T;
      await queue.send('interactive', {
        v: 1,
        job: NOTIFICATIONS_DIGEST_JOB,
        tenantId: t.tenantId,
        ref: null,
        n: 0,
      });
      const [job] = await queue.fetch('interactive', { batchSize: 5 });
      expect(job, kind).toBeDefined();
      expect(await runJob(job as (typeof fetched)[number], { queue }), kind).toBe('skipped');
      for (const u of t.users) expect(await readFakeInbox(u.email), kind).toEqual([]);
    }
  }, 240_000);

  it('notifications.deliver: an instant e-mail in a shut tenant, through dispatch and runJob', async () => {
    const out = [];
    for (const kind of ['ok', 'shut', 'closed'] as Kind[]) {
      const t = await notifyTenant(kind);
      await setStage(t.tenantId, kind === 'closed' ? 'ok' : kind);
      const made = await commitNotify(getTenantDb(t.tenantId), seedActor, {
        kind: MAILED.key,
        userIds: t.users.map((u) => u.id),
        actorUserId: null,
        text: { title: { en: `INSTANT secret of ${kind}` } },
      });
      if (kind === 'closed') await setStage(t.tenantId, 'closed');
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      let mails = 0;
      let withTitle = 0;
      for (const u of t.users) {
        const inbox = await readFakeInbox(u.email);
        mails += inbox.filter((m) =>
          made.ids.some((id) => m.text.includes(`/inbox?n=${id}`)),
        ).length;
        withTitle += inbox.filter((m) =>
          `${m.subject} ${m.text}`.includes('INSTANT secret'),
        ).length;
      }
      const states = await getTenantDb(t.tenantId).read((tx) =>
        tx.query<{ email_state: string }>(
          'select email_state from tenant.notifications where tenant_id = $1::uuid and id = any($2::uuid[])',
          [tx.tenantId, made.ids],
        ),
      );
      out.push({
        kind,
        ...(await stateOf(t.tenantId)),
        created: made.created,
        ran: ran.map((r) => `${r.job}:${r.outcome}`),
        mails,
        withTitle,
        emailStates: states.map((r) => r.email_state),
        openEvents: (
          await getTenantDb(t.tenantId).read((tx) =>
            tx.query<{ n: number }>(
              `select count(*)::int as n from tenant.outbox
                where tenant_id = $1::uuid and processed_at is null and topic like 'job.notifications.%'`,
              [tx.tenantId],
            ),
          )
        )[0]?.n,
      });
    }
    const got = Object.fromEntries(out.map((r) => [r.kind, r]));
    expect(got.ok).toMatchObject({ mails: 2, emailStates: ['sent', 'sent'] });
    expect(got.ok?.ran.filter((r) => r.startsWith('notifications.deliver'))).toEqual([
      'notifications.deliver:done',
      'notifications.deliver:done',
    ]);
    // Shut: dropped. Each event is recorded done without a run, so nothing waits in the queue.
    expect(got.shut).toMatchObject({ stage: 'shut', mails: 0, emailStates: ['queued', 'queued'] });
    expect(got.shut?.ran.filter((r) => r.startsWith('notifications.deliver'))).toEqual([
      'notifications.deliver:skipped',
      'notifications.deliver:skipped',
    ]);
    expect(got.shut?.openEvents).toBe(0);
    expect(got.closed).toMatchObject({ mails: 0 });
  }, 240_000);

  it('inbox.reply and inbox.send: a customer message in a shut tenant', async () => {
    const usage = {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    };
    const out = [];
    for (const kind of ['ok', 'restricted', 'shut', 'trial_ended'] as Kind[]) {
      const transport = new MemoryTestTransport();
      sendHooks.testTransport = transport;
      inboxModelHooks.writeUsage = async () => {};
      inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as never };
      replyHooks.now = () => new Date(Date.now() + 6_000);
      const model = new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text', text: 'We can come by on Monday to take a look at the roof.' }],
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage,
          warnings: [],
        }),
      });
      modelHooks.languageModel = model;
      const t = await inboxTenant('jba');
      await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
      const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
      await inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
           on conflict (tenant_id) do update set ai = excluded.ai`,
          [tx.tenantId, JSON.stringify(ai)],
        ),
      );
      const channel = await addChannel(t, 'test');
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channel.id],
        ),
      );
      await setStage(t.tenantId, kind);
      const state = await stateOf(t.tenantId);
      // The customer's message arrives while the tenant is in this stage.
      await stageInbound(t.db, channel, testMessage({ text: 'My roof is leaking.' }));
      let ran: string[] = [];
      let error: string | null = null;
      try {
        const done = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
        ran = done.map((r) => `${r.job}:${r.outcome}`);
      } catch (e) {
        error = String(e);
      }
      const turns = await rows<{ outcome: string; tokens: number }>(
        t,
        `select outcome, tokens from tenant.inbox_ai_turns where tenant_id = $1::uuid`,
        [],
      );
      const outRows = await rows<{ state: string }>(
        t,
        `select state from tenant.inbox_messages where tenant_id = $1::uuid and direction = 'out'`,
        [],
      );
      out.push({
        kind,
        ...state,
        ran,
        error,
        modelCalls: model.doGenerateCalls.length,
        turns,
        outbound: outRows.map((r) => r.state),
        delivered: transport.deliveries.length,
        stored: (
          await rows<{ n: number }>(
            t,
            `select count(*)::int as n from tenant.inbox_messages
              where tenant_id = $1::uuid and direction = 'in' and state <> 'staged'`,
            [],
          )
        )[0]?.n,
      });
      modelHooks.languageModel = null;
      sendHooks.testTransport = null;
    }
    replyHooks.now = () => new Date();
    const got = Object.fromEntries(out.map((r) => [r.kind, r]));
    expect(got.ok).toMatchObject({ modelCalls: 1, outbound: ['sent'], delivered: 1, error: null });
    for (const kind of ['restricted', 'shut', 'trial_ended'] as Kind[]) {
      const r = got[kind];
      expect(r?.error, kind).toBeNull();
      // The customer's message is received and stored
      expect(r?.ran, kind).toContain('inbox.ingest:done');
      expect(r?.stored, kind).toBe(1);
      // and nothing is spent or sent for it: no model call, no turn, no outbound message.
      expect(r?.ran, kind).toContain('inbox.reply:skipped');
      expect(r, kind).toMatchObject({ modelCalls: 0, turns: [], outbound: [], delivered: 0 });
    }
  }, 300_000);

  it('inbox.leads.assess: a stored message of an account that is not open leaves no open event, and the next one after it is assessed with it', async () => {
    const leadMap = JSON.parse(
      readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
    ) as LeadMap;
    inboxModelHooks.writeUsage = async () => {};
    inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as never };
    try {
      for (const kind of ['restricted', 'shut', 'trial_ended'] as Kind[]) {
        const model = new MockLanguageModelV4({
          doGenerate: async () => callTools({ name: 'record_lead_facts', input: { facts: [] } }),
        });
        modelHooks.languageModel = model;
        const t = await inboxTenant('jba');
        await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.leads']);
        await bindLeads(t.db, seedActor, t.schema, leadMap);
        const channel = await addChannel(t, 'test');
        await setStage(t.tenantId, kind);
        const receive = async (text: string) => {
          await stageInbound(t.db, channel, testMessage({ from: 'one-customer', text }));
          const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
          return ran.map((r) => `${r.job}:${r.outcome}`);
        };
        /** The events the assessment runs on: how many there are, and how many stay open. */
        const events = async () =>
          (
            await rows<{ all: number; open: number }>(
              t,
              `select count(*)::int as all, count(*) filter (where processed_at is null)::int as open
                 from tenant.outbox
                where tenant_id = $1::uuid
                  and topic in ('inbox.message.stored', 'job.inbox.leads.assess')`,
            )
          )[0];
        const ran = await receive('My roof is leaking.');
        expect(ran, kind).toContain('inbox.ingest:done');
        expect(ran, kind).toContain('inbox.leads.assess:skipped');
        expect(await events(), kind).toEqual({ all: 1, open: 0 });
        expect(model.doGenerateCalls, kind).toHaveLength(0);
        if (kind !== 'shut') continue;
        // The company pays: the next message is assessed, from what was said before too.
        await withConn('migrator', 'platform', (c) =>
          c.query('update platform.tenant_billing set past_due_since = null where tenant_id = $1', [
            t.tenantId,
          ]),
        );
        expect(await receive('Can you come by?')).toContain('inbox.leads.assess:done');
        expect(model.doGenerateCalls).toHaveLength(1);
        const sent = JSON.stringify(model.doGenerateCalls[0]?.prompt);
        expect(sent).toContain('My roof is leaking.');
        expect(sent).toContain('Can you come by?');
        expect(await events()).toEqual({ all: 2, open: 0 });
      }
    } finally {
      modelHooks.languageModel = null;
    }
  }, 300_000);

  it('experiments.tenant-tick: the hourly run also goes to a shut tenant, so who-got-what is deleted by date', async () => {
    const t = await notifyTenant('shut');
    await grantFeatures(t.tenantId, ['experiments.core']);
    await setStage(t.tenantId, 'shut');
    expect((await stateOf(t.tenantId)).stage).toBe('shut');
    await syncSchedules(queue, { scheduleNames: [EXPERIMENTS_TENANT_TICK_JOB] });
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [EXPERIMENTS_TENANT_TICK_JOB],
      ),
    );
    const counts = await runSchedules(queue, {
      tenantIds: [t.tenantId],
      scheduleNames: [EXPERIMENTS_TENANT_TICK_JOB],
    });
    expect(counts).toMatchObject({ claimed: 1, sent: 1 });
    const [job] = await queue.fetch('automation', { tenantIds: [t.tenantId] });
    if (!job) throw new Error('the tick was not queued');
    expect(await runJob(job, { queue, role: 'client' })).toBe('done');
  }, 120_000);

  it('inbox.send: a queued message of a shut tenant ends failed, the sweep queues nothing more, and paying does not send it', async () => {
    const usage = {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    };
    const transport = new MemoryTestTransport();
    sendHooks.testTransport = transport;
    inboxModelHooks.writeUsage = async () => {};
    inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as never };
    replyHooks.now = () => new Date(Date.now() + 6_000);
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'We can come tomorrow at 9.' }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage,
        warnings: [],
      }),
    });
    try {
      const t = await inboxTenant('jba');
      await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
      const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
      await inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
           on conflict (tenant_id) do update set ai = excluded.ai`,
          [tx.tenantId, JSON.stringify(ai)],
        ),
      );
      const channel = await addChannel(t, 'test');
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channel.id],
        ),
      );
      await stageInbound(t.db, channel, testMessage({ text: 'Can you come by?' }));
      await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      expect(transport.deliveries).toHaveLength(1);
      const outbound = () =>
        rows<{ state: string; error_code: string | null }>(
          t,
          `select state, error_code from tenant.inbox_messages
            where tenant_id = $1::uuid and direction = 'out'`,
          [],
        );
      const sendEvents = async () =>
        (
          await rows<{ n: number }>(
            t,
            `select count(*)::int as n from tenant.outbox
              where tenant_id = $1::uuid and topic = 'job.inbox.send'`,
            [],
          )
        )[0]?.n ?? 0;
      // The answer is on its way (queued long ago, no part of it out) when the account is shut.
      await inChange(t.db, async (tx) => {
        await tx.query('delete from tenant.inbox_message_parts where tenant_id = $1::uuid', [
          tx.tenantId,
        ]);
        return tx.query(
          `update tenant.inbox_messages
              set state = 'queued', sent_at = null, updated_at = now() - interval '10 minutes'
            where tenant_id = $1::uuid and direction = 'out'`,
          [tx.tenantId],
        );
      });
      await setStage(t.tenantId, 'shut');
      const sweep = () => sweepInbox(jobContext(t, newId()));
      const before = await sendEvents();
      await sweep();
      expect(await sendEvents(), 'the sweep queued the message again').toBe(before + 1);
      const ran = (await runJobsUntilIdle({ tenantIds: [t.tenantId] })).map(
        (r) => `${r.job}:${r.outcome}`,
      );
      expect(ran).toContain('inbox.send:skipped');
      // It ends there, with a plain reason; nothing is left for the sweep.
      expect(await outbound()).toEqual([{ state: 'failed', error_code: 'account_not_active' }]);
      await sweep();
      await sweep();
      expect(await sendEvents()).toBe(before + 1);
      // The company pays: nothing sends the old answer by itself.
      await withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenant_billing set past_due_since = null where tenant_id = $1', [
          t.tenantId,
        ]),
      );
      expect((await stateOf(t.tenantId)).stage).not.toBe('shut');
      await sweep();
      await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      expect(await outbound()).toEqual([{ state: 'failed', error_code: 'account_not_active' }]);
      expect(transport.deliveries).toHaveLength(1);
    } finally {
      modelHooks.languageModel = null;
      sendHooks.testTransport = null;
      replyHooks.now = () => new Date();
    }
  }, 300_000);
});
