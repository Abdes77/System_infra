// The body limit of every request the server sends out, on both sides, as it is without any policy
// member for it (autobuild/SPEC.md Q41.414, step TADHS02): 262,144 bytes pass and 262,145 are
// `body_too_large` for the file stand-in of the gate, a connector call, a `callConnector` step of a
// workflow and an OAuth token request under its own policy. A refused request reaches no server.
// Bytes count, never characters: 'é' is one character and two bytes. The gate itself is
// packages/egress/test/body-limit.test.ts.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import type { Actor, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type Egress, EgressError, type EgressPolicy } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, readFakeEgress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  callConnector,
  createConnection,
  type OAuthRequest,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const LIMIT = 262_144;
const HOST = 'api.tadhs02.example.com';
const VENDOR = 'id.tadhs02-limit.example.com';
const REQUEST_ID = 'tadhs02-body-limit';
const FEATURES = {
  'workflows.core': true,
  'workflows.connectors': true,
  'connectors.http': true,
};
const tag = newId().replaceAll('-', '').slice(-12);
const size = (text: string) => Buffer.byteLength(text, 'utf8');

const oauthDef = defineFakeOAuthConnector({ key: 'tadhs02_limit', host: VENDOR, flow: 'code' });

// ---------- the workflows: a body put together from one template ----------

const CONNECTION = newId();
/** `n` times 'é' by a formula: a template holds at most 10,000 characters, its body needs more. */
const twoByte = (n: number) => `{{ PAD("é", ${n}, "é") }}`;
/** 13 × 20,000 + 2,142 bytes, and the two quotes of the JSON text: exactly the limit. */
const BODY_WITHIN = twoByte(10_000).repeat(13) + twoByte(1_071);
const textWithin = 'é'.repeat(131_071);
const workflowOf = (key: string, body: string) => {
  const step = {
    id: newId(),
    type: 'callConnector',
    connectionId: CONNECTION,
    operation: 'request',
    input: { method: { formula: '"POST"' }, path: { en: '/workflow' }, body: { en: body } },
  };
  return {
    id: newId(),
    kind: 'workflow',
    key: `x_wf_limit_${key}`,
    rev: 1,
    body: {
      name: { en: `Body limit, ${key}` },
      enabled: true,
      start: step.id,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'trigger' },
      steps: [step],
    },
  } as ConfigObject;
};
const WITHIN = workflowOf('within', BODY_WITHIN);
const OVER = workflowOf('over', `${BODY_WITHIN}x`);

let ws: Workspace;
let actor: Actor;
let server: TestServer;
let gate: Egress;
let sales: RecordStore;

beforeAll(async () => {
  server = await startTestServer(() => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }));
  const target = { address: '127.0.0.1', port: server.port };
  gate = createTestEgress({
    resolve: { [HOST]: ['127.0.0.1'], [VENDOR]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [HOST]: target, [VENDOR]: target },
  });
  ws = await crmWorkspace('standard', [WITHIN, OVER]);
  await overrideFeatures(ws.tenantId, FEATURES);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      REQUEST_ID,
    )
  ).store;
  actor = { userId: ws.members.admin.userId, staffId: null, requestId: REQUEST_ID };
  await createConnection(
    ws.db,
    actor,
    {
      id: CONNECTION,
      key: `limit_${tag}`,
      name: 'Body limit',
      connector: 'http',
      settings: { baseUrl: `https://${HOST}/v1`, auth: 'none' },
    },
    { features: Object.keys(FEATURES) },
  );
}, 120_000);

beforeEach(() => {
  server.requests.length = 0;
  setEgressForTests(gate);
});

afterEach(() => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setStepRuntime(null);
  await server.close();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

/** The code of the gate's refusal; fails when the call was not refused. */
async function refusalOf(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(EgressError);
  return (error as EgressError).code;
}

/** Runs what must be refused and proves that no socket reached the server meanwhile. */
async function reachesNoServer<T>(run: () => Promise<T>): Promise<T> {
  const before = server.connections;
  const result = await run();
  expect(server.connections).toBe(before);
  expect(server.requests).toHaveLength(0);
  return result;
}

/** The one request the server received: its body, whole and exactly at the limit. */
function expectReceived(path: string, body: string): void {
  expect(server.requests.map((r) => [r.method, r.path])).toEqual([['POST', path]]);
  expect(server.requests[0]?.headers['content-length']).toBe(String(LIMIT));
  expect(server.requests[0]?.body === body).toBe(true);
}

/** The calls recorded for the connection since a moment, or of one run. */
const callRows = (runId: string | null, since: Date) =>
  ws.db.read((tx) =>
    tx.query(
      `select status, error_code, request_bytes from tenant.connector_calls
        where connection_id = $1::uuid and run_id is not distinct from $2::uuid and at >= $3
        order by at`,
      [CONNECTION, runId, since],
    ),
  );

const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'));
const SIDES: [name: string, within: string | Uint8Array, over: string | Uint8Array][] = [
  ['text', 'x'.repeat(LIMIT), 'x'.repeat(LIMIT + 1)],
  ['bytes', bytes('x'.repeat(LIMIT)), bytes('x'.repeat(LIMIT + 1))],
  [
    'text with a two-byte character at the border',
    `${'x'.repeat(LIMIT - 2)}é`,
    `${'x'.repeat(LIMIT - 1)}é`,
  ],
  [
    'bytes with a two-byte character at the border',
    bytes(`${'x'.repeat(LIMIT - 2)}é`),
    bytes(`${'x'.repeat(LIMIT - 1)}é`),
  ],
];

describe('the file stand-in of the gate', () => {
  const policy: EgressPolicy = { hosts: [HOST], ports: [443] };
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'erp-body-limit-'));
    vi.stubEnv('FAKE_EGRESS_DIR', dir);
    setEgressForTests(null);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const send = (body: string | Uint8Array) =>
    egress().request({ method: 'POST', url: `https://${HOST}/upload`, body }, policy);

  it.each(SIDES)('262,144 bytes pass, 262,145 are body_too_large: %s', async (_n, within, over) => {
    expect((await send(within)).status).toBe(200);
    const [call, ...more] = await readFakeEgress(dir);
    expect(more).toEqual([]);
    const expected = typeof within === 'string' ? within : Buffer.from(within).toString('utf8');
    expect(call?.request.body === expected).toBe(true);

    expect(await refusalOf(send(over))).toBe('body_too_large');
    // The refused request left no call behind.
    expect(await readFakeEgress(dir)).toHaveLength(1);
  });
});

describe('callConnector with the http connector', () => {
  const call = (body: string) =>
    callConnector(ws.db, actor, {
      connectionId: CONNECTION,
      operation: 'request',
      input: { method: 'POST', path: '/call', body },
      source: 'test',
      features: Object.keys(FEATURES),
    });

  // The body goes out as JSON text: two quotes around it.
  it.each([
    ['text', 'x'.repeat(LIMIT - 2)],
    ['a two-byte character at the border', `${'x'.repeat(LIMIT - 4)}é`],
  ])('262,144 bytes pass, 262,145 are body_too_large: %s', async (_name, body) => {
    const started = new Date(Date.now() - 1000);
    const earlier = (await callRows(null, started)).length;
    expect(size(JSON.stringify(body))).toBe(LIMIT);
    expect(await call(body)).toMatchObject({ ok: true, status: 200 });
    expectReceived('/v1/call', JSON.stringify(body));

    server.requests.length = 0;
    const refused = await reachesNoServer(() => call(`x${body}`));
    expect(refused).toMatchObject({ ok: false, code: 'body_too_large', transient: false });
    expect((await callRows(null, started)).slice(earlier)).toEqual([
      { status: 200, error_code: null, request_bytes: LIMIT },
      { status: null, error_code: 'body_too_large', request_bytes: 0 },
    ]);
  });
});

describe('a callConnector step of a workflow', () => {
  async function runOf(workflowId: string): Promise<string> {
    const values = { [NAME]: `Limit ${tag}`, [STAGE]: 'lead' };
    const record = await sales.create(DEAL, {
      values: values as Parameters<RecordStore['create']>[1]['values'],
    });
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
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
    return result.runId;
  }

  const stepsOf = (runId: string) =>
    withConn('migrator', 'tenant', async (c) => {
      const tx: SqlRunner = { query: (sql, params) => c.query(sql, params) };
      await tx.query('begin');
      await tx.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await tx.query(
        `select status, error_code, error_detail from tenant.workflow_step_runs
          where tenant_id = $1::uuid and run_id = $2::uuid`,
        [ws.tenantId, runId],
      );
      await tx.query('commit');
      return rows;
    });

  it('262,144 bytes pass', async () => {
    const started = new Date(Date.now() - 1000);
    const runId = await runOf(WITHIN.id);
    expect(await stepsOf(runId)).toEqual([
      { status: 'done', error_code: null, error_detail: null },
    ]);
    expectReceived('/v1/workflow', JSON.stringify(textWithin));
    expect(await callRows(runId, started)).toEqual([
      { status: 200, error_code: null, request_bytes: LIMIT },
    ]);
  }, 30_000);

  it('262,145 bytes fail the step with body_too_large and call nothing', async () => {
    const started = new Date(Date.now() - 1000);
    const runId = await reachesNoServer(() => runOf(OVER.id));
    expect(await stepsOf(runId)).toEqual([
      { status: 'failed', error_code: 'connector_refused', error_detail: 'body_too_large' },
    ]);
    expect(await callRows(runId, started)).toEqual([
      { status: null, error_code: 'body_too_large', request_bytes: 0 },
    ]);
  }, 30_000);
});

describe('an OAuth token request under its own policy', () => {
  const requestWith = (code: string): OAuthRequest =>
    tokenRequest(
      oauthDef,
      { id: 'limit-client', secret: 'limit-client-secret' },
      {
        type: 'authorization_code',
        code,
        verifier: 'v'.repeat(43),
        redirectUri: 'https://app.example.com/api/connections/oauth/callback',
      },
    );
  const send = ({ request, secrets, policy }: OAuthRequest) =>
    egress().request({ ...request, secrets }, policy);
  const bodyOf = (t: OAuthRequest) => t.request.body as string;

  // 'é' is six bytes in a form (`%C3%A9`): the body counts as it is sent.
  it.each([
    ['text', ''],
    ['a two-byte character at the border', 'é'],
  ])('262,144 bytes pass, 262,145 are body_too_large: %s', async (_name, end) => {
    const rest = size(bodyOf(requestWith(`x${end}`))) - 1;
    const within = requestWith('x'.repeat(LIMIT - rest) + end);
    const over = requestWith('x'.repeat(LIMIT - rest + 1) + end);
    expect([size(bodyOf(within)), size(bodyOf(over))]).toEqual([LIMIT, LIMIT + 1]);

    expect((await send(within)).status).toBe(200);
    expectReceived('/token', bodyOf(within));

    server.requests.length = 0;
    expect(await reachesNoServer(() => refusalOf(send(over)))).toBe('body_too_large');
  });
});
