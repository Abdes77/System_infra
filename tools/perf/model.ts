// The K3 volume data set: its sizes, the one record type and where its ids are kept. Used by
// the seed (seed.ts) and the timing harness (k3-run.ts). Tools only; no application code
// imports this.
import { performance } from 'node:perf_hooks';
import type postgres from 'postgres';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import type { SchemaView } from '../../packages/records/src/contract.ts';
import type { Expr, ListQuery } from '../../packages/records/src/index.ts';

export const SMALL_TENANTS = 1000;
export const RECORDS_PER_SMALL_TENANT = 200;
export const BIG_TENANT_RECORDS = 2_000_000;
/** Rows of one transaction for the big tenant (at least 10,000). */
export const BATCH_ROWS = 100_000;
export const USER_COUNT = 50;
/** The fields the index keeps (flagged `indexed` in `schemaOf`), by key. */
export const INDEXED_KEYS = ['status', 'amount', 'day'] as const;
export const MARKER_ID = 'k3-volume-v2';

/** The `perf` target: database `erp_perf`, one database for platform and tenant tables. */
export const perfEnv = localDbEnv('perf');
export const migratorUrl = (): string => {
  const url = perfEnv.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('the perf target has no migrator URL');
  return url;
};
/** Makes the perf URLs the ones `getTenantDb` and the other `@erp/db` entries read. */
export function usePerfEnv(): void {
  for (const [name, value] of Object.entries(perfEnv)) {
    if (value !== undefined) process.env[name] = value;
  }
}

/** What the marker row keeps: everything the harness needs to rebuild the schema. */
export interface PerfState {
  bigTenantId: string;
  smallTenantIds: string[];
  typeId: string;
  fields: {
    status: string;
    category: string;
    amount: string;
    price: string;
    day: string;
    moment: string;
    title: string;
    assignee: string;
  };
  statusOptions: string[];
  categoryOptions: string[];
  /** A category option that no row uses; the permission condition is `category ne` this. */
  unusedCategory: string;
  userIds: string[];
  bigRecords: number;
  smallTenants: number;
  perSmallTenant: number;
  seededAt: string;
}

export function schemaOf(state: PerfState): SchemaView {
  const options = (ids: string[]): { id: string }[] => ids.map((id) => ({ id }));
  const f = state.fields;
  return {
    types: [
      {
        id: state.typeId,
        key: 'perf_item',
        storage: 'json',
        labelFieldId: f.title,
        fields: [
          {
            id: f.status,
            key: 'status',
            type: 'choice',
            options: options(state.statusOptions),
            indexed: true,
          },
          {
            id: f.category,
            key: 'category',
            type: 'choice',
            options: options([...state.categoryOptions, state.unusedCategory]),
          },
          { id: f.amount, key: 'amount', type: 'number', indexed: true },
          { id: f.price, key: 'price', type: 'money' },
          { id: f.day, key: 'day', type: 'date', indexed: true },
          { id: f.moment, key: 'moment', type: 'dateTime' },
          { id: f.title, key: 'title', type: 'text' },
          { id: f.assignee, key: 'assignee', type: 'user' },
        ],
      },
    ],
  };
}

/** The rows of the K3 list page. */
export const K3_PAGE_SIZE = 50;
/** How many pages on the late page of the K3 list is: it is page `K3_CURSORS + 1`. */
export const K3_CURSORS = 20;

/**
 * The read condition of the role K3 reads as, on a single-choice field. No row has the unused
 * option, so every row passes and the count stays the seeded count; the condition is still
 * compiled into every query and evaluated for every row.
 */
export function k3ReadCondition(state: PerfState): Expr {
  return {
    v: 1,
    root: {
      op: 'ne',
      left: { field: state.fields.category },
      right: { value: state.unusedCategory },
    },
  };
}

/** The K3 list page: filtered by one status and a number range, newest date first. */
export function k3ListQuery(state: PerfState): ListQuery {
  const f = state.fields;
  return {
    typeId: state.typeId,
    filter: {
      v: 1,
      root: {
        op: 'and',
        args: [
          {
            op: 'eq',
            left: { field: f.status },
            right: { value: state.statusOptions[0] as string },
          },
          { op: 'gte', left: { field: f.amount }, right: { value: 2000 } },
          { op: 'lte', left: { field: f.amount }, right: { value: 6000 } },
        ],
      },
    },
    sort: [{ field: f.day, dir: 'desc' }],
    limit: K3_PAGE_SIZE,
  };
}

/** The marker row of a finished seed, or null. */
export async function readMarker(): Promise<PerfState | null> {
  const sql = connect(migratorUrl());
  try {
    const exists = await sql.unsafe(`select to_regclass('perf_seed.marker') as t`);
    if (!exists[0]?.t) return null;
    const rows = await sql.unsafe(`select state from perf_seed.marker where id = $1`, [MARKER_ID]);
    const state = rows[0]?.state;
    if (state === undefined) return null;
    return (typeof state === 'string' ? JSON.parse(state) : state) as PerfState;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** What warming read: the heap pages of a table when it began and the pages its scan touched. */
export interface WarmReading {
  heapPages: number;
  pagesRead: number;
  ms: number;
}

interface PlanNode {
  'Node Type'?: string;
  'Relation Name'?: string;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Plans?: PlanNode[];
}

/** The shared pages (hit or read) of every sequential scan of `relation` in an explain plan. */
export function seqScanPages(node: PlanNode, relation: string): number {
  const own =
    node['Node Type'] === 'Seq Scan' && node['Relation Name'] === relation
      ? (node['Shared Hit Blocks'] ?? 0) + (node['Shared Read Blocks'] ?? 0)
      : 0;
  return own + (node.Plans ?? []).reduce((n, child) => n + seqScanPages(child, relation), 0);
}

const RELATION = /^(tenant|tenant_part)\.([a-z][a-z0-9_]*)$/;

/**
 * Reads every heap page of one table (`schema.name`, in schema `tenant` or `tenant_part`) once
 * with a sequential scan on `sql`, a migrator connection, so the operating system holds it in its
 * page cache before the harness opens its first app-role transaction. The migrator is exempt from
 * the tenant transaction limit by design (requirement Q2.14); on a cold cache the first read of a
 * K3 table is bound by the disk and can pass the 5 s limit, warm it takes about half a second.
 * Index paths are switched off for this one transaction so the scan touches the heap, whatever
 * rows row-level security lets the migrator see; `tenantId` sets the tenant of the transaction
 * (a part of a split table is read whole either way). Throws when the scan touched fewer pages
 * than the heap had.
 */
export async function warmTable(
  sql: postgres.Sql,
  relation: string,
  tenantId: string | null = null,
): Promise<WarmReading> {
  const m = RELATION.exec(relation);
  if (!m?.[2]) throw new Error(`warmTable: not a table of the record store: ${relation}`);
  const name = m[2];
  const start = performance.now();
  return sql.begin(async (tx) => {
    await tx.unsafe(
      `select set_config('enable_indexscan', 'off', true), set_config('enable_indexonlyscan', 'off', true), set_config('enable_bitmapscan', 'off', true)`,
    );
    if (tenantId !== null) {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    }
    const size = await tx.unsafe(
      `select pg_relation_size($1::regclass) / current_setting('block_size')::int as pages`,
      [relation],
    );
    const heapPages = Number(size[0]?.pages);
    const explained = await tx.unsafe(
      `explain (analyze, buffers, timing off, format json) select count(*) from ${relation}`,
    );
    const raw = explained[0]?.['QUERY PLAN'];
    const plan = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { Plan: PlanNode }[];
    const pagesRead = seqScanPages(plan[0]?.Plan ?? {}, name);
    if (!(pagesRead >= heapPages)) {
      throw new Error(
        `warming read ${pagesRead} of the ${heapPages} heap pages of ${relation}, not all`,
      );
    }
    return { heapPages, pagesRead, ms: performance.now() - start };
  }) as Promise<WarmReading>;
}

/** Reads every heap page of `tenant.records` (the old layout) once; see `warmTable`. */
export function warmRecords(sql: postgres.Sql): Promise<WarmReading> {
  return warmTable(sql, 'tenant.records');
}

/** The storage state of a tenant: its `storage_state` row with key `records`, else the default. */
export const LAYOUT_SQL = `select coalesce(
    (select s.value from tenant.storage_state s where s.tenant_id = $1::uuid and s.key = 'records'),
    (select d.value from storage.defaults d where d.key = 'records')) as value`;

/** The part of a split table that holds the tenant of the transaction: `tenant_part.<table>_pNN`. */
export async function partOf(
  tx: postgres.TransactionSql,
  table: string,
  tenantId: string,
): Promise<string | null> {
  const rows = await tx.unsafe(
    `select t.tableoid::regclass::text as part from ${table} t where t.tenant_id = $1::uuid limit 1`,
    [tenantId],
  );
  const part = rows[0]?.part;
  return typeof part === 'string' ? part : null;
}

/** What the harness checks before it measures: the layout and the index of the big tenant. */
export interface IndexReadiness {
  /** `legacy`, `copying` or `split`. */
  layout: string;
  /** The indexed fields of the data set (`INDEXED_KEYS`). */
  fields: number;
  /** Of those, the fields with a ready state row. */
  readyFields: number;
  /** The entries of those fields in the index table of the layout. */
  entries: number;
  /** Records × indexed fields: every seeded record has a value for each. */
  needed: number;
  /** The tables of the layout that hold the big tenant (in `split`: its parts that have rows). */
  tables: string[];
}

/** Reads the layout and the index state of the big tenant as the migrator, the tenant set. */
export async function indexReadiness(state: PerfState): Promise<IndexReadiness> {
  const type = schemaOf(state).types[0];
  const ids = INDEXED_KEYS.map((k) => type?.fields.find((f) => f.key === k)?.id as string);
  const sql = connect(migratorUrl());
  try {
    return (await sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [state.bigTenantId]);
      const [layoutRow] = await tx.unsafe(LAYOUT_SQL, [state.bigTenantId]);
      const layout = String(layoutRow?.value ?? 'none');
      const split = layout === 'split';
      const [ready] = await tx.unsafe(
        `select count(distinct s.field_id)::int as n from tenant.record_index_fields s
          where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.ready
            and s.field_id = any($3::uuid[])`,
        [state.bigTenantId, state.typeId, ids as never],
      );
      const indexTable = split ? 'tenant.record_index_v2' : 'tenant.record_index';
      const [entries] = await tx.unsafe(
        `select count(*)::bigint::text as n from ${indexTable} e
          where e.tenant_id = $1::uuid and e.type_id = $2::uuid and e.field_id = any($3::uuid[])`,
        [state.bigTenantId, state.typeId, ids as never],
      );
      // A table without a row of the tenant has no part to name; the counts above refuse then.
      const tables = split
        ? [
            await partOf(tx, 'tenant.records_v2', state.bigTenantId),
            await partOf(tx, 'tenant.record_index_v2', state.bigTenantId),
          ].filter((t): t is string => t !== null)
        : ['tenant.records', 'tenant.record_index'];
      return {
        layout,
        fields: ids.length,
        readyFields: Number(ready?.n ?? 0),
        entries: Number(entries?.n ?? 0),
        needed: state.bigRecords * ids.length,
        tables,
      };
    })) as IndexReadiness;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Prepares and warms the big tenant's tables on `erp_perf` as the migrator: `vacuum (analyze)`
 * of each (a split leaves its parts without statistics and visibility until autovacuum comes;
 * the seed does the same for the old tables), then one read of every heap page (`warmTable`).
 */
export async function warmDataSet(
  tables: readonly string[],
  tenantId: string,
): Promise<WarmReading> {
  const sql = connect(migratorUrl());
  try {
    const total: WarmReading = { heapPages: 0, pagesRead: 0, ms: 0 };
    for (const table of tables) {
      if (!RELATION.test(table)) throw new Error(`warmDataSet: not a record table: ${table}`);
      await sql.unsafe(`vacuum (analyze) ${table}`);
      const r = await warmTable(sql, table, tenantId);
      total.heapPages += r.heapPages;
      total.pagesRead += r.pagesRead;
      total.ms += r.ms;
    }
    return total;
  } finally {
    await sql.end({ timeout: 5 });
  }
}
