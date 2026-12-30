// A list reads its records once, whatever the planner expects (records.md §6.2; track "keeper's
// repairs 5"). In a workspace that is not in the planner's statistics yet (new, or just filled by
// an import) PostgreSQL expects one record on every side of a join: as `r.id in (<page>)` the page
// query ran again for every record of the tenant, and the candidates of an index plan were compared
// with every record. Here every statement of `list` is run again under `explain (analyze)` with the
// joins that hide it switched off, so the planner has only the bad plan left if the statement
// allows one, and the rows each plan node handled are counted.
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, testRecordPlacement, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type ListQuery,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { tableOf } from '../src/store/get.ts';
import { indexPlanCounts, resetIndexPlanCounts } from '../src/store/index-plan.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';
import { fieldId, STORAGES, sampleType, valuesById } from './contract/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const COUNT = 300;
const LIMIT = 40;
const actor = { userId: newId(), staffId: null, requestId: 'test.list-one-read' };
const PARENT = newId();
const RARE = newId();

// `seqscan`: a table of a few pages is read whole for each id, which is cheap there and says nothing
// about a large one.
const SETTINGS = ['hashjoin', 'mergejoin', 'material', 'memoize', 'hashagg', 'sort', 'seqscan']
  .map((s) => `set_config('enable_${s}', 'off', true)`)
  .join(', ');

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Sort Key'?: string[];
  'Actual Rows': number;
  'Actual Loops': number;
  'Rows Removed by Filter'?: number;
  'Rows Removed by Join Filter'?: number;
  Plans?: PlanNode[];
}
/** The most rows one node of the plan handled over all its loops, kept or thrown away. */
function mostRows(node: PlanNode): number {
  const each =
    node['Actual Rows'] +
    (node['Rows Removed by Filter'] ?? 0) +
    (node['Rows Removed by Join Filter'] ?? 0);
  return Math.max(each * node['Actual Loops'], ...(node.Plans ?? []).map(mostRows));
}

const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/** A handle that also explains each statement that reads a page, and keeps the row counts. */
function explaining(db: TenantDb, settings = SETTINGS) {
  const rows: number[] = [];
  const plans: PlanNode[] = [];
  const texts: string[] = [];
  return {
    rows,
    plans,
    texts,
    db: {
      tenantId: db.tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            query: async (text, params = []) => {
              if (/plan_pos/.test(text) || / limit \$\d+\)/.test(text)) {
                if (settings) await tx.query(`select ${settings}`);
                const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
                  `explain (analyze, format json) ${text}`,
                  params,
                );
                texts.push(text);
                for (const { Plan } of row?.['QUERY PLAN'] ?? []) {
                  rows.push(mostRows(Plan));
                  plans.push(Plan);
                }
              }
              return tx.query(text, params);
            },
          }),
        ),
    },
  };
}

const flagged: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map((f) => ({ ...f, indexed: true })),
  })),
};

describe.each(STORAGES)('list reads its records once, on %s storage', (storage) => {
  const type: RecordTypeDef = sampleType(storage);
  const f = (key: string) => fieldId(type, key);
  const policy: AccessPolicy = {
    types: {
      [type.id]: {
        // Reads every record but every tenth, so the read condition is part of the statement.
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'ne', left: { field: f('text') }, right: { value: 'closed' } },
          },
        },
        create: { allow: false },
        update: { allow: false },
        delete: { allow: false },
        hidden: [],
        readonly: [],
      },
    },
  };
  let tenant: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '1');
    try {
      for (let i = 0; i < COUNT; i++) {
        await insertRawRecord(
          db,
          type.id,
          valuesById(type, {
            text: i % 10 === 0 ? 'closed' : 'open',
            number: (i * 7) % COUNT,
            reference: i === 5 ? RARE : PARENT,
          }),
        );
      }
    } finally {
      vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    }
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await purgeTenant(tenant.tenantId);
  });

  const parentIs = (value: string): ListQuery['filter'] => ({
    v: 1,
    root: { op: 'eq', left: { field: f('reference') }, right: { value } },
  });
  const byNumber: ListQuery['sort'] = [{ field: f('number'), dir: 'desc' }];
  const CASES: [string, Omit<ListQuery, 'typeId'>, string, number][] = [
    ['a filter that one record meets', { filter: parentIs(RARE) }, 'lookup', 1],
    ['a filter that most records meet', { filter: parentIs(PARENT) }, 'lookup', LIMIT],
    ['no filter', {}, 'scan', LIMIT],
    ['a sort', { sort: byNumber }, 'walk1', LIMIT],
    ['a filter and a sort', { filter: parentIs(PARENT), sort: byNumber }, 'lookup', LIMIT],
  ];

  describe.each(['off', ''])('with RECORD_INDEX=%s', (index) => {
    it.each(CASES)('%s', async (_name, query, path, rows) => {
      vi.stubEnv('RECORD_INDEX', index);
      resetIndexPlanCounts();
      const seen = explaining(db);
      const store = createRecordStore({ db: seen.db, schema: flagged, policy, actor });
      const got = await store.list({ typeId: type.id, limit: LIMIT, ...query });
      expect(got.rows).toHaveLength(rows);
      expect(indexPlanCounts()).toMatchObject({ [index === 'off' ? 'scan' : path]: 1 });
      expect(seen.rows).toHaveLength(1);
      // One pass over the tenant's records is COUNT rows; run again per record it is many times it.
      expect(seen.rows[0]).toBeLessThanOrEqual(2 * COUNT);
    });
  });

  // The cursor bounds the candidates themselves: a later page looks up its own records, not also
  // those of every page before it.
  it('a later page of a filter looks up no record of the pages before', async () => {
    vi.stubEnv('RECORD_INDEX', '');
    const query = { typeId: type.id, limit: LIMIT, filter: parentIs(PARENT) };
    const plain = createRecordStore({ db, schema: flagged, policy, actor });
    let cursor: string | null = null;
    for (let i = 0; i < 5; i++) {
      cursor = (await plain.list({ ...query, ...(cursor === null ? {} : { cursor }) })).nextCursor;
    }
    const seen = explaining(db);
    const store = createRecordStore({ db: seen.db, schema: flagged, policy, actor });
    const got = await store.list({ ...query, cursor: cursor as string });
    expect(got.rows).toHaveLength(LIMIT);
    const loops = seen.plans.flatMap(nodesOf).map((n) => n['Actual Loops']);
    expect(Math.max(...loops)).toBeLessThanOrEqual(2 * LIMIT);
  });

  it('a hidden field is not read from the table', async () => {
    vi.stubEnv('RECORD_INDEX', 'off');
    const seen = explaining(db);
    const rule = policy.types[type.id] as NonNullable<AccessPolicy['types'][string]>;
    const hiding: AccessPolicy = { types: { [type.id]: { ...rule, hidden: [f('number')] } } };
    const store = createRecordStore({ db: seen.db, schema: flagged, policy: hiding, actor });
    const { rows } = await store.list({ typeId: type.id, limit: LIMIT });
    expect(rows).toHaveLength(LIMIT);
    for (const row of rows) expect(Object.keys(row.values)).not.toContain(f('number'));
    // A typed column is not even named; a json document is read whole and the value taken out.
    expect(seen.texts).toHaveLength(1);
    const column = type.fields.find((x) => x.id === f('number'))?.column;
    if (storage === 'table') expect(seen.texts[0]).not.toContain(column);
  });
});

// The comparison and the order of a list by `createdAt` name the bare column, so its index gives
// the order: with sorts switched off a statement that hides the column still has to sort.
it('a list sorted by createdAt takes the order from the index, also after a cursor', async () => {
  const type = sampleType('json');
  const tenant = await createTestTenant();
  try {
    // The index is the split layout's; the legacy table never had one.
    await setRecordStorage(tenant.tenantId, 'split');
    const db = getTenantDb(tenant.tenantId);
    for (let i = 0; i < 30; i++) await insertRawRecord(db, type.id, {});
    const seen = explaining(db);
    const store = createRecordStore({
      db: seen.db,
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor,
    });
    const query: ListQuery = {
      typeId: type.id,
      sort: [{ field: 'createdAt', dir: 'asc' }],
      limit: 5,
    };
    const first = await store.list(query);
    await store.list({ ...query, cursor: first.nextCursor as string });
    expect(seen.plans).toHaveLength(2);
    // In a run of `pnpm test:moved` the type has its own table, with an index of its own.
    const created =
      testRecordPlacement() === 'moved' ? /^rt_m_[0-9a-f]{40}_created$/ : /created_(at|idx)/;
    for (const plan of seen.plans) {
      const nodes = nodesOf(plan);
      // One sort is there: the page's own rows by their place (`plan_pos`).
      const sorts = nodes.filter((n) => /Sort/.test(n['Node Type']));
      expect(sorts.every((n) => /plan_pos/.test(String(n['Sort Key'])))).toBe(true);
      const indexes = nodes.map((n) => n['Index Name'] ?? '');
      expect(indexes.some((name) => created.test(name))).toBe(true);
    }
  } finally {
    await purgeTenant(tenant.tenantId);
  }
});

// Each record of a page is looked up by its id. Were there another index over all rows that serves
// the tenant or the type, a planner that does not know the tenant could take that one and read every
// record of the tenant for each id (seconds at 50,000 records). An index of a record table therefore
// has a condition (`where deleted_at is null`), which the lookup does not meet. A record table is
// known by its system columns (records.md §1.1), whatever its name; partitions count too.
it('no record table has a second index over all its rows', async () => {
  const recordTables = `select t.oid from pg_class t
     where t.relkind in ('r', 'p')
       and (select count(*) from pg_attribute a where a.attrelid = t.oid and not a.attisdropped
               and a.attname in ('tenant_id', 'id', 'type_id', 'owner_id', 'version', 'deleted_at')
           ) = 6`;
  const [tables, second] = await withConn('migrator', 'tenant', async (c) => [
    await c.query(`select x.oid::regclass::text as name from (${recordTables}) x`),
    await c.query(
      `select x.indexrelid::regclass::text as name from pg_index x
        where x.indrelid in (${recordTables}) and x.indpred is null and not x.indisprimary`,
    ),
  ]);
  const names = (tables as { name: string }[]).map((t) => t.name);
  expect(names).toEqual(
    expect.arrayContaining(['tenant.records', 'tenant.records_v2', 'tenant.rt_sample']),
  );
  expect(names.length).toBeGreaterThan(3 + 31); // the partitions of `records_v2`
  expect(second).toEqual([]);
});

/** `n` records in one statement; the seventh points to RARE, all others to PARENT. */
const fill = (db: TenantDb, type: RecordTypeDef, n: number) =>
  commitChange(db, {
    actor,
    action: 'test.rows',
    object: { kind: 'type', id: type.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into ${tableOf(type)} (tenant_id, id, type_id, created_at, updated_at, c_uuid)
         select $1::uuid, x, $2::uuid, now(), now(), case when n = 7 then $4::uuid else $5::uuid end
           from unnest($3::uuid[]) with ordinality as u(x, n)`,
        [db.tenantId, type.id, Array.from({ length: n }, () => newId()), RARE, PARENT],
      );
    },
    audit: () => ({}),
    events: () => [{ topic: 'record.updated', payload: { typeId: type.id } }],
  });

// The state itself, with the planner as it is: statistics that are older than the workspace's
// records, as every new or freshly imported workspace has until the next ANALYZE.
describe('a workspace that is newer than the statistics', () => {
  const type = sampleType('table');
  const NEW = 3_000;
  const tenants: TestTenant[] = [];
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  it('a filter met by one record or by most reads the records once', async () => {
    const [known, fresh] = [await createTestTenant(), await createTestTenant()];
    tenants.push(known, fresh);
    await fill(getTenantDb(known.tenantId), type, 5_000);
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('analyze tenant.rt_sample');
      // Until the lists are read nobody else analyzes the table (other test files and autovacuum
      // do): the planner would then know the tenant, and this would show nothing.
      await c.query('begin');
      await c.query('lock table tenant.rt_sample in share update exclusive mode');
      try {
        const db = getTenantDb(fresh.tenantId);
        await fill(db, type, NEW);
        const plan = await db.read((tx) =>
          tx.query<{ 'QUERY PLAN': { Plan: { 'Plan Rows': number } }[] }>(
            'explain (format json) select id from tenant.rt_sample where type_id = $1::uuid',
            [type.id],
          ),
        );
        const expects = plan[0]?.['QUERY PLAN'][0]?.Plan['Plan Rows'];
        expect(expects, 'the planner does not know the tenant').toBeLessThan(NEW / 2);
        for (const [value, rows] of [
          [RARE, 1],
          [PARENT, LIMIT],
        ] as const) {
          const seen = explaining(db, '');
          const store = createRecordStore({
            db: seen.db,
            schema: sampleSchema(),
            policy: systemPolicy(),
            actor,
          });
          const field = fieldId(type, 'reference');
          const root = { op: 'eq' as const, left: { field }, right: { value } };
          const got = await store.list({ typeId: type.id, limit: LIMIT, filter: { v: 1, root } });
          expect(got.rows).toHaveLength(rows);
          expect(seen.rows).toHaveLength(1);
          expect(seen.rows[0]).toBeLessThanOrEqual(2 * NEW);
        }
      } finally {
        await c.query('rollback');
      }
    });
  }, 60_000);
});
