// F9-07 (T09FS09): the whole track as a customer uses it, through the request path and the worker. An
// administrator adds a connection, publishes a data source for one role through the builder, and a
// member of that role reads its rows; the administrator schedules an import that matches by a field,
// the worker fires it twice while the outside data changes, and the records are what their owner sees.
// Then the features are switched off: the rows are not found, although they are in memory, and the
// schedule calls nobody; switched on again it goes on by itself. The clock is the real one.
import type { ImportScheduleItem } from '@erp/api-contract';
import type { ConfigObject, ResolvedDataSource } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { RunOutcome } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import { registerImportSchedulesFireJob } from '../../src/jobs/import-schedules-fire.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { RECORDS_IMPORT_JOB } from '../../src/jobs/records-import.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { HOST, type OutsideServer, startServer, tag } from '../datasources/support.ts';
import {
  actor,
  type RowsData,
  type SourceWorkspace,
  sourceWorkspace,
} from '../datasources/workspace.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { Member } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.setConfig({ testTimeout: 120_000 });

const FEATURES = {
  builder: true,
  'datasources.core': true,
  'imports.scheduled': true,
  'records.csv': true,
  'connectors.core': true,
  'connectors.http': true,
};
const THING = newId();
const F = { code: newId(), name: newId(), price: newId(), day: newId() };
const R = { admin: newId(), buyer: newId(), other: newId() };
const object = (id: string, kind: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const field = (id: string, key: string, order: number, more: Record<string, unknown>) =>
  object(id, 'field', key, { typeId: THING, name: { en: key }, order, ...more });
const yes = { allow: true };
const role = (id: string, key: string, grants: Record<string, true>, rule: unknown) =>
  object(id, 'role', key, { name: { en: key }, grants, rules: { [THING]: rule } });
const objects = [
  object(THING, 'record_type', 'x_thing', {
    name: { en: 'Thing' },
    pluralName: { en: 'Things' },
    storage: 'json',
    labelFieldId: F.name,
  }),
  field(F.code, 'x_code', 1, { type: 'text', indexed: true }),
  field(F.name, 'x_name', 2, { type: 'text' }),
  field(F.price, 'x_price', 3, { type: 'money' }),
  field(F.day, 'x_day', 4, { type: 'date' }),
  role(
    R.admin,
    'x_admin',
    { 'config.edit.workflows': true, 'config.publish': true },
    { read: yes, create: yes, update: yes },
  ),
  role(R.buyer, 'x_buyer', {}, { read: yes }),
  role(R.other, 'x_other', {}, { read: yes }),
];

let out: OutsideServer;
let w: SourceWorkspace;
let admin: Member;
let member: Member;
const wasCache = setSourceRows(rowsCache());

beforeAll(async () => {
  out = await startServer();
  w = await sourceWorkspace(objects, FEATURES);
  admin = w.ws.mover;
  member = w.ws.members.sales;
  resetJobs();
  // The tenant's features as they are now, not as they were up to 30 seconds ago.
  registerImportSchedulesFireJob({ runtime: { get: (id) => runtimeReader().get(id) } });
  registerServerJobs();
  await hold(admin, R.admin);
  await hold(member, R.buyer);
}, 180_000);

afterAll(async () => {
  setSourceRows(wasCache);
  await out?.close();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [w.ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [w.ws.tenantId]);
  });
  resetJobs();
  resetLoaderCaches();
}, 60_000);

async function hold(who: Member, roleId: string): Promise<void> {
  await setUserRoles(w.ws.db, actor, who.userId, [roleId]);
  resetLoaderCaches();
}

interface Reply<T> {
  status: number;
  data: T;
}
/** A call through the request path, by an app that reads the features and roles as they are now. */
async function call<T = unknown>(
  who: Member,
  procedure: string,
  input?: unknown,
): Promise<Reply<T>> {
  const { host } = w.ws;
  const res = await testApp({ roles: createRoleCache({ ttlMs: 0 }) }).fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        cookie: who.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify(input === undefined ? {} : { json: input }),
    }),
  );
  return { status: res.status, data: ((await res.json()) as { json: T }).json };
}
async function done<T>(who: Member, procedure: string, input?: unknown): Promise<T> {
  const reply = await call<T>(who, procedure, input);
  expect(reply.status, `${procedure} ${JSON.stringify(reply.data)}`).toBe(200);
  return reply.data;
}

/** The worker's turn: runs what is due; the outcomes of the firings and of the imports. */
async function work(): Promise<{ firings: RunOutcome[]; imports: RunOutcome[] }> {
  const ran = await runJobsUntilIdle({ tenantIds: [w.ws.tenantId] });
  const of = (job: string) => ran.filter((r) => r.job === job).map((r) => r.outcome);
  return { firings: of(IMPORT_SCHEDULES_FIRE_JOB), imports: of(RECORDS_IMPORT_JOB) };
}

it('F9-07 a data source for a role and an import by night, from the connection to the switched-off feature', async () => {
  // The outside system: orders, and the articles the import reads.
  const articles = [
    {
      code: 'A-1',
      name: 'Bolt',
      price: { amount: 1250, currency: 'sek' },
      changed: '2026-12-01T08:00:00Z',
    },
    {
      code: 'A-2',
      name: 'Nut',
      price: { amount: 300, currency: 'sek' },
      changed: '2026-12-02T08:00:00Z',
    },
    { code: 'A-3', name: 'Washer', price: { amount: 90, currency: 'sek' }, changed: null },
  ];
  out.answer((req) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      req.path.endsWith('/articles')
        ? { articles }
        : { orders: [{ number: `for ${req.path.split('/').at(-1)}`, total: '12.5' }] },
    ),
  }));
  const called = () => out.requests.map((r) => r.path);

  // A connection, and a data source published for the buyers.
  const connectionId = newId();
  const key = `shop_${tag()}`;
  await done(admin, 'connections.create', {
    id: connectionId,
    key,
    name: 'Shop',
    connector: 'http',
    settings: { baseUrl: `https://${HOST}/v1`, auth: 'bearer' },
    secrets: { token: `tok-${tag()}` },
  });
  const sourceId = newId();
  const { draft } = await done<{ draft: { rev: number } }>(admin, 'builder.draftGet');
  const view = await done<{ rev: number; baseVersion: number }>(admin, 'builder.draftApply', {
    expectedRev: draft.rev,
    ops: [
      {
        op: 'add',
        object: {
          id: sourceId,
          kind: 'data_source',
          key: `x_orders_${tag()}`,
          body: {
            name: { en: 'Orders' },
            kind: 'connector',
            connectionKey: key,
            operation: 'request',
            input: { method: 'GET', path: '/customers/{{param:customer}}' },
            params: [{ name: 'customer', type: 'text', required: true }],
            rows: { format: 'json', pointer: '/orders' },
            columns: [
              { key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' },
              { key: 'total', name: { en: 'Total' }, type: 'number', from: '/total' },
            ],
            roles: [R.buyer],
            cacheSeconds: 3600,
          },
        },
      },
    ],
  });
  const read = (who: Member) =>
    call<RowsData & { code?: string }>(who, 'dataSources.rows', {
      dataSourceId: sourceId,
      params: { customer: 'C 7' },
    });
  // A draft gives nobody rows.
  expect((await read(member)).status).toBe(404);
  await done(admin, 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });

  type Resolved = { config: { dataSources?: ResolvedDataSource[] } };
  const { config } = await done<Resolved>(member, 'config.resolved');
  expect(config.dataSources?.map((s) => s.id)).toEqual([sourceId]);
  const first = await read(member);
  expect(first).toMatchObject({
    status: 200,
    data: { rows: [['for C%207', 12.5]], truncated: false, cached: false },
  });
  expect((await read(member)).data).toEqual({ ...first.data, cached: true });
  expect((await read(admin)).status, 'not of its role').toBe(404);
  expect(called()).toEqual(['/v1/customers/C%207']);

  // An import by night, looked at first, that finds its records by their code.
  const definition = {
    connectionId,
    operation: 'request',
    input: { method: 'GET', path: '/articles' },
    rows: { format: 'json', pointer: '/articles' },
    mapping: [
      { from: '/code', fieldId: F.code },
      { from: '/name', fieldId: F.name },
      { from: '/price/amount', fieldId: F.price },
      { from: '/price/currency', fieldId: F.price, part: 'currency' },
      { from: '/changed', fieldId: F.day },
    ],
    typeId: THING,
    matchFieldId: F.code,
  };
  const shown = await done<{ rows: string[][] }>(admin, 'importSchedules.preview', definition);
  expect(shown.rows[0]).toEqual(['A-1', 'Bolt', '1250', 'sek', '2026-12-01']);
  const id = newId();
  await done(admin, 'importSchedules.create', {
    ...definition,
    id,
    name: 'Articles',
    // Half a day away: nothing but `runNow` comes due while this test runs.
    schedule: {
      every: 'day',
      hour: (new Date().getUTCHours() + 12) % 24,
      minute: 30,
      timeZone: 'UTC',
    },
  });
  const item = async () => {
    const { items } = await done<{ items: ImportScheduleItem[] }>(admin, 'importSchedules.list');
    expect(items.map((i) => i.id)).toEqual([id]);
    return items[0] as ImportScheduleItem;
  };
  const created = await item();
  expect(created).toMatchObject({ status: 'active', ownerUserId: admin.userId, runs: [] });
  expect(Date.parse(String(created.nextAt))).toBeGreaterThan(Date.now());
  /** The things as the administrator's own list gives them, by their code. */
  const things = async () => {
    const list = await done<{ rows: RecordRow[] }>(admin, 'records.list', { typeId: THING });
    return list.rows
      .map((r) => ({ id: r.id, version: r.version, owner: r.ownerId, values: r.values }))
      .sort((a, b) => String(a.values[F.code]).localeCompare(String(b.values[F.code])));
  };
  const sek = (amount: number) => ({ amount, currency: 'SEK' });

  // The first firing, by the worker.
  await done(admin, 'importSchedules.runNow', { id });
  expect(await work()).toEqual({ firings: ['done'], imports: ['done'] });
  const before = await things();
  expect(before.map((t) => t.values)).toEqual([
    { [F.code]: 'A-1', [F.name]: 'Bolt', [F.price]: sek(1250), [F.day]: '2026-12-01' },
    { [F.code]: 'A-2', [F.name]: 'Nut', [F.price]: sek(300), [F.day]: '2026-12-02' },
    { [F.code]: 'A-3', [F.name]: 'Washer', [F.price]: sek(90) },
  ]);
  expect(before.every((t) => t.version === 1 && t.owner === admin.userId)).toBe(true);

  // The outside data changes: one price, one article more, one is gone there.
  articles[1] = {
    ...(articles[1] as (typeof articles)[0]),
    price: { amount: 350, currency: 'sek' },
  };
  articles.splice(2, 1, {
    code: 'A-4',
    name: 'Screw',
    price: { amount: 75, currency: 'sek' },
    changed: null,
  });
  await done(admin, 'importSchedules.runNow', { id });
  expect(await work()).toEqual({ firings: ['done'], imports: ['done'] });
  const after = await things();
  expect(after.map((t) => [t.values[F.code], t.version, t.values[F.price]])).toEqual([
    ['A-1', 1, sek(1250)],
    ['A-2', 2, sek(350)],
    ['A-3', 1, sek(90)],
    ['A-4', 1, sek(75)],
  ]);
  expect(after.slice(0, 3).map((t) => t.id)).toEqual(before.map((t) => t.id));
  const twice = await item();
  expect(twice).toMatchObject({
    status: 'active',
    lastCode: null,
    nextAt: created.nextAt,
    version: 1,
    runs: [
      { status: 'done', rows: 3, created: 1, updated: 1, failed: 0 },
      { status: 'done', rows: 3, created: 3, updated: 0, failed: 0 },
    ],
  });

  // Switched off: the rows in memory are not found, and the schedule is quiet.
  await done(admin, 'importSchedules.runNow', { id });
  await overrideFeatures(w.ws.tenantId, { 'datasources.core': false, 'imports.scheduled': false });
  out.requests.length = 0;
  expect(await read(member)).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
  const quiet = await done<Resolved>(member, 'config.resolved');
  expect(quiet.config.dataSources ?? []).toEqual([]);
  for (const [verb, input] of [
    ['list', undefined],
    ['runNow', { id }],
  ] as const) {
    expect((await call(admin, `importSchedules.${verb}`, input)).status, verb).toBe(404);
  }
  expect(await work()).toEqual({ firings: ['done'], imports: [] });
  expect(called()).toEqual([]);
  expect(await things()).toEqual(after);

  // On again: what was in memory answers, and the schedule still waits for its time.
  await overrideFeatures(w.ws.tenantId, FEATURES);
  expect((await read(member)).data).toEqual({ ...first.data, cached: true });
  expect(await item()).toMatchObject({
    status: 'active',
    lastCode: 'feature_off',
    nextAt: created.nextAt,
  });
  await done(admin, 'importSchedules.runNow', { id });
  expect(await work()).toEqual({ firings: ['done'], imports: ['done'] });
  expect(called()).toEqual(['/v1/articles']);
  // Nothing changed outside, so nothing is written here.
  expect(await things()).toEqual(after);
  expect((await item()).lastCode).toBeNull();
});
