// TS10BS15: a list on a json type whose records moved to a generated table of their own finds its
// page through that table's indexes and never through the shared record index
// (docs/design/part-33.md 2.9; docs/contracts/records.md §1.10, §6.13). On the target `moved`
// (support.ts). The statements explained here are those the store sends, in the store's own
// transaction, as `erp_client` under forced row security: a value is the condition of an index only
// when its comparison is leakproof, and the name of the index in a plan does not tell
// (docs/DECISIONS.md, TS10B plan).
import { randomBytes } from 'node:crypto';
import type { TenantDb, TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { generatedTableName } from '../../../db/src/generated/plan.ts';
import { movedPlatformRow } from '../../../db/test/generated/support.ts';
import {
  type AccessPolicy,
  countLiveByType,
  ensureRecordIndexFields,
  fieldsWithValues,
  fillRecordIndex,
  fillSlice,
  type ListQuery,
  planList,
  type RecordStore,
  type RecordTypeDef,
  recalcComputed,
  recordTables,
  requestFields,
  type SchemaView,
  type Sort,
  suggestIndex,
  untouchedSince,
} from '../../src/index.ts';
import { columnsOf } from '../../src/move/columns.ts';
import { tableOf } from '../../src/store/get.ts';
import { resetGuardLimits, setGuardLimits } from '../../src/store/guard.ts';
import {
  type IndexPlanCounts,
  indexPlanCounts,
  readyIndexFields,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../../src/store/index-plan.ts';
import { insertRawRecord, insertRawRecords } from '../../src/testing.ts';
import { write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  cmp,
  col,
  contextOf,
  emptyShared,
  expr,
  fid,
  fillIndex,
  jsonType,
  moveType,
  newTenant,
  rawRows,
  rules,
  runPhase,
  SHARED,
  setComputedReady,
  setState,
  storeOf,
  vals,
  when,
} from './support.ts';

cleanUpAfterAll();
vi.stubEnv('RECORD_INDEX', '');
afterAll(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  resetIndexPlanLimits();
  resetIndexPlanCounts();
  resetGuardLimits();
});

// ---------- what the store sends ----------

interface PlanNode {
  'Node Type': string;
  Alias?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  'Recheck Cond'?: string;
  Filter?: string;
  'Sort Key'?: string[];
  'Actual Rows': number;
  'Actual Loops': number;
  'Rows Removed by Filter'?: number;
  'Heap Fetches'?: number;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Plans?: PlanNode[];
}
interface Sent {
  text: string;
  params: unknown[];
  plan?: PlanNode;
}
const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/** A handle that keeps every statement of a read, and with `explain` the plan it ran with. */
function watching(db: TenantDb, explain = false): { db: TenantDb; sent: Sent[]; roles: string[] } {
  const sent: Sent[] = [];
  const roles: string[] = [];
  return {
    sent,
    roles,
    db: {
      ...db,
      read: (fn) =>
        db.read((tx) =>
          fn({
            ...tx,
            query: async (text: string, params: unknown[] = []) => {
              const one: Sent = { text, params: [...params] };
              sent.push(one);
              if (explain && / limit \$\d+/.test(text)) {
                const [who] = await tx.query<{ role: string }>('select current_user::text as role');
                roles.push(who?.role ?? '');
                const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
                  `explain (analyze, buffers, format json) ${text}`,
                  params,
                );
                const plan = row?.['QUERY PLAN'][0]?.Plan;
                if (plan) one.plan = plan;
              }
              return tx.query(text, params);
            },
          } as TenantReadTx),
        ),
    } as TenantDb,
  };
}

/**
 * The scans over the entries of a plan: the alias `i`, or `i_1` for the ordered entries of a number
 * inside their own subquery; with the index scan under a bitmap one.
 */
interface EntryScan {
  kind: string;
  index: string;
  cond: string;
  filter: string;
  /** The entries it read, kept or not. */
  entries: number;
  pages: number;
  heapFetches: number | undefined;
}
function entryScans(sent: readonly Sent[]): EntryScan[] {
  return sent
    .flatMap((s) => (s.plan ? nodesOf(s.plan) : []))
    .filter((n) => /^i(_\d+)?$/.test(n.Alias ?? '') && n['Node Type'] !== 'Subquery Scan')
    .map((n) => {
      const all = nodesOf(n).filter((x) => x['Index Name'] !== undefined);
      return {
        kind: n['Node Type'],
        index: all.map((x) => x['Index Name']).join(),
        cond: all.map((x) => x['Index Cond'] ?? '').join(' '),
        filter: n.Filter ?? '',
        entries: (n['Actual Rows'] + (n['Rows Removed by Filter'] ?? 0)) * n['Actual Loops'],
        pages: (n['Shared Hit Blocks'] ?? 0) + (n['Shared Read Blocks'] ?? 0),
        heapFetches: n['Heap Fetches'],
      };
    });
}
/** The most rows one node of the plans handled over all its loops, kept or thrown away. */
const mostRows = (sent: readonly Sent[]): number =>
  Math.max(
    ...sent
      .flatMap((s) => (s.plan ? nodesOf(s.plan) : []))
      .map((n) => (n['Actual Rows'] + (n['Rows Removed by Filter'] ?? 0)) * n['Actual Loops']),
  );
const sumPages = (scans: readonly EntryScan[]): number => scans.reduce((n, s) => n + s.pages, 0);

const escaped = (text: string): string => text.replace(/[()]/g, '\\$&');
/** A comparison of `value` (as a plan writes it) with one of the operators. */
const compares = (value: string, operators: string): RegExp =>
  new RegExp(`${escaped(value)}\\)?(::text)?( COLLATE "C")?\\)? (${operators}) `);

/** What `run` counted. */
async function counted(run: () => Promise<unknown>): Promise<Partial<IndexPlanCounts>> {
  resetIndexPlanCounts();
  await run();
  return Object.fromEntries(Object.entries(indexPlanCounts()).filter(([, n]) => n !== 0));
}

/** The ids of every page of a list, one after the other. */
async function walkIds(store: RecordStore, q: ListQuery, most = 500): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < most; page++) {
    const got: Awaited<ReturnType<RecordStore['list']>> = await store.list({
      ...q,
      ...(cursor ? { cursor } : {}),
    });
    ids.push(...got.rows.map((r) => r.id));
    cursor = got.nextCursor;
    if (cursor === null) return ids;
  }
  throw new Error('the list does not end');
}

/** What a refusal says; undefined without one. */
async function refusal(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
    return undefined;
  } catch (e) {
    const { code, field } = e as { code?: string; field?: string };
    if (code === undefined) throw e;
    return field === undefined ? { code } : { code, field };
  }
}

const eqs = (field: string, value: unknown) => expr(cmp('eq', field, value));
const isIn = (field: string, values: readonly unknown[]) =>
  expr({ op: 'in', left: { field }, right: values.map((value) => ({ value })) });
const and = (...args: unknown[]) => expr({ op: 'and', args });
const by = (field: string, dir: 'asc' | 'desc'): Sort[] => [{ field, dir }];

/** The live count of the type, as the job `records.counts` writes it. */
const setLiveCount = (db: TenantDb, type: RecordTypeDef, n: number): Promise<unknown> =>
  asMigrator(db, (c) =>
    c.query(
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3::bigint, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [db.tenantId, type.id, String(n)],
    ),
  );

/** The column row of a field of a moved type written again with this state of its index. */
const setIndexState = (
  db: TenantDb,
  type: RecordTypeDef,
  key: string,
  states: readonly string[],
): Promise<unknown> =>
  asMigrator(db, async (c) => {
    await c.query('begin');
    const where = 'where type_id = $1::uuid and field_id = $2::uuid';
    const of = [type.id, fid(type, key)];
    const [row] = await c.query<{ row: Record<string, unknown> }>(
      `delete from tenant.record_type_columns c ${where} returning to_jsonb(c) as row`,
      of,
    );
    const [first, ...rest] = states;
    await c.query(
      `insert into tenant.record_type_columns
       select (jsonb_populate_record(null::tenant.record_type_columns, $1::jsonb)).*`,
      [JSON.stringify({ ...row?.row, index_state: first })],
    );
    for (const state of rest) {
      await c.query(`update tenant.record_type_columns set index_state = $3 ${where}`, [
        ...of,
        state,
      ]);
    }
    await c.query('commit');
  });

/** Every row of the shared index and of its state rows for a type. */
const sharedIndex = (db: TenantDb, type: RecordTypeDef): Promise<unknown[]> =>
  asMigrator(db, async (c) => [
    ...(await c.query(
      `select to_jsonb(i) as row from tenant.record_index_v2 i
        where i.tenant_id = $1::uuid and i.type_id = $2::uuid order by i.record_id, i.field_id`,
      [db.tenantId, type.id],
    )),
    ...(await c.query(
      `select to_jsonb(s) as row from tenant.record_index_fields s
        where s.tenant_id = $1::uuid and s.type_id = $2::uuid order by s.field_id`,
      [db.tenantId, type.id],
    )),
  ]);

// ---------- 20,000 records ----------

const RECORDS = 20_000;
const REFS = Array.from({ length: 5_000 }, () => newId());
const PEOPLE = Array.from({ length: 4_000 }, () => newId());
const UNITS = Array.from({ length: 200 }, () => newId());
const COMPANIES = Array.from({ length: 200 }, () => newId());
const SELF = newId();
const STATUS = ['new', 'open', 'held', 'won', 'lost'];
const flagged = { indexed: true };
const wide: RecordTypeDef = {
  ...jsonType('wide', [
    ['label', 'text', flagged],
    ['email', 'email', flagged],
    ['phone', 'phone', flagged],
    ['url', 'url', flagged],
    ['status', 'choice', { ...flagged, options: STATUS.map((id) => ({ id })) }],
    ['city', 'text', flagged],
    ['amount', 'number', flagged],
    ['price', 'money', flagged],
    ['day', 'date', flagged],
    ['moment', 'dateTime', flagged],
    ['parent', 'reference', { ...flagged, targetTypeId: SELF }],
    ['person', 'user', flagged],
    ['unit', 'orgUnit', flagged],
    ['company', 'legalEntity', flagged],
    ['double', 'number', { ...flagged, computed: { formula: 'amount * 2' } }],
    ['shout', 'text', { ...flagged, computed: { formula: 'label & "!"' } }],
    ['note', 'text'],
  ]),
  id: SELF,
};
const W = (key: string) => fid(wide, key);
const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
/** Two values of 2,000 characters that share the first 200. */
const LONG = ['a', 'b'].map(
  (end) => `https://example.test/${'x'.repeat(200)}${end.repeat(1_779)}`,
) as [string, string];
/**
 * 0 to `RECORDS - 1`, each once, in a mixed order that is the same in every run. Mixed by a sum it
 * would be too even: the pages of an index then split all at once, and how many it has says little.
 */
const MIXED = Array.from({ length: RECORDS }, (_, n) => n);
for (let n = RECORDS - 1, seed = 7; n > 0; n--) {
  seed = (seed * 48_271) % 2_147_483_647;
  const at = seed % (n + 1);
  [MIXED[n], MIXED[at]] = [MIXED[at] as number, MIXED[n] as number];
}
const wideValues = (n: number) => {
  const mixed = MIXED[n] as number;
  const amount = mixed + 0.25;
  return {
    label: `label ${n}`,
    email: `p${n}@example.test`,
    phone: `+31${pad(n, 9)}`,
    url: LONG[n - 100] ?? `https://example.test/${n}`,
    status: STATUS[n % STATUS.length],
    city: `city ${n % 5}`,
    amount,
    price: { amount: mixed * 100, currency: n % 3 === 0 ? 'USD' : 'EUR' },
    day: new Date(Date.UTC(2020, 0, 1 + (n % 2_000))).toISOString().slice(0, 10),
    moment: new Date(Date.UTC(2020, 0, 1, 0, n)).toISOString(),
    parent: REFS[n % REFS.length],
    person: PEOPLE[n % PEOPLE.length],
    unit: UNITS[n % UNITS.length],
    company: COMPANIES[n % COMPANIES.length],
    double: amount * 2,
    shout: `label ${n}!`,
    note: `note ${n % 4}`,
  };
};
const WIDE_IDS = Array.from({ length: RECORDS }, () => newId()).sort();
const momentOf = (n: number): string => wideValues(n).moment;
const dayOf = (n: number): string => wideValues(n).day;

/** `_i<n>` of a field in the table, or `_i<n>u` with `whole`. */
const indexOf = (table: string, key: string, whole = false): string => {
  const at = columnsOf(wide, { types: [wide] }).findIndex((c) => c.fieldId === W(key));
  return `${table}_i${at + 1}${whole ? 'u' : ''}`;
};

describe('a list on a moved type of 20,000 records', () => {
  let db: TenantDb;
  let table: string;
  const queries = {
    'number eq': { filter: eqs(W('amount'), 7.25) },
    'number in': { filter: isIn(W('amount'), [7.25, 8.25, 9.25]) },
    'number range': { filter: expr(cmp('gte', W('amount'), 19_900)) },
    'number walk': { sort: by(W('amount'), 'desc') },
    'number walk asc': { sort: by(W('amount'), 'asc') },
  } satisfies Record<string, Omit<ListQuery, 'typeId'>>;
  const sharedValues = {
    choice: { filter: eqs(W('status'), 'held') },
    text: { filter: eqs(W('city'), 'city 2') },
  } satisfies Record<string, Omit<ListQuery, 'typeId'>>;
  /** Lists of every kind of plan, some of many pages. */
  const paged: Record<string, Omit<ListQuery, 'typeId'>> = {
    'city by moment': { filter: eqs(W('city'), 'city 3'), sort: by(W('moment'), 'desc') },
    'amount range': { filter: expr(cmp('lt', W('amount'), 900)) },
    'note by day': { filter: and(cmp('eq', W('note'), 'note 1')), sort: by(W('day'), 'asc') },
    'unit by price': { filter: eqs(W('unit'), UNITS[7]), sort: by(W('price'), 'asc') },
  };
  const before: {
    scans: Record<string, EntryScan[]>;
    pages: Record<string, string[]>;
  } = { scans: {}, pages: {} };

  /** The statements of one list with their plans, and its first page. */
  const explained = async (q: Omit<ListQuery, 'typeId'>, policy?: AccessPolicy) => {
    const watched = watching(db, true);
    const page = await storeOf(watched.db, [wide], policy).list({
      typeId: wide.id,
      limit: 20,
      ...q,
    });
    expect(new Set(watched.roles)).toEqual(new Set(['erp_client']));
    return { sent: watched.sent, scans: entryScans(watched.sent), ids: page.rows.map((r) => r.id) };
  };
  const vacuum = (name: string): Promise<unknown> =>
    // `parallel 0`: the workers of the server are left to the tests beside this one.
    asMigrator(db, (c) => c.query(`vacuum (analyze, parallel 0) ${name}`));
  /** The part of a split table that holds the records of the tenant. */
  const partOf = async (name: string): Promise<string> => {
    const [row] = await asMigrator(db, (c) =>
      c.query<{ part: string }>(
        `select t.tableoid::regclass::text as part from tenant.${name} t
          where t.tenant_id = $1::uuid limit 1`,
        [db.tenantId],
      ),
    );
    return row?.part as string;
  };
  /**
   * `vacuum (analyze)` until a scan of the index reads no row of `name`: a page counts as visible
   * only when no older transaction of the database still runs, and other test files have some.
   */
  const settle = async (name: string, q: Omit<ListQuery, 'typeId'>): Promise<void> => {
    for (let round = 0; round < 60; round++) {
      await vacuum(name);
      const { scans } = await explained(q);
      if (scans.length > 0 && scans.every((s) => s.heapFetches === 0)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    const { scans } = await explained(q);
    throw new Error(`${name} is not read from its index alone: ${JSON.stringify(scans)}`);
  };
  const scansOfAll = async (): Promise<Record<string, EntryScan[]>> => {
    const out: Record<string, EntryScan[]> = {};
    for (const [name, q] of Object.entries(queries)) out[name] = (await explained(q)).scans;
    setIndexPlanLimits({ lookupMax: 1_000 });
    for (const [name, q] of Object.entries(sharedValues)) {
      // The lookup alone: it counts too many entries, and a scan follows.
      const { sent } = await explained(q);
      out[name] = entryScans(sent.filter((s) => s.text.includes('plan_probe')));
    }
    resetIndexPlanLimits();
    return out;
  };
  const pagesOfAll = async (): Promise<Record<string, string[]>> => {
    const out: Record<string, string[]> = {};
    for (const [name, q] of Object.entries(paged)) {
      out[name] = await walkIds(storeOf(db, [wide]), { typeId: wide.id, limit: 200, ...q });
    }
    return out;
  };

  beforeAll(async () => {
    db = await newTenant();
    await asMigrator(db, async (c) => {
      for (let at = 0; at < RECORDS; at += 2_000) {
        const rows = WIDE_IDS.slice(at, at + 2_000).map((id, i) => ({
          id,
          data: vals(wide, wideValues(at + i)),
        }));
        await c.query(
          `insert into tenant.${SHARED} (tenant_id, type_id, id, data)
           select $1::uuid, $2::uuid, v.id, v.data
             from jsonb_to_recordset($3::jsonb) as v(id uuid, data jsonb)`,
          [db.tenantId, wide.id, JSON.stringify(rows)],
        );
      }
    });
    await setComputedReady(db, wide, ['double', 'shout']);
    // Without statistics each page of the fill reads every record written so far.
    await vacuum(await partOf(SHARED));
    await fillIndex(db, { types: [wide] });
    await settle(await partOf('record_index_v2'), queries['number eq']);
    await vacuum(await partOf(SHARED));
    before.scans = await scansOfAll();
    before.pages = await pagesOfAll();
    table = await moveType(db, wide);
    await settle(`tenant."${table}"`, queries['number eq']);
  }, 600_000);

  it('a lookup on each kind but number has its value in the condition of the generated index', async () => {
    const seven = wideValues(7);
    const eight = wideValues(8);
    const at = (n: number) => WIDE_IDS[n] as string;
    const cases: {
      key: string;
      filter: NonNullable<ListQuery['filter']>;
      op: string;
      value?: string;
      whole?: boolean;
      found?: string[];
    }[] = [];
    for (const key of ['label', 'email', 'phone', 'url', 'status', 'shout'] as const) {
      const one = { key, op: '=', whole: true };
      cases.push({ ...one, filter: eqs(W(key), seven[key]) });
      cases.push({ ...one, filter: isIn(W(key), [seven[key], eight[key]]) });
      if (key === 'status') continue;
      Object.assign(cases.at(-2) ?? {}, { found: [at(7)] });
      Object.assign(cases.at(-1) ?? {}, { found: [at(7), at(8)] });
    }
    // With a value of more than 500 characters every value is compared by its md5.
    for (const filter of [eqs(W('url'), LONG[0]), isIn(W('url'), [LONG[0], seven.url])]) {
      const found = filter.root.op === 'eq' ? [at(100)] : [at(7), at(100)];
      cases.push({ key: 'url', filter, op: '=', value: `md5(${col(wide, 'url')})`, found });
    }
    for (const key of ['day', 'moment', 'parent', 'person', 'unit', 'company'] as const) {
      cases.push({ key, op: '=', filter: eqs(W(key), seven[key]) });
      cases.push({ key, op: '=', filter: isIn(W(key), [seven[key], eight[key]]) });
    }
    for (const [key, first, low, high] of [
      ['day', dayOf(3), dayOf(1_990), dayOf(1_995)],
      ['moment', momentOf(3), momentOf(1_990), momentOf(1_995)],
    ] as const) {
      cases.push({ key, op: '>=', filter: expr(cmp('gte', W(key), high)) });
      cases.push({ key, op: '<', filter: expr(cmp('lt', W(key), first)) });
      cases.push({
        key,
        op: '>=',
        filter: and(cmp('gte', W(key), low), cmp('lte', W(key), high)),
      });
    }
    for (const { key, filter, op, value, whole = false, found } of cases) {
      const what = `${key} ${JSON.stringify(filter).slice(0, 200)}`;
      const { scans, ids } = await explained({ filter });
      expect(scans.length, what).toBe(1);
      const [scan] = scans as [EntryScan];
      expect(scan.index, what).toBe(indexOf(table, key, whole));
      expect(scan.cond, what).toContain('tenant_id = ');
      expect(scan.cond, what).toMatch(compares(value ?? col(wide, key), op));
      // Not one entry is read to be thrown away.
      expect(scan.filter, what).not.toMatch(compares(col(wide, key), '=|<|>|<=|>='));
      if (value === undefined) {
        expect(scan.kind, what).toBe('Index Only Scan');
        expect(scan.heapFetches, what).toBe(0);
      }
      if (found) expect(ids, what).toEqual(found);
      else expect(ids.length, what).toBeGreaterThan(0);
    }
  });

  it('a lookup and a walk on a number read its index alone, no more pages than through the shared index', async () => {
    const after = await scansOfAll();
    for (const [name, q] of Object.entries(queries)) {
      const [was, is] = [before.scans[name] ?? [], after[name] ?? []];
      expect(is.length, name).toBe(was.length);
      expect(is.length, name).toBe('filter' in q ? 1 : 2);
      for (const scan of is) {
        expect(scan, name).toMatchObject({
          kind: 'Index Only Scan',
          index: indexOf(table, 'amount'),
          heapFetches: 0,
        });
        // The limit both have: the comparison is no condition, it is held against each entry.
        expect(scan.cond, name).not.toMatch(compares(col(wide, 'amount'), '=|<|>|<=|>='));
      }
      expect(was.every((s) => s.kind === 'Index Only Scan' && s.heapFetches === 0)).toBe(true);
      expect(sumPages(is), name).toBeLessThanOrEqual(sumPages(was));
      expect(sumPages(is), name).toBeGreaterThan(0);
    }
  });

  it('a sort by date, date-time, number and money follows the generated index', async () => {
    for (const [key, dirs] of [
      ['day', ['asc', 'desc']],
      ['moment', ['asc', 'desc']],
      ['amount', ['asc', 'desc']],
      ['price', ['asc']],
    ] as const) {
      for (const dir of dirs) {
        const { sent, ids } = await explained({ sort: by(W(key), dir) });
        const nodes = sent.flatMap((s) => (s.plan ? nodesOf(s.plan) : []));
        const what = `${key} ${dir}`;
        expect(
          nodes.map((n) => n['Index Name']),
          what,
        ).toContain(indexOf(table, key));
        // No sort takes the records of the type; but for a number, whose entries are all compared,
        // no node handles them.
        const sorts = nodes.filter((n) => /Sort$/.test(n['Node Type']));
        for (const sort of sorts) {
          expect(sort.Plans?.[0]?.['Actual Rows'], what).toBeLessThanOrEqual(8_001);
        }
        if (key !== 'amount') expect(mostRows(sent), what).toBeLessThanOrEqual(8_001);
        const value = (n: number): number | string => {
          const v = wideValues(n);
          if (key === 'price') return `${v.price.currency} ${pad(v.price.amount, 9)}`;
          return v[key];
        };
        const sign = dir === 'asc' ? 1 : -1;
        const wanted = WIDE_IDS.map((id, n) => ({ id, v: value(n) }))
          .sort((a, b) => (a.v < b.v ? -sign : a.v > b.v ? sign : a.id < b.id ? -1 : 1))
          .slice(0, 20)
          .map((r) => r.id);
        expect(ids, what).toEqual(wanted);
      }
    }
  });

  it('a choice or a text that many records share is counted from the index alone', async () => {
    const after = await scansOfAll();
    for (const [name, key] of [
      ['choice', 'status'],
      ['text', 'city'],
    ] as const) {
      const [was, is] = [before.scans[name] ?? [], after[name] ?? []];
      expect(is, name).toEqual([
        expect.objectContaining({
          kind: 'Index Only Scan',
          index: indexOf(table, key, true),
          heapFetches: 0,
          // `lookupMax + 1` entries, then it stops.
          entries: 1_001,
        }),
      ]);
      expect(was.map((s) => s.entries)).toEqual([1_001]);
      expect(sumPages(is), name).toBeLessThanOrEqual(sumPages(was));
    }
    // It falls through as before: to the scan here, which gives the rows.
    setIndexPlanLimits({ lookupMax: 1_000 });
    const list = () => storeOf(db, [wide]).list({ typeId: wide.id, ...sharedValues.choice });
    expect(await counted(list)).toEqual({ scan: 1, native: 1 });
    expect((await list()).rows.map((r) => r.id)).toEqual(
      WIDE_IDS.filter((_, n) => STATUS[n % 5] === 'held').slice(0, 50),
    );
  });

  it('newest first with a filter on another field stays within the walk', async () => {
    const q = {
      filter: and(cmp('eq', W('note'), 'note 1'), cmp('gt', W('amount'), 1_000)),
      sort: by(W('moment'), 'desc'),
    };
    // The number is no lookup here: far more records are above it than a lookup takes.
    setIndexPlanLimits({ lookupMax: 1_000 });
    const { sent, ids } = await explained(q);
    expect(indexPlanCounts()).toMatchObject({ walk1: 1, scan: 0, lookup: 0, native: 1 });
    const walks = entryScans(sent.filter((s) => s.text.includes('plan_head')));
    expect(walks.map((s) => s.index)).toEqual([indexOf(table, 'moment'), indexOf(table, 'moment')]);
    expect(mostRows(sent.filter((s) => s.text.includes('plan_head')))).toBeLessThanOrEqual(2_000);
    expect(ids).toEqual(
      WIDE_IDS.filter((_, n) => n % 4 === 1 && wideValues(n).amount > 1_000)
        .reverse()
        .slice(0, 20),
    );
  });

  it('a filter on a flagged formula field saved with its record is found through an index after the move', async () => {
    const n = 4_711;
    for (const [filter, key] of [
      [eqs(W('double'), wideValues(n).double), 'double'],
      [eqs(W('shout'), wideValues(n).shout), 'shout'],
    ] as const) {
      expect(await counted(() => explained({ filter }))).toEqual({ lookup: 1, native: 1 });
      const { scans, ids } = await explained({ filter });
      expect(scans.map((s) => s.index)).toEqual([indexOf(table, key, key === 'shout')]);
      expect(ids).toEqual([WIDE_IDS[n]]);
    }
  });

  it('a scoped read of a moved type goes through its own index', async () => {
    const scoped = (units: readonly string[]): AccessPolicy => ({
      types: { [wide.id]: rules({ read: when(isIn(W('unit'), units).root) }) },
    });
    const has = (units: readonly string[]) => (_: string, n: number) =>
      units.includes(wideValues(n).unit as string);
    const few = UNITS.slice(3, 5);
    const lookup = await explained({}, scoped(few));
    expect(indexPlanCounts()).toMatchObject({ lookup: 1, scan: 0, native: 1 });
    // The probe that counts, then the lookup: each with the units as the condition.
    expect(lookup.scans.map((s) => s.index)).toEqual([
      indexOf(table, 'unit'),
      indexOf(table, 'unit'),
    ]);
    for (const s of lookup.scans) expect(s.cond).toMatch(compares(col(wide, 'unit'), '='));
    expect(lookup.ids).toEqual(WIDE_IDS.filter(has(few)).slice(0, 20));

    // A filter with fewer entries than the scope is the lookup, inside the scope only.
    resetIndexPlanCounts();
    const inside = WIDE_IDS[UNITS.length + 3] as string;
    const one = await explained(
      { filter: isIn(W('label'), [`label ${UNITS.length + 3}`, 'label 9']) },
      scoped(few),
    );
    expect(one.ids).toEqual([inside]);
    expect(indexPlanCounts()).toMatchObject({ lookup: 1, native: 1 });

    // A wide scope walks along the sort of the list.
    resetIndexPlanCounts();
    setIndexPlanLimits({ lookupMax: 1_000 });
    const many = UNITS.slice(0, 150);
    const walked = await explained({ sort: by(W('moment'), 'desc') }, scoped(many));
    expect(indexPlanCounts()).toMatchObject({ walk2: 1, scan: 0, native: 1 });
    expect(walked.ids).toEqual(WIDE_IDS.filter(has(many)).reverse().slice(0, 20));
    for (const s of [...lookup.sent, ...one.sent, ...walked.sent]) {
      expect(s.text).not.toMatch(/record_index/);
    }
  });

  it('a long list has the same pages as before the move', async () => {
    const after = await pagesOfAll();
    expect(after).toEqual(before.pages);
    expect(Object.values(after).map((ids) => ids.length)).toEqual([4_000, 900, 5_000, 100]);
    for (const ids of Object.values(after)) expect(new Set(ids).size).toBe(ids.length);
  }, 120_000);

  it('a filter on a flagged url field is found through an index after the move', async () => {
    const list = (value: string) => () => explained({ filter: eqs(W('url'), value) });
    for (const [value, id] of [
      ['https://example.test/7', WIDE_IDS[7]],
      [LONG[0], WIDE_IDS[100]],
      [LONG[1], WIDE_IDS[101]],
    ] as const) {
      expect(await counted(list(value))).toEqual({ lookup: 1, native: 1 });
      expect((await list(value)()).ids).toEqual([id]);
    }
    expect(LONG[0].slice(0, 200)).toBe(LONG[1].slice(0, 200));
    expect(LONG.map((v) => v.length)).toEqual([2_000, 2_000]);
    expect((await list(`${LONG[0]}x`)()).ids).toEqual([]);
  });
});

describe('a list on a moved type of short records', () => {
  it('a rare value of a field with few different values is found through the index', async () => {
    const type = jsonType('short', [
      ['name', 'text'],
      ['unit', 'orgUnit', flagged],
      ['company', 'legalEntity', flagged],
      ['day', 'date', flagged],
    ]);
    const Q = (key: string) => fid(type, key);
    const db = await newTenant();
    const [common, rare, none] = [newId(), newId(), newId()];
    // Every 2,000th record has the rare values; a record is not much longer than an entry.
    const rows = Array.from({ length: 12_000 }, (_, n) => {
      const id = n % 2_000 === 7 ? rare : common;
      const day = id === rare ? '2026-02-02' : `2026-01-0${1 + (n % 3)}`;
      return { id: newId(), data: vals(type, { name: `n ${n}`, unit: id, company: id, day }) };
    });
    await asMigrator(db, (c) =>
      c.query(
        `insert into tenant.${SHARED} (tenant_id, type_id, id, data)
         select $1::uuid, $2::uuid, v.id, v.data
           from jsonb_to_recordset($3::jsonb) as v(id uuid, data jsonb)`,
        [db.tenantId, type.id, JSON.stringify(rows)],
      ),
    );
    const table = await moveType(db, type);
    await asMigrator(db, (c) => c.query(`vacuum (analyze, parallel 0) tenant."${table}"`));
    const wanted = rows
      .filter((_, n) => n % 2_000 === 7)
      .map((r) => r.id)
      .sort();
    for (const [n, key] of (['unit', 'company', 'day'] as const).entries()) {
      const [value, other] = key === 'day' ? ['2026-02-02', '2030-01-01'] : [rare, none];
      for (const [filter, found] of [
        [eqs(Q(key), value), wanted],
        [eqs(Q(key), other), []],
        [isIn(Q(key), [value, other]), wanted],
      ] as const) {
        const watched = watching(db, true);
        const page = await storeOf(watched.db, [type]).list({ typeId: type.id, filter });
        const what = `${key} ${JSON.stringify(filter)}`;
        expect(
          page.rows.map((r) => r.id),
          what,
        ).toEqual(found);
        const scans = entryScans(watched.sent);
        expect(
          scans.map((s) => s.index),
          what,
        ).toEqual([`${table}_i${n + 2}`]);
        expect(scans[0]?.cond, what).toMatch(compares(col(type, key), '='));
        // Only the entries of the value, not the records of the type.
        expect(scans[0]?.entries, what).toBe(found.length);
      }
    }
  }, 120_000);
});

// ---------- exact pages ----------

const small = jsonType('small', [
  ['name', 'text', flagged],
  ['amount', 'number', flagged],
  ['day', 'date', flagged],
  ['moment', 'dateTime', flagged],
  ['status', 'choice', { ...flagged, options: STATUS.map((id) => ({ id })) }],
  ['price', 'money', flagged],
  ['note', 'text'],
]);
const S = (key: string) => fid(small, key);

describe('the pages of a moved type', () => {
  it('pages meet without a gap or a repeat, and equal the pages before the move', async () => {
    const db = await newTenant();
    const COUNT = 180;
    for (let n = 0; n < COUNT; n++) {
      // Ties in every field, and empty values in each.
      const all = {
        name: `name ${n % 7}`,
        amount: n % 11,
        day: `2026-01-${pad(1 + (n % 9))}`,
        moment: `2026-01-01T00:00:0${n % 8}.000Z`,
        status: STATUS[n % 5],
        price: { amount: n % 13, currency: n % 2 ? 'EUR' : 'USD' },
        note: `note ${n % 3}`,
      };
      const some = Object.fromEntries(Object.entries(all).filter((_, i) => (n + i) % 6 !== 0));
      await insertRawRecord(db, small.id, vals(small, some), { schema: { types: [small] } });
    }
    await fillIndex(db, { types: [small] });
    const store = storeOf(db, [small]);
    const filters: Record<string, ListQuery['filter']> = {
      none: undefined,
      lookup: isIn(S('name'), ['name 1', 'name 2', 'name 5']),
      range: and(cmp('gte', S('amount'), 3), cmp('lt', S('amount'), 9)),
      plain: eqs(S('note'), 'note 1'),
      mixed: and(cmp('eq', S('note'), 'note 1'), cmp('eq', S('status'), 'held')),
    };
    const sorts: Record<string, Sort[]> = { none: [] };
    for (const key of ['amount', 'day', 'moment', 'price', 'name', 'status']) {
      for (const dir of ['asc', 'desc'] as const) sorts[`${key} ${dir}`] = by(S(key), dir);
    }
    sorts['day desc, amount asc'] = [...by(S('day'), 'desc'), ...by(S('amount'), 'asc')];
    const answers = async () => {
      const out: Record<string, string[]> = {};
      const counts: Partial<Record<keyof IndexPlanCounts, number>> = {};
      // Small enough that every path answers some page: lookups, both walks and the scan.
      for (const limits of [
        { lookupMax: 20_000, walkSizes: [2_000, 20_000] },
        { lookupMax: 20, walkSizes: [8, 40] },
      ] as { lookupMax: number; walkSizes: [number, number] }[]) {
        setIndexPlanLimits(limits);
        resetIndexPlanCounts();
        for (const [f, filter] of Object.entries(filters)) {
          for (const [s, sort] of Object.entries(sorts)) {
            const q = { typeId: small.id, limit: 7, sort, ...(filter ? { filter } : {}) };
            const ids = await walkIds(store, q);
            expect(new Set(ids).size, `${f} ${s}`).toBe(ids.length);
            out[`${limits.lookupMax} ${f} ${s}`] = ids;
          }
        }
        for (const [k, n] of Object.entries(indexPlanCounts())) {
          const key = k as keyof IndexPlanCounts;
          counts[key] = (counts[key] ?? 0) + n;
        }
      }
      return { out, counts };
    };
    const was = await answers();
    await moveType(db, small);
    const is = await answers();
    expect(is.out).toEqual(was.out);
    for (const [name, ids] of Object.entries(is.out)) {
      if (name.includes(' none ')) expect(ids, name).toHaveLength(COUNT);
      expect(ids.length, name).toBeGreaterThan(7);
    }
    // The same paths as before, all of them, and each call on the type's own table.
    const { native, ...paths } = is.counts;
    const { native: none, ...earlier } = was.counts;
    expect(paths).toEqual(earlier);
    for (const path of ['lookup', 'walk1', 'walk2', 'scan'] as const) {
      expect(paths[path], path).toBeGreaterThan(0);
    }
    expect(none).toBe(0);
    const { lookup = 0, walk1 = 0, walk2 = 0, scan = 0 } = paths;
    expect(native).toBe(lookup + walk1 + walk2 + scan);
  }, 240_000);

  it('a lookup of texts with quotes, braces and commas finds each as it is', async () => {
    const db = await newTenant();
    const names = ['a,b', '{x}', '"q"', "it's", 'back\\slash', 'NULL', 'two  spaces', 'é2', '$1'];
    await moveType(db, small);
    const store = storeOf(db, [small]);
    const ids: string[] = [];
    for (const name of names) {
      ids.push((await store.create(small.id, { values: vals(small, { name }) })).id);
    }
    const list = async (filter: ListQuery['filter']) =>
      (await store.list({ typeId: small.id, ...(filter ? { filter } : {}) })).rows.map((r) => r.id);
    for (const [n, name] of names.entries()) {
      expect(await list(eqs(S('name'), name)), name).toEqual([ids[n]]);
    }
    expect(await list(isIn(S('name'), names))).toEqual([...ids].sort());
    // With one value of more than 500 characters all are compared by their md5.
    expect(await list(isIn(S('name'), [...names, 'x'.repeat(501)]))).toEqual([...ids].sort());
    expect(indexPlanCounts()).toMatchObject({ lookup: names.length + 2, scan: 0 });
  }, 60_000);

  it('native pages sorted by createdAt and by updatedAt are exact', async () => {
    const db = await newTenant();
    const store = storeOf(db, [small]);
    // 24 records of one instant and 24 a microsecond apart, more than a page of each.
    const add = (n: number) =>
      write(db, (tx) =>
        tx.query(
          `insert into ${tableOf(small)} (tenant_id, id, type_id, created_at, updated_at, data)
           select $1::uuid, x, $2::uuid, t, t + interval '1 day' - 2 * (t - $4::timestamptz),
                  jsonb_build_object($5::text, 'name ' || (n % 2), $6::text, to_char(t at time zone 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
             from (select x, n, $4::timestamptz + greatest(n - ${n}, 0) * interval '1 microsecond' as t
                     from unnest($3::uuid[]) with ordinality as u(x, n)) v`,
          [
            db.tenantId,
            small.id,
            Array.from({ length: 2 * n }, () => newId()),
            '2026-03-04 05:06:07.123456Z',
            S('name'),
            S('moment'),
          ],
        ),
      );
    await add(24);
    await fillIndex(db, { types: [small] });
    const filter = eqs(S('name'), 'name 1');
    const check = async () => {
      const out: Record<string, string[]> = {};
      for (const [field, column] of [
        ['createdAt', 'created_at'],
        ['updatedAt', 'updated_at'],
      ] as const) {
        for (const dir of ['asc', 'desc'] as const) {
          for (const filtered of [false, true]) {
            const wanted = (
              await db.read((tx) =>
                tx.query<{ id: string; name: string }>(
                  `select r.id::text as id, coalesce(to_jsonb(r)->'data'->>$2, to_jsonb(r)->>$3) as name
                     from ${tableOf(small)} r
                    where r.type_id = $1::uuid order by r.${column} ${dir}, r.id asc`,
                  [small.id, S('name'), col(small, 'name')],
                ),
              )
            )
              .filter((r) => !filtered || r.name === 'name 1')
              .map((r) => r.id);
            expect(wanted).toHaveLength(filtered ? 24 : 48);
            for (const limit of [1, 5, 7]) {
              const got = await walkIds(store, {
                typeId: small.id,
                sort: by(field, dir),
                limit,
                ...(filtered ? { filter } : {}),
              });
              expect(got, `${field} ${dir} ${filtered} ${limit}`).toEqual(wanted);
            }
            out[`${field} ${dir} ${filtered}`] = wanted;
          }
        }
      }
      return out;
    };
    const was = await check();
    await moveType(db, small);
    resetIndexPlanCounts();
    expect(await check()).toEqual(was);
    // With the filter through the index of the name, without it through the page statement.
    const { lookup, scan, native } = indexPlanCounts();
    const pages = (records: number) =>
      4 * [1, 5, 7].reduce((n, l) => n + Math.ceil(records / l), 0);
    expect([lookup, scan, native]).toEqual([pages(24), pages(48), pages(24) + pages(48)]);
  }, 240_000);
});

// ---------- the shared index ----------

describe('the shared index of a moved type', () => {
  it('the shared index is neither read nor written', async () => {
    const db = await newTenant();
    const type = jsonType('left', [
      ['name', 'text', flagged],
      ['amount', 'number', flagged],
      ['double', 'number', { ...flagged, computed: { formula: 'amount * 2' } }],
    ]);
    const L = (key: string) => fid(type, key);
    const schema: SchemaView = { types: [type] };
    const plain = storeOf(db, [type]);
    const ids: string[] = [];
    for (let n = 0; n < 6; n++) {
      const values = vals(type, { name: `name ${n % 2}`, amount: n });
      ids.push((await plain.create(type.id, { values })).id);
    }
    await setComputedReady(db, type, ['double']);
    await fillIndex(db, schema);
    await moveType(db, type);
    const shared = await sharedIndex(db, type);
    // Entries of three fields for six records, and three state rows: ready, and all left behind.
    expect(shared).toHaveLength(21);

    // Every way to write.
    const made = await plain.create(type.id, { values: vals(type, { name: 'name 9', amount: 9 }) });
    await plain.update(type.id, ids[0] as string, {
      expectedVersion: 1,
      values: vals(type, { name: 'name 9', amount: 90 }),
    });
    await plain.remove(type.id, ids[1] as string, { expectedVersion: 1 });
    await plain.recompute(type.id, [ids[2] as string]);
    await asMigrator(db, (c) =>
      c.query(
        `update tenant.computed_fields set state = 'filling', cursor = null where type_id = $1::uuid`,
        [type.id],
      ),
    );
    await asMigrator(db, (c) =>
      c.query(
        `update tenant."${generatedTableName(db.tenantId, type.id)}" set "${col(type, 'double')}" = 0`,
      ),
    );
    let runs = 0;
    while ((await recalcComputed({ db, schema }, { typeId: type.id, limit: 2 })).more) {
      if (++runs > 20) throw new Error('the recalculation does not end');
    }
    expect(await sharedIndex(db, type)).toEqual(shared);

    // What was written is found, and what the old entries still say is not.
    const watched = watching(db);
    const store = storeOf(watched.db, [type]);
    const found = async (q: Omit<ListQuery, 'typeId'>) =>
      (await store.list({ typeId: type.id, ...q })).rows.map((r) => r.id);
    const [a, , c, d, e, f] = ids as [string, string, string, string, string, string];
    expect(await found({ filter: eqs(L('name'), 'name 9') })).toEqual([a, made.id].sort());
    expect(await found({ filter: eqs(L('name'), 'name 0') })).toEqual([c, e].sort());
    expect(await found({ filter: eqs(L('name'), 'name 1') })).toEqual([d, f].sort());
    expect(await found({ filter: eqs(L('double'), 180) })).toEqual([a]);
    expect(await found({ filter: expr(cmp('lt', L('amount'), 2)) })).toEqual([]);
    expect(await found({ sort: by(L('amount'), 'desc') })).toEqual([a, made.id, f, e, d, c]);
    setIndexPlanLimits({ walkSizes: [2, 4], spreadFactor: 1 });
    expect(await found({ sort: by(L('amount'), 'asc'), limit: 2 })).toEqual([c, d]);
    expect(indexPlanCounts()).toMatchObject({ native: 7, lookup: 5, walk2: 1 });
    expect(watched.sent.length).toBeGreaterThan(0);
    for (const { text } of watched.sent) expect(text).not.toMatch(/record_index/);
    await db.read(async (tx) => {
      expect(await readyIndexFields(tx, type.id, [L('name'), newId()])).toEqual(
        new Set([L('name')]),
      );
    });
    // `RECORD_INDEX=off` keeps its meaning: the scan, whatever is ready.
    vi.stubEnv('RECORD_INDEX', 'off');
    try {
      const scanned = () => found({ filter: eqs(L('double'), 180) });
      expect(await counted(scanned)).toEqual({ scan: 1, native: 1 });
      expect(await scanned()).toEqual([a]);
    } finally {
      vi.stubEnv('RECORD_INDEX', '');
    }
  }, 60_000);

  it('a computed text of 10,000 characters is saved on a moved type with its index there', async () => {
    const db = await newTenant();
    const plainType = jsonType('texts', [
      ['name', 'text'],
      ['body', 'longText'],
      ['copy', 'text', { ...flagged, computed: { formula: 'body & ""' } }],
      ['later', 'text', flagged],
    ]);
    // `later` becomes computed after the move, with its column and its indexes there already.
    const type: RecordTypeDef = {
      ...plainType,
      fields: plainType.fields.map((f) =>
        f.key === 'later' ? { ...f, computed: { formula: 'body & ""' } } : f,
      ),
    };
    await moveType(db, plainType);
    await setComputedReady(db, type, ['copy', 'later']);
    const store = storeOf(db, [type]);
    const random = (n: number) => randomBytes(n).toString('base64url').slice(0, n);
    for (const length of [10_000, 501, 500]) {
      const body = random(length);
      const { id } = await store.create(type.id, { values: vals(type, { body }) });
      const [row] = (await rawRows(db, type, generatedTableName(db.tenantId, type.id))).filter(
        (r) => r.id === id,
      );
      for (const key of ['copy', 'later']) {
        expect(row?.[col(type, key)], key).toBe(body);
        const list = () =>
          store.list({ typeId: type.id, filter: eqs(fid(type, key), body), limit: 5 });
        expect(await counted(list), `${key} ${length}`).toEqual({ lookup: 1, native: 1 });
        expect((await list()).rows.map((r) => r.id)).toEqual([id]);
      }
    }
  }, 60_000);
});

// ---------- the guard ----------

describe('the guard on a moved type', () => {
  const guarded = jsonType('guarded', [
    ['name', 'text', flagged],
    ['late', 'text', flagged],
    ['amount', 'number', flagged],
    ['price', 'money', flagged],
    ['cost', 'money'],
    ['note', 'text'],
  ]);
  const G = (key: string) => fid(guarded, key);
  const ONE = { amount: 100, currency: 'EUR' };
  let db: TenantDb;
  const list = (q: Omit<ListQuery, 'typeId'>) =>
    storeOf(db, [guarded]).list({ typeId: guarded.id, ...q });

  beforeAll(async () => {
    db = await newTenant();
    const store = storeOf(db, [guarded]);
    for (let n = 0; n < 5; n++) {
      const text = { name: `name ${n}`, late: `late ${n}`, note: `note ${n}` };
      await store.create(guarded.id, {
        values: vals(guarded, { ...text, amount: n, price: ONE, cost: ONE }),
      });
    }
    // Every flagged field is ready in the shared index; `late` gets no column by the move.
    await fillIndex(db, { types: [guarded] });
    await setLiveCount(db, guarded, 60_000);
    expect((await list({ filter: eqs(G('late'), 'late 1') })).rows).toHaveLength(1);
    await moveType(db, guarded, { leaveOut: [G('late')] });
  }, 60_000);

  it('the guard knows live and ready columns only', async () => {
    // Served by its own index: neither refused nor told of an index.
    for (const q of [
      { filter: eqs(G('name'), 'name 1') },
      { filter: eqs(G('amount'), 1) },
      { sort: by(G('amount'), 'desc'), limit: 2 },
    ]) {
      const page = await list(q);
      expect(page.rows.length).toBeGreaterThan(0);
      expect(page.notice).toBeUndefined();
    }
    // The state row of the shared index still says ready; the field has no column of its own.
    const late = { filter: eqs(G('late'), 'late 1') };
    expect(await refusal(() => list(late))).toEqual({
      code: 'FILTER_INDEX_FILLING',
      field: G('late'),
    });
    const note = { filter: eqs(G('note'), 'note 1') };
    expect(await refusal(() => list(note))).toEqual({
      code: 'FILTER_NOT_INDEXED',
      field: G('note'),
    });
    // Money, flagged or not: no index serves its filter, so none is named and nothing refused.
    for (const key of ['price', 'cost']) {
      for (const q of [{ filter: eqs(G(key), ONE) }, { sort: by(G(key), 'asc') }]) {
        const page = await list(q);
        expect(page.rows).toHaveLength(5);
        expect(page.notice).toBeUndefined();
      }
    }
    const asked = {
      typeId: guarded.id,
      filter: and(
        cmp('eq', G('price'), ONE),
        cmp('eq', G('cost'), ONE),
        cmp('eq', G('name'), 'x'),
        cmp('eq', G('note'), 'x'),
      ),
      sort: by(G('price'), 'asc'),
    };
    const view = { types: [guarded] };
    expect(await db.read(async () => suggestIndex(view, asked))).toEqual([G('name'), G('note')]);
    expect(
      await db.read(async () =>
        planList(view, { typeId: guarded.id, ...late, sort: [], ready: new Set([G('late')]) }),
      ),
    ).toEqual({ plan: 'scan', lookup: null, walk: null, native: true });
    // From 25,000 records the scan runs, stopped after a time, and tells which index would help.
    setGuardLimits({ refuseFrom: 70_000 });
    expect((await list(note)).notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [G('note')] });
    expect((await list(late)).notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [G('late')] });
  }, 60_000);

  it('an index still being built answers FILTER_INDEX_FILLING', async () => {
    const amount = { filter: eqs(G('amount'), 1) };
    const filling = { code: 'FILTER_INDEX_FILLING', field: G('amount') };
    for (const state of ['requested', 'failed']) {
      await setIndexState(db, guarded, 'amount', ['requested', state].slice(-2));
      expect(await refusal(() => list(amount)), state).toEqual(filling);
      const sorted = { sort: by(G('amount'), 'asc') };
      expect(await refusal(() => list(sorted)), state).toEqual(filling);
    }
    await setIndexState(db, guarded, 'amount', ['requested', 'ready']);
    expect(await counted(() => list(amount))).toEqual({ lookup: 1, native: 1 });
    expect((await list(amount)).rows).toHaveLength(1);
  }, 60_000);
});

// ---------- the fill and the counts ----------

const budget = { remainingMs: () => 60_000, expired: () => false };
const later = { now: () => new Date(Date.now() + 3_600_000) };

describe('the jobs of the shared tables', () => {
  it('the index fill leaves a moved type alone and ends', async () => {
    const db = await newTenant();
    const [moved, stays] = ['moved', 'stays'].map((key) =>
      jsonType(key, [
        ['name', 'text', flagged],
        ['amount', 'number'],
      ]),
    ) as [RecordTypeDef, RecordTypeDef];
    for (const type of [moved, stays]) {
      const values = vals(type, { name: 'one', amount: 1 });
      await storeOf(db, [type]).create(type.id, { values });
    }
    // The state row of the moved type is not ready at the move, as staff go on seeing it.
    await moveType(db, moved);
    const left = await sharedIndex(db, moved);
    expect(left).toHaveLength(2);
    expect(left[1]).toMatchObject({ row: { ready: false } });
    // Then a field of each type is flagged.
    const flag = (type: RecordTypeDef): RecordTypeDef => ({
      ...type,
      fields: type.fields.map((f) => ({ ...f, indexed: true })),
    });
    const schema: SchemaView = { types: [flag(moved), flag(stays)] };
    const amount = fid(stays, 'amount');
    expect(await ensureRecordIndexFields(db, schema)).toEqual([
      { typeId: stays.id, fieldId: amount },
    ]);
    // Only the type that stays is waited for, then filled.
    expect(await fillRecordIndex(db, schema, budget)).toMatchObject({
      pages: 0,
      waiting: true,
      done: false,
    });
    const filled = await fillRecordIndex(db, schema, budget, later);
    expect(filled).toMatchObject({ records: 2, waiting: false, done: true });
    expect(new Set(filled.ready)).toEqual(new Set([fid(stays, 'name'), amount]));
    // Again, and with a schema that no longer has the moved type or its field: nothing is left.
    const gone: SchemaView = { types: [flag(stays)] };
    for (const view of [schema, gone, { types: [{ ...moved, fields: [] }, flag(stays)] }]) {
      expect(await ensureRecordIndexFields(db, view)).toEqual([]);
      expect(await fillRecordIndex(db, view, budget, later)).toEqual({
        pages: 0,
        records: 0,
        ready: [],
        waiting: false,
        done: true,
      });
    }
    expect(await sharedIndex(db, moved)).toEqual(left);
  }, 60_000);

  it('a type that moves while its fields are filled is left alone from then on', async () => {
    const db = await newTenant();
    const type = jsonType('moving', [['name', 'text', flagged]]);
    const schema: SchemaView = { types: [type] };
    const add = (name: string) =>
      storeOf(db, [type]).create(type.id, { values: vals(type, { name }) });
    await add('one');
    await moveType(db, type, { until: 'switching' });
    // The type is seen where it was, then moves before the fill writes.
    const read = db.read.bind(db);
    const moveAfterRead = async <T>(of: RecordTypeDef, run: () => Promise<T>): Promise<T> => {
      const spy = vi.spyOn(db, 'read').mockImplementationOnce(async (fn) => {
        const seen = await read(fn);
        await setState(db, of, 'moved');
        return seen;
      });
      try {
        return await run();
      } finally {
        spy.mockRestore();
      }
    };
    const was = await sharedIndex(db, type);
    expect(await moveAfterRead(type, () => fillRecordIndex(db, schema, budget, later))).toEqual({
      pages: 0,
      records: 0,
      ready: [],
      waiting: false,
      done: true,
    });
    expect(await sharedIndex(db, type)).toEqual(was);

    // The same for a field flagged at that moment: no state row.
    const second = jsonType('moving_too', [['name', 'text', flagged]]);
    await moveType(db, second, { until: 'switching' });
    const ensure = () => ensureRecordIndexFields(db, { types: [second] });
    expect(await moveAfterRead(second, ensure)).toEqual([]);
    expect(await sharedIndex(db, second)).toEqual([]);
  }, 60_000);

  it('live counts come from the own table without the rows left behind', async () => {
    const db = await newTenant();
    const [moved, emptied, stays, back] = ['moved', 'emptied', 'stays', 'back'].map((key) =>
      jsonType(key, [['name', 'text']]),
    ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef, RecordTypeDef];
    const types = [moved, emptied, stays, back];
    const store = storeOf(db, types);
    const ids = new Map<string, string[]>();
    for (const [n, type] of types.entries()) {
      const made: string[] = [];
      for (let i = 0; i < 2 + n; i++) {
        made.push((await store.create(type.id, { values: vals(type, { name: `${i}` }) })).id);
      }
      ids.set(type.id, made);
    }
    const count = async () => {
      const watched = watching(db);
      const counts = await watched.db.read((tx) => countLiveByType(tx));
      expect(watched.sent).toHaveLength(1);
      expect(counts.map((c) => c.typeId)).toEqual(counts.map((c) => c.typeId).sort());
      return {
        sent: watched.sent[0] as Sent,
        by: Object.fromEntries(
          counts.map((c) => [types.find((t) => t.id === c.typeId)?.key, c.count]),
        ),
      };
    };
    const first = await count();
    expect(first.by).toEqual({ moved: 2, emptied: 3, stays: 4, back: 5 });
    expect(first.sent.params).toEqual([db.tenantId]);

    // The rows of a moved type stay in the shared table for days.
    for (const type of [moved, emptied]) await moveType(db, type, { empty: false });
    await moveType(db, back, { empty: false });
    expect((await count()).by).toEqual({ moved: 2, emptied: 3, stays: 4, back: 5 });
    await store.create(moved.id, { values: vals(moved, { name: 'new' }) });
    for (const id of ids.get(emptied.id) ?? []) {
      await store.remove(emptied.id, id, { expectedVersion: 1 });
    }
    await store.remove(back.id, ids.get(back.id)?.[0] as string, { expectedVersion: 1 });
    // On its way back a type is still read from its own table.
    await asMigrator(db, (c) =>
      c.query(
        `update tenant.record_type_placements set state = 'reverting' where type_id = $1::uuid`,
        [back.id],
      ),
    );
    expect((await count()).by).toEqual({ moved: 3, stays: 4, back: 4 });
    expect(await rawRows(db, emptied, SHARED)).toHaveLength(3);
    await emptyShared(db, moved);
    expect((await count()).by).toEqual({ moved: 3, stays: 4, back: 4 });
  }, 120_000);

  it('which fields still have values is asked of the own table, columns and extra alike', async () => {
    const db = await newTenant();
    const type = jsonType('asked', [
      ['name', 'text'],
      ['note', 'longText'],
      ['price', 'money'],
      ['tags', 'multiChoice', { options: [{ id: 'a', label: { en: 'A' } }] }],
      ['aside', 'text'],
      ['gone', 'text'],
      ['later', 'text'],
      ['never', 'text'],
    ]);
    const store = storeOf(db, [type]);
    const set = async (byKey: Record<string, unknown>) =>
      store.create(type.id, { values: vals(type, byKey) });
    const cleared = await set({ later: 'only before the move' });
    await set({ note: 'long', price: { amount: 5, currency: 'EUR' }, tags: ['a'], aside: 'x' });
    const deleted = await set({ gone: 'of a deleted record' });
    await moveType(db, type, { empty: false, leaveOut: [fid(type, 'aside')] });
    await store.update(type.id, cleared.id, {
      expectedVersion: 1,
      values: vals(type, { later: null }),
    });
    await store.remove(type.id, deleted.id, { expectedVersion: 1 });
    // The type as the configuration has it now: none of the asked fields is in it any more.
    const bare = { ...type, fields: type.fields.slice(0, 1) };
    const asked = type.fields.slice(1).map((f) => f.id);
    const held = ['note', 'price', 'tags', 'aside', 'gone'].map((key) => fid(type, key)).sort();
    expect(await db.read((tx) => fieldsWithValues(tx, bare, asked))).toEqual(held);
    expect(await db.read((tx) => fieldsWithValues(tx, bare, [fid(type, 'never')]))).toEqual([]);
  }, 60_000);

  it('a field in filling is asked for in its column too, where a row may have its value alone', async () => {
    const db = await newTenant();
    const type = jsonType('asked', [
      ['name', 'text'],
      ['alone', 'text'],
      ['aside', 'money'],
      ['never', 'text'],
    ]);
    const added = ['alone', 'aside', 'never'];
    const table = await moveType(db, type, { leaveOut: added.map((key) => fid(type, key)) });
    await requestFields(contextOf(db, type), { types: [type] });
    await movedPlatformRow(db.tenantId, type.id, 'moved');
    expect((await runPhase(db)).failed).toEqual([]);
    const ended = { remainingMs: () => 60_000, expired: () => asked++ > 0 };
    let asked = 0;
    await fillSlice(contextOf(db, type, { budget: ended }));
    const [row] = await insertRawRecords(
      db,
      type.id,
      [{ values: vals(type, { aside: { amount: 5, currency: 'EUR' } }) }],
      { types: [type] },
    );
    await asMigrator(db, (c) =>
      c.query(
        `update tenant."${table}" r set ${col(type, 'alone')} = 'x' where r.tenant_id = $1::uuid and r.id = $2::uuid`,
        [db.tenantId, row?.id],
      ),
    );
    const held = await db.read((tx) =>
      fieldsWithValues(
        tx,
        type,
        added.map((key) => fid(type, key)),
      ),
    );
    expect(held).toEqual([fid(type, 'alone'), fid(type, 'aside')].sort());
  }, 60_000);

  it('whether a record is untouched is asked of the own table, never of the row left behind', async () => {
    const db = await newTenant();
    const [moved, stays] = ['moved', 'stays'].map((key) => jsonType(key, [['name', 'text']])) as [
      RecordTypeDef,
      RecordTypeDef,
    ];
    const store = storeOf(db, [moved, stays]);
    const make = async (type: RecordTypeDef) =>
      (await store.create(type.id, { values: vals(type, { name: 'as made' }) })).id;
    const [same, raised, other] = [await make(moved), await make(moved), await make(stays)];
    const table = await moveType(db, moved, { empty: false });
    const late = await make(moved);
    // As a restore raises a version: no row in the history.
    await asMigrator(db, (c) =>
      c.query(`update tenant."${table}" set version = 7 where id = $1::uuid`, [raised]),
    );
    const write = (typeId: string, recordId: string) => ({ typeId, recordId, version: 1 });
    const asked = [
      ...[same, raised, late].map((id) => write(moved.id, id)),
      write(stays.id, other),
    ];
    expect(await db.read((tx) => untouchedSince(tx, asked))).toEqual([1, 7, 1, 1]);
    const [shared, own] = await db.read(async () => recordTables());
    expect(shared).toEqual({ table: 'tenant.records_v2', without: [moved.id] });
    expect(own).toEqual({ table: `tenant."${table}"`, without: [] });
    await store.remove(moved.id, same, { expectedVersion: 1 });
    expect(await rawRows(db, moved, SHARED)).toHaveLength(2);
    expect(await db.read((tx) => untouchedSince(tx, [write(moved.id, same)]))).toEqual([null]);
  }, 60_000);

  it('a type that has not moved plans and runs as before', async () => {
    const [none, some] = [await newTenant(), await newTenant()];
    const other = jsonType('other', [['name', 'text', flagged]]);
    const records = Array.from({ length: 30 }, (_, n) => ({ id: newId(), n }));
    const policy: AccessPolicy = { types: { [small.id]: rules(), [other.id]: rules() } };
    const sentBy = async (db: TenantDb) => {
      const watched = watching(db);
      const store = storeOf(watched.db, [small, other], policy);
      const answers: unknown[] = [];
      setIndexPlanLimits({ lookupMax: 5, walkSizes: [4, 12] });
      const counts = await counted(async () => {
        for (const q of [
          { filter: eqs(S('name'), 'name 3') },
          { filter: isIn(S('name'), ['name 1', 'name 2']), sort: by(S('amount'), 'desc') },
          { filter: expr(cmp('gt', S('amount'), 27)) },
          { filter: eqs(S('note'), 'note 1'), sort: by(S('day'), 'asc') },
          { sort: by(S('price'), 'asc') },
        ]) {
          const page = await store.list({ typeId: small.id, limit: 5, ...q });
          answers.push([page.rows.map((r) => r.id), page.nextCursor, page.notice]);
        }
      });
      const plan = await db.read(async (tx) =>
        planList(
          { types: [small, other] },
          {
            typeId: small.id,
            filter: eqs(S('name'), 'x'),
            sort: by(S('amount'), 'asc'),
            ready: await readyIndexFields(tx, small.id, [S('name'), S('amount')]),
          },
        ),
      );
      const sent = watched.sent.map(({ text, params }) => ({
        text,
        params: params.map((p) => (p === db.tenantId ? 'the tenant' : p)),
      }));
      return { sent, answers, counts, plan };
    };
    for (const db of [none, some]) {
      for (const { id, n } of records) {
        const values = { name: `name ${n % 7}`, amount: n, day: `2026-01-${pad(n + 1)}` };
        await insertRawRecord(db, small.id, vals(small, { ...values, note: `note ${n % 2}` }), {
          id,
          schema: { types: [small] },
        });
      }
      await fillIndex(db, { types: [small] });
    }
    await storeOf(some, [other]).create(other.id, { values: vals(other, { name: 'x' }) });
    await moveType(some, other);
    const [a, b] = [await sentBy(none), await sentBy(some)];
    expect(b).toEqual(a);
    expect(a.plan).toEqual({
      plan: 'lookup',
      lookup: expect.objectContaining({ column: 'v_text' }),
      walk: expect.objectContaining({ column: 'v_num' }),
    });
    expect(a.plan).not.toHaveProperty('native');
    expect(a.counts).not.toHaveProperty('native');
    const texts = a.sent.map((s) => s.text);
    expect(texts.some((t) => t.includes('from tenant.record_index_v2 i where'))).toBe(true);
    expect(texts.some((t) => t.includes('tenant.record_index_fields'))).toBe(true);
    // Its writes keep the shared index, also beside a type that moved.
    const held = await sharedIndex(some, small);
    await storeOf(some, [small]).create(small.id, { values: vals(small, { name: 'new' }) });
    expect(await sharedIndex(some, small)).toHaveLength(held.length + 1);
  }, 120_000);
});
