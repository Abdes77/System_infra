// The outside system of the data source tests: a local HTTPS server behind the real gate
// (`createTestEgress`), a tenant of the file's own and connections to it.
import { type AddressInfo, createServer } from 'node:net';
import type { DataSourceRows, Json, JsonObject } from '@erp/config';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Egress } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestHandler,
  type TestReply,
} from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { connectorRows, type RowsColumn } from '../../src/datasources/index.ts';
import { seedTenant } from '../../src/testing.ts';

export const HOST = 'rows.t09fs02.example.com';
/** Its socket goes to a server that closes every connection at once. */
export const DOWN_HOST = 'down.t09fs02.example.com';
const SLACK = 'hooks.slack.com';
export const FEATURES = ['connectors.http', 'connectors.slack', 'datasources.core'];

export const tag = () => newId().replaceAll('-', '').slice(-12);

export interface Outside {
  db: TenantDb;
  actor: Actor;
  requests: RecordedRequest[];
  /** What the server answers next. */
  answer: (reply: Reply) => void;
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

/** What the server answers: one reply, or a function of the request (which may wait). */
type Reply = TestReply | TestHandler;

export interface OutsideServer {
  requests: RecordedRequest[];
  answer: (reply: Reply) => void;
  json: (value: Json) => void;
  close: () => Promise<void>;
}

/** The server alone, behind the gate every call of the process now goes through. */
export async function startServer(): Promise<OutsideServer> {
  let reply: Reply = { status: 200 };
  const server = await startTestServer((req) => (typeof reply === 'function' ? reply(req) : reply));
  // A server that closes every connection as it arrives.
  const down = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => down.listen(0, '127.0.0.1', resolve));
  const target = { address: '127.0.0.1', port: server.port };
  const gate = createTestEgress({
    resolve: { [HOST]: ['127.0.0.1'], [SLACK]: ['127.0.0.1'], [DOWN_HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: {
      [HOST]: target,
      [SLACK]: target,
      [DOWN_HOST]: { address: '127.0.0.1', port: (down.address() as AddressInfo).port },
    },
  });
  // A path that never answers is given up soon; the rest is the gate's own.
  const quick: Egress = {
    check: (url, policy) => gate.check(url, policy),
    request: (req, policy) =>
      gate.request(req, req.url.includes('/hang') ? { ...policy, timeoutMs: 300 } : policy),
  };
  setEgressForTests(quick);
  return {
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
    close: async () => {
      setEgressForTests(null);
      await server.close();
      await new Promise<void>((resolve) => down.close(() => resolve()));
    },
  };
}

export async function startOutside(): Promise<Outside> {
  const { requests, answer, json, close } = await startServer();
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
    requests,
    answer,
    json,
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
    close,
  };
}
