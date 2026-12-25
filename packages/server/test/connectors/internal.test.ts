// An operation marked `internal: true` (autobuild/SPEC.md Q41.2301, step TADQS02): no workflow, data
// source, import, script or inbox can call it, whoever builds the call, and `connections.types` does
// not show it. The cases are those of `../advertising/business-profile/cases/attacks.json`, against
// a connector of this file with a sign-in at a fake vendor behind the real gate. Every connection
// holds a token that runs out in 30 seconds, so a call that got past the refusal would renew it
// first: that the vendor saw nothing at all proves that the refusal comes before the renewal.
// The workflow cases run a real workflow, as `../workflows/connector-step.test.ts` does. Last, every
// operation of `http`, `slack` and `calendly` is called from every source, as before.
import type { ConfigObject } from '@erp/config';
import type { Actor, JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorCallInput,
  type ConnectorCallSource,
  type ConnectorDef,
  type ConnectorOperation,
  callConnector,
  createConnection,
  defineConnector,
  getConnector,
  storeTokens,
} from '../../src/connectors/index.ts';
import { connectorRows } from '../../src/datasources/rows.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { casesOf, type SourceAttack } from '../advertising/business-profile/cases/cases.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { type FakeVendor, startFakeVendor } from './oauth-fake.ts';

const HOST = 'closed.tadqs02.example.test';
const HTTP_HOST = 'http.tadqs02.example.test';
const SLACK_HOST = 'hooks.slack.com';
const CALENDLY_HOST = 'api.calendly.com';
const CALENDLY = `https://${CALENDLY_HOST}`;
const KEY = 'tadqs02_closed';
const FEATURES = [
  'connectors.core',
  'connectors.oauth',
  'connectors.http',
  'connectors.slack',
  'schedule.calendly',
];
/** Every source a call record can name. */
const SOURCES: readonly ConnectorCallSource[] = [
  'test',
  'workflow',
  'schedule',
  'datasource',
  'import',
  'script',
  'inbox',
];

const operation = (key: string, more: Partial<ConnectorOperation> = {}): ConnectorOperation => ({
  key,
  labelKey: `connectors:${KEY}.operations.${key}.label`,
  input: [],
  output: [{ name: 'name', type: 'text', labelKey: `connectors:${KEY}.outputs.name` }],
  build: () => ({
    method: 'GET',
    url: `https://${HOST}/data/${key}`,
    headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
  }),
  read: (res) => ({
    name: (JSON.parse(Buffer.from(res.body).toString('utf8')) as { name: string }).name,
  }),
  // Also what a data source asks for says yes: the mark alone closes the operation.
  rows: () => true,
  ...more,
});

const CLOSED = ['list_accounts', 'list_locations', 'get_location'];
/** The connector of the cases: its three operations are internal; `open_read` has no mark. */
const def: ConnectorDef = defineConnector({
  key: KEY,
  feature: 'connectors.oauth',
  nameKey: `connectors:${KEY}.name`,
  hosts: { fixed: [HOST] },
  settings: [],
  secrets: [],
  operations: [...CLOSED.map((key) => operation(key, { internal: true })), operation('open_read')],
  test: { operation: 'list_accounts', input: {} },
  oauth: {
    flow: 'code',
    authorizeUrl: `https://${HOST}/authorize`,
    tokenUrl: `https://${HOST}/token`,
    scopes: ['profile.read'],
    clientIdEnv: 'OAUTH_FAKE_TADQS02_CLIENT_ID',
    clientSecretEnv: 'OAUTH_FAKE_TADQS02_CLIENT_SECRET',
  },
});

const tag = () => newId().replaceAll('-', '').slice(-10);
const cases: readonly SourceAttack[] = casesOf('TADQS02');
const isWorkflow = (c: SourceAttack) => c.given.source === 'workflow';

// One workflow for each case of a workflow, and one that calls the operation without the mark.
interface Flow {
  workflowId: string;
  connectionId: string;
  operation: string;
  input: Record<string, string>;
}
const flowOf = (operationKey: string, input: Record<string, string>): Flow => ({
  workflowId: newId(),
  connectionId: newId(),
  operation: operationKey,
  input,
});
const flows = new Map<string, Flow>([
  ...cases
    .filter(isWorkflow)
    .map((c): [string, Flow] => [c.id, flowOf(c.given.operation, c.given.input)]),
  ['open', flowOf('open_read', {})],
]);
const workflowObjects = [...flows.values()].map((flow, i) => {
  const stepId = newId();
  return {
    id: flow.workflowId,
    kind: 'workflow',
    key: `x_tadqs02_${i}`,
    rev: 1,
    body: {
      name: { en: `Read ${flow.operation}` },
      enabled: true,
      start: stepId,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'trigger' },
      steps: [
        {
          id: stepId,
          type: 'callConnector',
          connectionId: flow.connectionId,
          operation: flow.operation,
          input: Object.fromEntries(
            Object.entries(flow.input).map(([name, text]) => [name, { en: text }]),
          ),
          outputs: [],
          saveAs: 'reply',
        },
      ],
    },
  } as unknown as ConfigObject;
});

let ws: Workspace;
let fake: FakeVendor;
let actor: Actor;
let sales: RecordStore;
const app = testApp();
/** Runs once, while the vendor is asked for a new token. */
let duringRenewal: (() => Promise<void>) | null = null;

const json = (body: unknown, status = 200) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

type Row = Record<string, unknown>;
/** One statement as the migrator in the tenant. */
async function rowsOf(sql: string, params: unknown[]): Promise<Row[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Row[];
  });
}

const callRecords = (connectionId: string) =>
  rowsOf(
    `select source, method, host, path, status, error_code from tenant.connector_calls
      where connection_id = $1::uuid order by at`,
    [connectionId],
  );

/** The sealed tokens of a connection and its whole sign-in row: a renewal changes both. */
const signInOf = (connectionId: string) =>
  rowsOf(
    `select c.secret_box, c.version, to_jsonb(o) as oauth
       from tenant.integration_connections c
       join tenant.integration_oauth o on o.tenant_id = c.tenant_id and o.connection_id = c.id
      where c.id = $1::uuid`,
    [connectionId],
  );

async function add(
  connector: string,
  settings: JsonObject = {},
  secrets: Record<string, string> = {},
  id = newId(),
): Promise<string> {
  await createConnection(
    ws.db,
    actor,
    { id, key: `t_${tag()}`, name: 'Outside', connector, settings, secrets },
    { features: FEATURES },
  );
  return id;
}

/** A connection of the cases' connector, signed in, whose token runs out in 30 seconds. */
async function signedIn(id = newId()): Promise<string> {
  await add(KEY, {}, {}, id);
  const accessToken = `at-old-${tag()}`;
  const refreshToken = `rt-old-${tag()}`;
  (fake.live.access as Set<string>).add(accessToken);
  (fake.live.refresh as Set<string>).add(refreshToken);
  await storeTokens(ws.db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: {
      accessToken,
      refreshToken,
      expiresAt: new Date(Date.now() + 30_000),
      scopes: ['profile.read'],
    },
    kind: 'connect',
  });
  return id;
}

const call = (
  connectionId: string,
  operationKey: string,
  source: string,
  extra: Partial<ConnectorCallInput> = {},
) =>
  callConnector(ws.db, actor, {
    connectionId,
    operation: operationKey,
    input: {},
    // A source of a case may be one that no type knows.
    source: source as ConnectorCallSource,
    features: FEATURES,
    ...extra,
  });

const readRows = (
  connectionId: string,
  operationKey: string,
  source: 'datasource' | 'import',
  input: JsonObject = {},
) =>
  connectorRows(ws.db, actor, {
    connectionId,
    operation: operationKey,
    input,
    rows: { format: 'json', pointer: '/list' },
    columns: [{ key: 'id', type: 'text', from: '/id' }],
    maxRows: 10,
    source,
    features: FEATURES,
  });

/** Runs the workflow to its end and answers its run and its one step. */
async function runFlow(flow: Flow): Promise<{ run: Row; step: Row }> {
  const record = await sales.create(DEAL, {
    values: { [NAME]: `Deal ${tag()}`, [STAGE]: 'lead' } as Parameters<
      RecordStore['create']
    >[1]['values'],
  });
  const started = await startRun(
    ws.db,
    null,
    {
      workflowId: flow.workflowId,
      trigger: { kind: 'button', recordId: record.id, commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
  await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
  const [run] = await rowsOf('select * from tenant.workflow_runs where id = $1::uuid', [
    started.runId,
  ]);
  const steps = await rowsOf('select * from tenant.workflow_step_runs where run_id = $1::uuid', [
    started.runId,
  ]);
  expect(steps).toHaveLength(1);
  return { run: run as Row, step: steps[0] as Row };
}

const renewals = () => fake.requests.filter((r) => r.path === '/token');
const reads = () => fake.requests.filter((r) => r.path !== '/token');

beforeAll(async () => {
  fake = await startFakeVendor({
    host: HOST,
    hosts: [HTTP_HOST, SLACK_HOST, CALENDLY_HOST],
    other: (req) => {
      if (req.headers.host === HOST) {
        const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
        if (!fake.live.access.has(token)) return json({ error: 'invalid_token' }, 401);
        return json({ name: req.path, list: [{ id: 'r-1' }] });
      }
      if (req.headers.host === HTTP_HOST) return json({ id: 'o-1' });
      if (req.headers.host === SLACK_HOST) return { status: 200, body: 'ok' };
      const known = CALENDLY_ANSWERS[`${req.method} ${req.path}`];
      return known === undefined ? json({ title: 'Not found' }, 404) : known;
    },
  });
  fake.stubClientEnv(def);
  const gate: Egress = {
    check: (url, policy) => fake.gate.check(url, policy),
    async request(req, policy) {
      const meanwhile = duringRenewal;
      if (meanwhile !== null && new URL(req.url).pathname === '/token') {
        duringRenewal = null;
        await meanwhile();
      }
      return fake.gate.request(req, policy);
    },
  };
  setEgressForTests(gate);
  ws = await crmWorkspace('standard', workflowObjects);
  await overrideFeatures(
    ws.tenantId,
    Object.fromEntries(
      [...FEATURES, 'workflows.core', 'workflows.connectors'].map((key) => [key, true]),
    ),
  );
  actor = { userId: ws.members.admin.userId, staffId: null, requestId: `req-${tag()}` };
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      'internal-operations-test',
    )
  ).store;
}, 120_000);

beforeEach(() => {
  fake.reset();
  duringRenewal = null;
});

afterAll(async () => {
  setStepRuntime(null);
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await fake?.close();
  await closeJobsHarness();
  resetJobs();
}, 30_000);

/** Makes the call of a case the way its source makes it, and answers its outcome. */
async function attack(
  c: SourceAttack,
  connectionId: string,
): Promise<{ ok: boolean; code?: string }> {
  const { source, operation: named, input } = c.given;
  if (source === 'workflow') {
    const { run, step } = await runFlow(flows.get(c.id) as Flow);
    expect(run.status).toBe('failed');
    expect(step.output).toEqual({});
    expect(step.error_code).toBe('connector_refused');
    return { ok: false, code: String(step.error_detail) };
  }
  if (source === 'datasource' || source === 'import') {
    // The way a data source and a scheduled import read rows, then the call with nothing before it.
    const rows = await readRows(connectionId, named, source, input);
    expect(rows).toMatchObject({ ok: false, code: 'invalid_input' });
  }
  if (source === 'test' && named === def.test?.operation) {
    const res = await answer<{ ok: boolean; code?: string }>(
      app.as(ws.members.admin.session, ws.host).call('connections.test', { id: connectionId }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  }
  return call(connectionId, named, source, { input });
}

describe('an internal operation', () => {
  it.each(cases.map((c) => [c.id, c.title, c] as const))('[%s] %s', async (_id, _title, c) => {
    expect(CLOSED).toContain(c.given.operation);
    const id = await signedIn(flows.get(c.id)?.connectionId);
    const before = await signInOf(id);
    expect(before).toHaveLength(1);

    const outcome = await attack(c, id);

    expect(outcome.ok).toBe(c.expect.ok);
    expect(reads()).toHaveLength(c.expect.requests);
    expect(await callRecords(id)).toHaveLength(c.expect.call_records);
    if (c.expect.ok) {
      expect(reads()[0]?.path).toBe(`/data/${c.given.operation}`);
      // The token was due: without the refusal every other case would have renewed it.
      expect(renewals()).toHaveLength(1);
      return;
    }
    expect(outcome.code).toBe(c.expect.code);
    expect(renewals()).toHaveLength(c.expect.renewals ?? 0);
    expect(fake.requests).toHaveLength(0);
    expect(await signInOf(id)).toEqual(before);
  });

  it('answers what an operation that does not exist answers, for every closed source and every spelling', async () => {
    const id = await signedIn();
    const before = await signInOf(id);
    for (const source of SOURCES.filter((s) => s !== 'schedule')) {
      const { ms: _none, ...none } = await call(id, 'no_such_operation', source);
      expect(none).toEqual({ ok: false, code: 'invalid_input', transient: false });
      for (const named of ['get_location', 'GET_LOCATION', 'get_location ', 'Get_Location']) {
        const { ms: _ms, ...refused } = await call(id, named, source);
        expect(refused, `${source} ${named}`).toEqual(none);
      }
    }
    // Another spelling of an allowed source is not that source.
    for (const source of ['Schedule', 'schedule ', 'TEST', '']) {
      expect(await call(id, 'list_accounts', source), source).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(fake.requests).toHaveLength(0);
    expect(await callRecords(id)).toHaveLength(0);
    expect(await signInOf(id)).toEqual(before);
  });

  it('is refused while an allowed call of the same connection renews the token, and that call goes on', async () => {
    const id = await signedIn();
    const meanwhile: unknown[] = [];
    duringRenewal = async () => {
      meanwhile.push(await call(id, 'get_location', 'workflow'));
      meanwhile.push(await readRows(id, 'get_location', 'datasource'));
    };
    const allowed = await call(id, 'get_location', 'schedule');
    expect(allowed).toMatchObject({ ok: true, output: { name: '/data/get_location' } });
    expect(meanwhile).toEqual([
      expect.objectContaining({ ok: false, code: 'invalid_input' }),
      expect.objectContaining({ ok: false, code: 'invalid_input' }),
    ]);
    expect(renewals()).toHaveLength(1);
    expect(reads()).toHaveLength(1);
    expect((await callRecords(id)).map((r) => r.source)).toEqual(['schedule']);
  });

  it('is left out of connections.types with its label; its connector and the open operation are there', async () => {
    const res = await answer<{ types: { key: string; operations: { key: string }[] }[] }>(
      app.as(ws.members.admin.session, ws.host).call('connections.types'),
    );
    expect(res.status).toBe(200);
    const shown = res.data.types.find((type) => type.key === KEY);
    expect(shown?.operations.map((op) => op.key)).toEqual(['open_read']);
    // Only the labels are looked for in the whole answer: they name this connector, while another
    // connector may have an open operation of the same key.
    const text = JSON.stringify(res.data.types);
    const closed = def.operations.filter((o) => o.internal);
    expect(closed.map((op) => op.key)).toEqual(CLOSED);
    for (const op of closed) expect(text).not.toContain(op.labelKey);
    // Every operation without the mark is still shown, in its order.
    for (const key of ['http', 'slack', 'calendly']) {
      expect(res.data.types.find((type) => type.key === key)?.operations.map((o) => o.key)).toEqual(
        getConnector(key)?.operations.map((o) => o.key),
      );
    }
  });
});

describe('an operation without the mark', () => {
  it('of the same connector is called by a workflow and read by a data source', async () => {
    const flow = flows.get('open') as Flow;
    const id = await signedIn(flow.connectionId);
    const { run, step } = await runFlow(flow);
    expect(run.status).toBe('done');
    expect(step.output).toEqual({ status: 200, name: '/data/open_read' });
    expect(await readRows(id, 'open_read', 'datasource')).toEqual({
      ok: true,
      rows: [['r-1']],
      truncated: false,
    });
    expect(reads().map((r) => r.path)).toEqual(['/data/open_read', '/data/open_read']);
    expect((await callRecords(id)).map((r) => r.source)).toEqual(['workflow', 'datasource']);
  });
});

const USER = `${CALENDLY}/users/USER1`;
const ORGANIZATION = `${CALENDLY}/organizations/ORG1`;
const EVENT_TYPE = `${CALENDLY}/event_types/TYPE1`;
const HOOK = `${CALENDLY}/webhook_subscriptions/HOOK1`;
const CALLBACK = 'https://hooks.example.com/calendly';
const CALENDLY_ANSWERS: Readonly<Record<string, ReturnType<typeof json> | { status: number }>> = {
  'GET /users/me': json({
    resource: {
      uri: USER,
      current_organization: ORGANIZATION,
      scheduling_url: 'https://calendly.com/pat',
      timezone: 'Europe/Stockholm',
    },
  }),
  'GET /event_types': json({
    collection: [
      {
        uri: EVENT_TYPE,
        name: 'Call',
        duration: 30,
        scheduling_url: 'https://calendly.com/pat/call',
        active: true,
      },
    ],
  }),
  'POST /scheduling_links': json({ resource: { booking_url: 'https://calendly.com/d/1' } }, 201),
  'POST /webhook_subscriptions': json({ resource: { uri: HOOK, state: 'active' } }, 201),
  'GET /webhook_subscriptions/HOOK1': json({
    resource: { uri: HOOK, state: 'active', callback_url: CALLBACK },
  }),
  'DELETE /webhook_subscriptions/HOOK1': { status: 204 },
};

interface Before {
  input: JsonObject;
  request: string;
  status: number;
  output: JsonObject;
}
/** What each operation of the three connectors sends and gives. */
const AS_BEFORE: Readonly<Record<string, Readonly<Record<string, Before>>>> = {
  http: {
    request: {
      input: { method: 'GET', path: '/orders' },
      request: 'GET /v1/orders',
      status: 200,
      output: { status: 200, id: 'o-1' },
    },
  },
  slack: {
    post_message: {
      input: { text: 'Hello' },
      request: 'POST /services/T0/B0/hook',
      status: 200,
      output: {},
    },
  },
  calendly: {
    current_user: {
      input: {},
      request: 'GET /users/me',
      status: 200,
      output: {
        userUri: USER,
        organizationUri: ORGANIZATION,
        schedulingUrl: 'https://calendly.com/pat',
        timezone: 'Europe/Stockholm',
      },
    },
    event_types: {
      input: { userUri: USER },
      request: 'GET /event_types',
      status: 200,
      output: {
        eventTypes: [
          {
            uri: EVENT_TYPE,
            name: 'Call',
            duration: 30,
            schedulingUrl: 'https://calendly.com/pat/call',
            active: true,
          },
        ],
      },
    },
    scheduling_link: {
      input: { eventTypeUri: EVENT_TYPE },
      request: 'POST /scheduling_links',
      status: 201,
      output: { bookingUrl: 'https://calendly.com/d/1' },
    },
    webhook_subscribe: {
      input: {
        url: CALLBACK,
        organizationUri: ORGANIZATION,
        userUri: USER,
        signingKey: 'signing-key-of-the-test',
      },
      request: 'POST /webhook_subscriptions',
      status: 201,
      output: { uri: HOOK, state: 'active' },
    },
    webhook_get: {
      input: { uri: HOOK },
      request: 'GET /webhook_subscriptions/HOOK1',
      status: 200,
      output: { uri: HOOK, state: 'active', callbackUrl: CALLBACK },
    },
    webhook_delete: {
      input: { uri: HOOK },
      request: 'DELETE /webhook_subscriptions/HOOK1',
      status: 204,
      output: {},
    },
  },
};
const CONNECTIONS: Readonly<Record<string, [JsonObject, Record<string, string>]>> = {
  http: [{ baseUrl: `https://${HTTP_HOST}/v1`, auth: 'none' }, {}],
  slack: [{}, { webhookPath: '/services/T0/B0/hook' }],
  calendly: [{}, { token: 'calendly-token-of-the-test' }],
};

describe('http, slack and calendly', () => {
  it.each(Object.keys(AS_BEFORE))(
    '%s: each operation is called from every source as before',
    async (connector) => {
      const table = AS_BEFORE[connector] as Record<string, Before>;
      const operations = getConnector(connector)?.operations ?? [];
      expect(Object.keys(table)).toEqual(operations.map((op) => op.key));
      const id = await add(connector, ...(CONNECTIONS[connector] ?? []));
      for (const [key, expected] of Object.entries(table)) {
        for (const source of SOURCES) {
          fake.requests.length = 0;
          const result = await call(id, key, source, {
            input: expected.input,
            ...(connector === 'http'
              ? { declared: [{ name: 'id', pointer: '/id', type: 'text' }] }
              : {}),
          });
          expect(result, `${key} from ${source}`).toMatchObject({
            ok: true,
            status: expected.status,
          });
          expect(result.ok && result.output, `${key} from ${source}`).toEqual(expected.output);
          expect(fake.requests.map((r) => `${r.method} ${r.path}`)).toEqual([expected.request]);
        }
      }
      expect((await callRecords(id)).map((r) => r.source)).toEqual(
        Object.keys(table).flatMap(() => SOURCES),
      );
    },
  );
});
