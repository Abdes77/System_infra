// K1, the outgoing webhooks: the six cases of docs/design/part-09.md section 5, "T09E", written
// apart from their code (T09ES06; the design names another file, but K1 reads this folder). A and B
// are two workspaces on the same template, so a record type, its key and a role have the same id in
// both; ids of records and endpoints are the client's, so B gives its own the very ids of A's.
//
//   1  B reaches none of A's endpoints and deliveries by id, through any procedure that takes one;
//   2  an event of B makes no delivery for A's endpoint, also for a record of the same id;
//   3  the three jobs, run for A with ids of B, change and send nothing of B;
//   4  an address that is or resolves to 127.0.0.1, 169.254.169.254 or a public and a private
//      address gets no connection: not at `create`, not at `test`, not at a delivery;
//   5  the secret of A is in nothing B can read, does not verify B's calls, opens in no row of B,
//      and the other way round;
//   6  a call holds what the role of its own workspace sees, never what a role of the same id sees
//      elsewhere; a record the role may not read is not sent.
//
// And a support session in A makes, changes, rotates and starts no endpoint. The jobs of the world
// of ./jobs.test.ts and the ids of ./procedures.test.ts are other cases of the same promises.
import './faults.ts';
import { contract } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { enqueueJob } from '@erp/jobs';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { createSupportSession } from '../../src/auth/index.ts';
import type { SecretBox } from '../../src/connectors/secret-box.ts';
import { type TestCallResult, type TestClient, testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { ownerRows, refusals } from '../procedures/webhooks-support.ts';
import { HOOK_HOST, signedWith, type WebhookReceiver } from '../webhooks/receiver.ts';
import {
  addEndpoint,
  clearEndpoints,
  clearQueueOf,
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  LEADS_ROLE,
  patchRow,
  queueDelivery,
  seedDeliveries,
} from '../webhooks/support.ts';
import { OWN_TABLES } from './own-tables.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

/** One role id with two meanings: in A leads without their amount, in B every deal with it. */
const SHARED_ROLE = '0190f300-0000-7000-8000-00000009e601';
const sharedRole = (deal: object): ConfigObject =>
  ({
    id: SHARED_ROLE,
    kind: 'role',
    key: 'x_hook_shared',
    rev: 1,
    body: { name: { en: 'shared' }, grants: {}, rules: { [DEAL]: deal } },
  }) as unknown as ConfigObject;
const LEADS = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } },
};

interface Side {
  ws: Workspace;
  /** The administrator, who holds every right of the workspace. */
  admin: TestClient;
  /** The record store of the administrator. */
  deals: RecordStore;
}

const app = testApp();
let bench: DeliverBench;
let receiver: WebhookReceiver;
/** The gate that reaches the receiver. */
let gate: Egress;
let a: Side;
let b: Side;

beforeAll(async () => {
  bench = await deliverBench([sharedRole({ read: LEADS, fields: { [AMOUNT]: 'hidden' } })]);
  receiver = bench.receiver;
  gate = egress();
  const ws = await crmWorkspace('standard', [sharedRole({ read: { allow: true } })]);
  await grantFeatures(ws.tenantId, ['webhooks.core']);
  const { userId } = ws.members.admin;
  const { store } = await principalOf(ws.db, { kind: 'user', userId, roleId: null }, 'k1-webhooks');
  const adminOf = (of: Workspace) => app.as(of.members.admin.session, of.host);
  a = { ws: bench.ws, admin: adminOf(bench.ws), deals: bench.deals };
  b = { ws, admin: adminOf(ws), deals: store };
}, 90_000);

afterEach(async () => {
  setEgressForTests(gate);
  receiver.reset();
  for (const { ws } of [a, b]) {
    await clearEndpoints(ws.db);
    await ownerRows(ws.db, 'delete from tenant.webhook_deliveries where tenant_id = $1::uuid');
  }
});

afterAll(async () => {
  await bench?.close();
  if (b) await clearQueueOf([b.ws.tenantId]);
}, 30_000);

const run = (...sides: Side[]) =>
  runJobsUntilIdle({ tenantIds: sides.map((s) => s.ws.tenantId), maxPasses: 500 });
const call = (s: Side, name: string, input?: unknown): Promise<TestCallResult> =>
  s.admin.call(`webhooks.${name}`, input);
async function ok<T>(s: Side, name: string, input?: unknown): Promise<T> {
  const res = await call(s, name, input);
  expect(res.status, `${name} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
/** Adds an endpoint through the API and answers its secret. */
const create = async (s: Side, over: Record<string, unknown> = {}): Promise<string> => {
  const input = {
    id: newId(),
    name: 'Orders',
    url: `https://${HOOK_HOST}/in`,
    events: ['record.updated'],
    roleId: SHARED_ROLE,
    ...over,
  };
  return (await ok<{ secret: string }>(s, 'create', input)).secret;
};
const deal = (s: Side, values: Record<string, unknown> = {}, id = newId()) =>
  s.deals.create(DEAL, { id, values: { [NAME]: 'Hooked', [STAGE]: 'lead', ...values } } as never);
const rename = (s: Side, id: string, expectedVersion = 1) =>
  s.deals.update(DEAL, id, { expectedVersion, values: { [NAME]: 'Renamed' } });

/** Every webhook row of a workspace, secrets included, and how many changes of them it audited. */
async function rowsOf(s: Side): Promise<unknown> {
  const read = (sql: string) => ownerRows(s.ws.db, sql);
  return {
    endpoints: await read(
      `select to_jsonb(x)::text as row from tenant.webhook_endpoints x
        where tenant_id = $1::uuid order by id`,
    ),
    deliveries: await read(
      `select to_jsonb(x)::text as row from tenant.webhook_deliveries x
        where tenant_id = $1::uuid order by id`,
    ),
    audited: await read(
      `select count(*)::int as n from (select tenant_id, action from tenant.audit_log
         union all select tenant_id, action from tenant.audit_log_v2) x
        where tenant_id = $1::uuid and action like 'webhook.%'`,
    ),
  };
}
/** Every row of every tenant table of a workspace, as text by table. */
const tableTexts = (s: Side): Promise<Map<string, string>> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [s.ws.tenantId]);
    const tables = await c.query(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p')${OWN_TABLES}`,
    );
    const texts = new Map<string, string>();
    for (const table of tables) {
      const name = String(table.name);
      const rows = await c.query(
        `select x::text as t from tenant."${name}" x where x.tenant_id = $1::uuid`,
        [s.ws.tenantId],
      );
      texts.set(name, rows.map((r) => String(r.t)).join('\n'));
    }
    await c.query('commit');
    return texts;
  });
const boxOf = async (s: Side, id: string): Promise<SecretBox> => {
  const [row] = await ownerRows(
    s.ws.db,
    'select secret_box from tenant.webhook_endpoints where tenant_id = $1::uuid and id = $2::uuid',
    [id],
  );
  return row?.secret_box as SecretBox;
};

/** An active endpoint with a delivery that failed, and a paused one with a delivery it holds. */
async function twoEndpoints(s: Side) {
  const active = newId();
  const paused = newId();
  await create(s, { id: active });
  await create(s, { id: paused });
  await patchRow(s.ws.db, 'webhook_endpoints', paused, `status = 'paused'`);
  const [failed] = await seedDeliveries(s.ws.db, { endpointId: active, status: 'failed' });
  const [held] = await seedDeliveries(s.ws.db, { endpointId: paused, status: 'held' });
  return { active, paused, failed: failed as string, held: held as string };
}
type Ids = Awaited<ReturnType<typeof twoEndpoints>>;

/** The calls that name an endpoint or a delivery that exists; each succeeds for its workspace. */
const BY_ID: Record<string, (ids: Ids) => Record<string, unknown>[]> = {
  update: ({ active }) => [
    { id: active, expectedVersion: 1, name: 'Taken over' },
    { id: active, expectedVersion: 2, url: `https://${HOOK_HOST}/theirs` },
  ],
  rotateSecret: ({ active }) => [{ id: active }],
  test: ({ active }) => [{ id: active }],
  deliveries: ({ active }) => [{ endpointId: active }, { endpointId: active, status: 'failed' }],
  redeliver: ({ failed }) => [{ deliveryId: failed }],
  resume: ({ paused }) => [{ id: paused }],
  remove: ({ active, paused }) => [{ id: active }, { id: paused }],
};

describe('T09E: outgoing webhooks across tenants', () => {
  it("T09E 1: B reaches A's endpoints and deliveries through no procedure that takes an id", async () => {
    // A procedure added later has to be named here.
    expect(Object.keys(contract.webhooks).sort()).toEqual(
      [...Object.keys(BY_ID), 'create', 'events', 'list'].sort(),
    );
    const ids = await twoEndpoints(a);
    const before = await rowsOf(a);
    const opened = receiver.connections;
    const nobody: Ids = { active: newId(), paused: newId(), failed: newId(), held: newId() };
    for (const [name, inputs] of Object.entries(BY_ID)) {
      for (const [i, input] of inputs(ids).entries()) {
        const theirs = await call(b, name, input);
        expect([name, theirs.status, ...refusals(theirs as never)]).toEqual([
          name,
          404,
          'NOT_FOUND',
        ]);
        // The same answer as for an id nobody has: it does not even say that the id exists.
        expect(theirs.data).toEqual((await call(b, name, inputs(nobody)[i])).data);
      }
    }
    expect((await ok<{ items: unknown[] }>(b, 'list')).items).toEqual([]);
    expect(await rowsOf(a)).toEqual(before);
    expect(receiver.connections).toBe(opened);

    // The id of A's endpoint is free in B: the endpoint made with it is B's own. A role that only
    // A has is not found.
    const own = await call(b, 'create', {
      id: newId(),
      name: 'Taken over',
      url: `https://${HOOK_HOST}/theirs`,
      events: ['record.updated'],
      roleId: LEADS_ROLE,
    });
    expect(refusals(own as never)).toEqual(['roleId role_not_found']);
    await create(b, { id: ids.active, name: 'Twin' });
    const listed = await ok<{ items: { id: string; name: string }[] }>(b, 'list');
    expect(listed.items).toMatchObject([{ id: ids.active, name: 'Twin' }]);
    expect(await ok(b, 'deliveries', { endpointId: ids.active })).toMatchObject({ items: [] });
    await ok(b, 'rotateSecret', { id: ids.active });
    await ok(b, 'remove', { id: ids.active });
    expect(await rowsOf(a)).toEqual(before);

    // Control: each of these calls succeeds for A.
    for (const [name, inputs] of Object.entries(BY_ID)) {
      for (const input of inputs(ids)) await ok(a, name, input);
    }
    expect(await rowsOf(a)).not.toEqual(before);
    expect(receiver.connections).toBe(opened + 1);
  });

  it("T09E 2: a record event of B makes no delivery for A's endpoint, for the same type and record id", async () => {
    const recordId = newId();
    await deal(a, {}, recordId);
    await run(a, b);
    const id = newId();
    const events = ['record.created', 'record.updated', 'record.deleted'];
    const url = (side: string) => `https://${HOOK_HOST}/${side}`;
    const secrets = {
      a: await create(a, { id, url: url('a'), events, typeIds: [DEAL] }),
      b: await create(b, { id, url: url('b'), events, typeIds: [DEAL] }),
    };
    await deal(b, {}, recordId);
    await rename(b, recordId);
    await run(a, b);
    await b.deals.remove(DEAL, recordId, { expectedVersion: 2 });
    await run(a, b);
    expect(await deliveriesOf(a.ws.db)).toEqual([]);
    const ofB = await deliveriesOf(b.ws.db);
    expect(ofB.map((d) => [d.topic, d.endpointId, d.recordId, d.status])).toEqual(
      events.map((topic) => [topic, id, recordId, 'delivered']),
    );
    expect(receiver.received.map((r) => [r.path, signedWith(r, secrets.b)])).toEqual(
      events.map(() => ['/b', true]),
    );

    // Control, and the other way round: the same event of A makes one delivery, in A only.
    receiver.reset();
    await rename(a, recordId);
    await run(a, b);
    expect(await deliveriesOf(a.ws.db)).toMatchObject([
      { topic: 'record.updated', endpointId: id, recordId, status: 'delivered' },
    ]);
    expect((await deliveriesOf(b.ws.db)).map((d) => d.id)).toEqual(ofB.map((d) => d.id));
    expect(receiver.received.map((r) => [r.path, signedWith(r, secrets.a)])).toEqual([
      ['/a', true],
    ]);
  });

  it('T09E 3: webhooks.fanout run for A with the ids of B makes and sends nothing of B', async () => {
    const id = newId();
    await create(a, { id, url: `https://${HOOK_HOST}/a` });
    await create(b, { id, url: `https://${HOOK_HOST}/b` });
    const { id: recordId } = await deal(b);
    await run(b);
    const before = await rowsOf(b);
    const opened = receiver.connections;
    // An event of A that names a record only B has, and B's tenant.
    await inChange(a.ws.db, (tx) =>
      writeEvent(tx, {
        topic: 'record.updated',
        payload: { typeId: DEAL, id: recordId, version: 1, tenantId: b.ws.tenantId },
      }),
    );
    await run(a);
    expect(await deliveriesOf(a.ws.db)).toMatchObject([
      { endpointId: id, recordId, status: 'skipped', lastCode: 'not_visible' },
    ]);
    expect(receiver.connections).toBe(opened);
    expect(await rowsOf(b)).toEqual(before);
  });

  it('T09E 3: webhooks.deliver run for A with the ids of B sends and changes nothing of B', async () => {
    const id = newId();
    await create(b, { id });
    const { id: recordId } = await deal(b);
    const queued = await queueDelivery(b.ws.db, { endpointId: id, typeId: DEAL, recordId });
    const [waiting] = await seedDeliveries(b.ws.db, { endpointId: id });
    const before = await rowsOf(b);
    const opened = receiver.connections;
    const jobs = [{ deliveryId: queued.id }, { deliveryId: waiting as string }, { resume: id }];
    const ask = () =>
      inChange(a.ws.db, async (tx) => {
        for (const job of jobs) await enqueueJob(tx, 'webhooks.deliver', job);
      });
    await ask();
    // The same when A has an endpoint of that id, active and waiting for its own rows.
    await create(a, { id });
    await ask();
    const [own] = await seedDeliveries(a.ws.db, { endpointId: id });
    const ran = await run(a);
    expect(ran.filter((r) => r.job === 'webhooks.deliver').map((r) => r.outcome)).not.toContain(
      'failed',
    );
    expect(await rowsOf(b)).toEqual(before);
    expect(receiver.connections).toBe(opened);
    // Control: the job of A did reach A's own waiting row (its event is of no record that is left).
    expect(await deliveriesOf(a.ws.db)).toMatchObject([
      { id: own, status: 'expired', lastCode: 'event_gone' },
    ]);
    // Control: run for B, B's delivery is sent.
    await run(b);
    expect(receiver.received).toHaveLength(1);
  });

  it('T09E 3: webhooks.cleanup run for A deletes and ends nothing of B', async () => {
    const id = newId();
    const createdAt = new Date(Date.now() - 100 * 86_400_000);
    const nextAt = new Date(Date.now() - 2 * 86_400_000);
    const rows = async (s: Side) => {
      await create(s, { id });
      await seedDeliveries(s.ws.db, { endpointId: id, status: 'delivered', createdAt });
      await seedDeliveries(s.ws.db, { endpointId: newId(), status: 'failed' });
      await seedDeliveries(s.ws.db, { endpointId: id, nextAt });
    };
    await rows(a);
    await rows(b);
    const before = await rowsOf(b);
    await inChange(a.ws.db, (tx) =>
      enqueueJob(tx, 'webhooks.cleanup', { tenantId: b.ws.tenantId }),
    );
    await run(a);
    expect(await rowsOf(b)).toEqual(before);
    // Control: A's old row and its row without an endpoint are gone, its stuck row has ended.
    expect(await deliveriesOf(a.ws.db)).toMatchObject([{ status: 'expired', lastCode: 'stuck' }]);
  });

  it('T09E 4: an address inside gets no connection at create, test or delivery', async () => {
    const server: TestServer = await startTestServer(() => ({ status: 200 }));
    const target = { address: '127.0.0.1', port: server.port };
    const resolve = {
      'loop.example.test': ['127.0.0.1'],
      'meta.example.test': ['169.254.169.254'],
      'mixed.example.test': ['93.184.216.34', '10.0.0.9'],
      'mixed-loop.example.test': ['127.0.0.1', '93.184.216.34'],
    };
    const hosts = Object.keys(resolve);
    const connect = Object.fromEntries(hosts.map((host) => [host, target]));
    setEgressForTests(createTestEgress({ resolve, connect }));
    try {
      const codes = new Map<string, string>();
      for (const host of hosts) {
        const id = newId();
        // A name is looked up when the call is made, so it is accepted here, without a connection.
        await create(a, { id, url: `https://${host}/in` });
        codes.set(id, 'address_not_public');
      }
      const [named] = [...codes.keys()] as [string];
      for (const address of ['127.0.0.1', '169.254.169.254', '[::1]']) {
        const url = `https://${address}/in`;
        const made = await call(a, 'create', {
          id: newId(),
          name: 'Inside',
          url,
          events: ['record.updated'],
          roleId: SHARED_ROLE,
        });
        const moved = await call(a, 'update', { id: named, expectedVersion: 1, url });
        for (const res of [made, moved])
          expect(refusals(res as never)).toEqual(['url invalid_url']);
      }
      // Rows no procedure would write: the address itself, and a host that is not the address's.
      const secrets = { current: await create(b) };
      const row = { roleId: SHARED_ROLE, events: ['record.updated'], secrets };
      for (const host of ['127.0.0.1', '169.254.169.254']) {
        codes.set(await addEndpoint(a.ws.db, { ...row, host }), 'ip_literal');
      }
      const lying = await addEndpoint(a.ws.db, { ...row, host: 'loop.example.test' });
      await patchRow(a.ws.db, 'webhook_endpoints', lying, `host = '${HOOK_HOST}'`);
      codes.set(lying, 'host_not_allowed');

      for (const [id, code] of codes) {
        expect(await ok(a, 'test', { id }), code).toMatchObject({ ok: false, code });
      }
      const { id: recordId } = await deal(a);
      await rename(a, recordId);
      await run(a);
      const tried = await deliveriesOf(a.ws.db, recordId);
      expect(new Map(tried.map((d) => [d.endpointId, d.lastCode]))).toEqual(codes);
      expect(tried.filter((d) => d.status !== 'queued' || d.attempts !== 1)).toEqual([]);
      expect(server.connections).toBe(0);

      // Control: only the check of the address stood between the endpoint and the server.
      setEgressForTests(createTestEgress({ resolve, connect, allowAddresses: ['127.0.0.1'] }));
      expect(await ok(a, 'test', { id: named })).toMatchObject({ ok: true, status: 200 });
      expect(server.connections).toBe(1);
    } finally {
      setEgressForTests(gate);
      await server.close();
    }
  });

  it("T09E 5: A's secret is in nothing B can read, and signs no call of B", async () => {
    const ids = await twoEndpoints(a);
    const id = newId();
    const first = await create(a, { id });
    const { secret: second } = await ok<{ secret: string }>(a, 'rotateSecret', { id });
    const ofB = await create(b, { id });
    const needles = [first, second].flatMap((secret, i) => [
      ...formsOf(`secret ${i + 1}`, secret),
      ...formsOf(`key ${i + 1}`, secret.slice('whsec_'.length).replace(/=+$/, '')),
    ]);

    // Everything B can ask, about its own endpoint of the same id and about A's.
    const answers = [await call(b, 'events'), await call(b, 'list')];
    for (const [name, inputs] of Object.entries(BY_ID)) {
      for (const input of inputs(ids)) answers.push(await call(b, name, input));
    }
    answers.push(await call(b, 'test', { id }), await call(b, 'deliveries', { endpointId: id }));
    const rows = await tableTexts(b);
    const leaks = [
      ...answers.map(({ data }, i) => [`answer ${i}`, JSON.stringify(data)] as const),
      ...rows,
    ].flatMap(([where, text]) => foundIn(text, needles).map((label) => `${where}: ${label}`));
    expect(leaks).toEqual([]);
    expect(rows.get('webhook_endpoints')).toContain(id);
    expect(foundIn(JSON.stringify({ secret: second }), needles)).toContain('secret 2 (plain)');

    // Each workspace's call verifies with its own secret only.
    for (const s of [a, b]) {
      receiver.reset();
      const { id: recordId } = await deal(s);
      await rename(s, recordId);
      await run(s);
      const got = receiver.received.filter((r) => r.body.includes(recordId));
      // A's active endpoint of `ids` gets the event too, with a secret of its own.
      const byTwin = got.filter((r) => signedWith(r, s === a ? second : ofB));
      expect(byTwin).toHaveLength(1);
      expect(got.filter((r) => signedWith(r, s === a ? ofB : second))).toEqual([]);
      expect(got.filter((r) => signedWith(r, first))).toHaveLength(s === a ? 1 : 0);
    }
  });

  it("T09E 5: a sealed secret of B does not open in A's row of the same id, nor A's in B's", async () => {
    const id = newId();
    const other = newId();
    await create(a, { id });
    await create(b, { id });
    await create(b, { id: other });
    const boxes = { a: await boxOf(a, id), b: await boxOf(b, id), other: await boxOf(b, other) };
    const put = (s: Side, box: SecretBox) =>
      patchRow(s.ws.db, 'webhook_endpoints', id, `secret_box = '${JSON.stringify(box)}'::jsonb`);
    const opened = receiver.connections;
    for (const [side, box] of [
      [a, boxes.b],
      [b, boxes.a],
      [b, boxes.other],
    ] as const) {
      await put(side, box);
      expect(await ok(side, 'test', { id })).toMatchObject({
        ok: false,
        code: 'secrets_unavailable',
      });
      // Nor is it sealed again for the row.
      const rotated = await call(side, 'rotateSecret', { id });
      expect(refusals(rotated as never)).toEqual(['secret secrets_unavailable']);
    }
    await put(b, boxes.a);
    for (const s of [a, b]) {
      const { id: recordId } = await deal(s);
      await rename(s, recordId);
      await ownerRows(
        s.ws.db,
        'delete from tenant.webhook_endpoints where tenant_id = $1::uuid and id = $2::uuid',
        [other],
      );
      await run(s);
      expect(await deliveriesOf(s.ws.db, recordId)).toMatchObject([
        { endpointId: id, status: 'queued', attempts: 1, lastCode: 'secrets_unavailable' },
      ]);
    }
    expect(receiver.connections).toBe(opened);
    // Control: each box opens in its own row.
    await put(a, boxes.a);
    await put(b, boxes.b);
    for (const s of [a, b]) expect(await ok(s, 'test', { id })).toMatchObject({ ok: true });
    expect(receiver.connections).toBe(opened + 2);
  });

  it('T09E 6: a call holds what the role of its own workspace sees, for the same role and record id', async () => {
    const [lead, won] = [newId(), newId()];
    for (const s of [a, b]) {
      await deal(s, { [AMOUNT]: { amount: 7654321, currency: 'EUR' } }, lead);
      await deal(s, { [AMOUNT]: { amount: 7654321, currency: 'EUR' }, [STAGE]: 'won' }, won);
    }
    await run(a, b);
    for (const s of [a, b]) {
      await create(s, { url: `https://${HOOK_HOST}/${s === a ? 'a' : 'b'}` });
      await rename(s, lead);
      await rename(s, won);
    }
    await run(a, b);
    const bodies = (path: string) =>
      receiver.received.filter((r) => r.path === path).map((r) => r.body);
    // A's role reads leads only, and never their amount.
    const [ofA, ...more] = bodies('/a');
    expect(more).toEqual([]);
    expect(ofA).toContain(lead);
    expect(ofA).toContain('Renamed');
    expect(ofA).not.toContain(AMOUNT);
    expect(ofA).not.toContain('7654321');
    expect(await deliveriesOf(a.ws.db, lead)).toMatchObject([{ status: 'delivered' }]);
    expect(await deliveriesOf(a.ws.db, won)).toMatchObject([
      { status: 'skipped', lastCode: 'not_visible', attempts: 0 },
    ]);
    // Control: the role of the same id in B reads both, with the amount.
    expect(bodies('/b')).toHaveLength(2);
    for (const body of bodies('/b')) expect(body).toContain('7654321');
  });

  it('T09E: a support session in A makes, changes, rotates and starts no endpoint', async () => {
    const { userId } = a.ws.members.admin;
    const handoff = await redeemedSupportHandoff(userId, a.ws.tenantId);
    const { setCookie } = await createSupportSession(
      userId,
      a.ws.tenantId,
      handoff.id,
      handoff.staffId,
    );
    const support = { cookie: setCookie.split(';')[0] as string };
    const ids = await twoEndpoints(a);
    const before = await rowsOf(a);
    const inputs: [string, Record<string, unknown>][] = [
      [
        'create',
        {
          id: newId(),
          name: 'Staff',
          url: `https://${HOOK_HOST}/staff`,
          events: ['record.updated'],
          roleId: ROLE_IDS.viewer,
        },
      ],
      ['rotateSecret', { id: ids.active }],
      ['update', { id: ids.active, expectedVersion: 1, url: `https://${HOOK_HOST}/staff` }],
      ['update', { id: ids.active, expectedVersion: 1, name: 'Staff' }],
      ['update', { id: ids.active, expectedVersion: 1, status: 'disabled' }],
      ['resume', { id: ids.paused }],
    ];
    const onA = app.as(support, a.ws.host);
    for (const [name, input] of inputs) {
      const res = await onA.call(`webhooks.${name}`, input);
      expect([name, res.status, ...refusals(res as never)]).toEqual([name, 403, 'FORBIDDEN']);
    }
    expect(await rowsOf(a)).toEqual(before);
    // Control: the session does work in A, and nowhere else.
    expect((await onA.call('webhooks.list')).status).toBe(200);
    expect((await app.as(support, b.ws.host).call('webhooks.list')).status).not.toBe(200);
    // Control: the administrator may do the same.
    for (const [name, input] of inputs.slice(0, 3)) await ok(a, name, input);
    await ok(a, 'resume', { id: ids.paused });
  });
});
