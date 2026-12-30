// The statements a `list` call sends (design §2.3 fork 5, step T01BS05): through a wrapped
// `TenantDb` that records every statement, each plan is shown to send one statement per attempt
// (the lookup, the walk at each size), and the scan only when the index cannot answer. An attempt
// statement holds the boundary, the candidates and the rows; its row part is the scan's page
// statement (type, `deleted_at`, filter, read conditions, keyset, full order) with candidate
// conditions added; its index part names the tenant, the type, the field and `<col> is not null`,
// so the partial indexes of 0111 serve it; no candidate id is ever a parameter.
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type ListQuery,
  type ListResult,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import {
  type IndexPlanCounts,
  type IndexPlanLimits,
  indexPlanCounts,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../src/store/index-plan.ts';
import { systemPolicy } from '../src/system.ts';
import {
  insertRawRecord,
  recordTablesOf,
  sampleSchema,
  testIndexTable,
  testRecordTable,
} from '../src/testing.ts';
import { STORAGES, sampleType, valuesById } from './contract/support.ts';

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

const COUNT = 240;
const fixedId = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const USER = fixedId(0xa001);
const OTHER = fixedId(0xa002);
const DATES = ['2026-01-05', '2026-02-05', '2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05'];
const OPTIONS = ['todo', 'doing', 'done'];
const NOW = new Date('2026-07-01T00:00:00.000Z');

/**
 * The kinds of statement a `list` call sends. `count` is the live count the guard reads before a
 * scan of a list that names a custom field (records.md §6.13, step T02BS14); below 25,000 records
 * it changes nothing else.
 */
type Kind = 'settings' | 'state' | 'count' | 'lookup' | 'walk' | 'scan';
interface Sent {
  text: string;
  params: unknown[];
}
const kindOf = (text: string): Kind => {
  if (text.startsWith('select set_config(')) return 'settings';
  if (text.includes('tenant.record_index_fields')) return 'state';
  if (text.includes('tenant.record_counts')) return 'count';
  if (text.includes('plan_probe')) return 'lookup';
  if (text.includes('plan_head')) return 'walk';
  return 'scan';
};

/** A `TenantDb` that records the text and parameters of every statement sent through it. */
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
            query: (text, params = []) => {
              sent.push({ text, params: [...params] });
              return tx.query(text, params);
            },
          }),
        ),
    },
  };
}

/** The sample schema with every field of every type flagged `indexed`. */
function flaggedView(): SchemaView {
  return {
    types: sampleSchema().types.map((t) => ({
      ...t,
      fields: t.fields.map((f) => ({ ...f, indexed: true })),
    })),
  };
}

const ZERO: IndexPlanCounts = {
  lookup: 0,
  walk1: 0,
  walk2: 0,
  scan: 0,
  walkTooFew: 0,
  walkTooSpread: 0,
  walkNotFilled: 0,
  native: 0,
};
const countsSince = (before: IndexPlanCounts): Partial<IndexPlanCounts> => {
  const now = indexPlanCounts();
  const out: Partial<IndexPlanCounts> = {};
  for (const k of Object.keys(ZERO) as (keyof IndexPlanCounts)[]) {
    if (now[k] !== before[k]) out[k] = now[k] - before[k];
  }
  return out;
};

/**
 * The page statement of a scan: its inner conditions, its order and the reference of its limit.
 * An attempt's row part must hold them unchanged.
 */
function pageParts(scan: string): { where: string; order: string; limit: string } {
  const m =
    /from unnest\(array\(select r\.id from \S+ r where (.*) order by (.*) limit (\$\d+)\)\) with ordinality as p\(id, plan_pos\) cross join lateral \(select .* where r\.type_id = \$1::uuid and r\.id = p\.id offset 0\) x order by p\.plan_pos$/s.exec(
      scan,
    );
  if (!m) throw new Error(`not a page statement: ${scan}`);
  return { where: m[1] as string, order: m[2] as string, limit: m[3] as string };
}

/** Every index-table part of an attempt names tenant, type, field and `<col> is not null`. */
function expectIndexConditions(s: Sent, tenantId: string, type: RecordTypeDef): void {
  const parts = s.text.split(`from ${testIndexTable()} i where `).slice(1);
  expect(parts.length, 'the attempt reads the index').toBeGreaterThan(0);
  const fieldIds = new Set(type.fields.map((f) => f.id));
  for (const part of parts) {
    const m =
      /^i\.tenant_id = \$(\d+)::uuid and i\.type_id = \$1::uuid and i\.field_id = \$(\d+)::uuid and i\.(v_num|v_date|v_time|v_text|v_id) is not null/.exec(
        part,
      );
    expect(m, `index conditions of: ${part.slice(0, 160)}`).not.toBeNull();
    expect(s.params[Number(m?.[1]) - 1]).toBe(tenantId);
    expect(fieldIds.has(s.params[Number(m?.[2]) - 1] as string)).toBe(true);
  }
  expect(s.params[0]).toBe(type.id);
}

/** The index names of the plan of `s`, run as `erp_admin` with sequential scans discouraged. */
/**
 * The name an index has on `tenant.record_index`: a plan on `record_index_v2` names the index of
 * one of its 32 parts (`record_index_v2_p07_tenant_id_type_id_field_id_v_num_record_idx`), which
 * is the part's copy of `record_index_v_num_idx`.
 */
function logicalIndex(name: string): string {
  const m =
    /^record_index_v2_p\d\d_(?:tenant_id_type_id_field_id_(v_[a-z]+)_rec[a-z_]*|(pkey))$/.exec(
      name,
    );
  return m ? `record_index_${m[1] ?? m[2]}${m[1] ? '_idx' : ''}` : name;
}

async function indexesOf(tenantId: string, s: Sent): Promise<string[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query('set local enable_seqscan = off');
      const [row] = await c.query<{ 'QUERY PLAN': unknown }>(
        `explain (format json) ${s.text}`,
        s.params,
      );
      const plan = JSON.stringify(row?.['QUERY PLAN']);
      return [...plan.matchAll(/"Index Name":"([a-z0-9_]+)"/g)].map((m) =>
        logicalIndex(m[1] as string),
      );
    } finally {
      await c.query('rollback');
    }
  });
}

vi.stubEnv('RECORD_INDEX', '');

afterEach(() => {
  resetIndexPlanLimits();
  resetIndexPlanCounts();
});

describe.each(STORAGES)('the statements of list on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let table: string;
  const type = sampleType(storage);
  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const ids = new Set<string>();
  const restricted = (): AccessPolicy => ({
    types: {
      [type.id]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: {
              op: 'or',
              args: [
                { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
                { op: 'eq', left: { field: f('choice') }, right: { value: 'done' } },
              ],
            },
          },
        },
        create: { allow: true },
        update: { allow: true },
        delete: { allow: true },
        hidden: [f('reference')],
        readonly: [],
      },
    },
  });
  /** A store over the recording db; `sent` holds what its calls sent. */
  const storeOf = (policy: AccessPolicy = systemPolicy()) => {
    const rec = recording(db);
    const store = createRecordStore({
      db: rec.db,
      schema: flaggedView(),
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.index-plan-statements' },
      now: () => NOW,
    });
    return { store, sent: rec.sent };
  };
  const q = (query: Omit<ListQuery, 'typeId'>): ListQuery => ({ typeId: type.id, ...query });

  beforeAll(async () => {
    // The statements on the record index, which only the types of the shared record table have.
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    // The record table of the tenant's layout; a typed type keeps its own table.
    table = type.storage === 'json' ? (await recordTablesOf(db)).records : `tenant."${type.table}"`;
    // Ready entries and state rows of the six supported fields, written by insertRawRecord.
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '1');
    try {
      const recordIds = Array.from({ length: COUNT }, () => newId()).sort();
      for (let i = 0; i < COUNT; i++) {
        const values: Record<string, unknown> = {
          text: i % 10 === 0 ? 'tenth' : i % 60 === 7 ? 'rare' : 'word',
          date: DATES[i % DATES.length],
          date_time: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
          choice: OPTIONS[i % OPTIONS.length],
          user: i % 2 === 0 ? USER : OTHER,
        };
        if (i % 17 !== 0) values.number = i % 24;
        const id = recordIds[i] as string;
        const deleted = i % 23 === 0;
        await insertRawRecord(db, type.id, valuesById(type, values), {
          id,
          createdAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
          ownerId: i % 3 === 0 ? USER : OTHER,
          ...(deleted ? { deletedAt: NOW.toISOString() } : {}),
        });
        ids.add(id);
      }
    } finally {
      vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    }
    // `user` is flagged but has no state row: no plan may use it.
    await commitChange(db, {
      actor: { userId: null, staffId: null, requestId: 'test.index-plan-statements' },
      action: 'test.index_plan_statements',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `delete from tenant.record_index_fields where tenant_id = $1::uuid and type_id = $2::uuid
              and field_id = $3::uuid`,
          [tenant.tenantId, type.id, f('user')],
        );
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.index_plan_statements', payload: {} }],
    });
    // Fresh planner statistics, as a table of real size has: with none, PostgreSQL guesses one
    // row per scan and any index looks as cheap as another. The sample covers the whole table and
    // the list of common values holds every tenant: the shared test database keeps the rows of
    // every earlier run, and with the default sample of 30,000 rows this tenant's rows were
    // sometimes left out, so PostgreSQL guessed one row for it and chose the primary key.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('set default_statistics_target = 10000');
      await c.query(`analyze ${testRecordTable()}, tenant.rt_sample, ${testIndexTable()}`);
    });
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  interface Call {
    result: ListResult;
    sent: Sent[];
    kinds: Kind[];
    counts: Partial<IndexPlanCounts>;
    /** The scan statement of the same call with `RECORD_INDEX=off`. */
    off: Sent;
  }
  /**
   * One `list` call with the index under `limits`, and the same call with `RECORD_INDEX=off`; the
   * results must be equal and no statement may carry a record id other than the cursor's.
   */
  async function call(
    query: ListQuery,
    limits: Partial<IndexPlanLimits>,
    policy?: AccessPolicy,
  ): Promise<Call> {
    setIndexPlanLimits(limits);
    const offStore = storeOf(policy);
    const prior = process.env.RECORD_INDEX;
    process.env.RECORD_INDEX = 'off';
    let offResult: ListResult;
    try {
      offResult = await offStore.store.list(query);
    } finally {
      process.env.RECORD_INDEX = prior;
    }
    expect(offStore.sent.map((s) => kindOf(s.text))).toEqual(['settings', 'count', 'scan']);
    const { store, sent } = storeOf(policy);
    const before = indexPlanCounts();
    const result = await store.list(query);
    const counts = countsSince(before);
    expect(result).toEqual(offResult);

    const cursorId = query.cursor
      ? (JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')) as { id: string }).id
      : null;
    for (const s of sent) {
      for (const p of s.params) {
        const text = typeof p === 'string' ? p : JSON.stringify(p);
        for (const id of ids) {
          if (id !== cursorId)
            expect(text.includes(id), 'a candidate id as a parameter').toBe(false);
        }
      }
    }
    return {
      result,
      sent,
      kinds: sent.map((s) => kindOf(s.text)),
      counts,
      off: offStore.sent.find((s) => kindOf(s.text) === 'scan') as Sent,
    };
  }

  /** Each attempt keeps the scan's page statement and names the index conditions. */
  function expectAttempts(c: Call): void {
    const page = pageParts(c.off.text);
    const attempts = c.sent.filter((s) => ['lookup', 'walk'].includes(kindOf(s.text)));
    expect(attempts.length).toBeGreaterThan(0);
    for (const s of attempts) {
      // The candidates are ids of the index; each record is read from its table by its id, and
      // the whole condition of the page is tested on it, before the page is cut. In the order of
      // the ids alone the candidates are sorted, only those after the cursor go in, and `c.n` is
      // that order.
      const byId = page.order === 'r.id asc';
      const from =
        /unnest\(array\((?:select r\.id from \()?select (plan_\w+)\.record_id from \1(?:\) as r\(id\) where (r\.id > \$\d+::uuid))?( order by 1)?\)\) with ordinality as c\(id, n\) cross join lateral \(select r\.\* from (\S+) r where r\.id = c\.id offset 0\) r where /.exec(
          s.text,
        );
      const after = byId ? /(?<= and )r\.id > \$\d+::uuid/.exec(page.where)?.[0] : undefined;
      expect(from?.slice(2)).toEqual([after, byId ? ' order by 1' : undefined, table]);
      const rest = s.text.slice((from?.index ?? 0) + (from?.[0].length ?? 0));
      expect(rest.startsWith(`${page.where} and `)).toBe(true);
      expect(rest).toContain(` order by ${byId ? 'c.n' : page.order} limit ${page.limit}))`);
      expect(s.text).toContain(`from ${table} r where r.type_id = $1::uuid and r.id = p.id`);
      expect(s.params.slice(0, c.off.params.length)).toEqual(c.off.params);
      expectIndexConditions(s, tenant.tenantId, type);
    }
    // A scan sent after the attempts is the scan's statement, unchanged.
    for (const s of c.sent.filter((x) => kindOf(x.text) === 'scan')) expect(s).toEqual(c.off);
  }

  const eq = (key: string, value: string | number) => ({
    v: 1 as const,
    root: { op: 'eq' as const, left: { field: f(key) }, right: { value } },
  });
  /**
   * A filter on `text` the index cannot serve: `text` is kept by the index since T02BS12, so an
   * `eq` on it would be a lookup; `startsWith` matches the same records here.
   */
  const starts = (key: string, value: string) => ({
    v: 1 as const,
    root: { op: 'startsWith' as const, left: { field: f(key) }, right: { value } },
  });

  it('with RECORD_INDEX=off or no usable field: the settings and the scan, no state row read', async () => {
    const offQuery = q({
      filter: eq('choice', 'doing'),
      sort: [{ field: f('number'), dir: 'asc' }],
    });
    const offStore = storeOf();
    process.env.RECORD_INDEX = 'off';
    const before = indexPlanCounts();
    try {
      await offStore.store.list(offQuery);
    } finally {
      process.env.RECORD_INDEX = '';
    }
    expect(offStore.sent.map((s) => kindOf(s.text))).toEqual(['settings', 'count', 'scan']);
    expect(countsSince(before)).toEqual({ scan: 1 });

    const c = await call(q({ sort: [{ field: f('text'), dir: 'asc' }], limit: 10 }), {});
    expect(c.kinds).toEqual(['settings', 'count', 'scan']);
    expect(c.counts).toEqual({ scan: 1 });
    expect(c.sent.some((s) => s.text.includes('record_index'))).toBe(false);
  });

  it('a lookup is one statement', async () => {
    const c = await call(
      q({ filter: eq('choice', 'doing'), sort: [{ field: f('text'), dir: 'asc' }], limit: 10 }),
      { lookupMax: 1000 },
    );
    expect(c.kinds).toEqual(['settings', 'state', 'lookup']);
    expect(c.counts).toEqual({ lookup: 1 });
    expect(c.result.rows).toHaveLength(10);
    expectAttempts(c);
    const indexes = await indexesOf(tenant.tenantId, c.sent[2] as Sent);
    expect(indexes).toContain('record_index_v_text_idx');
  });

  it('a lookup with too many entries, then the walk: one statement each', async () => {
    const filter = {
      v: 1 as const,
      root: {
        op: 'in' as const,
        left: { field: f('choice') },
        right: [{ value: 'todo' }, { value: 'doing' }],
      },
    };
    const c = await call(q({ filter, sort: [{ field: f('number'), dir: 'asc' }], limit: 5 }), {
      lookupMax: 20,
      walkSizes: [40, 200],
    });
    expect(c.kinds).toEqual(['settings', 'state', 'lookup', 'walk']);
    expect(c.counts).toEqual({ walk1: 1 });
    expectAttempts(c);
  });

  it('a walk at the first size is one statement, with and without a cursor', async () => {
    const query = q({ sort: [{ field: f('number'), dir: 'desc' }], limit: 7 });
    const limits = { walkSizes: [30, 100] as [number, number] };
    const first = await call(query, limits);
    expect(first.kinds).toEqual(['settings', 'state', 'walk']);
    expect(first.counts).toEqual({ walk1: 1 });
    expectAttempts(first);
    const cursor = first.result.nextCursor as string;
    expect(cursor).not.toBeNull();
    const second = await call({ ...query, cursor }, limits);
    expect(second.kinds).toEqual(['settings', 'state', 'walk']);
    expect(second.counts).toEqual({ walk1: 1 });
    expectAttempts(second);
    const indexes = await indexesOf(tenant.tenantId, second.sent[2] as Sent);
    expect(indexes).toContain('record_index_v_num_idx');
    expect(
      indexes.filter((i) => i.startsWith('record_index') && i !== 'record_index_v_num_idx'),
    ).toEqual([]);

    // Two sort keys: the walk counts from the start of the cursor's group.
    const two = q({
      sort: [
        { field: f('date'), dir: 'asc' },
        { field: f('date_time'), dir: 'desc' },
      ],
      limit: 9,
    });
    const a = await call(two, { walkSizes: [60, 200] });
    expect(a.kinds).toEqual(['settings', 'state', 'walk']);
    const b = await call(
      { ...two, cursor: a.result.nextCursor as string },
      { walkSizes: [60, 200] },
    );
    expect(b.kinds).toEqual(['settings', 'state', 'walk']);
    expectAttempts(b);
  });

  it('a walk at the second size sends two attempts', async () => {
    const c = await call(
      q({
        filter: starts('text', 'tenth'),
        sort: [{ field: f('date_time'), dir: 'asc' }],
        limit: 5,
      }),
      { walkSizes: [10, 100] },
    );
    expect(c.kinds).toEqual(['settings', 'state', 'walk', 'walk']);
    expect(c.counts).toEqual({ walk2: 1 });
    expectAttempts(c);
    const indexes = await indexesOf(tenant.tenantId, c.sent[3] as Sent);
    expect(indexes).toContain('record_index_v_time_idx');
  });

  it('a walk that falls back: the attempts, then the scan', async () => {
    const tooFew = await call(
      q({
        filter: starts('text', 'rare'),
        sort: [{ field: f('date_time'), dir: 'asc' }],
        limit: 5,
      }),
      { walkSizes: [10, 20] },
    );
    expect(tooFew.kinds).toEqual(['settings', 'state', 'walk', 'walk', 'count', 'scan']);
    expect(tooFew.counts).toEqual({ scan: 1, walkTooFew: 1 });
    expectAttempts(tooFew);

    const spread = await call(q({ sort: [{ field: f('date'), dir: 'asc' }], limit: 5 }), {
      walkSizes: [5, 20],
      spreadFactor: 2,
    });
    expect(spread.kinds).toEqual(['settings', 'state', 'walk', 'count', 'scan']);
    expect(spread.counts).toEqual({ scan: 1, walkTooSpread: 1 });
    expectAttempts(spread);

    const notFilled = await call(
      q({ filter: starts('text', 'tenth'), sort: [{ field: f('number'), dir: 'asc' }], limit: 50 }),
      { walkSizes: [1000, 2000] },
    );
    expect(notFilled.kinds).toEqual(['settings', 'state', 'walk', 'count', 'scan']);
    expect(notFilled.counts).toEqual({ scan: 1, walkNotFilled: 1 });
    expectAttempts(notFilled);
  });

  it('a range is a lookup of one statement over the range of the entries', async () => {
    const range = (key: string, parts: [string, string | number][]) => ({
      v: 1 as const,
      root: {
        op: 'and' as const,
        args: parts.map(([op, value]) => ({
          op: op as 'gt',
          left: { field: f(key) },
          right: { value },
        })),
      },
    });
    const c = await call(
      q({
        filter: range('number', [
          ['gte', 3],
          ['lt', 6],
        ]),
        sort: [{ field: f('text'), dir: 'asc' }],
        limit: 10,
      }),
      { lookupMax: 1000 },
    );
    expect(c.kinds).toEqual(['settings', 'state', 'lookup']);
    expect(c.counts).toEqual({ lookup: 1 });
    expect(c.result.rows).toHaveLength(10);
    expectAttempts(c);
    const probe = c.sent[2] as Sent;
    expect(probe.text).toMatch(/i\.v_num >= \$\d+::numeric and i\.v_num < \$\d+::numeric limit/);
    expect(await indexesOf(tenant.tenantId, probe)).toContain('record_index_v_num_idx');

    // A date range with the literal on the left (`'2026-03-05' <= date`), open at the top.
    const dates = await call(
      q({
        filter: {
          v: 1,
          root: { op: 'lte', left: { value: '2026-03-05' }, right: { field: f('date') } },
        },
        limit: 5,
      }),
      { lookupMax: 1000 },
    );
    expect(dates.kinds).toEqual(['settings', 'state', 'lookup']);
    expect((dates.sent[2] as Sent).text).toMatch(/i\.v_date >= \$\d+::date limit/);
    expectAttempts(dates);

    // More entries in the range than `lookupMax`: the walk, then nothing else.
    const wide = await call(
      q({
        filter: range('date_time', [['gt', '2026-01-01T00:10:00.000Z']]),
        sort: [{ field: f('number'), dir: 'asc' }],
        limit: 5,
      }),
      { lookupMax: 20, walkSizes: [40, 200] },
    );
    expect(wide.kinds).toEqual(['settings', 'state', 'lookup', 'walk']);
    expect(wide.counts).toEqual({ walk1: 1 });
    expectAttempts(wide);
  });

  it('a text lookup compares the first 200 characters, and text never walks', async () => {
    const c = await call(
      q({
        filter: {
          v: 1,
          root: {
            op: 'in',
            left: { field: f('text') },
            right: [{ value: 'rare' }, { value: `${'r'.repeat(200)}tail` }],
          },
        },
        sort: [{ field: f('date'), dir: 'asc' }],
        limit: 3,
      }),
      { lookupMax: 1000 },
    );
    expect(c.kinds).toEqual(['settings', 'state', 'lookup']);
    expect(c.counts).toEqual({ lookup: 1 });
    expect(c.result.rows.length).toBeGreaterThan(0);
    expectAttempts(c);
    expect((c.sent[2] as Sent).text).toContain('i.v_text = any(array(select left(v::text, 200)');
    expect(await indexesOf(tenant.tenantId, c.sent[2] as Sent)).toContain(
      'record_index_v_text_idx',
    );
    // Sorting by a ready text field is the scan.
    const sorted = await call(q({ sort: [{ field: f('text'), dir: 'desc' }], limit: 5 }), {});
    expect(sorted.kinds).toEqual(['settings', 'count', 'scan']);
  });

  it('a field without a ready state row is not used', async () => {
    const c = await call(q({ filter: eq('user', OTHER), limit: 20 }), {});
    expect(c.kinds).toEqual(['settings', 'state', 'count', 'scan']);
    expect(c.counts).toEqual({ scan: 1 });
  });

  it('a cursor with an empty sort value is answered by the scan', async () => {
    const query = q({ sort: [{ field: f('number'), dir: 'asc' }], limit: 20 });
    let cursor: string | null = null;
    let emptyCursor: string | null = null;
    // Page on to the records without a number, which sort last.
    for (let page = 0; page < 20 && emptyCursor === null; page++) {
      const c: Call = await call(cursor ? { ...query, cursor } : query, {});
      expect(c.kinds.slice(0, 3)).toEqual(['settings', 'state', 'walk']);
      if (!c.result.nextCursor) break;
      cursor = c.result.nextCursor;
      if (!Object.hasOwn(c.result.rows.at(-1)?.values ?? {}, f('number'))) emptyCursor = cursor;
    }
    expect(emptyCursor, 'a page that ends on a record without a number').not.toBeNull();
    const c = await call({ ...query, cursor: emptyCursor as string }, {});
    expect(c.kinds).toEqual(['settings', 'count', 'scan']);
    expect(c.counts).toEqual({ scan: 1 });
    expect(c.result.rows.length).toBeGreaterThan(0);
  });

  it('with a read condition and a hidden field, the attempt keeps the read condition', async () => {
    const policy = restricted();
    const c = await call(
      q({ sort: [{ field: f('number'), dir: 'asc' }], limit: 8 }),
      { walkSizes: [40, 200] },
      policy,
    );
    expect(c.kinds).toEqual(['settings', 'state', 'walk']);
    expect(c.counts).toEqual({ walk1: 1 });
    expectAttempts(c);
    expect(pageParts(c.off.text).where).toContain('r.owner_id');
    for (const row of c.result.rows) expect(Object.hasOwn(row.values, f('reference'))).toBe(false);
    const l = await call(q({ filter: eq('choice', 'done'), limit: 8 }), {}, policy);
    expect(l.kinds).toEqual(['settings', 'state', 'lookup']);
    expectAttempts(l);
  });
});
