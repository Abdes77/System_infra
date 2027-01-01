// A step that ran out of time and is retried by a person (docs/design/part-08.md 2.30, 2.42): once
// it is recorded as failed it does nothing more, and the retry goes on under the keys of what it had
// begun, so that no message, no record and no call is there twice. Each step type is cut off before
// its effect and after it.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { type EmailMessage, readFakeInbox } from '../../src/adapters/email.ts';
import { callConnector } from '../../src/connectors/call.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { WORKFLOWS_STEP_JOB } from '../../src/jobs/workflows-step.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { retryRun, startRun } from '../../src/workflows/runs.ts';
import { runnerOf, type StepRunner } from '../../src/workflows/steps/index.ts';
import {
  clearTestStepRunners,
  setLastAttemptMs,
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
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
/** How long the provider takes for the message number `slow`, and what it was asked. */
const mail = vi.hoisted(() => ({
  ms: 0,
  slow: 0,
  fail: {} as Record<number, boolean>,
  asked: [] as unknown[],
}));
vi.mock('../../src/adapters/email.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/email.ts')>();
  return {
    ...real,
    sendEmail: async (...args: Parameters<typeof real.sendEmail>) => {
      mail.asked.push(args[0]);
      if (mail.asked.length === mail.slow)
        await new Promise((resolve) => setTimeout(resolve, mail.ms));
      const transient = mail.fail[mail.asked.length];
      if (transient !== undefined) throw new real.EmailSendError('no', transient, 'provider_x');
      return real.sendEmail(...args);
    },
  };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-retry-once-'));

const HOST = 'wf-retry-once.example.com';
const CONN = newId();
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const BOT = newId();
const all = { allow: true };
const TAG = newId().slice(-8);
const ADDRESSES = [1, 2, 3, 4].map((n) => `once-${TAG}-${n}@example.test`);
const W = { mail: newId(), create: newId(), update: newId(), call: newId(), answer: newId() };
const TYPE: Record<keyof typeof W, string> = {
  mail: 'email',
  create: 'createRecord',
  update: 'updateRecord',
  call: 'callConnector',
  answer: 'callConnector',
};
const calls = (path: string) => ({
  connectionId: CONN,
  operation: 'request',
  input: { method: { formula: '"POST"' }, path: { en: path } },
  outputs: [],
});
const DOES: Record<keyof typeof W, object> = {
  mail: {
    to: ADDRESSES.map((a) => ({ formula: `"${a}"` })),
    subject: { en: 'About {{ name }}' },
    body: { en: 'Hello {{ name }}' },
  },
  create: { typeId: COMPANY, values: { [COMPANY_NAME]: { formula: 'name' } }, saveAs: 'made' },
  update: { target: { kind: 'trigger' }, values: { [NAME]: { formula: 'name & "!"' } } },
  call: calls('/told'),
  answer: { ...calls('/asked'), saveAs: 'reply' },
};
const KINDS = Object.keys(W) as (keyof typeof W)[];
const objects = [
  {
    id: BOT,
    kind: 'role',
    key: 'x_once_bot',
    rev: 1,
    body: {
      name: { en: 'bot' },
      grants: {},
      rules: { [DEAL]: { read: all, update: all }, [COMPANY]: { read: all, create: all } },
    },
  },
  ...KINDS.map((k) => {
    const id = newId();
    return {
      id: W[k],
      kind: 'workflow',
      key: `x_once_${k}`,
      rev: 1,
      body: {
        name: { en: k },
        enabled: true,
        start: id,
        trigger: { kind: 'button', typeId: DEAL },
        runAs: { kind: 'role', roleId: BOT },
        steps: [{ id, type: TYPE[k], ...DOES[k] }],
      },
    };
  }),
] as ConfigObject[];

const LAST_MS = 1_000;
let ws: Workspace;
let admin: RecordStore;
let server: TestServer;
/** What the other system answers. */
let status = 200;

beforeAll(async () => {
  server = await startTestServer(() => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }));
  setEgressForTests(
    createTestEgress({
      resolve: { [HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [HOST]: { address: '127.0.0.1', port: server.port } },
    }),
  );
  ws = await crmWorkspace('standard', objects);
  const features = {
    'workflows.core': true,
    'workflows.connectors': true,
    'connectors.core': true,
    'connectors.http': true,
  };
  await overrideFeatures(ws.tenantId, features);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  const userId = ws.members.admin.userId;
  admin = (await principalOf(ws.db, { kind: 'user', userId, roleId: null }, 'retry-once')).store;
  await createConnection(
    ws.db,
    { userId, staffId: null, requestId: 'retry-once' },
    {
      id: CONN,
      key: `once_${TAG}`,
      name: 'Other system',
      connector: 'http',
      settings: { baseUrl: `https://${HOST}/v1`, auth: 'none' },
      secrets: {},
    },
    { features: Object.keys(features) },
  );
}, 120_000);

afterEach(() => {
  clearTestStepRunners();
  setLastAttemptMs(null);
  mail.ms = 0;
  mail.slow = 0;
  mail.fail = {};
  mail.asked.length = 0;
  server.requests.length = 0;
  status = 200;
});

afterAll(async () => {
  setStepRuntime(null);
  setEgressForTests(null);
  await server.close();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function asOwner<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}

interface Started {
  runId: string;
  recordId: string;
  name: string;
}
async function start(kind: keyof typeof W): Promise<Started> {
  const name = `Once ${newId()}`;
  const { id: recordId } = await admin.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead' } as Parameters<RecordStore['create']>[1]['values'],
  });
  const started = await startRun(
    ws.db,
    null,
    {
      workflowId: W[kind],
      trigger: { kind: 'button', recordId, commandId: newId() },
      startedBy: ws.members.admin.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
  return { runId: started.runId, recordId, name };
}

const stepRuns = (runId: string) =>
  asOwner((tx) =>
    tx.query(
      `select id::text as id, status, error_code, error_detail, output, outbox_id::text as outbox_id
         from tenant.workflow_step_runs where tenant_id = $1 and run_id = $2 order by seq`,
      [ws.tenantId, runId],
    ),
  );
const runOf = async (runId: string) => {
  const [run] = await asOwner((tx) =>
    tx.query(
      'select status, error_code, vars from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [ws.tenantId, runId],
    ),
  );
  return run;
};

/** Runs the job of the run's newest step run as its last attempt, as the worker would. */
async function lastAttempt(runId: string): Promise<void> {
  const outboxId = (await stepRuns(runId)).at(-1)?.outbox_id;
  const [event] = await asOwner((tx) =>
    tx.query('select id::text as id, topic, payload, created_at from tenant.outbox where id = $1', [
      outboxId,
    ]),
  );
  const def = jobByName(WORKFLOWS_STEP_JOB);
  if (!event || !def) throw new Error('no such job');
  const ctx: JobContext = {
    job: def.name,
    tenantId: ws.tenantId,
    attempt: 5,
    lastAttempt: true,
    signal: new AbortController().signal,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: 'job:retry-once' },
    event: {
      id: String(event.id),
      topic: String(event.topic),
      payload: event.payload as JsonObject,
      createdAt: new Date(event.created_at as string),
    },
    idempotencyKey: `${def.name}:${String(event.id)}`,
    commit: (change) => commitChange(ws.db, change),
  };
  await def.handler(ctx);
}

/** The step's last attempt runs out of time; `cut` says on which side of its effect. */
async function runsOut(kind: keyof typeof W, runId: string, cut: 'before' | 'after') {
  const real = runnerOf(TYPE[kind]) as StepRunner;
  let over: Promise<unknown> = Promise.resolve();
  setLastAttemptMs(LAST_MS);
  setTestStepRunner(TYPE[kind], (ctx) => {
    const late = async () => {
      if (cut === 'before') await pause(LAST_MS + 200);
      const outcome = await real(ctx);
      if (cut === 'after') await pause(LAST_MS + 200);
      return outcome;
    };
    const running = late();
    over = running.catch(() => {});
    return running;
  });
  await lastAttempt(runId);
  expect(await runOf(runId)).toMatchObject({ status: 'failed', error_code: 'retries_exhausted' });
  expect((await stepRuns(runId)).at(-1)).toMatchObject({ error_detail: 'timeout' });
  // What was left of the runner has ended too.
  await over;
  clearTestStepRunners();
  setLastAttemptMs(null);
}

/** A person presses "Retry", and the run goes on to its end. */
async function retry(runId: string): Promise<void> {
  const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'retry-once' };
  await retryRun(ws.db, actor, runId);
  await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
}

const companies = async (name: string) =>
  (
    await admin.list({
      typeId: COMPANY,
      filter: {
        v: 1,
        root: { op: 'eq', left: { field: COMPANY_NAME }, right: { value: name } },
      } as never,
    })
  ).rows.length;
const received = () => server.requests.map((r) => r.headers['idempotency-key']);

describe('an email step', () => {
  it('stops with its time, and the retry sends only what is not out yet', async () => {
    const counts = () => Promise.all(ADDRESSES.map(async (a) => (await readFakeInbox(a)).length));
    const { runId } = await start('mail');
    mail.asked.length = 0;
    // Two are out when the time is over, the third is on its way.
    mail.ms = LAST_MS + 300;
    mail.slow = 3;
    setLastAttemptMs(LAST_MS);
    await lastAttempt(runId);
    expect(await runOf(runId)).toMatchObject({ status: 'failed', error_code: 'retries_exhausted' });
    await pause(1_500);
    expect(await counts()).toEqual([1, 1, 0, 0]);
    expect(mail.asked).toHaveLength(3);

    mail.slow = 0;
    mail.asked.length = 0;
    setLastAttemptMs(null);
    await retry(runId);
    expect(await runOf(runId)).toMatchObject({ status: 'done' });
    expect(await counts()).toEqual([1, 1, 1, 1]);
    const [first, second] = await stepRuns(runId);
    expect(second).toMatchObject({ status: 'done', output: { email: 'sent', sent: 4 } });
    // All under the keys of the first try. Where the provider says it has the mail of a key, it is out.
    const asked = mail.asked as (EmailMessage & { keyTaken?: string })[];
    expect(asked.map((m) => m.idempotencyKey?.split(':')[0])).toEqual(Array(4).fill(first?.id));
    expect(asked.map((m) => m.keyTaken)).toEqual(Array(4).fill('sent'));
  }, 60_000);

  it('counts each message once, also when the retry itself needs two attempts', async () => {
    const counted = async () => {
      const [row] = await asOwner((tx) =>
        tx.query(
          `select coalesce(sum(emails), 0)::int as n from tenant.workflow_usage where tenant_id = $1`,
          [ws.tenantId],
        ),
      );
      return Number(row?.n);
    };
    const before = await counted();
    const { runId } = await start('mail');
    // The first is out, the second is refused for good.
    mail.fail = { 2: false };
    mail.asked.length = 0;
    await lastAttempt(runId);
    expect(await runOf(runId)).toMatchObject({ error_code: 'invalid_address' });
    expect((await counted()) - before).toBe(1);
    // The retry: its third message fails for a moment, and the job comes again.
    mail.fail = { 4: true };
    mail.asked.length = 0;
    await retry(runId);
    for (let i = 0; i < 20 && (await runOf(runId))?.status !== 'done'; i++) {
      await asOwner((tx) =>
        tx.query(
          `update tenant.outbox set available_at = now() where tenant_id = $1 and processed_at is null`,
          [ws.tenantId],
        ),
      );
      if ((await stepRuns(runId)).at(-1)?.status === 'queued') await lastAttempt(runId);
    }
    expect(await runOf(runId)).toMatchObject({ status: 'done' });
    expect((await counted()) - before).toBe(4);
  }, 60_000);

  it('asks anew for a message that was refused before', async () => {
    const { runId } = await start('mail');
    await runsOut('mail', runId, 'after');
    const [first] = await stepRuns(runId);
    const refused = `update tenant.email_messages set status = 'limited'
      where tenant_id = $1 and idempotency_key like $2 and recipient = $3`;
    await asOwner((tx) => tx.query(refused, [ws.tenantId, `${first?.id}:%`, ADDRESSES[0]]));
    mail.asked.length = 0;
    await retry(runId);
    const [, second] = await stepRuns(runId);
    const keys = (mail.asked as EmailMessage[]).map((m) => m.idempotencyKey?.split(':')[0]);
    expect(keys).toEqual([second?.id, first?.id, first?.id, first?.id]);
  }, 60_000);
});

describe('a step that writes a record', () => {
  it.each(['before', 'after'] as const)(
    'creates one, cut off %s it',
    async (cut) => {
      const { runId, name } = await start('create');
      await runsOut('create', runId, cut);
      expect(await companies(name)).toBe(cut === 'before' ? 0 : 1);
      await retry(runId);
      expect(await companies(name)).toBe(1);
      const run = await runOf(runId);
      expect(run).toMatchObject({ status: 'done', vars: { made: { id: expect.any(String) } } });
      const { made } = (run?.vars ?? {}) as { made?: { id: string } };
      const id = made?.id ?? '';
      expect((await admin.get(COMPANY, id))?.values[COMPANY_NAME]).toBe(name);
    },
    60_000,
  );

  it.each(['before', 'after'] as const)(
    'updates it once, cut off %s it',
    async (cut) => {
      const { runId, recordId, name } = await start('update');
      await runsOut('update', runId, cut);
      const now = async () => (await admin.get(DEAL, recordId))?.values[NAME];
      expect(await now()).toBe(cut === 'before' ? name : `${name}!`);
      await retry(runId);
      expect(await runOf(runId)).toMatchObject({ status: 'done' });
      expect(await now()).toBe(`${name}!`);
    },
    60_000,
  );

  it('creates one also when it is cut off twice', async () => {
    const { runId, name } = await start('create');
    await runsOut('create', runId, 'before');
    const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'retry-once' };
    await retryRun(ws.db, actor, runId);
    await runsOut('create', runId, 'after');
    await retry(runId);
    expect(await companies(name)).toBe(1);
    expect((await stepRuns(runId)).map((s) => s.status)).toEqual(['failed', 'failed', 'done']);
  }, 60_000);
});

describe('a step that calls another system', () => {
  it.each(['call', 'answer'] as const)(
    'makes no call once its time is over (%s)',
    async (kind) => {
      const { runId } = await start(kind);
      await runsOut(kind, runId, 'before');
      expect(received()).toEqual([]);
      await retry(runId);
      expect(received()).toHaveLength(1);
      expect(await runOf(runId)).toMatchObject({ status: 'done' });
    },
    60_000,
  );

  it('does not repeat a call that was taken when nothing uses the answer', async () => {
    const { runId } = await start('call');
    await runsOut('call', runId, 'after');
    const [first] = await stepRuns(runId);
    await retry(runId);
    expect(received()).toEqual([first?.id]);
    expect((await stepRuns(runId)).at(-1)).toMatchObject({
      status: 'done',
      output: { status: 200 },
    });
  }, 60_000);

  it('asks again with the same key for an answer that is used', async () => {
    const { runId } = await start('answer');
    await runsOut('answer', runId, 'after');
    const [first] = await stepRuns(runId);
    await retry(runId);
    expect(received()).toEqual([first?.id, first?.id]);
    expect(await runOf(runId)).toMatchObject({ status: 'done', vars: { reply: { status: 200 } } });
  }, 60_000);

  it('sends nothing once the signal has ended, also after the call was counted', async () => {
    const actor = { userId: null, staffId: null, requestId: 'retry-once' };
    const call = callConnector(ws.db, actor, {
      connectionId: CONN,
      operation: 'request',
      input: { method: 'POST', path: '/late' },
      source: 'workflow',
      features: ['connectors.core', 'connectors.http'],
      signal: AbortSignal.abort(new Error('time is over')),
    });
    await expect(call).rejects.toThrow('time is over');
    expect(received()).toEqual([]);
  });

  it('keeps the key of a call whose fate is unknown, whatever is answered later', async () => {
    const { runId } = await start('call');
    status = 503;
    await lastAttempt(runId);
    status = 422;
    await retry(runId);
    expect(await runOf(runId)).toMatchObject({ status: 'failed', error_code: 'repeat_refused' });
    status = 200;
    await retry(runId);
    const [first] = await stepRuns(runId);
    expect(new Set(received())).toEqual(new Set([first?.id]));
    expect(await runOf(runId)).toMatchObject({ status: 'done' });
  }, 60_000);

  it('makes a new call after one that was refused', async () => {
    const { runId } = await start('call');
    status = 403;
    await lastAttempt(runId);
    expect(await runOf(runId)).toMatchObject({ error_code: 'connector_refused' });
    status = 200;
    await retry(runId);
    const [first, second] = await stepRuns(runId);
    expect(received()).toEqual([first?.id, second?.id]);
  }, 60_000);
});
