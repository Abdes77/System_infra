// No transaction is open while the gate runs (callConnector, docs/design/part-08.md 2.17 and 4.2): from
// the vendor's answer another session takes an ACCESS EXCLUSIVE lock on the tables of the connections
// and the calls. That lock is one for the whole table, so in the shared test database it met what other
// files did there (55P03, and 40P01 beside a purge). Here the database is a copy with this file alone.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SCRATCH_TIMEOUT_MS } from '../../../db/test/dated/scratch.ts';
import { feedCopies } from '../../../db/test/feed-copy.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { callConnector, createConnection } from '../../src/connectors/index.ts';
import { seedTenant } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
const copies = feedCopies('erp_calllocks_');
afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await server?.close();
  await closeConnections();
  vi.resetModules();
});

const API = 'api.example.com';
const FEATURES = ['connectors.core', 'connectors.http'];
const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

let server: TestServer | undefined;
let db: TenantDb;
let actor: Actor;
let connectionId: string;
/** What the probe found while the vendor held the request. */
let found: string | null = null;

/**
 * Tries the lock from another session: `free`, or the code after `timeout`. A transaction that read a
 * connection or wrote a call holds a lock against it, and the attempt ends with 55P03.
 */
function lockProbe(timeout: string): Promise<string> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '${timeout}'`);
      await c.query(
        'lock table tenant.connector_calls, tenant.integration_connections in access exclusive mode',
      );
      return 'free';
    } catch (error) {
      return String((error as { code?: unknown }).code ?? 'error');
    } finally {
      await c.query('rollback');
    }
  });
}

beforeAll(async () => {
  const copy = await copies.make();
  copy.stubOnly();
  server = await startTestServer(async () => {
    found = await lockProbe('3s');
    return { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' };
  });
  setEgressForTests(
    createTestEgress({
      resolve: { [API]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [API]: { address: '127.0.0.1', port: server.port } },
    }),
  );
  const owner = `owner${tag()}@example.test`;
  const tenant = await seedTenant({
    subdomain: `locks${tag()}`,
    plan: `plan${tag()}`,
    users: [owner],
  });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
  connectionId = newId();
  await createConnection(
    db,
    actor,
    {
      id: connectionId,
      key: `c_${tag()}`,
      name: 'Test connection',
      connector: 'http',
      settings: { baseUrl: `https://${API}/v1`, auth: 'bearer' },
      secrets: { token: `t-${tag()}` },
    },
    { features: FEATURES },
  );
  const [here] = await withConn('migrator', 'tenant', (c) =>
    c.query<{ name: string }>('select current_database()::text as name'),
  );
  expect(here?.name).toBe(copy.name);
}, SCRATCH_TIMEOUT_MS);

it('the probe detects an open read transaction', async () => {
  const result = await db.read(async (tx) => {
    await tx.query('select id from tenant.integration_connections where id = $1::uuid', [
      connectionId,
    ]);
    return lockProbe('300ms');
  });
  expect(result).toBe('55P03');
});

it('takes an exclusive lock on the connection and call tables while the server answers', async () => {
  const res = await callConnector(db, actor, {
    connectionId,
    operation: 'request',
    input: { method: 'GET', path: '/ping' },
    source: 'test',
    features: FEATURES,
  });
  expect(res).toMatchObject({ ok: true, status: 200 });
  expect(found).toBe('free');
});
