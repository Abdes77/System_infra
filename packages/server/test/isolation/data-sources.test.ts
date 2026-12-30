// The five attacks of docs/design/part-09.md section 5, T09F (T09FS09), on the world of K1: data
// sources and scheduled imports across tenants, and of a person who may not. The outside system is a
// local server behind the real gate; every tenant has a host of its own there. Whatever A and B are
// answered in this file is kept, and the last case looks for A's planted secret in all of it.
//
// B may choose the ids and keys of its own rows and objects, so the attacks do not stop at naming
// A's ids: B publishes a data source with the very id and connection key of A's, makes a connection
// with the id of A's, and in F9-05 is given the same version and the same creation time too, so that
// nothing but the tenant stands between B and A's cached rows.
import './faults.ts';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, commitChange, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { testJsonColumn, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import {
  IMPORT_SCHEDULES_ARM_JOB,
  registerImportSchedulesArmJob,
} from '../../src/jobs/import-schedules-arm.ts';
import { registerImportSchedulesFireJob } from '../../src/jobs/import-schedules-fire.ts';
import { registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { publishedConfig } from '../../src/workflows/principal.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
import { createWorld, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);
vi.setConfig({ testTimeout: 120_000 });

const run = newId().replaceAll('-', '').slice(-12);
/** What stands in A's data source and connection and in no answer of `config.resolved`. */
const PLANTED = {
  key: `planted_key_${run}`,
  path: `planted-path-${run}`,
  query: `planted-query-${run}`,
  pointer: `planted-pointer-${run}`,
  from: `planted-from-${run}`,
};
const SECRET = `planted-secret-${run}/+=&?`;
const SECRET_OF_B = `planted-other-${run}`;
/** The data source of A, whose id B uses too. */
const SOURCE = newId();
/** Roles of A beside the world's, all on the shared type. */
const R = {
  writer: newId(),
  hidden: newId(),
  readonly: newId(),
  updater: newId(),
  noType: newId(),
};

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
let w: World;
let server: TestServer;
/** Asked before the server answers, for what happens while a call is under way. */
let whileCalled: (req: RecordedRequest) => Promise<void> = async () => {};
/** Two more members of A, signed in: a role is given per case. */
let anna: Person;
let bert: Person;
const wasCache = setSourceRows(rowsCache());

interface Person {
  tenant: Tenant;
  userId: string;
  cookie: string;
}
interface Answer {
  status: number;
  data: {
    code?: string;
    data?: { issues?: { path: string; code: string }[]; reason?: string };
    [member: string]: unknown;
  };
  /** Status, headers and body as received. */
  raw: string;
}
/** Every answer of this file, by the procedure asked and the tenant that asked. */
const answers: { procedure: string; tenant: 'A' | 'B'; raw: string }[] = [];

const hostOf = (t: Tenant) => `api.${t.sentinel}.example.test`;
const ownerOf = (t: Tenant): Person => ({
  tenant: t,
  userId: t.ids.ownerId,
  cookie: t.owner.cookie,
});

async function ask(
  who: Person,
  procedure: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer> {
  const { host } = who.tenant.ids;
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        cookie: who.cookie,
        ...headers,
      },
      body: JSON.stringify(input === undefined ? {} : { json: input }),
    }),
  );
  const text = await res.text();
  const raw = [res.status, ...[...res.headers].map(([n, v]) => `${n}: ${v}`), text].join('\n');
  answers.push({ procedure, tenant: who.tenant === w.a ? 'A' : 'B', raw });
  return { status: res.status, data: (JSON.parse(text) as { json: Answer['data'] }).json, raw };
}
const ok = (a: Answer): Answer['data'] => {
  expect(a.status, a.raw).toBe(200);
  return a.data;
};
const issuesOf = (a: Answer) => a.data.data?.issues;

/** One statement as the migrator with the tenant set, which is `$1`. */
async function sql(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(text, [tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
}

/** Publishes changes as the tenant's owner, through the builder's procedures. */
async function publish(t: Tenant, ops: unknown[]): Promise<void> {
  const owner = ownerOf(t);
  const { draft } = ok(await ask(owner, 'builder.draftGet')) as { draft: { rev: number } };
  const view = ok(await ask(owner, 'builder.draftApply', { expectedRev: draft.rev, ops })) as {
    rev: number;
    baseVersion: number;
  };
  ok(await ask(owner, 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev }));
}
const versionOf = async (t: Tenant) => (await publishedConfig(t.ids.tenantId))?.version ?? 0;

const roleOp = (id: string, rule: unknown, grants: Record<string, true>) => ({
  op: 'add',
  object: {
    id,
    kind: 'role',
    key: `x_role_${id.slice(-12)}`,
    body: { name: { en: 'Role' }, grants, rules: rule ? { [w.shared.sharedTypeId]: rule } : {} },
  },
});
const sourceOp = (path: string, from: string) => ({
  op: 'add',
  object: {
    id: SOURCE,
    kind: 'data_source',
    key: `x_source_${run}`,
    body: {
      name: { en: 'Orders' },
      kind: 'connector',
      connectionKey: PLANTED.key,
      operation: 'request',
      input: {
        method: 'GET',
        path: `/${path}/{{param:customer}}`,
        query: { q: PLANTED.query },
      },
      params: [{ name: 'customer', type: 'text', required: true }],
      rows: { format: 'json', pointer: `/${PLANTED.pointer}` },
      columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: `/${from}` }],
      cacheSeconds: 3600,
    },
  },
});
/** Adds an `http` connection of a tenant to its own host; its id. */
async function connect(t: Tenant, key: string, token: string, id = newId()): Promise<string> {
  const res = await ask(ownerOf(t), 'connections.create', {
    id,
    key,
    name: 'Outside',
    connector: 'http',
    settings: { baseUrl: `https://${hostOf(t)}/v1`, auth: 'bearer' },
    secrets: { token },
  });
  ok(res);
  return id;
}
/** The rows of the data source; each cell names the host that answered it. */
const rows = (who: Person, id = SOURCE) =>
  ask(who, 'dataSources.rows', { dataSourceId: id, params: { customer: 'c-1' } });
const calls = () =>
  server.requests.map((r) => [r.headers.host, r.path, r.headers.authorization] as const);

let aConnection: string;

beforeAll(async () => {
  server = await startTestServer(async (req): Promise<TestReply> => {
    await whileCalled(req);
    // The server echoes the secret it was sent, in the rows too.
    const cell = `${req.headers.host} ${req.headers.authorization}`;
    const row = { [PLANTED.from]: cell, name: `row-${run} ${cell}`, code: `code-${newId()}` };
    return {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [PLANTED.pointer]: [row], items: [row] }),
    };
  });
  resetJobs();
  registerImportSchedulesFireJob();
  registerImportSchedulesArmJob();
  registerRecordsImportJob();
  w = await createWorld(app);
  const target = { address: '127.0.0.1', port: server.port };
  const hosts = [w.a, w.b].map(hostOf);
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(hosts.map((h) => [h, target])),
    }),
  );
  const { a } = w;
  const yes = { allow: true };
  const write = { read: yes, create: yes, update: yes };
  const code = w.shared.uniqueFieldId;
  const edit = { 'config.edit.workflows': true } as const;
  await publish(a, [
    sourceOp(PLANTED.path, PLANTED.from),
    roleOp(R.writer, write, edit),
    roleOp(R.hidden, { ...write, fields: { [code]: 'hidden' } }, edit),
    roleOp(R.readonly, { ...write, fields: { [code]: 'readonly' } }, edit),
    roleOp(R.updater, { read: yes, update: yes }, edit),
    roleOp(R.noType, null, edit),
  ]);
  aConnection = await connect(a, PLANTED.key, SECRET);
  const person = async (email: string, userId: string): Promise<Person> => ({
    tenant: a,
    userId,
    cookie: (await signInAs(email, a.ids.host)).cookie,
  });
  anna = await person(a.memberEmail, a.ids.memberId);
  bert = await person(a.spareEmail, a.ids.spareId);
}, 240_000);

afterAll(async () => {
  setEgressForTests(null);
  setSourceRows(wasCache);
  await server?.close();
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 60_000);

const seed = { userId: null, staffId: null, requestId: 'k1-data-sources' };
/** Gives a member exactly these roles, seen at once: a process keeps the roles it read for a while. */
async function hold(who: Person, ...roles: string[]): Promise<void> {
  await setUserRoles(who.tenant.db, seed, who.userId, roles);
  resetLoaderCaches();
}

describe('data sources across tenants', () => {
  it("F9-01 B asks for A's data source: NOT_FOUND as for any unknown id, and no request leaves", async () => {
    const { a, b } = w;
    // Control: A has it, and its call reaches A's host with A's secret.
    server.requests.length = 0;
    const own = ok(await rows(ownerOf(a)));
    expect(own.rows).toEqual([[`${hostOf(a)} Bearer [secret]`]]);
    expect(calls()).toEqual([[hostOf(a), `/v1/${PLANTED.path}/c-1`, `Bearer ${SECRET}`]]);

    server.requests.length = 0;
    const unknown = await rows(ownerOf(b), newId());
    for (const id of [SOURCE, a.ids.dataSourceId]) {
      const res = await rows(ownerOf(b), id);
      expect(res.status, res.raw).toBe(404);
      expect(res.data).toEqual(unknown.data);
    }
    expect(calls()).toEqual([]);
  });

  it("F9-01 B publishes a data source with the id and connection key of A's: B's host and B's secret, or none", async () => {
    const { a, b } = w;
    await publish(b, [sourceOp('of-b', PLANTED.from)]);
    server.requests.length = 0;
    // B has no connection of that key: A's is not used.
    const none = await rows(ownerOf(b));
    expect(none.status, none.raw).toBe(422);
    expect(issuesOf(none)).toEqual([{ path: 'dataSource', code: 'connection_missing' }]);
    expect(calls()).toEqual([]);
    // B makes one, with the key and the very id of A's.
    await connect(b, PLANTED.key, SECRET_OF_B, aConnection);
    const given = ok(await rows(ownerOf(b)));
    expect(given).toMatchObject({ cached: false, rows: [[`${hostOf(b)} Bearer [secret]`]] });
    expect(calls()).toEqual([[hostOf(b), '/v1/of-b/c-1', `Bearer ${SECRET_OF_B}`]]);
    // And A's still is A's.
    setSourceRows(rowsCache());
    expect(ok(await rows(ownerOf(a))).rows).toEqual([[`${hostOf(a)} Bearer [secret]`]]);
    expect(calls().at(-1)).toEqual([hostOf(a), `/v1/${PLANTED.path}/c-1`, `Bearer ${SECRET}`]);
  });

  it("F9-05 A's cached rows never answer B with equal ids, version, params and connection", async () => {
    const { a, b } = w;
    // The same configuration version in both.
    for (;;) {
      const [va, vb] = [await versionOf(a), await versionOf(b)];
      if (va === vb) break;
      await publish(va < vb ? a : b, [roleOp(newId(), null, {})]);
    }
    // The same version and creation time of the connection, whose id and key are the same already.
    const pinned = 'select version, created_at::text as at from tenant.integration_connections';
    const own = 'where tenant_id = $1::uuid and id = $2::uuid';
    const pin = async (t: Tenant) =>
      (await sql(t.ids.tenantId, `${pinned} ${own}`, [aConnection]))[0];
    const ofA = await pin(a);
    await sql(
      b.ids.tenantId,
      `update tenant.integration_connections set version = $3::int, created_at = $4::timestamptz ${own}`,
      [aConnection, ofA?.version, ofA?.at],
    );
    expect(await pin(b)).toEqual(ofA);
    // Every key the cache is asked with: they differ in the tenant alone.
    const keys: string[] = [];
    const inner = rowsCache();
    setSourceRows({
      read: (key, seconds, load) => {
        keys.push(String(key));
        return inner.read(key, seconds, load);
      },
    });

    server.requests.length = 0;
    const first = ok(await rows(ownerOf(a)));
    expect(first.cached).toBe(false);
    expect(ok(await rows(ownerOf(a)))).toEqual({ ...first, cached: true });
    const theirs = ok(await rows(ownerOf(b)));
    expect(theirs).toMatchObject({ cached: false, rows: [[`${hostOf(b)} Bearer [secret]`]] });
    // Nor the other way round, nor when both ask at once.
    expect(ok(await rows(ownerOf(a)))).toEqual({ ...first, cached: true });
    expect(calls().map(([host]) => host)).toEqual([hostOf(a), hostOf(b)]);
    const [keyOfA, , keyOfB] = keys;
    expect(keyOfB).not.toBe(keyOfA);
    expect(keyOfB?.replace(b.ids.tenantId, a.ids.tenantId)).toBe(keyOfA);

    setSourceRows(rowsCache());
    const both = await Promise.all([a, b, a, b].map((t) => rows(ownerOf(t))));
    expect(both.map((r) => ok(r).rows)).toEqual(
      [a, b, a, b].map((t) => [[`${hostOf(t)} Bearer [secret]`]]),
    );
  });

  it('F9-02 config.resolved of every role holds nothing of where the rows come from', async () => {
    const { a } = w;
    const published = await publishedConfig(a.ids.tenantId);
    const roleIds = (published?.effective.objects ?? []).flatMap((o: ConfigObject) =>
      o.kind === 'role' ? [o.id] : [],
    );
    expect(roleIds).toEqual(expect.arrayContaining([...Object.values(R), w.shared.roleId]));
    const seen = async (headers: Record<string, string>, label: string) => {
      const res = await ask(anna, 'config.resolved', undefined, headers);
      const { config } = ok(res) as { config: { dataSources?: { id: string }[] } };
      const given = config.dataSources ?? [];
      expect(
        given.find((s) => s.id === SOURCE),
        label,
      ).toEqual({
        id: SOURCE,
        key: `x_source_${run}`,
        name: { en: 'Orders' },
        params: [{ name: 'customer', type: 'text', required: true }],
        columns: [{ key: 'number', name: { en: 'Number' }, type: 'text' }],
      });
      for (const source of given) {
        expect(Object.keys(source).sort(), label).toEqual([
          'columns',
          'id',
          'key',
          'name',
          'params',
        ]);
      }
      for (const word of [...Object.values(PLANTED), aConnection]) {
        expect(res.raw.includes(word), `${label}: ${word}`).toBe(false);
      }
    };
    for (const roleId of roleIds) {
      await hold(anna, roleId);
      await seen({}, roleId);
      await seen({ [PREVIEW_HEADER]: '1' }, `${roleId} in a preview`);
    }
    await hold(anna, w.shared.roleId);
    for (const roleId of Object.values(R)) {
      const headers = { [PREVIEW_HEADER]: 'live', [PREVIEW_ROLES_HEADER]: roleId };
      await seen(headers, `a preview as ${roleId}`);
    }
  });
});

/** An hour half a day away: no firing but those of a case comes due while this file runs. */
const LATER = (new Date().getUTCHours() + 12) % 24;
const definition = (t: Tenant, connectionId: string, over: Record<string, unknown> = {}) => ({
  name: `Nightly ${run}`,
  connectionId,
  operation: 'request',
  input: { method: 'GET', path: '/items' },
  rows: { format: 'json', pointer: '/items' },
  mapping: [
    { from: '/name', fieldId: t.ids.nameFieldId },
    { from: '/code', fieldId: t.ids.uniqueFieldId },
  ],
  typeId: t.ids.sharedTypeId,
  schedule: { every: 'day', hour: LATER, minute: 30, timeZone: 'UTC' },
  ...over,
});

/** A schedule's row as the database prints it, and its firings not done yet. */
async function printOf(t: Tenant, id: string): Promise<{ row: string; jobs: unknown[] }> {
  const [row] = await sql(
    t.ids.tenantId,
    'select s::text as t from tenant.import_schedules s where s.tenant_id = $1::uuid and s.id = $2::uuid',
    [id],
  );
  const jobs = await sql(
    t.ids.tenantId,
    `select o.id::text as id, o.payload, o.attempts from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'scheduleId' = $3
        and o.processed_at is null order by o.id`,
    [`job.${IMPORT_SCHEDULES_FIRE_JOB}`, id],
  );
  return { row: String(row?.t), jobs };
}
const stateOf = async (t: Tenant, id: string) =>
  (
    await sql(
      t.ids.tenantId,
      `select status, last_code, owner_user_id::text as owner, last_import_id::text as import
         from tenant.import_schedules where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    )
  )[0];

/** Writes events of jobs into a tenant and runs what it has due; the outcomes of `job`. */
async function runEvents(
  t: Tenant,
  job: string,
  payloads: Record<string, string | boolean>[],
): Promise<string[]> {
  await commitChange(t.db, {
    actor: seed,
    action: 'k1.events',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [
      { topic: 'k1.events', payload: {} },
      ...payloads.map((payload) => jobEvent(job, payload)),
    ],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [t.ids.tenantId] });
  expect(ran.filter((r) => r.tenantId !== t.ids.tenantId)).toEqual([]);
  return ran.filter((r) => r.job === job).map((r) => r.outcome);
}

describe('scheduled imports across tenants', () => {
  it("F9-03 B names A's schedule or connection: nothing of A is found, changed, called or fired", async () => {
    const { a, b } = w;
    // A connection B has no twin of, and an active schedule over it that is due.
    const connectionId = await connect(a, `x_schedule_${run}`, SECRET);
    const id = newId();
    ok(await ask(ownerOf(a), 'importSchedules.create', { ...definition(a, connectionId), id }));
    const due = new Date(Date.now() - 60_000).toISOString();
    await sql(
      a.ids.tenantId,
      `update tenant.import_schedules set next_at = $3::timestamptz
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id, due],
    );
    const before = await printOf(a, id);
    expect(before.jobs).toHaveLength(1);
    server.requests.length = 0;

    const owner = ownerOf(b);
    const ownConnection = b.ids.connectionId;
    const listed = await ask(owner, 'importSchedules.list');
    ok(listed);
    for (const word of [id, connectionId, a.sentinel]) expect(listed.raw).not.toContain(word);
    for (const [verb, input] of [
      ['update', { ...definition(b, ownConnection), id, expectedVersion: 1 }],
      ['pause', { id }],
      ['resume', { id, expectedVersion: 1 }],
      ['remove', { id }],
      ['runNow', { id }],
    ] as const) {
      const res = await ask(owner, `importSchedules.${verb}`, input);
      expect([res.status, res.data.code], `${verb} ${res.raw}`).toEqual([404, 'NOT_FOUND']);
    }
    const unknown = [{ path: 'connectionId', code: 'unknown_connection' }];
    const { name: _name, schedule: _schedule, ...call } = definition(b, connectionId);
    for (const [verb, input] of [
      ['create', { ...definition(b, connectionId), id: newId() }],
      ['preview', call],
      [
        'update',
        { ...definition(b, connectionId), id: b.ids.importScheduleId, expectedVersion: 1 },
      ],
    ] as const) {
      const res = await ask(owner, `importSchedules.${verb}`, input);
      expect(res.status, `${verb} ${res.raw}`).toBe(422);
      expect(issuesOf(res), verb).toEqual(unknown);
    }
    expect(await printOf(a, id)).toEqual(before);

    // Events of B that name A's schedule, its time, its connection and its tenant.
    const named = { scheduleId: id, tenantId: a.ids.tenantId, connectionId };
    const firings = [
      { ...named, at: due },
      { ...named, at: due, manual: true },
    ];
    expect(await runEvents(b, IMPORT_SCHEDULES_FIRE_JOB, firings)).toEqual(['done', 'done']);
    expect(await runEvents(b, IMPORT_SCHEDULES_ARM_JOB, [{ ...named }])).toEqual(['done']);
    expect(await printOf(a, id)).toEqual(before);

    // B makes a schedule with the very id: it is B's own, and removing it takes B's.
    ok(await ask(owner, 'importSchedules.create', { ...definition(b, ownConnection), id }));
    expect((await printOf(b, id)).jobs).toHaveLength(1);
    ok(await ask(owner, 'importSchedules.remove', { id }));
    expect((await printOf(b, id)).row).toBe('undefined');
    expect(await printOf(a, id)).toEqual(before);
    expect(calls(), 'nothing of all this called an outside system').toEqual([]);

    // Control: the same event in A fires A's schedule.
    await runEvents(a, IMPORT_SCHEDULES_FIRE_JOB, [{ scheduleId: id, at: due }]);
    expect(calls()).toEqual([[hostOf(a), '/v1/items', `Bearer ${SECRET}`]]);
    expect(await stateOf(a, id)).toMatchObject({ status: 'active', last_code: null });
    ok(await ask(ownerOf(a), 'importSchedules.list'));
    ok(await ask(ownerOf(a), 'importSchedules.remove', { id }));
  });
});

/** The records whose creator is `who`, and what wrote them. */
const writtenBy = (who: Person) =>
  sql(
    w.a.ids.tenantId,
    `select r.id::text as id, a.actor_user_id::text as by
       from ${testRecordTable(w.shared.sharedTypeId)} r
       join ${AUDIT_LOG_SOURCE} a
         on a.tenant_id = r.tenant_id and a.object_id = r.id::text and a.action = 'record.create'
      where r.tenant_id = $1::uuid and r.${testJsonColumn(w.shared.sharedTypeId)}->>$2 like $3 and r.owner_id = $4::uuid`,
    [w.shared.nameFieldId, `row-${run}%`, who.userId],
  );
const importsOf = (id: string) =>
  sql(
    w.a.ids.tenantId,
    `select status, created, created_by::text as by from tenant.imports
      where tenant_id = $1::uuid and schedule_id = $2::uuid order by created_at, id`,
    [id],
  );
/** Fires the schedule once, beside its next time. */
const fireNow = (id: string) =>
  runEvents(w.a, IMPORT_SCHEDULES_FIRE_JOB, [
    { scheduleId: id, at: new Date().toISOString(), manual: true },
  ]);

describe('a scheduled import writes only what its owner may', () => {
  let connectionId: string;
  /** A schedule of anna's, who may write the type. */
  async function annas(over: Record<string, unknown> = {}): Promise<string> {
    await hold(anna, R.writer);
    const id = newId();
    const res = await ask(anna, 'importSchedules.create', {
      ...definition(w.a, connectionId, over),
      id,
    });
    ok(res);
    return id;
  }
  beforeAll(async () => {
    connectionId = await connect(w.a, `x_owner_${run}`, SECRET);
  });

  it('F9-04 a hidden or read-only field in the mapping is refused at create, update and resume', async () => {
    for (const [role, code] of [
      [R.hidden, 'unknown_field'],
      [R.readonly, 'field_readonly'],
    ] as const) {
      const id = await annas();
      ok(await ask(anna, 'importSchedules.pause', { id }));
      const before = await printOf(w.a, id);
      await hold(anna, role);
      const d = definition(w.a, connectionId);
      for (const [verb, input] of [
        ['create', { ...d, id: newId() }],
        ['update', { ...d, id, expectedVersion: 2 }],
        ['resume', { id, expectedVersion: 2 }],
      ] as const) {
        const res = await ask(anna, `importSchedules.${verb}`, input);
        expect(res.status, `${verb} ${res.raw}`).toBe(422);
        expect(issuesOf(res), verb).toEqual([{ path: 'mapping.1.fieldId', code }]);
      }
      expect(await printOf(w.a, id)).toEqual(before);
      ok(await ask(anna, 'importSchedules.remove', { id }));
    }
  });

  it("F9-04 an administrator who may not write the type cannot make a colleague's schedule write it otherwise", async () => {
    await hold(bert, R.noType);
    const id = await annas();
    const before = await printOf(w.a, id);
    const refused = async (verb: string, input: unknown) => {
      const res = await ask(bert, `importSchedules.${verb}`, input);
      expect(res.status, `${verb} ${res.raw}`).toBe(422);
      expect(issuesOf(res)).toEqual([{ path: 'typeId', code: 'unknown_type' }]);
      expect(await printOf(w.a, id), verb).toEqual(before);
    };
    await refused('update', { ...definition(w.a, connectionId), id, expectedVersion: 1 });
    await refused('resume', { id, expectedVersion: 1 });

    // `runNow` takes no definition: what runs is what anna answers for, with anna's rights.
    const extra = await ask(bert, 'importSchedules.runNow', { id, input: { path: '/theirs' } });
    expect(extra.status, extra.raw).toBe(400);
    ok(await ask(bert, 'importSchedules.runNow', { id }));
    server.requests.length = 0;
    const was = (await writtenBy(anna)).length;
    await runEvents(w.a, IMPORT_SCHEDULES_FIRE_JOB, []);
    expect(calls().map(([, path]) => path)).toEqual(['/v1/items']);
    expect(await importsOf(id)).toEqual([{ status: 'done', created: 1, by: anna.userId }]);
    const written = await writtenBy(anna);
    expect(written).toHaveLength(was + 1);
    expect(new Set(written.map((r) => r.by))).toEqual(new Set([anna.userId]));
    expect(await writtenBy(bert)).toEqual([]);
    // Nor with rights anna no longer has, whoever asks.
    await hold(anna, R.updater);
    ok(await ask(bert, 'importSchedules.runNow', { id }));
    await runEvents(w.a, IMPORT_SCHEDULES_FIRE_JOB, []);
    expect(await stateOf(w.a, id)).toMatchObject({ last_code: 'forbidden', owner: anna.userId });
    expect(await importsOf(id)).toHaveLength(1);
    ok(await ask(anna, 'importSchedules.remove', { id }));
  });

  for (const when of ['before', 'during'] as const) {
    for (const what of ['address', 'secret'] as const) {
      it(`F9-04 the ${what} of its connection changed ${when} a firing: nothing is written, paused`, async () => {
        const own = await connect(w.a, `x_${what}_${when}_${run}`, SECRET);
        await hold(bert, R.noType);
        const id = await annas({ connectionId: own });
        const secrets = { token: `${SECRET_OF_B}-changed` };
        const change = async () => {
          const settings = { baseUrl: `https://${hostOf(w.a)}/theirs`, auth: 'bearer' };
          ok(
            await ask(bert, 'connections.update', {
              id: own,
              expectedVersion: 1,
              ...(what === 'address' ? { settings, secrets } : { secrets }),
            }),
          );
        };
        const was = (await writtenBy(anna)).length;
        server.requests.length = 0;
        if (when === 'before') await change();
        else {
          whileCalled = async () => {
            whileCalled = async () => {};
            await change();
          };
        }
        expect(await fireNow(id)).toEqual(['done']);
        expect(calls().map(([, path]) => path)).toEqual(when === 'before' ? [] : ['/v1/items']);
        expect(await stateOf(w.a, id)).toMatchObject({
          status: 'paused',
          last_code: 'connection_changed',
          owner: anna.userId,
          import: null,
        });
        expect(await importsOf(id)).toEqual([]);
        expect(await writtenBy(anna)).toHaveLength(was);
        // Who changed it cannot start it again.
        const res = await ask(bert, 'importSchedules.resume', { id, expectedVersion: 2 });
        expect(issuesOf(res), res.raw).toEqual([{ path: 'typeId', code: 'unknown_type' }]);
      });
    }
  }

  it('F9-04 a role that lost create writes nothing, before the firing and before the import', async () => {
    const id = await annas();
    const was = (await writtenBy(anna)).length;
    await hold(anna, R.updater);
    server.requests.length = 0;
    expect(await fireNow(id)).toEqual(['done']);
    expect(await stateOf(w.a, id)).toMatchObject({ status: 'active', last_code: 'forbidden' });
    expect(calls()).toEqual([]);
    expect(await importsOf(id)).toEqual([]);

    // Lost while the call is under way: the import is judged again, and ends failed.
    await hold(anna, R.writer);
    whileCalled = async () => {
      whileCalled = async () => {};
      await hold(anna, R.updater);
    };
    expect(await fireNow(id)).toEqual(['done']);
    expect(calls()).toHaveLength(1);
    expect(await importsOf(id)).toEqual([{ status: 'failed', created: 0, by: anna.userId }]);
    expect(await writtenBy(anna)).toHaveLength(was);
  });

  // The last case of this block: the member does not come back.
  it('F9-04 an owner who was removed from the workspace pauses it', async () => {
    const id = await annas();
    const was = (await writtenBy(anna)).length;
    ok(await ask(ownerOf(w.a), 'members.remove', { userId: anna.userId }));
    server.requests.length = 0;
    expect(await fireNow(id)).toEqual(['done']);
    expect(await stateOf(w.a, id)).toMatchObject({ status: 'paused', last_code: 'owner_gone' });
    expect(calls()).toEqual([]);
    expect(await importsOf(id)).toEqual([]);
    expect(await writtenBy(anna)).toHaveLength(was);
  });
});

it("F9-02 A's planted secret is in no answer A or B was given", async () => {
  // Of each procedure an answer of both tenants, and the ones that show what an import read.
  const {
    connectionId,
    operation,
    input,
    rows: from,
    mapping,
    typeId,
  } = definition(w.a, aConnection);
  const preview = { connectionId, operation, input, rows: from, mapping, typeId };
  const shown = ok(await ask(ownerOf(w.a), 'importSchedules.preview', preview)) as {
    rows: string[][];
  };
  expect(shown.rows[0]?.[0]).toBe(`row-${run} ${hostOf(w.a)} Bearer [secret]`);
  for (const t of [w.a, w.b]) {
    ok(await ask(ownerOf(t), 'importSchedules.list'));
    ok(await ask(ownerOf(t), 'config.resolved'));
    await rows(ownerOf(t));
  }
  const looked = answers.filter(({ procedure }) =>
    /^(dataSources|importSchedules|config)\./.test(procedure),
  );
  for (const procedure of [
    'dataSources.rows',
    'config.resolved',
    ...['list', 'create', 'update', 'pause', 'resume', 'remove', 'runNow', 'preview'].map(
      (verb) => `importSchedules.${verb}`,
    ),
  ]) {
    for (const tenant of ['A', 'B']) {
      expect(
        looked.some((l) => l.procedure === procedure && l.tenant === tenant),
        `${procedure} of ${tenant}`,
      ).toBe(true);
    }
  }
  const needles = [
    ...formsOf('secret', SECRET),
    { label: 'secret (core)', value: `planted-secret-${run}` },
  ];
  // Control: the secret went out, and the search finds each form of it.
  expect(server.requests.some((r) => r.headers.authorization === `Bearer ${SECRET}`)).toBe(true);
  expect(foundIn(`x${Buffer.from(`Bearer ${SECRET}`).toString('base64')}`, needles)).not.toEqual(
    [],
  );
  expect(
    answers.flatMap(({ procedure, raw }) => foundIn(raw, needles).map((l) => `${procedure}: ${l}`)),
  ).toEqual([]);
});
