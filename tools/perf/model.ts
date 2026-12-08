// The K3 volume data set: its sizes, the one record type and where its ids are kept. Used by
// the seed (seed.ts) and the timing harness (k3-run.ts). Tools only; no application code
// imports this.
import { performance } from 'node:perf_hooks';
import type postgres from 'postgres';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import type { SchemaView } from '../../packages/records/src/contract.ts';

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

/** What warming read: the heap pages of `tenant.records` when it began and the pages its scan touched. */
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

/**
 * Reads every heap page of `tenant.records` once with a sequential scan on `sql`, a migrator
 * connection, so the operating system holds the K3 data set in its page cache before the
 * harness opens its first app-role transaction. The migrator is exempt from the tenant
 * transaction limit by design (requirement Q2.14); every K3 list and totals query is a
 * sequential scan of this heap, so on a cold cache its first read is bound by the disk and can
 * pass the 5 s limit, while warm it takes about half a second. Index paths are switched off for
 * this one transaction so the scan touches the heap, whatever rows row-level security lets the
 * migrator see. Throws when the scan touched fewer pages than the heap had.
 */
export async function warmRecords(sql: postgres.Sql): Promise<WarmReading> {
  const start = performance.now();
  return sql.begin(async (tx) => {
    await tx.unsafe(
      `select set_config('enable_indexscan', 'off', true), set_config('enable_indexonlyscan', 'off', true), set_config('enable_bitmapscan', 'off', true)`,
    );
    const size = await tx.unsafe(
      `select pg_relation_size('tenant.records'::regclass) / current_setting('block_size')::int as pages`,
    );
    const heapPages = Number(size[0]?.pages);
    const explained = await tx.unsafe(
      `explain (analyze, buffers, timing off, format json) select count(*) from tenant.records`,
    );
    const raw = explained[0]?.['QUERY PLAN'];
    const plan = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { Plan: PlanNode }[];
    const pagesRead = seqScanPages(plan[0]?.Plan ?? {}, 'records');
    if (!(pagesRead >= heapPages)) {
      throw new Error(
        `warming read ${pagesRead} of the ${heapPages} heap pages of tenant.records, not all`,
      );
    }
    return { heapPages, pagesRead, ms: performance.now() - start };
  }) as Promise<WarmReading>;
}

/** Warms the K3 data set on `erp_perf` as the migrator (see `warmRecords`). */
export async function warmDataSet(): Promise<WarmReading> {
  const sql = connect(migratorUrl());
  try {
    return await warmRecords(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}
