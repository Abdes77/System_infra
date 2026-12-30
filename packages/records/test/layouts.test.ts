// The seam of the record store on both layouts (docs/design/part-02.md 2.15; records.md §1.1,
// §7.2): two tenants pinned with `setRecordStorage`, one `legacy` and one `split`, used in turn by
// one process and one store module. Each sees only its own rows, and they are written to the
// tables of its own layout, as plain SQL of the migrator shows. In the split tenant every
// statement of `list`, `get` and `totals` scans one of the 32 parts. Outside a tenant transaction
// the three functions that name a record table throw.
import { type Actor, getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createRecordStore,
  type Expr,
  type FillBudget,
  fillRecordIndex,
  indexPlanCounts,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { indexTableOf, jsonRecordTable, tableOf } from '../src/store/get.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, recordTablesOf, sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

type Layout = 'legacy' | 'split';
const LAYOUTS: readonly Layout[] = ['legacy', 'split'];
const USER = newId();
const ACTOR: Actor = { userId: USER, staffId: null, requestId: 'test.layouts' };
const UNLIMITED: FillBudget = {
  remainingMs: () => Number.POSITIVE_INFINITY,
  expired: () => false,
};

// This file flags the one field it needs and counts the index entries, so it sees the sample types
// without flags, also with `SAMPLE_FORCE_INDEXED=1` (`pnpm test:contract:indexed`).
vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
const sample = sampleSchema();
const typeOf = (storage: 'json' | 'table'): RecordTypeDef => {
  const type = sample.types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
};
// The json type with its `number` field flagged `indexed`, so `list` can look it up.
const JSON_TYPE: RecordTypeDef = {
  ...typeOf('json'),
  fields: typeOf('json').fields.map((f) => (f.key === 'number' ? { ...f, indexed: true } : f)),
};
const TABLE_TYPE = typeOf('table');
const VIEW: SchemaView = { types: [JSON_TYPE, TABLE_TYPE] };
const fid = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const TEXT = fid(JSON_TYPE, 'text');
const NUMBER = fid(JSON_TYPE, 'number');
const eqNumber = (value: number): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: NUMBER }, right: { value } },
});

interface Sent {
  text: string;
  params: unknown[];
}

/** A handle on `db` that records every statement its read transactions send. */
function recording(db: TenantDb): { db: TenantDb; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    db: {
      tenantId: db.tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text, params = []) => {
              sent.push({ text, params: [...params] });
              return tx.query(text, params);
            },
          } satisfies TenantReadTx),
        ),
    },
  };
}

interface Pinned {
  layout: Layout;
  tenantId: string;
  db: TenantDb;
  store: RecordStore;
  /** The json records created through the store, in order: a, b, c. */
  ids: string[];
  /** The typed record created through the store. */
  typed: string;
  /** The record `insertRawRecord` wrote. */
  raw: string;
}

const pinned = {} as Record<Layout, Pinned>;
const other = (layout: Layout): Pinned => pinned[layout === 'legacy' ? 'split' : 'legacy'];
const each = async (fn: (p: Pinned) => Promise<void>): Promise<void> => {
  // In turn, never at once: one process, one store module, alternating tenants.
  for (const layout of LAYOUTS) await fn(pinned[layout]);
};

/** Plain SQL as the migrator, with the tenant set (row security applies to the table owner too). */
function asMigrator<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return (await c.query(text, [tenantId, ...params])) as T[];
    } finally {
      await c.query('rollback');
    }
  });
}

vi.stubEnv('RECORD_INDEX', '');

beforeAll(async () => {
  for (const layout of LAYOUTS) {
    // The two layouts of the shared record table are the subject.
    const tenant = await createTestTenant({ placement: 'shared' });
    await setRecordStorage(tenant.tenantId, layout);
    const db = getTenantDb(tenant.tenantId);
    pinned[layout] = {
      layout,
      tenantId: tenant.tenantId,
      db,
      store: createRecordStore({ db, schema: VIEW, policy: systemPolicy(), actor: ACTOR }),
      ids: [],
      typed: '',
      raw: '',
    };
  }
}, 30_000);
afterAll(async () => {
  for (const layout of LAYOUTS) if (pinned[layout]) await purgeTenant(pinned[layout].tenantId);
});

describe('the seam outside and inside a tenant transaction', () => {
  it('tableOf, indexTableOf and jsonRecordTable throw outside a transaction', async () => {
    expect(() => tableOf(JSON_TYPE)).toThrow(/no tenant transaction/);
    expect(() => tableOf(TABLE_TYPE)).toThrow(/no tenant transaction/);
    expect(() => indexTableOf()).toThrow(/no tenant transaction/);
    expect(() => jsonRecordTable()).toThrow(/no tenant transaction/);
    // A function kept from a transaction that has ended throws too.
    const kept = await pinned.split.db.read(async () => () => jsonRecordTable());
    expect(kept).toThrow(/no tenant transaction/);
  });

  it('names the tables of the running transaction’s layout', async () => {
    const names = () => ({
      json: tableOf(JSON_TYPE),
      typed: tableOf(TABLE_TYPE),
      records: jsonRecordTable(),
      index: indexTableOf(),
    });
    expect(await pinned.legacy.db.read(async () => names())).toEqual({
      json: 'tenant.records',
      typed: 'tenant."rt_sample"',
      records: 'tenant.records',
      index: 'tenant.record_index',
    });
    expect(await pinned.split.db.read(async () => names())).toEqual({
      json: 'tenant.records_v2',
      typed: 'tenant."rt_sample"',
      records: 'tenant.records_v2',
      index: 'tenant.record_index_v2',
    });
    // A transaction of the other tenant started inside one has its own layout, and the outer one
    // keeps its own afterwards.
    const nested = await pinned.split.db.read(async () => {
      const inner = await pinned.legacy.db.read(async () => jsonRecordTable());
      return { inner, outer: jsonRecordTable() };
    });
    expect(nested).toEqual({ inner: 'tenant.records', outer: 'tenant.records_v2' });
    expect(await recordTablesOf(pinned.legacy.db)).toEqual({
      records: 'tenant.records',
      index: 'tenant.record_index',
    });
    expect(await recordTablesOf(pinned.split.db)).toEqual({
      records: 'tenant.records_v2',
      index: 'tenant.record_index_v2',
    });
  });
});

describe('two tenants on two layouts, used in turn', () => {
  it('create, update and remove write each tenant’s rows', async () => {
    for (const key of ['a', 'b', 'c']) {
      await each(async (p) => {
        const row = await p.store.create(JSON_TYPE.id, {
          values: { [TEXT]: `${p.layout}-${key}`, [NUMBER]: p.ids.length + 1 },
        });
        expect(row.values[TEXT]).toBe(`${p.layout}-${key}`);
        p.ids.push(row.id);
      });
    }
    await each(async (p) => {
      const row = await p.store.create(TABLE_TYPE.id, {
        values: { [fid(TABLE_TYPE, 'text')]: `${p.layout}-typed` },
      });
      p.typed = row.id;
    });
    await each(async (p) => {
      const row = await p.store.update(JSON_TYPE.id, p.ids[0] as string, {
        expectedVersion: 1,
        values: { [NUMBER]: 10 },
      });
      expect(row).toMatchObject({ version: 2, values: { [NUMBER]: 10 } });
    });
    await each((p) => p.store.remove(JSON_TYPE.id, p.ids[2] as string, { expectedVersion: 1 }));
    // A write of the other tenant's record finds nothing.
    await each(async (p) => {
      await expect(
        p.store.update(JSON_TYPE.id, other(p.layout).ids[1] as string, {
          expectedVersion: 1,
          values: { [NUMBER]: 99 },
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  it('get, getMany and labels see only their own rows', async () => {
    await each(async (p) => {
      const [a, b, c] = p.ids as [string, string, string];
      const theirs = other(p.layout);
      expect((await p.store.get(JSON_TYPE.id, a))?.values[TEXT]).toBe(`${p.layout}-a`);
      expect(await p.store.get(JSON_TYPE.id, c)).toBeNull();
      expect(await p.store.get(JSON_TYPE.id, theirs.ids[0] as string)).toBeNull();
      expect((await p.store.get(TABLE_TYPE.id, p.typed))?.id).toBe(p.typed);
      expect(await p.store.get(TABLE_TYPE.id, theirs.typed)).toBeNull();
      const many = await p.store.getMany(JSON_TYPE.id, [...theirs.ids, b, a, c]);
      expect(many.map((r) => r.id)).toEqual([b, a]);
      expect(await p.store.labels(JSON_TYPE.id, [...theirs.ids, a, b, c])).toEqual({
        [a]: `${p.layout}-a`,
        [b]: `${p.layout}-b`,
      });
    });
  });

  it('list without and with index lookups, and totals, see only their own rows', async () => {
    await each(async (p) => {
      const [a, b] = p.ids as [string, string];
      const page = await p.store.list({
        typeId: JSON_TYPE.id,
        sort: [{ field: TEXT, dir: 'asc' }],
      });
      expect(page.rows.map((r) => r.id)).toEqual([a, b]);
      expect(page.nextCursor).toBeNull();
      const totals = await p.store.totals({
        typeId: JSON_TYPE.id,
        measures: [{ fn: 'count' }, { fn: 'sum', field: NUMBER }],
      });
      expect(totals.groups).toEqual([{ key: null, values: [2, 12] }]);
    });
    // The index of `number` is not ready yet: the filter is answered by the scan.
    await each(async (p) => {
      const before = indexPlanCounts().scan;
      const page = await p.store.list({ typeId: JSON_TYPE.id, filter: eqNumber(10) });
      expect(page.rows.map((r) => r.id)).toEqual([p.ids[0]]);
      expect(indexPlanCounts().scan).toBe(before + 1);
    });
    // The fill makes it ready (past the 60-second rule), in each tenant's own index table.
    await each(async (p) => {
      const result = await fillRecordIndex(p.db, VIEW, UNLIMITED, {
        now: () => new Date(Date.now() + 61_000),
      });
      expect(result).toMatchObject({ ready: [NUMBER], done: true });
    });
    await each(async (p) => {
      const before = indexPlanCounts().lookup;
      const page = await p.store.list({ typeId: JSON_TYPE.id, filter: eqNumber(10) });
      expect(page.rows.map((r) => r.id)).toEqual([p.ids[0]]);
      expect(indexPlanCounts().lookup).toBe(before + 1);
      // The other tenant's value is not found through this tenant's index either.
      const none = await p.store.list({ typeId: JSON_TYPE.id, filter: eqNumber(2) });
      expect(none.rows.map((r) => r.id)).toEqual([p.ids[1]]);
    });
  });

  it('insertRawRecord writes to the table of the tenant’s state (records.md §7.2)', async () => {
    await each(async (p) => {
      const row = await insertRawRecord(p.db, JSON_TYPE.id, { [TEXT]: `${p.layout}-raw` });
      p.raw = row.id;
      expect((await p.store.get(JSON_TYPE.id, row.id))?.values[TEXT]).toBe(`${p.layout}-raw`);
      expect(await other(p.layout).store.get(JSON_TYPE.id, row.id)).toBeNull();
    });
  });

  it('each tenant’s rows are in the tables of its layout and nowhere else', async () => {
    await each(async (p) => {
      const [row] = await asMigrator<{
        records: string[] | null;
        records_v2: string[] | null;
        index: number;
        index_v2: number;
        typed: string[] | null;
      }>(
        p.tenantId,
        `select
           (select array_agg(id::text order by id) from tenant.records
             where tenant_id = $1::uuid) as records,
           (select array_agg(id::text order by id) from tenant.records_v2
             where tenant_id = $1::uuid) as records_v2,
           (select count(*)::int from tenant.record_index where tenant_id = $1::uuid) as index,
           (select count(*)::int from tenant.record_index_v2 where tenant_id = $1::uuid) as index_v2,
           (select array_agg(id::text order by id) from tenant.rt_sample
             where tenant_id = $1::uuid) as typed`,
      );
      // Every json record the store and insertRawRecord wrote, the deleted one included.
      const mine = [...p.ids, p.raw].sort();
      const [home, away] =
        p.layout === 'split' ? ['records_v2', 'records'] : ['records', 'records_v2'];
      expect(row?.[home as 'records'], home).toEqual(mine);
      expect(row?.[away as 'records'], away).toBeNull();
      // Two live records have a number: their entries are in the layout's index table only.
      const [index, unused] =
        p.layout === 'split' ? [row?.index_v2, row?.index] : [row?.index, row?.index_v2];
      expect(index).toBe(2);
      expect(unused).toBe(0);
      // The typed table is the same in both layouts.
      expect(row?.typed).toEqual([p.typed]);
    });
  });
});

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Subplans Removed'?: number;
  Plans?: PlanNode[];
}

/** Every node of a plan. */
function nodesOf(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(nodesOf)];
}

/** The plan of `s` in the split tenant, as the client role with its row security. */
async function planOf(p: Pinned, s: Sent): Promise<PlanNode[]> {
  const [row] = await p.db.read((tx) =>
    tx.query<{ 'QUERY PLAN': unknown }>(`explain (format json) ${s.text}`, s.params),
  );
  const raw = row?.['QUERY PLAN'];
  const plan = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { Plan: PlanNode }[];
  return nodesOf((plan[0] as { Plan: PlanNode }).Plan);
}

const PART = /^(records_v2|record_index_v2)_p\d\d$/;

/** Each scan of a split table reaches the tenant's one part: the other 31 are removed. */
function expectOnePart(nodes: PlanNode[], own: Record<string, string>): void {
  const parts = nodes.filter((n) => PART.test(n['Relation Name'] ?? ''));
  expect(parts.length, 'the statement reads a split table').toBeGreaterThan(0);
  for (const n of parts) {
    const table = (n['Relation Name'] as string).replace(/_p\d\d$/, '');
    expect(n['Relation Name'], table).toBe(own[table]);
  }
  for (const n of nodes) {
    if (!/Append/.test(n['Node Type'])) continue;
    const children = (n.Plans ?? []).filter((c) => PART.test(c['Relation Name'] ?? ''));
    if (children.length === 0) continue;
    // An append over parts: one left, the 31 others pruned once the tenant is known. (A part
    // chosen when the statement is planned, by a tenant condition, is scanned without one.)
    expect(n.Plans).toHaveLength(1);
    expect(n['Subplans Removed']).toBe(31);
  }
}

describe('one part per statement in the split tenant', () => {
  let own: Record<string, string>;
  beforeAll(async () => {
    const p = pinned.split;
    const [row] = await asMigrator<{ records_v2: string; record_index_v2: string }>(
      p.tenantId,
      `select
         (select c.relname::text from tenant.records_v2 r join pg_class c on c.oid = r.tableoid
           where r.tenant_id = $1::uuid limit 1) as records_v2,
         (select c.relname::text from tenant.record_index_v2 i join pg_class c on c.oid = i.tableoid
           where i.tenant_id = $1::uuid limit 1) as record_index_v2`,
    );
    own = {
      records_v2: row?.records_v2 as string,
      record_index_v2: row?.record_index_v2 as string,
    };
    expect(own.records_v2).toMatch(/^records_v2_p\d\d$/);
    expect(own.record_index_v2).toMatch(/^record_index_v2_p\d\d$/);
  });

  /** The statements of one call of the split tenant's store that name a split table. */
  async function statementsOf(call: (store: RecordStore) => Promise<unknown>): Promise<Sent[]> {
    const rec = recording(pinned.split.db);
    const store = createRecordStore({
      db: rec.db,
      schema: VIEW,
      policy: systemPolicy(),
      actor: ACTOR,
    });
    await call(store);
    const named = rec.sent.filter((s) => /records_v2|record_index_v2/.test(s.text));
    expect(named.length).toBeGreaterThan(0);
    return named;
  }

  it.each([
    [
      'list (scan)',
      (s: RecordStore) => s.list({ typeId: JSON_TYPE.id, sort: [{ field: TEXT, dir: 'asc' }] }),
    ],
    ['list (lookup)', (s: RecordStore) => s.list({ typeId: JSON_TYPE.id, filter: eqNumber(10) })],
    ['get', (s: RecordStore) => s.get(JSON_TYPE.id, pinned.split.ids[0] as string)],
    [
      'totals',
      (s: RecordStore) =>
        s.totals({
          typeId: JSON_TYPE.id,
          groupBy: { field: TEXT },
          measures: [{ fn: 'count' }, { fn: 'sum', field: NUMBER }],
        }),
    ],
    ['labels', (s: RecordStore) => s.labels(JSON_TYPE.id, pinned.split.ids)],
    ['getMany', (s: RecordStore) => s.getMany(JSON_TYPE.id, pinned.split.ids)],
  ] as const)('%s', async (_name, call) => {
    for (const s of await statementsOf(call)) {
      expectOnePart(await planOf(pinned.split, s), own);
    }
  });
});
