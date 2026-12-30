// The steps wait, notify and email of the workflow engine (docs/design/part-08.md 2.31, 2.38,
// 2.40, 4.5 "Step runners"; step T08ES06), with their own runners: a wait of hours and of a
// formula date holds the run `waiting` with `wake_at` and the `outbox_id` of its job, a time in
// the past continues at once, and the delayed job finishes it; notify reaches members only, one
// notification per person, and a repeated job creates none twice; more than 200 people fails;
// email: 21 addresses and a bad address fail, the day's limit fails `limit_emails`, a crash
// between the claim and `sent` sends again with the same key (one message in the fake inbox), and
// a repeated job after `sent` sends nothing.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { readFakeInbox } from '../../src/adapters/email.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { WORKFLOWS_STEP_JOB } from '../../src/jobs/workflows-step.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { getKind } from '../../src/notifications/kinds.ts';
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { emailKeyOf } from '../../src/workflows/steps/email.ts';
import { runnerOf, type StepContext, type StepRunner } from '../../src/workflows/steps/index.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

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

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-wf-email-'));

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const OWNER = objectOf('field', 'owner', DEAL).id;
const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

/** A service role that reads deals: the principal of every workflow here. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e601';
/** A role held by more than 200 members. */
const CROWD_ROLE = '0190f300-0000-7000-8000-00000000e602';
const role = (id: string, key: string, rules: object): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const roles = [
  role(BOT_ROLE, 'x_wf_mail_bot', { [DEAL]: { read: { allow: true } } }),
  role(CROWD_ROLE, 'x_wf_crowd', {}),
];

/** A user id that is no member of the tenant. */
const STRANGER = newId();

const f = (formula: string) => ({ formula });
const S = Object.fromEntries(
  ['hours', 'future', 'past', 'after1', 'after2', 'after3', 'notify', 'crowd', 'email'].map((k) => [
    k,
    newId(),
  ]),
) as Record<string, string>;
const W = {
  hours: newId(),
  future: newId(),
  past: newId(),
  notify: newId(),
  crowd: newId(),
  email: newId(),
};
const bodyOf = (name: string, steps: { id: string }[]) => ({
  name: { en: name },
  enabled: true,
  start: steps[0]?.id,
  trigger: { kind: 'button', typeId: DEAL },
  runAs: { kind: 'role', roleId: BOT_ROLE },
  steps,
});
/** A last step that changes nothing. */
const end = (id: string) => ({ id, type: 'condition', when: f('1 = 1') });
const BODIES: Record<keyof typeof W, ReturnType<typeof bodyOf>> = {
  hours: bodyOf('Wait two hours', [
    { id: S.hours as string, type: 'wait', hours: 2, next: S.after1 },
    end(S.after1 as string),
  ] as { id: string }[]),
  future: bodyOf('Wait for a date', [
    { id: S.future as string, type: 'wait', until: f('DATE(2100, 1, 1)'), next: S.after2 },
    end(S.after2 as string),
  ] as { id: string }[]),
  past: bodyOf('Wait for a past date', [
    { id: S.past as string, type: 'wait', until: f('DATE(2000, 1, 1)'), next: S.after3 },
    end(S.after3 as string),
  ] as { id: string }[]),
  notify: bodyOf('Tell the team', [
    {
      id: S.notify as string,
      type: 'notify',
      to: {
        users: [STRANGER],
        roles: [ROLE_IDS.viewer, ROLE_IDS.admin],
        userFields: [f('owner')],
      },
      title: { en: 'Look at {record}' },
      body: { en: '{actor} asks you to look.' },
      record: 'trigger',
    },
  ] as { id: string }[]),
  crowd: bodyOf('Tell everyone', [
    {
      id: S.crowd as string,
      type: 'notify',
      to: { roles: [CROWD_ROLE] },
      title: { en: 'Hello all' },
    },
  ] as { id: string }[]),
  email: bodyOf('Mail the contact', [
    {
      id: S.email as string,
      type: 'email',
      to: [f('description')],
      subject: { en: 'About {{ name }}' },
      body: { en: 'Hello,\n\nThe deal {{ name }} is {{ stage }}.' },
    },
  ] as { id: string }[]),
};
const workflowObjects = (Object.keys(W) as (keyof typeof W)[]).map(
  (k) =>
    ({ id: W[k], kind: 'workflow', key: `x_wf_wne_${k}`, rev: 1, body: BODIES[k] }) as ConfigObject,
);

let ws: Workspace;
let sales: RecordStore;
/** The defined email runner, taken before any test runner is set. */
let emailRunner: StepRunner;

/** Adds `count` members holding `roleId`, written straight into the sign-in tables. */
async function addCrowd(count: number, roleId: string): Promise<void> {
  const ids = Array.from({ length: count }, () => newId());
  await withConn('admin', 'platform', async (c) => {
    await c.query(
      `insert into auth."user" (id, name, email, email_verified)
       select u, 'Crowd ' || n, 'crowd-' || u::text || '@example.test', true
       from unnest($1::uuid[]) with ordinality as t(u, n)`,
      [ids],
    );
    await c.query(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       select gen_random_uuid(), $2::uuid, u, 'member', now() from unnest($1::uuid[]) as u`,
      [ids, ws.tenantId],
    );
  });
  await asOwner((tx) =>
    tx.query(
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select $1::uuid, u, $2::uuid from unnest($3::uuid[]) as u`,
      [tx.tenantId, roleId, ids],
    ),
  );
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [...roles, ...workflowObjects]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'notifications.inbox': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  emailRunner = runnerOf('email') as StepRunner;
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      'wf-wait-notify-email-test',
    )
  ).store;
  // A holder of the viewer role who is no member (anymore).
  await asOwner((tx) =>
    tx.query(
      `insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)`,
      [tx.tenantId, newId(), ROLE_IDS.viewer],
    ),
  );
  await addCrowd(201, CROWD_ROLE);
}, 120_000);

afterEach(() => clearTestStepRunners());

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

const deal = (name: string, values: Record<string, unknown> = {}): Promise<RecordRow> =>
  sales.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead', ...values } as Parameters<
      RecordStore['create']
    >[1]['values'],
  });

async function start(workflowId: string, recordId: string): Promise<string> {
  const result = await startRun(
    ws.db,
    null,
    {
      workflowId,
      trigger: { kind: 'button', recordId, commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
  return result.runId;
}

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

function asOwner<T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}

type Row = Record<string, unknown>;
const state = (runId: string) =>
  asOwner(async (tx) => {
    const [run] = await tx.query(
      'select * from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [tx.tenantId, runId],
    );
    const steps = await tx.query(
      'select * from tenant.workflow_step_runs where tenant_id = $1 and run_id = $2 order by seq',
      [tx.tenantId, runId],
    );
    return { run: run as Row, steps: steps as Row[] };
  });

/** Runs the step job of `outboxId` once, as the worker would run a repeat of it. */
async function callHandler(outboxId: string): Promise<JobResult> {
  const def = jobByName(WORKFLOWS_STEP_JOB);
  if (!def) throw new Error('workflows.step is not registered');
  const [event] = await asOwner((tx) =>
    tx.query('select id::text as id, topic, payload, created_at from tenant.outbox where id = $1', [
      outboxId,
    ]),
  );
  if (!event) throw new Error('no such event');
  const ctx: JobContext = {
    job: def.name,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: 'job:wait-notify-email-test' },
    event: {
      id: String(event.id),
      topic: String(event.topic),
      payload: event.payload as JsonObject,
      createdAt: new Date(event.created_at as string),
    },
    idempotencyKey: `${def.name}:${String(event.id)}`,
    commit: (change) => commitChange(ws.db, change),
  };
  return def.handler(ctx);
}

/** Opens step run `stepRunId` of run `runId` again, as if its commit had not happened. */
const reopen = (runId: string, stepRunId: string) =>
  asOwner(async (tx) => {
    await tx.query(
      `update tenant.workflow_step_runs set status = 'running', finished_at = null
        where tenant_id = $1 and id = $2`,
      [tx.tenantId, stepRunId],
    );
    await tx.query(
      `update tenant.workflow_runs set status = 'running', finished_at = null
        where tenant_id = $1 and id = $2`,
      [tx.tenantId, runId],
    );
  });

const emailsToday = async (): Promise<number> => {
  const [row] = await asOwner((tx) =>
    tx.query(
      `select coalesce(sum(emails), 0)::int as n from tenant.workflow_usage
        where tenant_id = $1 and day = (now() at time zone 'utc')::date`,
      [tx.tenantId],
    ),
  );
  return Number(row?.n ?? 0);
};

const address = (label: string) => `${label}-${newId()}@example.test`;

describe('wait', () => {
  it('a wait of hours holds the run with wake_at and its job; the delayed job finishes it', async () => {
    const d = await deal('Wait hours');
    const before = Date.now();
    const runId = await start(W.hours, d.id);
    await runJobs();
    const waiting = await state(runId);
    expect(waiting.run.status).toBe('waiting');
    expect(waiting.steps).toHaveLength(1);
    const step = waiting.steps[0] as Row;
    expect(step.status).toBe('waiting');
    const wake = new Date(step.wake_at as string).getTime();
    expect(wake).toBeGreaterThanOrEqual(before + 2 * 3_600_000);
    expect(wake).toBeLessThanOrEqual(Date.now() + 2 * 3_600_000);
    const [job] = await asOwner((tx) =>
      tx.query('select available_at, processed_at from tenant.outbox where id = $1', [
        step.outbox_id,
      ]),
    );
    expect(new Date(job?.available_at as string).getTime()).toBe(wake);
    expect(job?.processed_at).toBeNull();

    // The time comes: the delayed job (the harness does not wait for it, so it is run here as
    // the worker runs it) wakes the step, and the run goes on to its end.
    await callHandler(step.outbox_id as string);
    await runJobs();
    const done = await state(runId);
    expect(done.run.status).toBe('done');
    expect(done.steps.map((s) => [s.step_id, s.status])).toEqual([
      [S.hours, 'done'],
      [S.after1, 'done'],
    ]);
  }, 30_000);

  it('a wait for a formula date waits until 00:00 UTC of that day; a past date continues at once', async () => {
    const d = await deal('Wait date');
    const future = await start(W.future, d.id);
    const past = await start(W.past, d.id);
    await runJobs();
    const waiting = await state(future);
    expect(waiting.run.status).toBe('waiting');
    const step = waiting.steps[0] as Row;
    expect(step.status).toBe('waiting');
    expect(new Date(step.wake_at as string).toISOString()).toBe('2100-01-01T00:00:00.000Z');
    expect(step.outbox_id).not.toBeNull();
    const [job] = await asOwner((tx) =>
      tx.query('select available_at from tenant.outbox where id = $1', [step.outbox_id]),
    );
    expect(new Date(job?.available_at as string).toISOString()).toBe('2100-01-01T00:00:00.000Z');

    const done = await state(past);
    expect(done.run.status).toBe('done');
    expect(done.steps.map((s) => [s.step_id, s.status])).toEqual([
      [S.past, 'done'],
      [S.after3, 'done'],
    ]);
    expect(done.steps[0]?.wake_at).toBeNull();
  }, 30_000);
});

describe('notify', () => {
  const notificationsOf = (stepRunId: string) =>
    asOwner((tx) =>
      tx.query<{ user_id: string; kind: string; actor_user_id: string | null; record_id: string }>(
        `select user_id::text as user_id, kind, actor_user_id::text as actor_user_id,
                record_id::text as record_id, type_id::text as type_id, text
           from tenant.notifications where tenant_id = $1 and dedupe_key = $2 order by user_id`,
        [tx.tenantId, stepRunId],
      ),
    );

  it('reaches members only, one notification per person; a repeated job creates none twice', async () => {
    const d = await deal('Tell the team', { [OWNER]: ws.members.sales.userId });
    const runId = await start(W.notify, d.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    const step = steps[0] as Row;
    // The viewer role: the viewer and the mover; admin; the owner (sales). Not the stranger, not
    // the holder of the viewer role who is no member, and the admin once.
    const expected = [
      ws.members.viewer.userId,
      ws.mover.userId,
      ws.members.admin.userId,
      ws.members.sales.userId,
    ].sort();
    expect(step.output).toEqual({ recipients: 4, notified: 4 });
    const rows = await notificationsOf(step.id as string);
    expect(rows.map((r) => r.user_id)).toEqual(expected);
    for (const r of rows) {
      expect(r).toMatchObject({
        kind: 'workflow.notify',
        actor_user_id: null,
        record_id: d.id,
        type_id: DEAL,
        text: { title: { en: 'Look at {record}' }, body: { en: '{actor} asks you to look.' } },
      });
    }

    // The same job again: the step run is closed, nothing happens.
    expect(await callHandler(step.outbox_id as string)).toBeUndefined();
    // A repeat that runs the step again (its commit lost): the dedupe key creates nothing.
    await reopen(runId, step.id as string);
    await callHandler(step.outbox_id as string);
    expect((await state(runId)).steps[0]?.status).toBe('done');
    expect(await notificationsOf(step.id as string)).toHaveLength(4);
  }, 30_000);

  it('a user field naming someone who is no member any more notifies no one for it', async () => {
    // A member who owns the deal, then leaves the workspace before the step runs.
    const former = newId();
    await withConn('admin', 'platform', async (c) => {
      await c.query(
        `insert into auth."user" (id, name, email, email_verified)
         values ($1::uuid, 'Former', 'former-' || $1::text || '@example.test', true)`,
        [former],
      );
      await c.query(
        `insert into auth.member (id, organization_id, user_id, role, created_at)
         values (gen_random_uuid(), $2::uuid, $1::uuid, 'member', now())`,
        [former, ws.tenantId],
      );
    });
    const d = await deal('Former owner', { [OWNER]: former });
    await withConn('admin', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        former,
      ]),
    );
    const runId = await start(W.notify, d.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    expect(steps[0]?.output).toEqual({ recipients: 3, notified: 3 });
    const rows = await notificationsOf(steps[0]?.id as string);
    expect(rows.map((r) => r.user_id)).toEqual(
      [ws.members.viewer.userId, ws.mover.userId, ws.members.admin.userId].sort(),
    );
  }, 30_000);

  it('more than 200 people fails too_many_recipients and notifies no one', async () => {
    const d = await deal('Tell everyone');
    const runId = await start(W.crowd, d.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'failed', error_code: 'too_many_recipients' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'too_many_recipients' });
    expect(await notificationsOf(steps[0]?.id as string)).toHaveLength(0);
  }, 30_000);
});

describe('email', () => {
  it('sends the message rendered as the principal, once, and counts it', async () => {
    const to = address('one');
    const d = await deal('Mail one', { [DESCRIPTION]: to });
    const before = await emailsToday();
    const runId = await start(W.email, d.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    expect(steps[0]).toMatchObject({ status: 'done', email_state: 'sent' });
    expect(steps[0]?.output).toEqual({ email: 'sent', sent: 1 });
    const inbox = await readFakeInbox(to);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.subject).toBe('About Mail one');
    expect(inbox[0]?.text).toBe('Hello,\n\nThe deal Mail one is Lead.');
    expect(await emailsToday()).toBe(before + 1);
  }, 30_000);

  it('renders as the principal: a record the principal cannot read draws as nothing', async () => {
    // The person who starts the run reads the company; the principal (a role that reads deals
    // only) does not, so the company's name must not reach the message.
    const companyName = `Acme ${newId()}`;
    const company = await sales.create(COMPANY, {
      values: { [COMPANY_NAME]: companyName } as Parameters<RecordStore['create']>[1]['values'],
    });
    expect(await sales.labels(COMPANY, [company.id])).toEqual({ [company.id]: companyName });
    // The same context object (its evaluator is bound to it), with other templates.
    setTestStepRunner('email', (ctx: StepContext) =>
      emailRunner(
        Object.assign(ctx, {
          step: {
            ...ctx.step,
            subject: { en: 'Deal of [{{ company }}]' },
            body: { en: 'Company: [{{ company }}], deal: {{ name }}' },
          } as StepContext['step'],
        }),
      ),
    );
    const to = address('principal');
    const d = await deal('Rendered', { [DESCRIPTION]: to, [DEAL_COMPANY]: company.id });
    const runId = await start(W.email, d.id);
    await runJobs();
    clearTestStepRunners();
    expect((await state(runId)).run.status).toBe('done');
    const inbox = await readFakeInbox(to);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.subject).toBe('Deal of []');
    expect(inbox[0]?.text).toBe('Company: [], deal: Rendered');
    expect(inbox[0]?.html).not.toContain(companyName);
  }, 30_000);

  it('21 addresses fail too_many_recipients and a bad address fails invalid_address', async () => {
    const tooMany = Array.from({ length: 21 }, (_, i) => f(`"many${i}-${newId()}@example.test"`));
    setTestStepRunner('email', (ctx: StepContext) =>
      emailRunner({ ...ctx, step: { ...ctx.step, to: tooMany } as StepContext['step'] }),
    );
    const many = await start(W.email, (await deal('Many')).id);
    await runJobs();
    clearTestStepRunners();
    expect((await state(many)).run).toMatchObject({
      status: 'failed',
      error_code: 'too_many_recipients',
    });
    for (const m of tooMany) {
      expect(await readFakeInbox(m.formula.slice(1, -1))).toHaveLength(0);
    }

    const bad = await start(W.email, (await deal('Bad', { [DESCRIPTION]: 'not an address' })).id);
    await runJobs();
    const failed = await state(bad);
    expect(failed.run).toMatchObject({ status: 'failed', error_code: 'invalid_address' });
    expect(failed.steps[0]).toMatchObject({ error_code: 'invalid_address', email_state: 'none' });
  }, 30_000);

  it('the day limit of workflows.emailsPerDay fails limit_emails and sends nothing', async () => {
    const used = await emailsToday();
    await asOwner((tx) =>
      tx.query(
        `insert into tenant.workflow_usage (tenant_id, day, emails)
         values ($1, (now() at time zone 'utc')::date, $2)
         on conflict (tenant_id, day) do update set emails = excluded.emails`,
        [tx.tenantId, 200],
      ),
    );
    try {
      const to = address('limit');
      const runId = await start(W.email, (await deal('Over', { [DESCRIPTION]: to })).id);
      await runJobs();
      const { run, steps } = await state(runId);
      expect(run).toMatchObject({ status: 'failed', error_code: 'limit_emails' });
      expect(steps[0]).toMatchObject({ email_state: 'none' });
      expect(await readFakeInbox(to)).toHaveLength(0);
    } finally {
      await asOwner((tx) =>
        tx.query(
          `update tenant.workflow_usage set emails = $2
            where tenant_id = $1 and day = (now() at time zone 'utc')::date`,
          [tx.tenantId, used],
        ),
      );
    }
  }, 30_000);

  it('a crash between the claim and sent sends again with the same key: one message', async () => {
    const to = address('crash');
    let crashes = 0;
    const atCrash: { state?: unknown; inbox?: number } = {};
    setTestStepRunner('email', async (ctx) => {
      const outcome = await emailRunner(ctx);
      if (crashes === 0) {
        crashes++;
        // The message went and the claim is committed; the step's commit never happens.
        const [row] = await asOwner((tx) =>
          tx.query('select email_state from tenant.workflow_step_runs where id = $1', [
            ctx.stepRun.id,
          ]),
        );
        atCrash.state = row?.email_state;
        atCrash.inbox = (await readFakeInbox(to)).length;
        throw new Error('crash after sending');
      }
      return outcome;
    });
    const before = await emailsToday();
    const runId = await start(W.email, (await deal('Crash', { [DESCRIPTION]: to })).id);
    await runJobs();
    expect(crashes).toBe(1);
    expect(atCrash).toEqual({ state: 'sending', inbox: 1 });
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    expect(steps[0]).toMatchObject({ status: 'done', email_state: 'sent' });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(await emailsToday()).toBe(before + 1);
    // One log row, under the key of the step run and the address.
    const logged = await asOwner((tx) =>
      tx.query(
        `select status from tenant.email_messages where tenant_id = $1 and idempotency_key = $2`,
        [tx.tenantId, emailKeyOf(steps[0]?.id as string, to)],
      ),
    );
    expect(logged).toEqual([{ status: 'sent' }]);
  }, 30_000);

  it('a repeated job after sent sends nothing', async () => {
    const to = address('again');
    const runId = await start(W.email, (await deal('Again', { [DESCRIPTION]: to })).id);
    await runJobs();
    const step = (await state(runId)).steps[0] as Row;
    expect(step).toMatchObject({ status: 'done', email_state: 'sent' });
    const before = await emailsToday();
    expect(await callHandler(step.outbox_id as string)).toBeUndefined();
    // Run again with its commit lost: `sent` is seen and nothing is sent or counted.
    await reopen(runId, step.id as string);
    await callHandler(step.outbox_id as string);
    expect((await state(runId)).steps[0]).toMatchObject({ status: 'done', email_state: 'sent' });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(await emailsToday()).toBe(before);
  }, 30_000);

  it('T08ES15: a permanent refusal after a message went fails the step and still counts that message', async () => {
    const first = address('pair-first');
    const second = address('pair-second');
    setTestStepRunner('email', async (ctx) => {
      // The provider refused the second address before: its key answers a permanent refusal.
      await asOwner((tx) =>
        tx.query(
          `insert into tenant.email_messages
             (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash, status,
              error_code)
           values ($1::uuid, $2::uuid, $3, 'workflow', 'external', $4, 'x', 'failed', 'provider_422')`,
          [tx.tenantId, newId(), emailKeyOf(ctx.stepRun.id, second), second],
        ),
      );
      // The same step with a second address after the first (the evaluator stays bound to ctx).
      Object.assign(ctx, { step: { ...ctx.step, to: [f('description'), f(`"${second}"`)] } });
      return emailRunner(ctx);
    });
    const before = await emailsToday();
    const runId = await start(W.email, (await deal('Pair', { [DESCRIPTION]: first })).id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'failed', error_code: 'invalid_address' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'invalid_address' });
    expect(await readFakeInbox(first)).toHaveLength(1);
    expect(await readFakeInbox(second)).toHaveLength(0);
    // The message that went is in today's count, in the commit that failed the step.
    expect(await emailsToday()).toBe(before + 1);
  }, 30_000);
});

describe('codes and kinds', () => {
  it('every new code has its text, and the three kinds are defined', () => {
    const errors = (en as { workflows: { errors: Record<string, string> } }).workflows.errors;
    for (const code of ['too_many_recipients', 'invalid_address', 'limit_emails']) {
      expect(RUN_ERROR_CODES).toContain(code);
      expect(typeof errors[code], code).toBe('string');
    }
    expect(getKind('workflow.notify')).toMatchObject({
      feature: 'workflows.core',
      authorText: true,
      defaults: { inbox: true, email: 'instant', push: false },
    });
    for (const key of ['workflow.approval', 'workflow.approval_escalated']) {
      const kind = getKind(key);
      expect(kind).toMatchObject({
        feature: 'workflows.approvals',
        defaults: { inbox: true, email: 'instant', push: true },
      });
      const approvalId = newId();
      expect(
        kind?.link?.({
          id: newId(),
          kind: key,
          typeId: null,
          recordId: null,
          subject: { approvalId },
        }),
      ).toBe(`/approvals/${approvalId}`);
      expect(
        kind?.link?.({ id: newId(), kind: key, typeId: null, recordId: null, subject: {} }),
      ).toBeNull();
    }
  });
});
