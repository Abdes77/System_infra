// The staging phase of a real tenant restore (docs/design/part-38.md §2.2, §2.11, §3.2, §4.2;
// TRST1S06): copies the tenant's rows of the snapshot into `tenant.restore_stage`, so the swap
// that follows is one short transaction inside the tenant's database.
// - First it clears the stages left by earlier ended runs of the tenant (and this run's own, so a
//   phase begun again starts clean).
// - Then, for each `restore`, `guard` and `counter` table of the manifest that exists live, in name
//   order, it reads the snapshot's rows of the tenant in primary-key order, `pageRows` rows a page
//   (500 unless the manifest says otherwise; `files` 20), each page as one JSON text built by the
//   database (`coalesce(jsonb_agg(to_jsonb(t) order by <key>), '[]')::text`), and hands the text
//   with the snapshot's column list to `restoreStagePut`. Rows are never parsed here, so every
//   value keeps its exact form on its way to `jsonb_populate_recordset` in the swap.
//   The table of a type that moved to one of its own is among them (moved-types.ts).
// - Page `seq 0` of every such table is always written (`'[]'` when the snapshot has no rows or
//   no such table): the swap refuses `stage_missing` for a table without a page.
// The position `{ table, after: [key values], seq }` is saved in `phase_cursor` after every page,
// which renews the lease; a stop between pages resumes at the next page (a page put again
// replaces itself).
import {
  authDb,
  getTenantDb,
  type JsonObject,
  type Row,
  restoreStageClear,
  restoreStagePut,
} from '@erp/db';
import type { PhaseContext, RestorePhase } from './engine.ts';
import { withMovedTypes } from './moved-types.ts';

/** Rows per stage page when the manifest names none. */
export const STAGE_PAGE_ROWS = 500;
/** The kinds whose tables are staged and swapped. */
const STAGED = new Set(['restore', 'guard', 'counter']);
const TABLE = /^[a-z_][a-z0-9_]{0,62}$/;

export type StageQuery = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

/**
 * The tables a real run stages and swaps: the `restore`, `guard` and `counter` entries of the
 * manifest that are tables of schema `tenant` in the database `q` reads (live), in name order.
 */
export async function stagedTables(
  q: StageQuery,
  manifest: PhaseContext['manifest'],
): Promise<string[]> {
  const names = Object.entries(manifest)
    .filter(([, info]) => STAGED.has(info.restore))
    .map(([name]) => name)
    .sort();
  for (const name of names) {
    if (!TABLE.test(name)) throw new TypeError(`restore stage: "${name}" is not a table name`);
  }
  if (names.length === 0) return [];
  const rows = await q(
    `select c.relname::text as name
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
        and c.relname::text = any($1::text[])`,
    [names],
  );
  const present = new Set(rows.map((r) => String(r.name)));
  return names.filter((name) => present.has(name));
}

// ---- reading the snapshot ----

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** How a key column is ordered and compared: as the database orders it, text by bytes. */
interface KeyColumn {
  name: string;
  kind: 'uuid' | 'int' | 'text' | 'other';
}

function kindOf(type: string): KeyColumn['kind'] {
  if (type === 'uuid') return 'uuid';
  if (type === 'smallint' || type === 'integer' || type === 'bigint') return 'int';
  if (type === 'text' || type === 'character varying') return 'text';
  return 'other';
}

interface TableShape {
  columns: string[];
  /** The key columns after `tenant_id`. */
  keys: KeyColumn[];
}

/** The columns and key of `tenant.<table>` in the database `q` reads, or null when it has none. */
async function shapeOf(q: StageQuery, table: string): Promise<TableShape | null> {
  const columns = await q(
    `select a.attname::text as name, c.oid is not null as present
       from (select to_regclass(format('tenant.%I', $1::text)) as oid) c
       left join pg_catalog.pg_attribute a
         on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [table],
  );
  if (columns.length === 0 || columns[0]?.present !== true) return null;
  const keys = await q(
    `select a.attname::text as name, pg_catalog.format_type(a.atttypid, null) as type
       from pg_catalog.pg_index i
       cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
       join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
      where i.indrelid = to_regclass(format('tenant.%I', $1::text)) and i.indisprimary
      order by k.ord`,
    [table],
  );
  if (keys.length === 0) throw new Error(`restore stage: tenant.${table} has no primary key`);
  return {
    columns: columns.filter((r) => typeof r.name === 'string').map((r) => String(r.name)),
    keys: keys
      .filter((r) => r.name !== 'tenant_id')
      .map((r) => ({ name: String(r.name), kind: kindOf(String(r.type)) })),
  };
}

const orderExpr = (alias: string, c: KeyColumn): string =>
  c.kind === 'uuid' || c.kind === 'int'
    ? `${alias}.${ident(c.name)}`
    : c.kind === 'text'
      ? `${alias}.${ident(c.name)} collate "C"`
      : `(${alias}.${ident(c.name)})::text collate "C"`;

const paramExpr = (c: KeyColumn, n: number): string =>
  c.kind === 'uuid'
    ? `$${n}::uuid`
    : c.kind === 'int'
      ? `$${n}::bigint`
      : `$${n}::text collate "C"`;

interface Page {
  /** The snapshot's columns of the table; null when the snapshot has no such table. */
  columns: string[] | null;
  /** The JSON text of the page's rows, as the database wrote it. */
  rows: string;
  count: number;
  /** The key of the page's last row (text of each key column); null for an empty page. */
  last: string[] | null;
  /** Whether the table has no rows after this page. */
  end: boolean;
}

/** One page of the tenant's rows of `table` in the snapshot, after `after`, in key order. */
async function snapshotPage(
  q: StageQuery,
  table: string,
  tenantId: string,
  after: string[] | null,
  limit: number,
): Promise<Page> {
  const shape = await shapeOf(q, table);
  if (shape === null) return { columns: null, rows: '[]', count: 0, last: null, end: true };
  const { keys } = shape;
  const params: unknown[] = [tenantId];
  let where = 't.tenant_id = $1::uuid';
  if (after !== null && keys.length > 0) {
    if (after.length !== keys.length) throw new Error('restore stage: the saved key does not fit');
    where += ` and (${keys.map((c) => orderExpr('t', c)).join(', ')}) > (${keys
      .map((c, i) => paramExpr(c, i + 2))
      .join(', ')})`;
    params.push(...after);
  }
  // A table keyed by `tenant_id` alone holds one row of the tenant: one page, no order.
  const paged = keys.length > 0;
  const order = (alias: string, desc = false) =>
    keys.map((c) => `${orderExpr(alias, c)}${desc ? ' desc' : ''}`).join(', ');
  const [row] = await q(
    `with page as (
       select t.* from tenant.${ident(table)} t where ${where}
       ${paged ? `order by ${order('t')} limit ${limit}` : ''})
     select coalesce(jsonb_agg(to_jsonb(p) ${paged ? `order by ${order('p')}` : ''}),
              '[]'::jsonb)::text as rows,
            count(*)::int as n,
            ${
              paged
                ? `(select array[${keys.map((c) => `(l.${ident(c.name)})::text`).join(', ')}]
                      from page l order by ${order('l', true)} limit 1)`
                : 'null::text[]'
            } as last
       from page p`,
    params,
  );
  const count = Number(row?.n ?? 0);
  const last = Array.isArray(row?.last) ? (row.last as unknown[]).map(String) : null;
  return {
    columns: shape.columns,
    rows: typeof row?.rows === 'string' ? row.rows : '[]',
    count,
    last,
    end: !paged || count < limit,
  };
}

// ---- the phase ----

interface StageCursor {
  table: string;
  after: string[] | null;
  seq: number;
}

function readCursor(value: JsonObject): StageCursor | null {
  if (typeof value.table !== 'string') return null;
  const seq = Number(value.seq);
  return {
    table: value.table,
    after: Array.isArray(value.after) ? value.after.map(String) : null,
    seq: Number.isSafeInteger(seq) && seq >= 0 ? seq : 0,
  };
}

const cursorJson = (c: StageCursor): JsonObject => ({ table: c.table, after: c.after, seq: c.seq });

/** Clears this run's stage and those of the tenant's earlier ended real runs. */
async function clearEarlierStages(ctx: PhaseContext): Promise<void> {
  const { tenantId, id } = ctx.run;
  const ended = await authDb('admin').query(
    `select id::text as id from platform.tenant_restore_runs
      where tenant_id = $1::uuid and id <> $2::uuid and not dry_run
        and state in ('done', 'failed', 'cancelled')
      order by created_at`,
    [tenantId, id],
  );
  for (const row of ended) await restoreStageClear(tenantId, String(row.id));
  await restoreStageClear(tenantId, id);
}

/** Rows per page of a table: its manifest's `pageRows`, else 500. */
function pageRowsOf(ctx: PhaseContext, table: string): number {
  const n = ctx.manifest[table]?.pageRows;
  return Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : STAGE_PAGE_ROWS;
}

/**
 * The `staging` phase: one page per step, its position saved after it; on to `swapping` once
 * every staged table has its pages.
 */
export const stagingPhase: RestorePhase = async (base) => {
  const ctx = await withMovedTypes(base);
  const run = ctx.run;
  const tables = await getTenantDb(run.tenantId, 'admin').read((tx) =>
    stagedTables((text, params) => tx.query(text, params ?? []), ctx.manifest),
  );
  let cursor = readCursor(run.phaseCursor);
  if (cursor === null) {
    await clearEarlierStages(ctx);
    const first = tables[0];
    if (first === undefined) return { next: 'swapping' };
    cursor = { table: first, after: null, seq: 0 };
    await ctx.saveCursor(cursorJson(cursor));
  }
  const snapshot = await ctx.snapshotTenant();
  for (;;) {
    const at: StageCursor = cursor;
    const page = await snapshot.read(async (tx) => {
      // Times inside `to_jsonb` are written in the session's zone: UTC, as everywhere else.
      await tx.query(`select set_config('TimeZone', 'UTC', true)`);
      return snapshotPage(
        (text, params) => tx.query(text, params ?? []),
        at.table,
        run.tenantId,
        at.after,
        pageRowsOf(ctx, at.table),
      );
    });
    if (page.count > 0 || at.seq === 0) {
      await restoreStagePut(
        run.tenantId,
        run.id,
        at.table,
        at.seq,
        page.columns ?? ['tenant_id'],
        page.rows,
      );
    }
    if (page.end || page.last === null) {
      const next = tables.find((name) => name > at.table);
      if (next === undefined) return { next: 'swapping' };
      cursor = { table: next, after: null, seq: 0 };
    } else {
      cursor = { table: at.table, after: page.last, seq: at.seq + 1 };
    }
    await ctx.saveCursor(cursorJson(cursor));
    if (ctx.outOfTime()) return { again: true };
  }
};
