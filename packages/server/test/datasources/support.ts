// The outside system of the data source tests: a local HTTPS server behind the real gate
// (`createTestEgress`), a tenant of the file's own and connections to it.
import type { DataSourceRows, Json, JsonObject } from '@erp/config';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Egress } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
} from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { connectorRows, type RowsColumn } from '../../src/datasources/index.ts';
import { seedTenant } from '../../src/testing.ts';

export const HOST = 'rows.t09fs02.example.com';
const SLACK = 'hooks.slack.com';
export const FEATURES = ['connectors.http', 'connectors.slack', 'datasources.core'];

export const tag = () => newId().replaceAll('-', '').slice(-12);

export interface Outside {
  db: TenantDb;
  actor: Actor;
  requests: RecordedRequest[];
  /** What the server answers next. */
  answer: (reply: TestReply | ((req: RecordedRequest) => TestReply)) => void;
  json: (value: Json) => void;
  /** An `http` connection with the bearer token given. */
  connection: (token?: string) => Promise<{ id: string; key: string }>;
  slack: () => Promise<{ id: string; key: string }>;
  /** `connectorRows` of a GET with the rows and columns given. */
  rows: (
    rows: DataSourceRows,
    columns: RowsColumn[],
    extra?: { operation?: string; input?: JsonObject; maxRows?: number; connectionId?: string },
  ) => ReturnType<typeof connectorRows>;
  close: () => Promise<void>;
}

export async function startOutside(): Promise<Outside> {
  let reply: TestReply | ((req: RecordedRequest) => TestReply) = { status: 200 };
  const server = await startTestServer((req) => (typeof reply === 'function' ? reply(req) : reply));
  const target = { address: '127.0.0.1', port: server.port };
  const gate = createTestEgress({
    resolve: { [HOST]: ['127.0.0.1'], [SLACK]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [HOST]: target, [SLACK]: target },
  });
  // A path that never answers is given up soon; the rest is the gate's own.
  const quick: Egress = {
    check: (url, policy) => gate.check(url, policy),
    request: (req, policy) =>
      gate.request(req, req.url.includes('/hang') ? { ...policy, timeoutMs: 300 } : policy),
  };
  setEgressForTests(quick);
  const owner = `owner${tag()}@example.test`;
  const tenant = await seedTenant({
    subdomain: `rows${tag()}`,
    plan: `plan${tag()}`,
    users: [owner],
  });
  const db = getTenantDb(tenant.tenantId);
  const actor: Actor = {
    userId: tenant.users[owner] ?? null,
    staffId: null,
    requestId: `req-${tag()}`,
  };
  const add = async (connector: string, settings: JsonObject, secrets: Record<string, string>) => {
    const id = newId();
    const key = `c_${tag()}`;
    await createConnection(
      db,
      actor,
      { id, key, name: 'Outside', connector, settings, secrets },
      { features: FEATURES },
    );
    return { id, key };
  };
  const connection = (token = `tok-planted-${tag()}`) =>
    add('http', { baseUrl: `https://${HOST}/v1`, auth: 'bearer' }, { token });
  const own = await connection();
  return {
    db,
    actor,
    requests: server.requests,
    answer: (next) => {
      reply = next;
    },
    json: (value) => {
      reply = {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(value),
      };
    },
    connection,
    slack: () => add('slack', {}, { webhookPath: `/services/T0PLANT/B0PLANT/hook${tag()}` }),
    rows: (rows, columns, extra = {}) =>
      connectorRows(db, actor, {
        connectionId: own.id,
        operation: 'request',
        input: { method: 'GET', path: '/items' },
        maxRows: 100,
        rows,
        columns,
        source: 'datasource',
        features: FEATURES,
        ...extra,
      }),
    close: async () => {
      setEgressForTests(null);
      await server.close();
    },
  };
}
