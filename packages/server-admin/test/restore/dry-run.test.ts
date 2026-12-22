// The dry run of a tenant restore (docs/design/part-38.md §2.6, §2.9, §2.11, §3.3, §4.2; TRST1S05b):
// the counting phase fills the report of design 3.3 and the run changes nothing live except its
// own run row, the tenant's audit entries about it (with their events) and the staff log's rows.
// One capture for the whole file (tag `admin-restore-dry-run`); the tenants are seeded and
// prepared before it, the changes the report must show are made after it. Files live in a local
// object store of this file only (FILES_DIR). Captures and copies are dropped in `afterAll`.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type JsonObject, type SqlRunner, TENANT_TABLES, type TenantTableInfo } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { createLocalObjectStore, type ObjectStore } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  reportTotals,
  requestRun,
} from '../../src/restore/engine.ts';
import { type RestoreSource, RestoreSourceError } from '../../src/restore/source.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const kit = restoreKit('admin-restore-dry-run');
const HOOK_MS = 120_000;
/** A case that runs a whole dry or real run (a snapshot of copies), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
const hex = () => newId().replaceAll('-', '').slice(-10);
/** Every request's reason holds this mark. */
const MARK = `dryrun-reason-${hex()}`;
const REASON = `${MARK} restore check`;
/** A value inside a record's data: the report never holds it. */
const DATA_MARK = `dryrun-data-${hex()}`;
const SOURCE_URL = 'postgres://user:secret@host/db';

let staff: RestoreStaff;
/**
 * A: the dry run of the report; B: never run; S: stopped and resumed; Q: failures (Q38.16); V: a
 * split tenant (its records in `records_v2`, design part-02 2.15); W: a `legacy` tenant whose
 * records move to the split table while its run counts them. A, S and W are pinned to the layout
 * `legacy` whatever the run's (their records are written to `tenant.records`).
 */
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let s: RestoreTestTenant;
let q: RestoreTestTenant;
let v: RestoreTestTenant;
let w: RestoreTestTenant;
let takenAt: Date;
let at: Date;
let objectsDir = '';
let filesDirBefore: string | undefined;
let store: ObjectStore;

/** The ids of A's prepared rows. */
const A = {
  t1: newId(),
  t2: newId(),
  r1: newId(),
  r2: newId(),
  r3: newId(),
  r4: newId(),
  f1: newId(),
  f2: newId(),
  f3: newId(),
  f4: newId(),
  v1: newId(),
  v2: newId(),
  v3: newId(),
  u1: newId(),
  u2: newId(),
  role: newId(),
  field: newId(),
  after: [] as string[],
};

type Query = SqlRunner['query'];

/** The target of a tenant's database for `withConn`. */
async function targetOf(tenantId: string): Promise<'tenant' | `tenant:${string}`> {
  const [row] = await withConn('migrator', 'platform', (conn) =>
    conn.query<{ database_id: string }>(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    ),
  );
  const id = String(row?.database_id ?? 'main').toLowerCase();
  return id === 'main' ? 'tenant' : `tenant:${id}`;
}

/** Runs `fn` in one transaction on the tenant's database as the migrator, the tenant set. */
async function onTenant<T>(tenantId: string, fn: (q: Query) => Promise<T>): Promise<T> {
  return withConn('migrator', await targetOf(tenantId), async (conn) => {
    await conn.query('begin');
    try {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const out = await fn((text, params) => conn.query(text, params));
      await conn.query('commit');
      return out;
    } catch (error) {
      await conn.query('rollback');
      throw error;
    }
  });
}

const insertRecord = (q: Query, tenantId: string, id: string, typeId: string) =>
  q(
    `insert into tenant.records (tenant_id, id, type_id, data)
     values ($1::uuid, $2::uuid, $3::uuid, $4::jsonb)`,
    [tenantId, id, typeId, JSON.stringify({ note: DATA_MARK })],
  );

const insertRecordV2 = (q: Query, tenantId: string, id: string, typeId: string) =>
  q(
    `insert into tenant.records_v2 (tenant_id, id, type_id, data)
     values ($1::uuid, $2::uuid, $3::uuid, $4::jsonb)`,
    [tenantId, id, typeId, JSON.stringify({ note: DATA_MARK })],
  );

const insertFile = (q: Query, tenantId: string, id: string, deleted = false) =>
  q(
    `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status,
       deleted_at)
     values ($1::uuid, $2::uuid, 'attachment', $3, 'application/pdf', 3, 'clean',
       case when $4::boolean then now() end)`,
    [tenantId, id, `${DATA_MARK}.pdf`, deleted],
  );

const insertEvent = (
  q: Query,
  tenantId: string,
  topic: string,
  opts: { createdAt?: Date } = {},
) => {
  const id = newId();
  return q(
    `insert into tenant.outbox (tenant_id, id, topic, payload, created_at, available_at)
     values ($1::uuid, $2::uuid, $3, '{}'::jsonb, coalesce($4::timestamptz, now()),
       coalesce($4::timestamptz, now()))`,
    [tenantId, id, topic, opts.createdAt?.toISOString() ?? null],
  ).then(() => id);
};

const writeBytes = (tenantId: string, fileId: string) =>
  store.write({
    tenantId,
    fileId,
    contentType: 'application/pdf',
    bytes: new Uint8Array([1, 2, 3]),
  });

async function request(tenant: RestoreTestTenant, source: RestoreSource = kit.source) {
  const { runId } = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: REASON },
    staff.actor(),
    { source },
  );
  return runId;
}

async function runToEnd(runId: string, extra: Partial<AdvanceOptions> = {}): Promise<RestoreRun> {
  const leaseOwner = newId();
  for (let i = 0; i < 20; i++) {
    const r = await advanceRun(runId, { leaseOwner, source: kit.source, ...extra });
    if (r.done) return (await loadRestoreRun(runId)) as RestoreRun;
  }
  throw new Error('the run did not end');
}

/** The counted tables of the manifest (`restore`, `guard`, `counter`), in name order. */
const countedTables = (manifest: Record<string, TenantTableInfo>) =>
  Object.entries(manifest)
    .filter(([, info]) => ['restore', 'guard', 'counter'].includes(info.restore))
    .map(([name]) => name)
    .sort();

/** The number of the tenant's rows of a table. */
async function countOf(tenantId: string, table: string): Promise<number> {
  return onTenant(tenantId, async (q) => {
    const [row] = await q(
      `select count(*)::int as n from tenant."${table}" where tenant_id = $1::uuid`,
      [tenantId],
    );
    return Number(row?.n ?? 0);
  });
}

// ---- the state of the rows that name a tenant ----

interface StateRow {
  /** `xmin` and `md5(row::text)`. */
  print: string;
  /** The row as text, to tell which run it belongs to. */
  text: string;
}

/** Per table, its key columns (as SQL) or null for none; tables of the given schemas. */
async function tablesOf(q: Query, schemas: string[]): Promise<{ name: string; key: string }[]> {
  const rows = await q(
    `select format('%I.%I', n.nspname, c.relname) as name,
            (select string_agg(format('t.%I', a.attname), ', ' order by k.ord)
               from pg_catalog.pg_index i
               cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
               join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
              where i.indrelid = c.oid and i.indisprimary) as key
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1::text[]) and c.relkind in ('r', 'p')
      order by 1`,
    [schemas],
  );
  return rows.map((r) => ({
    name: String(r.name),
    key: r.key === null ? 't.ctid' : `json_build_array(${String(r.key)})`,
  }));
}

/**
 * Every row of the tenants in every tenant table, and every row of the platform, auth, staff and
 * jobs schemas whose text names one of the tenants or their owners: key to `xmin`, hash, text.
 */
async function stateOf(tenants: RestoreTestTenant[]): Promise<Map<string, StateRow>> {
  const out = new Map<string, StateRow>();
  const patterns = tenants.flatMap((t) => [`%${t.tenantId}%`, `%${t.ownerId}%`]);
  const add = (scope: string, rows: Record<string, unknown>[]) => {
    for (const r of rows) {
      out.set(`${scope}|${String(r.k)}`, { print: `${r.x}|${r.h}`, text: String(r.t) });
    }
  };
  for (const tenant of tenants) {
    await onTenant(tenant.tenantId, async (q) => {
      for (const t of await tablesOf(q, ['tenant'])) {
        add(
          `${tenant.tenantId}|${t.name}`,
          await q(
            `select ${t.key}::text as k, t.xmin::text as x, md5(t::text) as h, t::text as t
               from ${t.name} t where t.tenant_id = $1::uuid`,
            [tenant.tenantId],
          ),
        );
      }
    });
  }
  const scan = async (target: 'platform' | 'tenant' | `tenant:${string}`, schemas: string[]) =>
    withConn('migrator', target, async (conn) => {
      for (const t of await tablesOf(conn.query, schemas)) {
        add(
          `${target}|${t.name}`,
          await conn.query(
            `select ${t.key}::text as k, t.xmin::text as x, md5(t::text) as h, t::text as t
               from ${t.name} t where t::text like any($1::text[])`,
            [patterns],
          ),
        );
      }
    });
  await scan('platform', ['platform', 'platform_api', 'auth', 'staff']);
  const targets = new Set(await Promise.all(tenants.map((t) => targetOf(t.tenantId))));
  for (const target of targets) await scan(target, ['jobs']);
  return out;
}

// ---- console and stream capture (Q38.16) ----

function captureOutput(): { lines: string[]; stop(): void } {
  const lines: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' '),
      );
    }),
  );
  const streams = [process.stdout, process.stderr].map((stream) => {
    const original = stream.write.bind(stream);
    const spy = vi.spyOn(stream, 'write').mockImplementation(((
      chunk: unknown,
      ...rest: never[]
    ) => {
      lines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
      return original(chunk as string, ...rest);
    }) as typeof stream.write);
    return spy;
  });
  return {
    lines,
    stop: () => {
      for (const spy of [...spies, ...streams]) spy.mockRestore();
    },
  };
}

beforeAll(async () => {
  await kit.cleanUp();
  filesDirBefore = process.env.FILES_DIR;
  objectsDir = mkdtempSync(join(tmpdir(), 'erp-restore-dry-run-'));
  vi.stubEnv('FILES_DIR', objectsDir);
  store = createLocalObjectStore(objectsDir);
  // The staff member and the tenants are independent of each other: made side by side.
  [staff, a, b, s, q, v, w] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('a'),
    seedRestoreTenant('b'),
    seedRestoreTenant('s'),
    seedRestoreTenant('q'),
    seedRestoreTenant('v'),
    seedRestoreTenant('w'),
  ]);
  await Promise.all([
    setRecordStorage(a.tenantId, 'legacy'),
    setRecordStorage(s.tenantId, 'legacy'),
    setRecordStorage(v.tenantId, 'split'),
    setRecordStorage(w.tenantId, 'legacy'),
  ]);
  takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);

  // A at the restore point: records of two types, three files (one without its bytes, one
  // deleted), the role of U1, a counter, and an event before the point.
  await onTenant(a.tenantId, async (qa) => {
    // Events the seeding wrote count as sent: the report's events are this file's.
    await qa(
      `update tenant.outbox set processed_at = now()
        where tenant_id = $1::uuid and processed_at is null`,
      [a.tenantId],
    );
    await insertRecord(qa, a.tenantId, A.r1, A.t1);
    await insertRecord(qa, a.tenantId, A.r2, A.t1);
    await insertRecord(qa, a.tenantId, A.r3, A.t2);
    await insertFile(qa, a.tenantId, A.f1);
    await insertFile(qa, a.tenantId, A.f2);
    await insertFile(qa, a.tenantId, A.f3, true);
    await qa(
      `insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)`,
      [a.tenantId, A.u1, A.role],
    );
    await qa(
      `insert into tenant.record_counters (tenant_id, field_id, type_id, next_value)
       values ($1::uuid, $2::uuid, $3::uuid, 5)`,
      [a.tenantId, A.field, A.t1],
    );
    await insertEvent(qa, a.tenantId, 'test.dryrun.before', {
      createdAt: new Date(at.getTime() - 60_000),
    });
  });
  await writeBytes(a.tenantId, A.f1);
  // S: five records, so pages of two keys cross them.
  await onTenant(s.tenantId, async (qs) => {
    for (let i = 0; i < 5; i++) await insertRecord(qs, s.tenantId, newId(), A.t1);
  });
  // V: two records of the first type in the split table.
  await onTenant(v.tenantId, async (qv) => {
    await insertRecordV2(qv, v.tenantId, A.v1, A.t1);
    await insertRecordV2(qv, v.tenantId, A.v2, A.t1);
  });
  // W: two records of the first type in the old table, so pages of one key cross them.
  await onTenant(w.tenantId, async (qw) => {
    for (let i = 0; i < 2; i++) await insertRecord(qw, w.tenantId, newId(), A.t1);
  });
  // Q: a file the failing store is asked about.
  await onTenant(q.tenantId, (qq) => insertFile(qq, q.tenantId, newId()));

  await kit.capture(takenAt);

  // A since: R2 removed, R4 added, R1 changed; F4 uploaded; U1's role gone, U2's added; the
  // counter moved; events after the point (three to set aside, one sent, one staff job).
  await onTenant(a.tenantId, async (qa) => {
    await qa('delete from tenant.records where tenant_id = $1::uuid and id = $2::uuid', [
      a.tenantId,
      A.r2,
    ]);
    await insertRecord(qa, a.tenantId, A.r4, A.t2);
    await qa(
      `update tenant.records set data = $3::jsonb, version = 2
        where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, A.r1, JSON.stringify({ note: `${DATA_MARK}-2` })],
    );
    await insertFile(qa, a.tenantId, A.f4);
    await qa('delete from tenant.user_roles where tenant_id = $1::uuid and user_id = $2::uuid', [
      a.tenantId,
      A.u1,
    ]);
    await qa(
      `insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)`,
      [a.tenantId, A.u2, A.role],
    );
    await qa(
      `update tenant.record_counters set next_value = 9
        where tenant_id = $1::uuid and field_id = $2::uuid`,
      [a.tenantId, A.field],
    );
    for (let i = 0; i < 3; i++)
      A.after.push(await insertEvent(qa, a.tenantId, 'test.dryrun.after'));
    const sent = await insertEvent(qa, a.tenantId, 'test.dryrun.sent');
    await qa(
      'update tenant.outbox set processed_at = now() where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, sent],
    );
    await insertEvent(qa, a.tenantId, 'job.staff.test');
  });
  await writeBytes(a.tenantId, A.f4);
  // V since: V2 removed, V3 of the second type added.
  await onTenant(v.tenantId, async (qv) => {
    await qv('delete from tenant.records_v2 where tenant_id = $1::uuid and id = $2::uuid', [
      v.tenantId,
      A.v2,
    ]);
    await insertRecordV2(qv, v.tenantId, A.v3, A.t2);
  });
  // S since: one record removed, two added.
  await onTenant(s.tenantId, async (qs) => {
    await qs(
      `delete from tenant.records where tenant_id = $1::uuid
          and id = (select min(id::text)::uuid from tenant.records where tenant_id = $1::uuid)`,
      [s.tenantId],
    );
    for (let i = 0; i < 2; i++) await insertRecord(qs, s.tenantId, newId(), A.t2);
  });
}, HOOK_MS);

afterAll(async () => {
  await kit.cleanUp();
  vi.stubEnv('FILES_DIR', filesDirBefore);
  if (objectsDir) rmSync(objectsDir, { recursive: true, force: true });
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('the dry run of a prepared tenant', () => {
  let runId = '';
  let run: RestoreRun;
  let before: Map<string, StateRow>;

  it(
    'runs to done',
    async () => {
      before = await stateOf([a, b]);
      runId = await request(a);
      run = await runToEnd(runId);
      expect(run.state).toBe('done');
      expect(run.errorCode).toBeNull();
    },
    RUN_CASE_MS,
  );

  it('reports rows removed, added and kept per table', async () => {
    const tables = run.report.tables as Record<string, Record<string, unknown>>;
    expect(Object.keys(tables).sort()).toEqual(countedTables(TENANT_TABLES));
    const liveRecords = await countOf(a.tenantId, 'records');
    expect(tables.records).toEqual({
      kind: 'restore',
      live: liveRecords,
      snapshot: liveRecords,
      removed: 1,
      added: 1,
      kept: liveRecords - 1,
    });
    expect(tables.file_objects).toEqual({
      kind: 'restore',
      live: 4,
      snapshot: 3,
      removed: 1,
      added: 0,
      kept: 3,
    });
    const roles = await countOf(a.tenantId, 'user_roles');
    expect(tables.user_roles).toEqual({
      kind: 'restore',
      live: roles,
      snapshot: roles,
      removed: 1,
      added: 1,
      kept: roles - 1,
    });
    expect(tables.record_counters).toEqual({
      kind: 'counter',
      live: 1,
      snapshot: 1,
      removed: 0,
      added: 0,
      kept: 1,
    });
    for (const [name, t] of Object.entries(tables)) {
      expect(t.live, name).toBe(Number(t.removed) + Number(t.kept));
      expect(t.snapshot, name).toBe(Number(t.added) + Number(t.kept));
      expect(t.absentAtPoint, name).toBeUndefined();
      if (!['records', 'file_objects', 'user_roles'].includes(name)) {
        expect([name, t.removed, t.added]).toEqual([name, 0, 0]);
      }
    }
  });

  it('reports records per type', () => {
    const records = run.report.records as Record<string, unknown>;
    expect(records[A.t1]).toEqual({ live: 1, snapshot: 2, removed: 0, added: 1 });
    expect(records[A.t2]).toEqual({ live: 2, snapshot: 1, removed: 1, added: 0 });
  });

  it('reports the live rows of the kept tables', async () => {
    const keepLive = run.report.keepLive as Record<string, number>;
    const keep = Object.entries(TENANT_TABLES)
      .filter(([, info]) => info.restore === 'keep')
      .map(([name]) => name)
      .sort();
    expect(Object.keys(keepLive).sort()).toEqual(keep);
    // Counted before the run's `previewed` entry and its event were written.
    expect(keepLive.audit_log).toBe((await countOf(a.tenantId, 'audit_log')) - 1);
    expect(keepLive.outbox).toBe((await countOf(a.tenantId, 'outbox')) - 1);
  });

  it('reports the events to set aside: after the point, not sent, not staff jobs', async () => {
    const [requested] = await onTenant(a.tenantId, (qa) =>
      qa(
        `select id::text as id from tenant.outbox
          where tenant_id = $1::uuid and topic = 'tenant.restore.requested'
            and payload->>'runId' = $2`,
        [a.tenantId, runId],
      ),
    );
    const outbox = run.report.outbox as { setAside: number; byTopic: unknown; ids: string[] };
    expect(outbox.byTopic).toEqual({ 'test.dryrun.after': 3, 'tenant.restore.requested': 1 });
    expect(outbox.setAside).toBe(4);
    expect([...outbox.ids].sort()).toEqual([...A.after, String(requested?.id)].sort());
  });

  it('reports a missing object and a newer file, and the changed access and schema', () => {
    expect(run.report.objects).toEqual({
      checked: true,
      missing: 1,
      missingIds: [A.f2],
      newerKept: 1,
      newerIds: [A.f4],
    });
    expect((run.report.access as JsonObject).tenantRolesChanged).toEqual([A.u1, A.u2].sort());
    expect(run.report.schema).toEqual({ migrationsSince: [], onlineStepsSince: [] });
  });

  it('holds counts and ids only, and its totals are on the previewed entry and the staff row', async () => {
    const text = JSON.stringify(run.report);
    expect(text).not.toContain(DATA_MARK);
    const totals = reportTotals(run.report);
    expect(totals).toMatchObject({
      removed: 3,
      added: 2,
      setAside: 4,
      objectsMissing: 1,
      objectsNewer: 1,
      usersChanged: 2,
    });
    const previewed = await onTenant(a.tenantId, (qa) =>
      qa(
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and object_id = $2 and action = 'tenant.restore.previewed'`,
        [a.tenantId, runId],
      ),
    );
    expect(previewed.map((r) => r.detail)).toEqual([{ runId, totals }]);
    const staffRows = await withConn('admin', 'platform', (conn) =>
      conn.query(
        `select detail from platform.staff_audit
          where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
        [runId],
      ),
    );
    expect(staffRows).toHaveLength(1);
    expect(staffRows[0]?.detail).toMatchObject({ totals });
  });

  it('changes nothing else: every row of A and B keeps its key, xmin and hash', async () => {
    const after = await stateOf([a, b]);
    const eventIds = (
      await onTenant(a.tenantId, (qa) =>
        qa(
          `select o.id::text as id from tenant.outbox o
            where o.tenant_id = $1::uuid and o.topic like 'tenant.restore.%'
              and o.payload->>'runId' = $2`,
          [a.tenantId, runId],
        ),
      )
    ).map((r) => String(r.id));
    expect(eventIds).toHaveLength(2);
    const removed = [...before.keys()].filter((k) => !after.has(k));
    const changed = [...before.keys()].filter(
      (k) => after.has(k) && after.get(k)?.print !== before.get(k)?.print,
    );
    expect(removed).toEqual([]);
    expect(changed).toEqual([]);
    const added = [...after.entries()].filter(([k]) => !before.has(k));
    // A key is `<tenant id or database>|<schema.table>|<primary key>`.
    const allowed = (key: string, row: StateRow): boolean => {
      const [scope, table] = key.split('|');
      const ofA = scope === a.tenantId;
      if (ofA && table === 'tenant.audit_log') return row.text.includes(runId);
      if (ofA && table === 'tenant.outbox') return eventIds.some((id) => row.text.includes(id));
      if (table === 'jobs.due') return eventIds.some((id) => row.text.includes(id));
      if (table === 'platform.tenant_restore_runs') return row.text.includes(runId);
      if (table === 'platform.staff_audit') return true;
      return false;
    };
    const unexpected = added.filter(([key, row]) => !allowed(key, row)).map(([key]) => key);
    expect(unexpected).toEqual([]);
    expect(added.length).toBeGreaterThanOrEqual(5);
  });

  it(
    'gives the same tables, records, objects, access and schema when stopped after every key',
    async () => {
      // One key a page and a new worker per call: every table and every object check is resumed
      // from `phase_cursor`, the object checks of the local store among them.
      const paged = await request(a);
      const cursors: JsonObject[] = [];
      for (let k = 1; k <= 400; k++) {
        const later = k * 61_000;
        const r = await advanceRun(paged, {
          leaseOwner: newId(),
          budgetMs: 0,
          now: () => new Date(Date.now() + later),
          source: kit.source,
          countPageKeys: 1,
        });
        if (r.state === 'counting') {
          cursors.push((await loadRestoreRun(paged))?.phaseCursor as JsonObject);
        }
        if (r.done) break;
      }
      const second = (await loadRestoreRun(paged)) as RestoreRun;
      expect(second.state).toBe('done');
      expect(
        cursors.some((c) => c.step === 'objects' && Array.isArray(c.after) && c.after.length === 1),
      ).toBe(true);
      expect(
        cursors.some(
          (c) => c.step === 'tables' && c.table === 'file_objects' && Array.isArray(c.after),
        ),
      ).toBe(true);
      for (const name of ['tables', 'records', 'objects', 'access', 'schema']) {
        expect(second.report[name], name).toEqual(run.report[name]);
      }
    },
    HOOK_MS,
  );
});

describe('the dry run of a split tenant', () => {
  it(
    'reports records per type from records_v2, the table of its layout',
    async () => {
      const run = await runToEnd(await request(v));
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      const tables = run.report.tables as Record<string, Record<string, unknown>>;
      expect(tables.records_v2).toMatchObject({ removed: 1, added: 1 });
      const records = run.report.records as Record<string, unknown>;
      expect(records[A.t1]).toEqual({ live: 1, snapshot: 2, removed: 0, added: 1 });
      expect(records[A.t2]).toEqual({ live: 1, snapshot: 0, removed: 1, added: 0 });
    },
    RUN_CASE_MS,
  );
});

describe('a record layout change while the run counts', () => {
  it(
    'W: the records flipped to the split table between two pages refuse the run, no mixed report',
    async () => {
      const runId = await request(w);
      const leaseOwner = newId();
      const opts: Partial<AdvanceOptions> = { countPageKeys: 1, objectStore: null };
      // Step until the first page of `tenant.records` is counted (per type, in the old table).
      let cursor: JsonObject = {};
      for (let k = 0; k < 400; k++) {
        await advanceRun(runId, { leaseOwner, budgetMs: 0, source: kit.source, ...opts });
        const run = (await loadRestoreRun(runId)) as RestoreRun;
        expect(['done', 'failed']).not.toContain(run.state);
        cursor = run.phaseCursor;
        if (run.state === 'counting' && cursor.table === 'records' && Array.isArray(cursor.after))
          break;
      }
      expect([cursor.table, Array.isArray(cursor.after)]).toEqual(['records', true]);
      // The copy engine's flip (design part-02 2.15) after the check phase passed.
      await setRecordStorage(w.tenantId, 'split');
      const run = await runToEnd(runId, { ...opts, leaseOwner });
      expect([run.state, run.errorCode]).toEqual(['failed', 'changed_since:storage_state']);
      const log = await onTenant(w.tenantId, (qw) =>
        qw(
          `select detail from tenant.audit_log
            where tenant_id = $1::uuid and object_id = $2 and action = 'tenant.restore.failed'`,
          [w.tenantId, runId],
        ),
      );
      expect(log.map((e) => e.detail)).toEqual([{ runId, code: 'changed_since:storage_state' }]);
    },
    RUN_CASE_MS,
  );
});

describe('a stop between counting pages', () => {
  it(
    'then a resume gives the same report as an uninterrupted run',
    async () => {
      const manifest: Record<string, TenantTableInfo> = {
        ...TENANT_TABLES,
        t_rstdry_absent: { restore: 'restore' },
      };
      const opts: Partial<AdvanceOptions> = { manifest, countPageKeys: 2, objectStore: null };
      const first = await runToEnd(await request(s), opts);
      expect(first.state).toBe('done');

      const runId = await request(s);
      const cursors: JsonObject[] = [];
      let counting = 0;
      for (let k = 1; k <= 400; k++) {
        // Each call is a new worker after the last one stopped: its lease has run out.
        const later = k * 61_000;
        const r = await advanceRun(runId, {
          leaseOwner: newId(),
          budgetMs: 0,
          now: () => new Date(Date.now() + later),
          source: kit.source,
          ...opts,
        });
        if (r.state === 'counting') {
          counting++;
          cursors.push((await loadRestoreRun(runId))?.phaseCursor as JsonObject);
        }
        if (r.done) break;
      }
      const second = (await loadRestoreRun(runId)) as RestoreRun;
      expect(second.state).toBe('done');
      // The run stopped between pages, also inside a table.
      expect(counting).toBeGreaterThan(3);
      expect(
        cursors.some((c) => c.step === 'tables' && c.table === 'records' && Array.isArray(c.after)),
      ).toBe(true);

      const tables = first.report.tables as Record<string, Record<string, unknown>>;
      expect(tables.records).toMatchObject({ removed: 2, added: 1 });
      expect(tables.t_rstdry_absent).toEqual({
        kind: 'restore',
        live: 0,
        snapshot: 0,
        removed: 0,
        added: 0,
        kept: 0,
        absentAtPoint: true,
      });
      expect(first.report.objects).toMatchObject({ checked: false, missing: 0 });

      // Between the two runs only the runs' own entries and events came: the first run's
      // `previewed` and the second's `requested`.
      const ownEvents = (
        await onTenant(s.tenantId, (qs) =>
          qs(
            `select id::text as id from tenant.outbox
            where tenant_id = $1::uuid and topic like 'tenant.restore.%'`,
            [s.tenantId],
          ),
        )
      ).map((r) => String(r.id));
      const normal = (report: JsonObject) => {
        const { durations: _d, keepLive, outbox, ...rest } = report;
        const k = { ...(keepLive as JsonObject) };
        delete k.audit_log;
        delete k.outbox;
        const o = outbox as { byTopic: Record<string, number>; ids: string[] };
        const byTopic = Object.fromEntries(
          Object.entries(o.byTopic).filter(([topic]) => !topic.startsWith('tenant.restore.')),
        );
        return {
          ...rest,
          keepLive: k,
          byTopic,
          ids: o.ids.filter((id) => !ownEvents.includes(id)),
        };
      };
      expect(normal(second.report)).toEqual(normal(first.report));
      const keep = (r: RestoreRun) => r.report.keepLive as Record<string, number>;
      expect(keep(second).audit_log).toBe(Number(keep(first).audit_log) + 2);
      expect(keep(second).outbox).toBe(Number(keep(first).outbox) + 2);
      const outbox = (r: RestoreRun) =>
        r.report.outbox as { setAside: number; byTopic: JsonObject };
      expect(outbox(second).setAside).toBe(outbox(first).setAside + 2);
      expect(outbox(second).byTopic).toMatchObject({
        'tenant.restore.requested': 2,
        'tenant.restore.previewed': 1,
      });
    },
    RUN_CASE_MS,
  );
});

describe('Q38.16: a failing run leaks no address, password or reason', () => {
  it(
    'holds none in any captured line, run row, report, audit detail or error',
    async () => {
      const text = `could not reach ${SOURCE_URL}: ${REASON}`;
      const failingSource: RestoreSource = {
        ...kit.source,
        kind: 'fake',
        open: () => Promise.reject(new RestoreSourceError('source_failed', text)),
      };
      const failingStore: ObjectStore = {
        ...store,
        stat: () => Promise.reject(new Error(text)),
      };
      const errors: unknown[] = [];
      const runIds: string[] = [];
      const output = captureOutput();
      try {
        const one = await request(q, failingSource);
        runIds.push(one);
        await runToEnd(one, { source: failingSource }).catch((e) => errors.push(e));
        const two = await request(q);
        runIds.push(two);
        await runToEnd(two, { objectStore: failingStore }).catch((e) => errors.push(e));
      } finally {
        output.stop();
      }
      const runs = await Promise.all(runIds.map((id) => loadRestoreRun(id)));
      expect(runs.map((r) => [r?.state, r?.errorCode])).toEqual([
        ['failed', 'source_failed'],
        ['failed', 'internal'],
      ]);
      const texts: string[] = [...output.lines];
      for (const e of errors)
        texts.push(e instanceof Error ? `${e.message} ${e.stack}` : String(e));
      for (const r of runs) {
        // The reason is kept in the run row's own column; nothing else of the row holds it.
        const { reason: _reason, ...rest } = r as RestoreRun;
        texts.push(JSON.stringify(rest));
      }
      await onTenant(q.tenantId, async (qq) => {
        const audit = await qq(
          `select detail from tenant.audit_log where tenant_id = $1::uuid and object_id = any($2::text[])`,
          [q.tenantId, runIds],
        );
        const events = await qq(
          `select payload from tenant.outbox
          where tenant_id = $1::uuid and payload->>'runId' = any($2::text[])`,
          [q.tenantId, runIds],
        );
        expect(audit.length).toBe(4);
        texts.push(...audit.map((r) => JSON.stringify(r.detail)));
        texts.push(...events.map((r) => JSON.stringify(r.payload)));
      });
      const staffRows = await withConn('admin', 'platform', (conn) =>
        conn.query(
          `select detail from platform.staff_audit
          where action = 'tenantRestore.finished' and detail->>'runId' = any($1::text[])`,
          [runIds],
        ),
      );
      expect(staffRows).toHaveLength(2);
      texts.push(...staffRows.map((r) => JSON.stringify(r.detail)));
      for (const line of texts) {
        expect(line).not.toContain('postgres://');
        expect(line).not.toContain('secret');
        expect(line).not.toContain(MARK);
      }
    },
    RUN_CASE_MS,
  );
});
