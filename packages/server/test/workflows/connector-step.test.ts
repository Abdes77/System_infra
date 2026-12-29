// The `callConnector` step of the workflow engine (docs/design/part-08.md 2.30, 2.40, 2.42, 4.5
// "Step runners"; step T08ES08), against the real gate (`createTestEgress`) and a local HTTPS
// server: the call carries `idempotency-key: <step run id>` and is made as the run's principal;
// status and declared outputs land in the step's output and `vars[saveAs]`, and the month's
// `calls` + 1; the month's limit fails `limit_calls` without a call; a timeout is retried with the
// same key and a refusal fails `connector_refused` with the call's code; a crash after the call
// and before the step's commit calls again with the same key. Last, a server that decodes the
// basic credential and echoes it back (the decoded `user:password`, the password, the base64
// header): none of them is in the step's output, the run's `vars`, the `connector_calls` rows,
// the audit and outbox rows or the captured log lines.
import { format } from 'node:util';
import type { ConfigObject } from '@erp/config';
import type { Actor, JsonObject, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { runnerOf, type StepRunner } from '../../src/workflows/steps/index.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import { formsOf, foundIn, type Needle } from '../connectors/needles.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const HOST = 'wf-connector.example.com';
const FEATURES = {
  'workflows.core': true,
  'workflows.connectors': true,
  'connectors.http': true,
};
const tag = newId().replaceAll('-', '').slice(-12);
const TOKEN = `wf-token-${tag}`;
/** The basic credential: the password holds characters JSON, URLs and Latin-1 write otherwise. */
const USERNAME = `wf-user-${tag}`;
const PASSWORD = `pw"Q/7\\é-planted-${tag}`;
const BASIC = Buffer.from(`${USERNAME}:${PASSWORD}`, 'utf8').toString('base64');
/** What the gate gives the server a short time to answer, so a hang is a quick `timeout`. */
const TIMEOUT_MS = 1500;

const CONN = { bearer: newId(), basic: newId() };
const S = { ok: newId(), flaky: newId(), refused: newId(), echo: newId() };
const W = { ok: newId(), flaky: newId(), refused: newId(), echo: newId() };

const OUTPUTS = [
  { name: 'id', pointer: '/id', type: 'text' },
  { name: 'count', pointer: '/count', type: 'number' },
];
const ECHO_OUTPUTS = [
  { name: 'decoded', pointer: '/decoded', type: 'text' },
  { name: 'password', pointer: '/password', type: 'text' },
  { name: 'header', pointer: '/header', type: 'text' },
  { name: 'all', pointer: '', type: 'text' },
];

const callStep = (
  id: string,
  connectionId: string,
  path: string,
  outputs: typeof OUTPUTS,
  saveAs: string,
) => ({
  id,
  type: 'callConnector',
  connectionId,
  operation: 'request',
  // One member of each kind: a formula and a template, both worked out as the principal.
  input: { method: { formula: '"GET"' }, path: { en: path } },
  outputs,
  saveAs,
});
const bodyOf = (name: string, step: ReturnType<typeof callStep>) => ({
  name: { en: name },
  enabled: true,
  start: step.id,
  trigger: { kind: 'button', typeId: DEAL },
  runAs: { kind: 'trigger' },
  steps: [step],
});
const BODIES: Record<keyof typeof W, ReturnType<typeof bodyOf>> = {
  ok: bodyOf('Call the API', callStep(S.ok, CONN.bearer, '/ok/{{ name }}', OUTPUTS, 'reply')),
  flaky: bodyOf('Call a slow API', callStep(S.flaky, CONN.bearer, '/flaky/{{ name }}', [], 'r')),
  refused: bodyOf('Call a refusing API', callStep(S.refused, CONN.bearer, '/status/403', [], 'r')),
  echo: bodyOf('Call an echo', callStep(S.echo, CONN.basic, '/echo-basic', ECHO_OUTPUTS, 'echo')),
};
const workflowObjects = (Object.keys(W) as (keyof typeof W)[]).map(
  (k) =>
    ({
      id: W[k],
      kind: 'workflow',
      key: `x_wf_conn_${k}`,
      rev: 1,
      body: BODIES[k],
    }) as ConfigObject,
);

let ws: Workspace;
let server: TestServer;
let sales: RecordStore;
let callRunner: StepRunner;
/** Paths of `/flaky/` already asked once: the first request hangs, the next is answered. */
const hungOnce = new Set<string>();

/** Everything written to the console and to stdout and stderr while the file runs. */
const logLines: string[] = [];
const CANARY = `wf-log-canary-${tag}`;

function echoBasic(authorization: string) {
  const decoded = Buffer.from(authorization.replace(/^Basic /, ''), 'base64').toString('utf8');
  const password = decoded.slice(decoded.indexOf(':') + 1);
  return {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'x-echo-decoded': Buffer.from(decoded, 'utf8').toString('latin1'),
      'x-echo-password': Buffer.from(password, 'utf8').toString('latin1'),
      'x-echo-header': authorization,
    },
    body: JSON.stringify({
      decoded,
      password,
      header: authorization,
      note: `you sent ${decoded}, so the password is ${password}`,
    }),
  };
}

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logLines.push(`${method}: ${format(...args)}`);
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      logLines.push(text);
      return text.includes(CANARY) ? true : write(chunk, ...rest);
    }) as never);
  }
  server = await startTestServer((req) => {
    if (req.path.startsWith('/v1/flaky/') && !hungOnce.has(req.path)) {
      hungOnce.add(req.path);
      return { hang: true };
    }
    const status = /^\/v1\/status\/(\d{3})$/.exec(req.path)?.[1];
    if (status) return { status: Number(status), body: '{"error":"no"}' };
    if (req.path === '/v1/echo-basic') return echoBasic(req.headers.authorization ?? '');
    return {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: `o-${req.path.split('/').pop()}`, count: '42' }),
    };
  });
  const gate = createTestEgress({
    resolve: { [HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [HOST]: { address: '127.0.0.1', port: server.port } },
  });
  // The real gate; only its default wait for an answer is shorter, so a hang times out quickly.
  const quick: Egress = {
    check: (url, policy) => gate.check(url, policy),
    request: (req, policy) => gate.request(req, { timeoutMs: TIMEOUT_MS, ...policy }),
  };
  setEgressForTests(quick);

  ws = await crmWorkspace('standard', workflowObjects);
  await overrideFeatures(ws.tenantId, FEATURES);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  callRunner = runnerOf('callConnector') as StepRunner;
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      'wf-connector-step-test',
    )
  ).store;
  const admin: Actor = {
    userId: ws.members.admin.userId,
    staffId: null,
    requestId: 'wf-connector-step-test',
  };
  const features = Object.keys(FEATURES);
  await createConnection(
    ws.db,
    admin,
    {
      id: CONN.bearer,
      key: `wf_bearer_${tag}`,
      name: 'Workflow API',
      connector: 'http',
      settings: { baseUrl: `https://${HOST}/v1`, auth: 'bearer' },
      secrets: { token: TOKEN },
    },
    { features },
  );
  await createConnection(
    ws.db,
    admin,
    {
      id: CONN.basic,
      key: `wf_basic_${tag}`,
      name: 'Workflow echo',
      connector: 'http',
      settings: { baseUrl: `https://${HOST}/v1`, auth: 'basic' },
      secrets: { username: USERNAME, password: PASSWORD },
    },
    { features },
  );
}, 120_000);

beforeEach(() => {
  server.requests.length = 0;
});

afterEach(() => clearTestStepRunners());

afterAll(async () => {
  setStepRuntime(null);
  setEgressForTests(null);
  await server.close();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
  vi.restoreAllMocks();
}, 30_000);

const deal = (name: string): Promise<RecordRow> =>
  sales.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead' } as Parameters<RecordStore['create']>[1]['values'],
  });

async function start(workflowId: string, name: string): Promise<string> {
  const record = await deal(name);
  const result = await startRun(
    ws.db,
    null,
    {
      workflowId,
      trigger: { kind: 'button', recordId: record.id, commandId: newId() },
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

const callRows = (runId: string) =>
  asOwner((tx) =>
    tx.query(
      `select * from tenant.connector_calls where tenant_id = $1 and run_id = $2 order by at`,
      [tx.tenantId, runId],
    ),
  );

const callsThisMonth = async (): Promise<number> => {
  const [row] = await asOwner((tx) =>
    tx.query(
      `select coalesce(sum(calls), 0)::int as n from tenant.workflow_usage
        where tenant_id = $1
          and day >= date_trunc('month', (now() at time zone 'utc'))::date`,
      [tx.tenantId],
    ),
  );
  return Number(row?.n ?? 0);
};

/** The `idempotency-key` header of each request the server received, in order. */
const keysSent = () => server.requests.map((r) => r.headers['idempotency-key']);

describe('callConnector step', () => {
  it('calls as the principal with idempotency-key = step run id; status and declared outputs land in vars[saveAs] and the output', async () => {
    const before = await callsThisMonth();
    const runId = await start(W.ok, 'Alpha');
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    const step = steps[0] as Row;
    expect(step).toMatchObject({ status: 'done' });
    const expected = { status: 200, id: 'o-Alpha', count: 42 };
    expect(step.output).toEqual(expected);
    expect((run.vars as JsonObject).reply).toEqual(expected);

    // One request: the template rendered as the principal, the key the step run's id.
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({ method: 'GET', path: '/v1/ok/Alpha' });
    expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(keysSent()).toEqual([step.id]);
    expect(await callsThisMonth()).toBe(before + 1);

    // The call record names the run and the step run; its audit row is the principal's.
    const rows = await callRows(runId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 'workflow',
      step_run_id: step.id,
      status: 200,
      connection_id: CONN.bearer,
    });
    const audit = await asOwner((tx) =>
      tx.query(
        `select actor_user_id::text, request_id from tenant.audit_log
          where tenant_id = $1 and action = 'connector.call' and object_id = $2`,
        [tx.tenantId, CONN.bearer],
      ),
    );
    expect(audit).toContainEqual({
      actor_user_id: ws.members.sales.userId,
      request_id: `wf:${runId}:${step.id}`,
    });
  }, 30_000);

  it('over workflows.callsPerMonth fails limit_calls and calls nothing', async () => {
    const used = await callsThisMonth();
    await asOwner((tx) =>
      tx.query(
        `insert into tenant.workflow_usage (tenant_id, day, calls)
         values ($1, (now() at time zone 'utc')::date, $2)
         on conflict (tenant_id, day) do update set calls = tenant.workflow_usage.calls + $2`,
        [tx.tenantId, 5000],
      ),
    );
    try {
      const runId = await start(W.ok, 'Over');
      await runJobs();
      const { run, steps } = await state(runId);
      expect(run).toMatchObject({ status: 'failed', error_code: 'limit_calls' });
      expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'limit_calls' });
      expect(server.requests).toHaveLength(0);
      expect(await callRows(runId)).toHaveLength(0);
    } finally {
      await asOwner((tx) =>
        tx.query(
          `update tenant.workflow_usage set calls = calls - $2
            where tenant_id = $1 and day = (now() at time zone 'utc')::date`,
          [tx.tenantId, 5000],
        ),
      );
    }
    expect(await callsThisMonth()).toBe(used);
  }, 30_000);

  it('a timeout is retried with the same key and then done', async () => {
    const before = await callsThisMonth();
    const runId = await start(W.flaky, 'Slow');
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    const step = steps[0] as Row;
    expect(step.output).toEqual({ status: 200 });
    expect(server.requests.map((r) => r.path)).toEqual(['/v1/flaky/Slow', '/v1/flaky/Slow']);
    expect(keysSent()).toEqual([step.id, step.id]);
    const rows = await callRows(runId);
    expect(rows.map((r) => [r.error_code, r.status])).toEqual([
      ['timeout', null],
      [null, 200],
    ]);
    // Only the call that the step's commit recorded is counted.
    expect(await callsThisMonth()).toBe(before + 1);
  }, 30_000);

  it('a refusal fails connector_refused with the call code as the detail', async () => {
    const before = await callsThisMonth();
    const runId = await start(W.refused, 'Refused');
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'failed', error_code: 'connector_refused' });
    expect(steps[0]).toMatchObject({
      status: 'failed',
      error_code: 'connector_refused',
      error_detail: 'http_403',
    });
    // Not retried: a refusal is permanent.
    expect(server.requests).toHaveLength(1);
    expect(await callsThisMonth()).toBe(before);
  }, 30_000);

  it('a crash after the call and before the commit calls again with the same key', async () => {
    let crashes = 0;
    setTestStepRunner('callConnector', async (ctx) => {
      const outcome = await callRunner(ctx);
      if (crashes === 0) {
        crashes++;
        throw new Error('crash after the call');
      }
      return outcome;
    });
    const before = await callsThisMonth();
    const runId = await start(W.ok, 'Crash');
    await runJobs();
    expect(crashes).toBe(1);
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    const step = steps[0] as Row;
    expect(steps).toHaveLength(1);
    expect(step.output).toEqual({ status: 200, id: 'o-Crash', count: 42 });
    expect(keysSent()).toEqual([step.id, step.id]);
    expect((await callRows(runId)).map((r) => r.step_run_id)).toEqual([step.id, step.id]);
    expect(await callsThisMonth()).toBe(before + 1);
  }, 30_000);
});

/** Every form of the echoed credential that would be a leak, and their JSON-escaped forms. */
function needles(): Needle[] {
  const out = [
    ...formsOf('password', PASSWORD),
    ...formsOf('user:password', `${USERNAME}:${PASSWORD}`),
    ...formsOf('basic header value', BASIC),
  ];
  for (const [label, value] of [
    ['password', PASSWORD],
    ['user:password', `${USERNAME}:${PASSWORD}`],
  ]) {
    out.push({ label: `${label} (JSON-escaped)`, value: JSON.stringify(value).slice(1, -1) });
    out.push({
      label: `${label} (JSON-escaped twice)`,
      value: JSON.stringify(JSON.stringify(value)).slice(1, -1),
    });
  }
  return out;
}

describe('the decoded basic credential', () => {
  it('echoed decoded, as the password and as the base64 header, is in no output, vars, call row, audit, outbox or log line', async () => {
    const runId = await start(W.echo, 'Echo');
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    const step = steps[0] as Row;

    // Positive control: the server got the credential and its answer held all three forms.
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]?.headers.authorization).toBe(`Basic ${BASIC}`);
    const echoed = echoBasic(`Basic ${BASIC}`).body;
    for (const form of [PASSWORD, `${USERNAME}:${PASSWORD}`, BASIC]) {
      expect(echoed).toContain(JSON.stringify(form).slice(1, -1));
    }

    // What the run keeps: the answer could still be read, every echoed form cleaned.
    expect(step.output).toMatchObject({
      status: 200,
      decoded: '[secret]',
      password: '[secret]',
      header: 'Basic [secret]',
    });
    expect((run.vars as JsonObject).echo).toEqual(step.output);

    const calls = await callRows(runId);
    expect(calls).toHaveLength(1);
    const trail = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const audit = await c.query(
        `select row_to_json(a)::text as text from tenant.audit_log a
          where a.tenant_id = $1::uuid
            and (a.object_id = any($2::text[]) or a.request_id like $3)`,
        [ws.tenantId, [runId, CONN.basic, step.id as string], `wf:${runId}:%`],
      );
      const outbox = await c.query(
        `select row_to_json(o)::text as text from tenant.outbox o where o.tenant_id = $1::uuid`,
        [ws.tenantId],
      );
      await c.query('commit');
      return { audit, outbox };
    });
    expect(trail.audit.length).toBeGreaterThan(0);
    expect(trail.outbox.length).toBeGreaterThan(0);

    // The log capture is live: the canary written now is found.
    console.error(CANARY);
    process.stdout.write(`${CANARY}\n`);
    expect(logLines.filter((line) => line.includes(CANARY)).length).toBe(2);

    const sinks: [string, string][] = [
      ['step output', JSON.stringify(step.output)],
      ['run vars', JSON.stringify(run.vars)],
      ['step run row', JSON.stringify(step)],
      ['run row', JSON.stringify(run)],
      ['connector_calls rows', JSON.stringify(calls)],
      ['audit rows', trail.audit.map((r) => String(r.text)).join('\n')],
      ['outbox rows', trail.outbox.map((r) => String(r.text)).join('\n')],
      ['log lines', logLines.join('\n')],
    ];
    const all = needles();
    for (const [where, text] of sinks) expect(foundIn(text, all), where).toEqual([]);
  }, 30_000);
});

describe('codes', () => {
  it('limit_calls and connector_refused are run codes with their text', () => {
    const errors = (en as { workflows: { errors: Record<string, string> } }).workflows.errors;
    for (const code of ['limit_calls', 'connector_refused']) {
      expect(RUN_ERROR_CODES).toContain(code);
      expect(typeof errors[code], code).toBe('string');
    }
  });
});
