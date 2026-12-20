// T02BS07: the copy engine of the online step 0250_records_split (docs/design/part-02.md 2.15,
// section 3, "the online step"). The engine runs on this file's own tenants with an in-memory
// database default, never over every tenant of the shared test database and never on its
// `storage.defaults` (other files run at the same time). Each tenant is pinned with
// `setRecordStorage`; a small writer of this file writes the table of `tx.storage` as an app role,
// as the record store does (`packages/db` may not import `@erp/records`), and keeps a model of
// what it committed, which the split tables must equal afterwards.
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import type {
  ForEachTenantOptions,
  Json,
  OnlineStepContext,
  RecordStorage,
  Row,
  TenantWriteTx,
  TestTenant,
} from '../src/contract.ts';
import { commandEnv, loadDbEnv } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { commitChange, getTenantDb, platformApi } from '../src/index.ts';
import {
  type RecordsSplitOptions,
  type RecordsSplitResult,
  SPLIT_BATCH,
  type SplitPlace,
  type SplitPoint,
  type SplitStage,
  splitRecords,
  stepSplitOptions,
} from '../src/records-split.ts';
import { recordStorageDefault, setRecordStorage } from '../src/storage.ts';
import {
  createTestTenant,
  LOCAL_SUPERUSER,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../src/testing.ts';

const F1 = newId();
const F2 = newId();
const F3 = newId();
const STAGES: SplitStage[] = ['begin', 'copy', 'catch_up', 'flip', 'repair'];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 120_000);

// ---------- tenants and their model ----------

interface ModelRow {
  version: number;
  deleted: boolean;
  data: Record<string, unknown>;
}
interface Fixture {
  tenant: TestTenant;
  typeId: string;
  rows: Map<string, ModelRow>;
  /** `<record id>|<field id>` to `v_num`. */
  index: Map<string, number>;
  /** The ids of each writer's share of the records: writer k only touches part k. */
  parts: string[][];
  /** Records a writer changed once the tenant was split. */
  afterFlip: Set<string>;
  /** The states the writer's transactions saw. */
  seen: Set<RecordStorage>;
}

async function tenant(
  state: RecordStorage,
  opts: { database?: string; status?: 'active' | 'closed'; parts?: number } = {},
): Promise<Fixture> {
  const t = await createTestTenant({
    ...(opts.database ? { database: opts.database } : {}),
    ...(opts.status ? { status: opts.status } : {}),
  });
  created.push(t.tenantId);
  await setRecordStorage(t.tenantId, state);
  return {
    tenant: t,
    typeId: newId(),
    rows: new Map(),
    index: new Map(),
    parts: Array.from({ length: opts.parts ?? 1 }, () => []),
    afterFlip: new Set(),
    seen: new Set(),
  };
}

/** Plain SQL as the migrator with the tenant set; committed with `commit`, else rolled back. */
async function asTenant<T>(
  t: TestTenant,
  fn: (q: (text: string, params?: unknown[]) => Promise<Row[]>) => Promise<T>,
  commit = false,
): Promise<T> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const result = await fn((text, params = []) => c.query(text, params));
      await c.query(commit ? 'commit' : 'rollback');
      return result;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** `n` records in the given table (every tenth soft deleted), two index rows per live one. */
async function seed(f: Fixture, n: number, layout: 'old' | 'v2' = 'old'): Promise<void> {
  const records = layout === 'old' ? 'tenant.records' : 'tenant.records_v2';
  const index = layout === 'old' ? 'tenant.record_index' : 'tenant.record_index_v2';
  const items = Array.from({ length: n }, (_, i) => ({ id: newId(), n: i + 1 }));
  await asTenant(
    f.tenant,
    async (q) => {
      await q(
        `insert into ${records} (tenant_id, id, type_id, data, deleted_at)
         select $1::uuid, x.id, $2::uuid, jsonb_build_object('n', x.n),
                case when x.n % 10 = 0 then now() end
           from jsonb_to_recordset($3::jsonb) as x(id uuid, n int)`,
        [f.tenant.tenantId, f.typeId, JSON.stringify(items)],
      );
      await q(
        `insert into ${index} (tenant_id, type_id, record_id, field_id, v_num)
         select $1::uuid, $2::uuid, x.id, k.field, x.n * k.m
           from jsonb_to_recordset($3::jsonb) as x(id uuid, n int)
          cross join (values ($4::uuid, 1), ($5::uuid, 2)) as k(field, m)
          where x.n % 10 <> 0`,
        [f.tenant.tenantId, f.typeId, JSON.stringify(items), F1, F2],
      );
    },
    true,
  );
  items.forEach((x, i) => {
    const deleted = x.n % 10 === 0;
    f.rows.set(x.id, { version: 1, deleted, data: { n: x.n } });
    if (!deleted) {
      f.index.set(`${x.id}|${F1}`, x.n);
      f.index.set(`${x.id}|${F2}`, x.n * 2);
    }
    f.parts[i % f.parts.length]?.push(x.id);
  });
}

// ---------- the small writer: an app role writing the table of tx.storage ----------

interface Tables {
  records: string;
  index: string;
}

async function write<T>(
  f: Fixture,
  apply: (tx: TenantWriteTx, t: Tables) => Promise<T>,
): Promise<{ value: T; storage: RecordStorage }> {
  return commitChange(getTenantDb(f.tenant.tenantId, 'client'), {
    actor: { userId: null, staffId: null, requestId: 'records-split-test' },
    action: 'test.records_split',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const split = tx.storage.records === 'split';
      const tables = {
        records: split ? 'tenant.records_v2' : 'tenant.records',
        index: split ? 'tenant.record_index_v2' : 'tenant.record_index',
      };
      return { value: await apply(tx, tables), storage: tx.storage.records };
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.records_split', payload: {} }],
  });
}

const noteWrite = (f: Fixture, ids: string[], storage: RecordStorage): void => {
  f.seen.add(storage);
  if (storage === 'split') for (const id of ids) f.afterFlip.add(id);
};
const liveOf = (f: Fixture, part: number): string[] =>
  (f.parts[part] ?? []).filter((id) => f.rows.get(id)?.deleted === false);
const pick = (ids: string[]): string | undefined => ids[Math.floor(Math.random() * ids.length)];
const UPSERT_INDEX = (index: string) =>
  `insert into ${index} (tenant_id, type_id, record_id, field_id, v_num)
   values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5)
   on conflict (tenant_id, type_id, record_id, field_id) do update set v_num = excluded.v_num`;

async function createOne(f: Fixture, part: number): Promise<void> {
  const id = newId();
  const n = Math.floor(Math.random() * 100_000);
  const { storage } = await write(f, async (tx, t) => {
    await tx.query(
      `insert into ${t.records} (tenant_id, id, type_id, data) values ($1::uuid, $2::uuid, $3::uuid, $4::jsonb)`,
      [tx.tenantId, id, f.typeId, JSON.stringify({ n })],
    );
    await tx.query(UPSERT_INDEX(t.index), [tx.tenantId, f.typeId, id, F1, n]);
    await tx.query(UPSERT_INDEX(t.index), [tx.tenantId, f.typeId, id, F2, n * 2]);
  });
  f.rows.set(id, { version: 1, deleted: false, data: { n } });
  f.index.set(`${id}|${F1}`, n);
  f.index.set(`${id}|${F2}`, n * 2);
  f.parts[part]?.push(id);
  noteWrite(f, [id], storage);
}

async function updateOne(f: Fixture, part: number): Promise<void> {
  const id = pick(liveOf(f, part));
  if (!id) return createOne(f, part);
  const u = Math.floor(Math.random() * 100_000);
  const { value, storage } = await write(f, async (tx, t) => {
    const [row] = await tx.query<{ version: number; data: Record<string, unknown> }>(
      `update ${t.records} set data = data || $3::jsonb, version = version + 1, updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid and deleted_at is null
        returning version, data`,
      [tx.tenantId, id, JSON.stringify({ u })],
    );
    if (!row) throw new Error(`update: no row ${id} in ${t.records}`);
    await tx.query(UPSERT_INDEX(t.index), [tx.tenantId, f.typeId, id, F1, u]);
    return row;
  });
  f.rows.set(id, { version: value.version, deleted: false, data: value.data });
  f.index.set(`${id}|${F1}`, u);
  noteWrite(f, [id], storage);
}

async function removeOne(f: Fixture, part: number): Promise<void> {
  const id = pick(liveOf(f, part));
  if (!id) return createOne(f, part);
  const { value, storage } = await write(f, async (tx, t) => {
    const [row] = await tx.query<{ version: number; data: Record<string, unknown> }>(
      `update ${t.records} set deleted_at = now(), version = version + 1, updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid and deleted_at is null
        returning version, data`,
      [tx.tenantId, id],
    );
    if (!row) throw new Error(`remove: no row ${id} in ${t.records}`);
    await tx.query(
      `delete from ${t.index} where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
      [tx.tenantId, f.typeId, id],
    );
    return row;
  });
  f.rows.set(id, { version: value.version, deleted: true, data: value.data });
  for (const field of [F1, F2, F3]) f.index.delete(`${id}|${field}`);
  noteWrite(f, [id], storage);
}

/** An index row alone, as the index fill writes it: the record's version stays. */
async function indexOne(f: Fixture, part: number): Promise<void> {
  const id = pick(liveOf(f, part));
  if (!id) return createOne(f, part);
  const v = Math.floor(Math.random() * 100_000);
  const { storage } = await write(f, async (tx, t) => {
    await tx.query(UPSERT_INDEX(t.index), [tx.tenantId, f.typeId, id, F3, v]);
  });
  f.index.set(`${id}|${F3}`, v);
  noteWrite(f, [id], storage);
}

/** Updates `count` live records of one part in one statement (so many ids are noted at once). */
async function updateMany(f: Fixture, part: number, count: number): Promise<void> {
  const ids = liveOf(f, part).slice(0, count);
  const { value, storage } = await write(f, async (tx, t) =>
    tx.query<{ id: string; version: number; data: Record<string, unknown> }>(
      `update ${t.records} set data = data || '{"b": 1}'::jsonb, version = version + 1
        where tenant_id = $1::uuid and id = any($2::uuid[]) and deleted_at is null
        returning id::text as id, version, data`,
      [tx.tenantId, ids],
    ),
  );
  expect(value.length).toBe(ids.length);
  for (const r of value) f.rows.set(r.id, { version: r.version, deleted: false, data: r.data });
  noteWrite(
    f,
    value.map((r) => r.id),
    storage,
  );
}

const OPS = [createOne, updateOne, updateOne, removeOne, indexOne];
async function someWrite(f: Fixture, part: number): Promise<void> {
  const op = OPS[Math.floor(Math.random() * OPS.length)] ?? updateOne;
  await op(f, part);
}

/** Writers on parts 0 to n-1 and one reader, until `stop`; every failure is kept. */
function background(f: Fixture, writers: number) {
  let running = true;
  const errors: unknown[] = [];
  let writes = 0;
  let reads = 0;
  const loops = Array.from({ length: writers }, async (_, part) => {
    while (running) {
      try {
        await someWrite(f, part);
        writes += 1;
      } catch (error) {
        errors.push(error);
      }
      await sleep(Math.random() * 3);
    }
  });
  const reader = (async () => {
    while (running) {
      try {
        const [row] = await getTenantDb(f.tenant.tenantId, 'client').read((tx) =>
          tx.query<{ n: number }>(
            `select count(*)::int as n from ${
              tx.storage.records === 'split' ? 'tenant.records_v2' : 'tenant.records'
            } where tenant_id = $1::uuid`,
            [tx.tenantId],
          ),
        );
        if (!row || row.n < 1) throw new Error('a read found no record');
        reads += 1;
      } catch (error) {
        errors.push(error);
      }
      await sleep(2);
    }
  })();
  return {
    errors,
    counts: () => ({ writes, reads }),
    async stop(): Promise<void> {
      running = false;
      await Promise.all([...loops, reader]);
    },
  };
}

// ---------- reading the four tables ----------

interface Snapshot {
  state: string | null;
  notes: number;
  old: Row[];
  v2: Row[];
  oldIndex: Row[];
  v2Index: Row[];
}
const RECORD_SELECT = `id::text as id, type_id::text as type_id, owner_id, created_at, created_by,
  updated_at, updated_by, version, deleted_at, data`;
const INDEX_SELECT = `type_id::text as type_id, record_id::text as record_id,
  field_id::text as field_id, v_num::float8 as v_num, v_date::text as v_date, v_time, v_text,
  v_id::text as v_id`;

async function snapshot(t: TestTenant): Promise<Snapshot> {
  return asTenant(t, async (q) => {
    const [state] = await q(
      `select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records'`,
      [t.tenantId],
    );
    const [notes] = await q(
      `select count(*)::int as n from tenant.records_copy_dirty where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    return {
      state: (state?.value as string | undefined) ?? null,
      notes: Number(notes?.n ?? 0),
      old: await q(
        `select ${RECORD_SELECT} from tenant.records where tenant_id = $1::uuid order by id`,
        [t.tenantId],
      ),
      v2: await q(
        `select ${RECORD_SELECT}, data_long from tenant.records_v2 where tenant_id = $1::uuid order by id`,
        [t.tenantId],
      ),
      oldIndex: await q(
        `select ${INDEX_SELECT} from tenant.record_index where tenant_id = $1::uuid
          order by type_id, record_id, field_id`,
        [t.tenantId],
      ),
      v2Index: await q(
        `select ${INDEX_SELECT} from tenant.record_index_v2 where tenant_id = $1::uuid
          order by type_id, record_id, field_id`,
        [t.tenantId],
      ),
    };
  });
}

const byRecord = (rows: Row[]): Map<string, Row[]> => {
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    const id = String(r.record_id);
    out.set(id, [...(out.get(id) ?? []), r]);
  }
  return out;
};

/**
 * The tenant is split with nothing noted; every old row, live or deleted, has a v2 row with the same
 * or a higher version and equal values where the versions are equal; v2 holds exactly what the
 * writer committed, with its index rows; a record nobody wrote after the flip has the same index
 * rows in both tables.
 */
async function expectMoved(f: Fixture): Promise<Snapshot> {
  const s = await snapshot(f.tenant);
  expect(s.state).toBe('split');
  expect(s.notes).toBe(0);
  const v2 = new Map(s.v2.map((r) => [String(r.id), r]));
  for (const old of s.old) {
    const now = v2.get(String(old.id));
    expect(now, `the v2 row of ${String(old.id)}`).toBeDefined();
    expect(Number(now?.version)).toBeGreaterThanOrEqual(Number(old.version));
    if (Number(now?.version) === Number(old.version)) {
      const { data_long: _long, ...values } = now as Row;
      expect(values).toEqual(old);
    }
  }
  for (const r of s.v2) expect(r.data_long).toEqual({});
  const model = [...f.rows.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, m]) => [id, m.version, m.deleted, m.data]);
  expect(s.v2.map((r) => [r.id, r.version, r.deleted_at !== null, r.data])).toEqual(model);
  expect(
    s.v2Index.map((r) => `${String(r.record_id)}|${String(r.field_id)}=${Number(r.v_num)}`).sort(),
  ).toEqual([...f.index.entries()].map(([k, v]) => `${k}=${v}`).sort());
  const oldIndex = byRecord(s.oldIndex);
  const newIndex = byRecord(s.v2Index);
  for (const id of f.rows.keys()) {
    if (f.afterFlip.has(id)) continue;
    expect(newIndex.get(id) ?? [], `the index rows of ${id}`).toEqual(oldIndex.get(id) ?? []);
  }
  return s;
}

/** A tenant whose own rows must not change: its four tables, as the migrator sees them. */
async function ownRows(t: TestTenant): Promise<Row[][]> {
  const s = await snapshot(t);
  return [s.old, s.v2, s.oldIndex, s.v2Index];
}

/** Runs `fn` as the local superuser on one tenant database: it sees every tenant's rows. */
async function asSuperuser<T>(
  t: TestTenant,
  fn: (sql: ReturnType<typeof postgres>) => Promise<T>,
): Promise<T> {
  const { tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
  const url = new URL(tenantUrls[t.databaseId] ?? '');
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The audit rows of the engine's stages for one tenant, and its `record_storage.changed` events. */
async function stageRows(t: TestTenant): Promise<{ audit: Row[]; events: Row[] }> {
  return asTenant(t, async (q) => ({
    audit: await q(
      `select action, object_kind, object_id, detail from tenant.audit_log
        where tenant_id = $1::uuid and action like 'record_storage.%' and action <> 'record_storage.set'
        order by at, id`,
      [t.tenantId],
    ),
    events: await q(
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'record_storage.changed' and payload ? 'stage'
        order by created_at, id`,
      [t.tenantId],
    ),
  }));
}

// ---------- running the engine on this file's tenants ----------

interface Run {
  tenants: Fixture[];
  /** The in-memory default of every tenant database of the run. */
  defaults: Map<string, 'legacy' | 'split'>;
  state: Json | null;
  /** The walk's cursor, kept across stopped runs as `forEachTenant` keeps it. */
  cursor: string | null;
  log: string[];
  /** Calls of `defaults.set`, with the walk they came after. */
  sets: { databaseId: string; pass: number }[];
  onSet?: (databaseId: string) => Promise<void>;
}

function newRun(tenants: Fixture[]): Run {
  return {
    tenants,
    defaults: new Map(tenantDatabases().map((d) => [d.id, 'legacy' as const])),
    state: null,
    cursor: null,
    log: [],
    sets: [],
  };
}

function optionsOf(
  run: Run,
  at?: (point: SplitPoint, place: SplitPlace) => void | Promise<void>,
): RecordsSplitOptions {
  let pass = 0;
  return {
    env: process.env,
    databases: [...run.defaults.keys()],
    async walk(fn) {
      // Like the runner's walk: the next tenant after the cursor, read again each time.
      for (;;) {
        const cursor = run.cursor;
        const next = run.tenants
          .map((f) => f.tenant.tenantId)
          .filter((id) => cursor === null || id > cursor)
          .sort()[0];
        if (next === undefined) break;
        await fn(next);
        run.cursor = next;
      }
      run.cursor = null;
    },
    async databaseOf(tenantId) {
      return run.tenants.find((f) => f.tenant.tenantId === tenantId)?.tenant.databaseId ?? null;
    },
    defaults: {
      async get(databaseId) {
        return run.defaults.get(databaseId) ?? 'legacy';
      },
      async set(databaseId, value) {
        run.defaults.set(databaseId, value);
        run.sets.push({ databaseId, pass });
        await run.onSet?.(databaseId);
      },
    },
    state: run.state,
    async saveState(state) {
      run.state = state;
    },
    log: (line) => run.log.push(line),
    async at(point, place) {
      pass = place.pass;
      await at?.(point, place);
    },
  };
}

const runSplit = (run: Run, at?: Parameters<typeof optionsOf>[1]): Promise<RecordsSplitResult> =>
  splitRecords(optionsOf(run, at));

describe('a stop anywhere, then a rerun', () => {
  // Every point where a run can stop: inside a transaction (begin, copy, catch_up, flip: rolled
  // back), after one committed and before the progress was saved, in the check, after a tenant,
  // after a walk, after a default changed. `nth` stops at a later occurrence (inside the second
  // batch, the second tenant's begin).
  const stops: { point: SplitPoint; nth: number }[] = [
    { point: 'begin', nth: 1 },
    { point: 'begin', nth: 2 },
    { point: 'begun', nth: 1 },
    { point: 'copy', nth: 2 },
    { point: 'copied', nth: 1 },
    { point: 'copied', nth: 2 },
    { point: 'catch_up', nth: 1 },
    { point: 'caught_up', nth: 1 },
    { point: 'flip', nth: 2 },
    { point: 'flipped', nth: 1 },
    { point: 'check', nth: 2 },
    { point: 'tenant', nth: 1 },
    { point: 'pass', nth: 1 },
    { point: 'default', nth: 1 },
  ];

  for (const { point, nth } of stops) {
    it(`stopped at ${point} (${nth}), every tenant ends split with nothing lost`, async () => {
      const a = await tenant('legacy');
      const closed = await tenant('legacy', { status: 'closed' });
      await seed(a, SPLIT_BATCH + 300);
      await seed(closed, SPLIT_BATCH + 300);
      const run = newRun([a, closed]);
      const noted = new Set<string>();
      // After a tenant's first batch, 300 records change at once: the catch-up has a round.
      const pace = async (p: SplitPoint, place: SplitPlace) => {
        if (p !== 'copied' || !place.tenantId || noted.has(place.tenantId)) return;
        noted.add(place.tenantId);
        const f = place.tenantId === a.tenant.tenantId ? a : closed;
        await updateMany(f, 0, 300);
      };
      let seen = 0;
      await expect(
        runSplit(run, async (p, place) => {
          if (p === point && ++seen === nth) throw new Error(`stopped at ${point}`);
          await pace(p, place);
        }),
      ).rejects.toThrow(`stopped at ${point}`);

      // People go on working between the runs, in whatever state the tenants are.
      for (const f of [a, closed]) {
        await createOne(f, 0);
        await updateOne(f, 0);
        await removeOne(f, 0);
        await indexOne(f, 0);
      }
      const rerun = await runSplit(run, pace);
      expect(rerun.repaired).toBe(0);
      for (const f of [a, closed]) await expectMoved(f);
      for (const d of run.defaults.keys()) expect(run.defaults.get(d)).toBe('split');
      expect(run.log.at(-1)).toMatch(
        /^records-split: done: \d+ tenants, \d+ rows in \d+ ms, longest lock \d+ ms, repaired 0$/,
      );

      // A second run on the finished databases changes nothing.
      const before = await Promise.all([a, closed].map((f) => snapshot(f.tenant)));
      const audit = await Promise.all([a, closed].map((f) => stageRows(f.tenant)));
      const again = await runSplit({ ...run, state: null, cursor: null, log: [] });
      expect(again.tenants).toEqual([]);
      expect(await Promise.all([a, closed].map((f) => snapshot(f.tenant)))).toEqual(before);
      expect(await Promise.all([a, closed].map((f) => stageRows(f.tenant)))).toEqual(audit);
    }, 120_000);
  }
});

describe('people keep working while their tenant moves', () => {
  it('loses no save, delete or index row, fails no writer or reader, and holds the lock briefly', async () => {
    const a = await tenant('legacy', { parts: 4 });
    await seed(a, 2 * SPLIT_BATCH + 500);
    // Two tenants that stay where they are: their rows must not change in any of the four tables.
    const old = await tenant('legacy');
    await seed(old, 300);
    const split = await tenant('split');
    await seed(split, 300, 'v2');
    const others = [await ownRows(old.tenant), await ownRows(split.tenant)];

    await createOne(a, 3); // a write before the move starts
    const people = background(a, 3);
    let bulk = false;
    const run = newRun([a]);
    const result = await runSplit(run, async (point) => {
      // Part 3 changes 300 records at once after the first batch, so the catch-up has work;
      // writers get room between the batches and the rounds; the flip holds the lock a little
      // while the writers pile up behind it.
      if (point === 'copied' && !bulk) {
        bulk = true;
        await updateMany(a, 3, 300);
      }
      if (point === 'copied' || point === 'caught_up') await sleep(25);
      if (point === 'flip') await sleep(50);
    });
    await sleep(300);
    await people.stop();

    expect(people.errors).toEqual([]);
    expect(people.counts().writes).toBeGreaterThan(20);
    expect(people.counts().reads).toBeGreaterThan(10);
    // The writers wrote before the begin, while the tenant was copied and after the flip.
    expect([...a.seen].sort()).toEqual(['copying', 'legacy', 'split']);
    const moved = result.tenants.find((t) => t.tenantId === a.tenant.tenantId);
    expect(moved).toMatchObject({ kind: 'moved', repaired: 0 });
    expect(moved?.changes).toMatchObject({ begin: 1, flip: 1, repair: 0 });
    expect(moved?.changes.copy).toBeGreaterThanOrEqual(3);
    expect(moved?.changes.catch_up).toBeGreaterThanOrEqual(1);
    expect(result.lockMs).toBeGreaterThanOrEqual(50);
    expect(result.lockMs).toBeLessThan(500);
    await expectMoved(a);

    // Every write of the engine is one change of its stage: one audit row and one event each.
    const { audit, events } = await stageRows(a.tenant);
    const counts = Object.fromEntries(STAGES.map((s) => [s, 0]));
    for (const row of audit) {
      const stage = String(row.action).replace('record_storage.', '');
      counts[stage] = (counts[stage] ?? 0) + 1;
      expect(row).toMatchObject({ object_kind: 'tenant_storage', object_id: a.tenant.tenantId });
      expect(row.detail).toEqual({ stage, rows: expect.any(Number) });
    }
    expect(counts).toEqual(moved?.changes);
    expect(events.map((e) => e.payload)).toEqual(audit.map((r) => r.detail));
    const batches = audit
      .filter((r) => r.action === 'record_storage.copy')
      .map((r) => (r.detail as { rows: number }).rows);
    expect(batches.slice(0, 2)).toEqual([SPLIT_BATCH, SPLIT_BATCH]);

    // The log line of the tenant, in the format KS2 reads.
    expect(run.log).toContainEqual(
      expect.stringMatching(
        new RegExp(
          `^records-split: tenant ${a.tenant.tenantId}: \\d+ rows in \\d+ ms, longest lock \\d+ ms, repaired 0$`,
        ),
      ),
    );

    // Tenant isolation: the others' rows did not change, and no v2 row of A's ids carries another
    // tenant's id (as the superuser, who sees every tenant).
    expect([await ownRows(old.tenant), await ownRows(split.tenant)]).toEqual(others);
    const ids = [...a.rows.keys()];
    const foreign = await asSuperuser(a.tenant, async (sql) => {
      const [records] = await sql.unsafe(
        `select count(*)::int as n from tenant.records_v2 where id = any($1::uuid[]) and tenant_id <> $2::uuid`,
        [ids, a.tenant.tenantId],
      );
      const [index] = await sql.unsafe(
        `select count(*)::int as n from tenant.record_index_v2
          where record_id = any($1::uuid[]) and tenant_id <> $2::uuid`,
        [ids, a.tenant.tenantId],
      );
      const [mine] = await sql.unsafe(
        `select count(*)::int as n from tenant.records_v2 where tenant_id = $1::uuid`,
        [a.tenant.tenantId],
      );
      return { records: records?.n, index: index?.n, mine: mine?.n };
    });
    expect(foreign).toEqual({ records: 0, index: 0, mine: a.rows.size });
  }, 120_000);

  it('repairs in the check a v2 row that is missing or older, and counts it', async () => {
    const a = await tenant('legacy');
    await seed(a, 500);
    await updateMany(a, 0, 50);
    const run = newRun([a]);
    const [gone, older] = liveOf(a, 0);
    const result = await runSplit(run, async (point) => {
      if (point !== 'flipped') return;
      // A fault planted between the flip and the check.
      await asTenant(
        a.tenant,
        async (q) => {
          await q(`delete from tenant.records_v2 where tenant_id = $1::uuid and id = $2::uuid`, [
            a.tenant.tenantId,
            gone,
          ]);
          await q(
            `delete from tenant.record_index_v2 where tenant_id = $1::uuid and record_id = $2::uuid`,
            [a.tenant.tenantId, gone],
          );
          await q(
            `update tenant.records_v2 set version = version - 1, data = '{}'::jsonb
              where tenant_id = $1::uuid and id = $2::uuid`,
            [a.tenant.tenantId, older],
          );
        },
        true,
      );
    });
    expect(result.repaired).toBe(2);
    expect(result.tenants[0]?.changes.repair).toBe(1);
    expect(run.log).toContainEqual(expect.stringMatching(/, repaired 2$/));
    await expectMoved(a);
  }, 60_000);
});

describe('the walks and the database defaults', () => {
  it('moves a tenant a walk missed in a later one, flips each default only when its own tenants are split, and adopts a tenant made before the default changed', async () => {
    const databases = tenantDatabases().map((d) => d.id);
    // Made first, so its id is lower than every other: once the walk has passed it, it is seen
    // only by the next walk (a tenant whose row appears late, or whose id came from a slow clock).
    const lastDb = databases[databases.length - 1] ?? 'main';
    const late = await tenant('legacy', { database: lastDb });
    await seed(late, 120);
    const fixtures: Fixture[] = [];
    for (const database of databases) {
      for (const _ of [1, 2]) {
        const f = await tenant('legacy', { database });
        await seed(f, 250);
        fixtures.push(f);
      }
    }
    const run = newRun([...fixtures]);
    const movedIn = new Map<string, number>();
    let adopted: Fixture | null = null;
    run.onSet = async (databaseId) => {
      // When a default flips, every tenant of that database in the walk is split.
      for (const f of run.tenants.filter((x) => x.tenant.databaseId === databaseId)) {
        expect((await snapshot(f.tenant)).state, f.tenant.tenantId).toBe('split');
      }
      if (databaseId !== 'main' || adopted) return;
      // A tenant made just before the default changed: it wrote the old table, and once the
      // default is `split` (a tenant without a state row follows it) it writes v2.
      const r = await tenant('legacy');
      await seed(r, 50);
      await setRecordStorage(r.tenant.tenantId, 'split');
      for (const _ of [1, 2, 3]) await createOne(r, 0);
      await setRecordStorage(r.tenant.tenantId, null);
      adopted = r;
      run.tenants.push(r);
    };
    const result = await runSplit(run, async (point, place) => {
      if (point === 'tenant' && place.tenantId) movedIn.set(place.tenantId, place.pass);
      if (point === 'tenant' && !run.tenants.includes(late)) run.tenants.push(late);
    });

    for (const f of [...fixtures, late]) await expectMoved(f);
    expect(movedIn.get(late.tenant.tenantId)).toBe(2);
    for (const f of fixtures) expect(movedIn.get(f.tenant.tenantId)).toBe(1);
    // The database of the late tenant flips a walk after the others.
    const passOf = (d: string) => run.sets.find((s) => s.databaseId === d)?.pass;
    for (const d of databases) {
      expect(run.defaults.get(d)).toBe('split');
      expect(passOf(d)).toBe(d === lastDb ? 3 : 2);
    }
    expect(run.sets.map((s) => s.databaseId).sort()).toEqual([...databases].sort());

    // The adopted tenant keeps the rows it wrote in both tables.
    const r = adopted as Fixture | null;
    expect(r).not.toBeNull();
    if (!r) return;
    const s = await expectMoved(r);
    expect(s.v2).toHaveLength(53);
    const entry = result.tenants.find((t) => t.tenantId === r.tenant.tenantId);
    expect(entry).toMatchObject({ kind: 'adopted', rows: 50 });
    const { audit } = await stageRows(r.tenant);
    expect(audit.map((a) => [a.action, a.detail])).toEqual([
      ['record_storage.flip', { stage: 'flip', rows: 50 }],
    ]);
  }, 180_000);
});

describe('the options of the online step', () => {
  it('walks every tenant through the runner, finds each tenant database and reads its default', async () => {
    // The step's own wiring, on this file's tenants only: the runner's walk is replaced by one
    // over them, and a change of a database default is kept in memory (the shared test databases
    // keep theirs); the default is read from `storage.defaults` as the step reads it.
    const databases = tenantDatabases().map((d) => d.id);
    const a = await tenant('legacy');
    await seed(a, 40);
    const closed = await tenant('legacy', {
      status: 'closed',
      database: databases[databases.length - 1] ?? 'main',
    });
    await seed(closed, 40);
    const walks: (ForEachTenantOptions | undefined)[] = [];
    const ctx: OnlineStepContext = {
      state: null,
      async saveState(state) {
        ctx.state = state;
      },
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn, options) {
        walks.push(options);
        for (const f of [a, closed]) {
          await fn(getTenantDb(f.tenant.tenantId, 'migrator'), f.tenant.tenantId);
        }
      },
    };
    const options = stepSplitOptions(ctx);
    expect([...options.databases].sort()).toEqual([...databases].sort());
    expect(await options.databaseOf(closed.tenant.tenantId)).toBe(closed.tenant.databaseId);
    expect(await options.databaseOf(newId())).toBeNull();
    for (const d of databases) {
      expect(await options.defaults.get(d)).toBe(await recordStorageDefault(d));
    }
    const sets: string[] = [];
    const result = await splitRecords({
      ...options,
      defaults: {
        get: options.defaults.get,
        async set(databaseId, value) {
          expect(value).toBe('split');
          sets.push(databaseId);
        },
      },
      log: () => {},
    });
    expect(walks.length).toBeGreaterThan(0);
    for (const w of walks) expect(w).toEqual({ all: true });
    expect(result.tenants.map((t) => t.tenantId).sort()).toEqual(
      [a, closed].map((f) => f.tenant.tenantId).sort(),
    );
    for (const f of [a, closed]) await expectMoved(f);
    expect(new Set(sets).size).toBe(sets.length);
    expect(ctx.state).toMatchObject({ v: 1, tenant: null, dirty: [] });
  }, 60_000);
});
