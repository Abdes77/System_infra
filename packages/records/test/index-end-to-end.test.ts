// The record index end to end (step T01BS08, docs/design/part-01.md §2.3, §9): records are
// written before any field is flagged, so they have no entries; then fields are flagged, pass 1
// (`ensureRecordIndexFields`) adds their state rows, and the fill (`fillRecordIndex`, with a fake
// clock past the 60-second rule) runs page by page until it reports `done`. Before the fields are
// ready `list` keeps today's plan; once they are, the index answers (`indexPlanCounts()`) and
// every page, over several pages, equals the page `list` returns with `RECORD_INDEX=off`. A save
// after the fill keeps the entries, and the pages still agree.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createRecordStore,
  type ExprNode,
  ensureRecordIndexFields,
  type FillBudget,
  type FillResult,
  fillRecordIndex,
  type ListQuery,
  type ListResult,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import {
  type IndexPlanCounts,
  indexPlanCounts,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
} from '../src/store/index-plan.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema, testIndexTable, testRecordTable } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const STORAGES = ['json', 'table'] as const;
const ACTOR = { userId: newId(), staffId: null, requestId: 'test.index-end-to-end' };
/** Records written before the fields are flagged: three fill pages of 1,000 per field. */
const COUNT = 2_300;
/** The fields flagged after the records exist. */
const FLAGGED = ['number', 'date', 'choice'];
/** Pages read both ways for each query. */
const PAGES = 5;
/** The time one test over the records may take. */
const LONG = 60_000;

// The records must start without entries, and the index must be free to answer.
vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
vi.stubEnv('RECORD_INDEX', '');

/** A clock 61 seconds ahead: every state row made so far is past the 60-second rule. */
const later = () => new Date(Date.now() + 61_000);
/** A budget that lets one page run per call. */
function onePage(): FillBudget {
  let asked = 0;
  return { remainingMs: () => (asked > 0 ? 0 : 1_000), expired: () => asked++ >= 1 };
}

function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}
const idOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;
const flaggedType = (type: RecordTypeDef, flagged: readonly string[]): RecordTypeDef => ({
  ...type,
  fields: type.fields.map(({ indexed: _i, ...f }) =>
    flagged.includes(f.key) ? { ...f, indexed: true } : f,
  ),
});
const viewOf = (type: RecordTypeDef): SchemaView => ({ types: [type] });

/** Reads the tenant's tables as `erp_admin`. */
async function read<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return (await c.query(text, params)) as T[];
    } finally {
      await c.query('rollback');
    }
  });
}

/** The tenant's entries and ready state rows of the type. */
async function indexState(
  tenantId: string,
  type: RecordTypeDef,
): Promise<{ entries: number; states: number; ready: number }> {
  const [row] = await read<{ entries: number; states: number; ready: number }>(
    tenantId,
    `select (select count(*)::int from ${testIndexTable()} where type_id = $1::uuid) as entries,
            (select count(*)::int from tenant.record_index_fields where type_id = $1::uuid) as states,
            (select count(*)::int from tenant.record_index_fields
              where type_id = $1::uuid and ready) as ready`,
    [type.id],
  );
  return row as { entries: number; states: number; ready: number };
}

/** One `list` call with `RECORD_INDEX=off`. */
async function listOff(store: RecordStore, q: ListQuery): Promise<ListResult> {
  const before = process.env.RECORD_INDEX;
  process.env.RECORD_INDEX = 'off';
  try {
    return await store.list(q);
  } finally {
    process.env.RECORD_INDEX = before;
  }
}

/**
 * Reads `pages` pages of `q` with the index and with `RECORD_INDEX=off`, expects them equal page
 * by page, and returns what the calls with the index counted and the rows read.
 */
async function agree(
  store: RecordStore,
  q: ListQuery,
  label: string,
  pages = PAGES,
): Promise<{ counts: IndexPlanCounts; rows: number; pages: number }> {
  const counts: IndexPlanCounts = { ...ZERO };
  let cursor: string | null = null;
  let rows = 0;
  let read = 0;
  for (let page = 1; page <= pages; page++) {
    const query: ListQuery = cursor ? { ...q, cursor } : q;
    const off = await listOff(store, query);
    // Only the call with the index is counted; the call with `RECORD_INDEX=off` is a scan.
    resetIndexPlanCounts();
    const on = await store.list(query);
    const after = indexPlanCounts();
    for (const k of Object.keys(ZERO) as (keyof IndexPlanCounts)[]) counts[k] += after[k];
    expect(on, `${label}, page ${page}`).toEqual(off);
    rows += on.rows.length;
    read++;
    if (on.nextCursor === null) break;
    cursor = on.nextCursor;
  }
  return { counts, rows, pages: read };
}
const ZERO: IndexPlanCounts = {
  lookup: 0,
  walk1: 0,
  walk2: 0,
  scan: 0,
  walkTooFew: 0,
  walkTooSpread: 0,
  walkNotFilled: 0,
};

describe.each(STORAGES)('flag, fill and list on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const base = sampleType(storage);
  const type = flaggedType(base, FLAGGED);
  const view = viewOf(type);
  const f = (key: string) => idOf(type, key);
  const eq = (key: string, value: string): ExprNode => ({
    op: 'eq',
    left: { field: f(key) },
    right: { value },
  });
  const queries: [label: string, q: ListQuery, path: 'lookup' | 'walk' | 'either'][] = [
    [
      'choice equal to doing, sorted by text',
      {
        typeId: type.id,
        filter: { v: 1, root: eq('choice', 'doing') },
        sort: [{ field: f('text'), dir: 'asc' }],
        limit: 40,
      },
      'lookup',
    ],
    [
      'sorted by number descending',
      { typeId: type.id, sort: [{ field: f('number'), dir: 'desc' }], limit: 50 },
      'walk',
    ],
    [
      'choice equal to done, sorted by date ascending',
      {
        typeId: type.id,
        filter: { v: 1, root: eq('choice', 'done') },
        sort: [{ field: f('date'), dir: 'asc' }],
        limit: 30,
      },
      'either',
    ],
  ];

  beforeAll(async () => {
    resetIndexPlanLimits();
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    resetIndexPlanLimits();
    await purgeTenant(tenant.tenantId);
  });

  it(
    'records written before the flag are filled, and list with the index equals list without',
    async () => {
      // Before the flag: raw records (every 9th without a number, every 13th soft-deleted, ties
      // on number) and a few saves through the store of the unflagged type.
      const BATCH = 16;
      for (let start = 0; start < COUNT; start += BATCH) {
        await Promise.all(
          Array.from({ length: Math.min(BATCH, COUNT - start) }, (_, k) => {
            const i = start + k;
            return insertRawRecord(
              db,
              base.id,
              byId(base, {
                text: `row ${String(i).padStart(5, '0')}`,
                ...(i % 9 === 0 ? {} : { number: (i * 37) % 700 }),
                date: `2031-0${(i % 9) + 1}-${String((i % 28) + 1).padStart(2, '0')}`,
                choice: ['todo', 'doing', 'done'][i % 3],
              }),
              { id: newId(), ...(i % 13 === 0 ? { deletedAt: new Date().toISOString() } : {}) },
            );
          }),
        );
      }
      const before = createRecordStore({
        db,
        schema: viewOf(base),
        policy: systemPolicy(),
        actor: ACTOR,
      });
      const made = await before.create(base.id, {
        values: byId(base, { text: 'made', number: 5, choice: 'doing', date: '2031-05-05' }),
      });
      const gone = await before.create(base.id, {
        values: byId(base, { text: 'gone', number: 6, choice: 'doing' }),
      });
      const changed = await before.update(base.id, made.id, {
        expectedVersion: made.version,
        values: byId(base, { number: 650 }),
      });
      await before.remove(base.id, gone.id, { expectedVersion: gone.version });
      expect(await indexState(tenant.tenantId, base)).toEqual({ entries: 0, states: 0, ready: 0 });

      // Flag the fields: pass 1 adds their state rows, not ready; list keeps today's plan.
      const store = createRecordStore({ db, schema: view, policy: systemPolicy(), actor: ACTOR });
      expect((await ensureRecordIndexFields(db, view)).length).toBe(FLAGGED.length);
      expect(await indexState(tenant.tenantId, type)).toEqual({
        entries: 0,
        states: FLAGGED.length,
        ready: 0,
      });
      for (const [label, q] of queries) {
        const { counts } = await agree(store, q, `${label}, before the fill`, 2);
        expect(counts.lookup + counts.walk1 + counts.walk2, label).toBe(0);
        expect(counts.scan, label).toBeGreaterThan(0);
      }

      // With the real clock the rows are held by the 60-second rule: nothing is filled.
      const held = await fillRecordIndex(db, view, onePage());
      expect(held).toMatchObject({ pages: 0, waiting: true, done: false });

      // The fill with a fake clock, one page per call, until it reports `done`.
      const fills: FillResult[] = [];
      for (let i = 0; i < 40; i++) {
        const result = await fillRecordIndex(db, view, onePage(), { now: later });
        fills.push(result);
        if (result.done) break;
      }
      expect(fills.at(-1)?.done).toBe(true);
      expect(fills.reduce((n, r) => n + r.pages, 0)).toBeGreaterThanOrEqual(3 * FLAGGED.length);
      expect(fills.flatMap((r) => r.ready).sort()).toEqual(FLAGGED.map(f).sort());
      const filled = await indexState(tenant.tenantId, type);
      expect(filled.ready).toBe(FLAGGED.length);
      expect(filled.entries).toBeGreaterThan(2 * COUNT);
      await withConn('migrator', 'tenant', (c) =>
        c.query(`analyze ${testRecordTable()}, tenant.rt_sample, ${testIndexTable()}`),
      );

      // The index answers, and every page equals the page without it.
      for (const [label, q, path] of queries) {
        const { counts, pages } = await agree(store, q, label);
        expect(pages, label).toBe(PAGES);
        expect(counts.lookup + counts.walk1 + counts.walk2, label).toBe(PAGES);
        if (path === 'lookup') expect(counts.lookup, label).toBe(PAGES);
        if (path === 'walk') expect(counts.walk1 + counts.walk2, label).toBe(PAGES);
        expect(counts.scan, label).toBe(0);
      }

      // A save after the fill keeps the entries; the pages still agree.
      const row = await store.create(type.id, {
        values: byId(type, { text: 'after', number: 900, choice: 'doing', date: '2031-01-01' }),
      });
      const saved = await store.update(type.id, made.id, {
        expectedVersion: changed.version,
        values: byId(type, { number: 900, choice: 'done' }),
      });
      expect(saved.version).toBe(changed.version + 1);
      for (const [label, q, path] of queries) {
        const { counts } = await agree(store, q, `${label}, after a save`);
        expect(counts.lookup + counts.walk1 + counts.walk2, label).toBe(PAGES);
        if (path === 'lookup') expect(counts.lookup, label).toBe(PAGES);
        if (path === 'walk') expect(counts.walk1 + counts.walk2, label).toBe(PAGES);
      }
      const top = await store.list(queries[1]?.[1] as ListQuery);
      expect(
        top.rows
          .slice(0, 2)
          .map((r) => r.id)
          .sort(),
      ).toEqual([row.id, made.id].sort());
    },
    LONG,
  );
});
