// T16C-KS4, `pnpm perf:stock` (docs/design/part-16.md section 9): the speed of the stock card, the
// ledger list of one product in one warehouse, newest first, with 1,000,000 entries in one tenant.
// On database `erp_perf` (made and migrated when it is missing) it writes a tenant of its own with
// set-based inserts: entries over 200 products and 5 warehouses, uneven, over three years, their
// balances, and the index entries, state rows and links the record store would have written. Then it
// times page 1 and page 21 (50 rows a page, by cursor) through the record store as the client role,
// for two members: one who reads every entry, and one of the `warehouse` role of design 4.6 (a read
// condition on the units, the financial fields hidden). The reading of a page is the slower one's.
//
// Ten cards of at least 20,000 entries take turns. Two of them are there because the store finds
// their page another way: a product with exactly as many entries as a lookup takes, and a card
// without an entry of the last year. `byPath` of the result shows each way on its own.
//
// It prints `T16C_KS4_RESULT {json}` and one readable line and appends one row to docs/KPI_LOG.md
// (step tag `T16C_KS4_STEP`, else as tools/kpi/k3.mjs). Exit 1 when a page is over the target or
// nothing was measured. The tenant is removed at the end, also after a failure, and its tables are
// vacuumed, because K3 reads the same index and link tables; `--keep` leaves it, and the next run
// removes what is left. The K3 data and its marker are not touched. `--entries <n>` tries the tool
// with fewer entries: no row, no verdict.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type postgres from 'postgres';
import { toSchemaView } from '../../packages/config/src/index.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb, type TenantDb } from '../../packages/db/src/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { type AccessPolicy, buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import type {
  FieldDef,
  ListQuery,
  RecordStore,
  RecordTypeDef,
  SchemaView,
} from '../../packages/records/src/index.ts';
import {
  createRecordStore,
  indexPlanCounts,
  recordIndexOff,
  resetIndexPlanCounts,
} from '../../packages/records/src/index.ts';
import {
  COLUMN_CAST,
  type IndexColumn,
  indexColumnOf,
  indexValueSql,
} from '../../packages/records/src/store/index-entries.ts';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { isMain, repoRoot } from '../kpi/lib.mjs';
import { ensureDatabase } from './fleet-seed.ts';
import { recording, type Sent } from './k3-scoped.ts';
import { migratorUrl, partOf, usePerfEnv } from './model.ts';
import { readingOf } from './writes.ts';

export const TARGET_MS = 300;
export const ENTRIES = 1_000_000;
export const PRODUCTS = 200;
export const WAREHOUSES = 5;
export const PAGE_SIZE = 50;
/** The late page is page `CURSORS + 1`. */
export const CURSORS = 20;
export const RUNS = 100;
/** The fewest entries `--entries` takes: every measured card must reach past page 21. */
export const MIN_TRIAL = 60_000;
const DAYS = 3 * 365;
const SUBDOMAIN = 'stock-ks4';
const PLAN = 'stock-ks4';

/** The entries of the measured cards at `ENTRIES`; the first two are the special ones. */
export const MEASURED = [
  20_000, 20_000, 20_000, 21_000, 22_000, 25_000, 28_000, 32_000, 40_000, 50_000,
] as const;

export interface Card {
  n: number;
  product: string;
  warehouse: string;
  entries: number;
  /** No entry of the last 400 days. */
  quiet: boolean;
  /** Minor units of one unit: every value of the card is its quantity times this. */
  cost: number;
  measured: boolean;
}

/**
 * The cards of a tenant with `total` entries: `MEASURED` (scaled with `total`), one product each,
 * and the rest over the other cards by falling weights. The product of the first measured card has
 * no other card, so its entries are exactly those of the card.
 */
export function cardsFor(
  total: number,
  products: readonly string[],
  warehouses: readonly string[],
): Card[] {
  const card = (p: number, w: number, entries: number, measured: boolean, quiet = false): Card => ({
    n: p * warehouses.length + w,
    product: products[p] as string,
    warehouse: warehouses[w] as string,
    entries,
    quiet,
    cost: 100 + ((p * 37) % 900),
    measured,
  });
  const cards = MEASURED.map((size, p) =>
    card(p, p % warehouses.length, Math.round((size * total) / ENTRIES), true, p === 1),
  );
  const rest: Card[] = [];
  for (let w = 0; w < warehouses.length; w++) {
    for (let p = 1; p < products.length; p++) {
      if (p < MEASURED.length && p % warehouses.length === w) continue;
      rest.push(card(p, w, 0, false));
    }
  }
  const left = total - cards.reduce((n, c) => n + c.entries, 0);
  const weights = rest.map((_, i) => 1 / (i + 20));
  const sum = weights.reduce((a, b) => a + b, 0);
  for (const [i, c] of rest.entries()) {
    c.entries = Math.floor((left * (weights[i] as number)) / sum);
  }
  // What rounding left over goes to the first cards, one each.
  const over = left - rest.reduce((n, c) => n + c.entries, 0);
  for (const c of rest.slice(0, over)) c.entries += 1;
  return [...cards, ...rest].filter((c) => c.entries > 0);
}

/** The types of the stock ledger as the CRM template brings them. */
export function stockTypes(): SchemaView {
  const objects = ['product', 'stock_move', 'stock_move_line', 'stock_entry', 'stock_balance'];
  return toSchemaView({
    objects: objects.flatMap(
      (name) =>
        JSON.parse(readFileSync(join(repoRoot, 'templates/crm/objects', `${name}.json`), 'utf8'))
          .objects as LiveObject[],
    ),
  });
}
export const typeOf = (schema: SchemaView, key: string): RecordTypeDef => {
  const type = schema.types.find((t) => t.key === key);
  if (!type) throw new Error(`the template has no type ${key}`);
  return type;
};
const fieldOf = (type: RecordTypeDef, key: string): FieldDef => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`the type ${type.key} has no field ${key}`);
  return field;
};

/** The fields of the entry type the record index keeps, and those that get a link row. */
export const indexedFields = (type: RecordTypeDef): FieldDef[] =>
  type.fields.filter((f) => f.indexed === true && indexColumnOf(f) !== null);
export const linkFields = (type: RecordTypeDef): FieldDef[] =>
  type.fields.filter((f) => f.type === 'reference');

// ---------- the seed ----------

/** A repeatable whole number in [0, m) for entry `i` of card `n`. */
const h = (salt: number, m: string | number, i = 'i'): string =>
  `(abs(hashtextextended(n || ':' || ${i}, ${salt})) % ${m})::int`;

/**
 * The entries of the cards ($3) of the tenant ($1), type $2, legal entity $4. On each card a
 * receipt is followed by an issue of at most its quantity, so no quantity falls below zero. They
 * are written in the order of their days with the cards mixed, as postings are: the rows of one
 * card stand far apart in the table.
 */
const ENTRY_SQL = `
  with cards as (
    select * from jsonb_to_recordset($3::text::jsonb)
      as c(n int, product uuid, warehouse uuid, entries int, quiet boolean, cost int)
  ), days as (
    select c.*, i, current_date - case when c.quiet then 400 + ${h(1, DAYS - 400)}
                                       else 1 + ${h(1, DAYS)} end as day
      from cards c cross join lateral generate_series(1, c.entries) as g(i)
  ), placed as (
    select *, row_number() over (partition by n order by day, i) as k from days
  ), received as (
    select *, 5 + ${h(2, 40, '((k + 1) / 2)')} as got from placed
  ), moved as (
    select *, case when k % 2 = 1 then got else -1 - ${h(3, 'got', 'k')} end as qty from received
  ), summed as (
    select *, sum(qty) over (partition by n order by k rows unbounded preceding) as after,
           ${h(4, 10, 'k')} as way from moved
  ), posted as (
    select *, row_number() over (order by day, ${h(5, 1_000_000, 'k')}, n, k) as seq from summed
  )
  insert into tenant.rt_stock_entry
    (tenant_id, id, type_id, created_at, updated_at, move_id, line_id, legal_entity_id,
     warehouse_id, product_id, entry_date, kind, reason, quantity, value, value_currency,
     quantity_after, value_after, value_after_currency)
  select $1::uuid, gen_random_uuid(), $2::uuid, day + time '12:00', day + time '12:00',
         md5($1::text || ':' || seq / 8)::uuid, gen_random_uuid(), $4::uuid, warehouse, product, day,
         case way when 0 then 'transfer' when 1 then 'count'
                  else case when qty > 0 then 'receipt' else 'issue' end end,
         case when way = 0 then null when way = 1 then 'count'
              when qty > 0 then 'purchase' else 'sale' end,
         qty, qty * cost::bigint, 'EUR', after, after * cost::bigint, 'EUR'
    from posted order by seq`;

/** The balance of each card of the tenant ($1), type $2: the sums of its entries. */
const BALANCE_SQL = `
  insert into tenant.rt_stock_balance
    (tenant_id, id, type_id, warehouse_id, legal_entity_id, product_id, on_hand, value,
     value_currency, average_cost, average_cost_currency, cost_rate, last_entry_at)
  select $1::uuid, gen_random_uuid(), $2::uuid, e.warehouse_id, e.legal_entity_id, e.product_id,
         sum(e.quantity), sum(e.value), 'EUR',
         case when sum(e.quantity) > 0 then round(sum(e.value) / sum(e.quantity)) end,
         case when sum(e.quantity) > 0 then 'EUR' end,
         case when sum(e.quantity) > 0
              then round(sum(e.value) / sum(e.quantity), 12)::numeric(33, 12)::text end,
         max(e.created_at)
    from tenant.rt_stock_entry e where e.tenant_id = $1::uuid
   group by e.warehouse_id, e.legal_entity_id, e.product_id`;

const VALUE_COLUMNS = Object.keys(COLUMN_CAST) as IndexColumn[];

/** The index entries of one field of every live entry, with the store's own value expression. */
function indexSql(type: RecordTypeDef, field: FieldDef): string {
  const own = indexColumnOf(field);
  const value = indexValueSql(type, field);
  const values = VALUE_COLUMNS.map((c) => (c === own ? value : `null::${COLUMN_CAST[c]}`));
  return `
    insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, ${VALUE_COLUMNS.join(', ')})
    select r.tenant_id, r.type_id, r.id, $2::uuid, ${values.join(', ')}
      from tenant.${type.table} r
     where r.tenant_id = $1::uuid and r.deleted_at is null and ${value} is not null`;
}

/** The link rows of one reference field of every entry (`syncLinks` of the record store). */
const linkSql = (type: RecordTypeDef, field: FieldDef): string => `
  insert into tenant.record_links (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
  select r.tenant_id, r.type_id, r.id, $2::uuid, r.${field.column}
    from tenant.${type.table} r where r.tenant_id = $1::uuid and r.${field.column} is not null`;

/**
 * Writes the ledger of `cards` into the tenant, in the split layout: the entries, the balances,
 * for the entries what the record store keeps beside them, and the live counts. One transaction as the table owner.
 */
export async function fillLedger(
  sql: postgres.Sql,
  tenantId: string,
  schema: SchemaView,
  cards: readonly Card[],
): Promise<void> {
  const entry = typeOf(schema, 'stock_entry');
  const balance = typeOf(schema, 'stock_balance');
  await sql.begin(async (tx) => {
    await tx.unsafe(
      `select set_config('app.tenant_id', $1, true), set_config('work_mem', '256MB', true)`,
      [tenantId],
    );
    await tx.unsafe(
      `insert into tenant.storage_state (tenant_id, key, value) values ($1::uuid, 'records', 'split')
       on conflict (tenant_id, key) do update set value = excluded.value`,
      [tenantId],
    );
    await tx.unsafe(ENTRY_SQL, [tenantId, entry.id, JSON.stringify(cards), newId()]);
    await tx.unsafe(BALANCE_SQL, [tenantId, balance.id]);
    for (const f of indexedFields(entry)) await tx.unsafe(indexSql(entry, f), [tenantId, f.id]);
    for (const f of linkFields(entry)) await tx.unsafe(linkSql(entry, f), [tenantId, f.id]);
    await tx.unsafe(
      `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
       select $1::uuid, $2::uuid, f.id, true, now() from unnest($3::uuid[]) as f(id)`,
      [tenantId, entry.id, indexedFields(entry).map((f) => f.id) as never],
    );
    // As the job `records.counts` leaves them: from 50,000 records `list` guards its scan.
    for (const type of [entry, balance]) {
      await tx.unsafe(
        `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
         select $1::uuid, $2::uuid, count(*), now() from tenant.${type.table}
          where tenant_id = $1::uuid`,
        [tenantId, type.id],
      );
    }
  });
}

/** Runs `fn` in a transaction of the table owner with the tenant set. */
const inTenant = <T>(
  sql: postgres.Sql,
  tenantId: string,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> =>
  sql.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    return fn(tx);
  }) as Promise<T>;

const TABLES = [
  'tenant.rt_stock_entry',
  'tenant.rt_stock_balance',
  'tenant.record_links',
  'tenant.record_index_fields',
  'tenant.record_counts',
  'tenant.storage_state',
];

/**
 * The tables `fillLedger` writes; of the index only the part that holds the tenant. A fill that
 * was rolled back leaves dead rows in a part no row names any more: then the whole index.
 */
export async function filledTables(sql: postgres.Sql, tenantId: string): Promise<string[]> {
  const part = await inTenant(sql, tenantId, (tx) =>
    partOf(tx, 'tenant.record_index_v2', tenantId),
  );
  return [...TABLES, part ?? 'tenant.record_index_v2'];
}

async function vacuum(sql: postgres.Sql, tables: readonly string[]): Promise<void> {
  for (const table of tables) await sql.unsafe(`vacuum (analyze) ${table}`);
}

/** Refuses a ledger that is not the one asked for. */
async function checkSeed(
  sql: postgres.Sql,
  tenantId: string,
  entries: number,
  type: RecordTypeDef,
): Promise<void> {
  const [row] = await inTenant(sql, tenantId, (tx) =>
    tx.unsafe(
      `with sums as (
         select warehouse_id, product_id, count(*) as n, sum(quantity) as q, sum(value) as v
           from tenant.rt_stock_entry where tenant_id = $1::uuid group by 1, 2
       )
       select (select sum(n) from sums)::int as entries,
              (select count(*) from sums full join
                 (select * from tenant.rt_stock_balance where tenant_id = $1::uuid) b
                 using (warehouse_id, product_id)
                where b.on_hand is distinct from sums.q or b.value is distinct from sums.v)::int as wrong,
              (select count(*) from tenant.record_index_v2 where tenant_id = $1::uuid)::int as indexed`,
      [tenantId],
    ),
  );
  const indexed = entries * indexedFields(type).length;
  if (row?.entries !== entries || row.wrong !== 0 || row.indexed !== indexed) {
    throw new Error(`the seed is not whole: ${JSON.stringify(row)}`);
  }
}

/** Removes the tenant of this tool, whole or half written; answers whether there was one. */
async function removeTenant(sql: postgres.Sql): Promise<boolean> {
  const [found] = await sql.unsafe<{ id: string }[]>(
    'select id::text as id from platform.tenants where subdomain = $1',
    [SUBDOMAIN],
  );
  if (found) {
    const tables = await filledTables(sql, found.id);
    await sql.begin(async (tx) => {
      await tx.unsafe('select tenant_fn.purge_tenant($1::uuid)', [found.id]);
      await tx.unsafe('delete from platform.tenants where id = $1::uuid', [found.id]);
    });
    await vacuum(sql, tables);
  }
  await sql.unsafe('delete from platform.plans where key = $1', [PLAN]);
  return found !== undefined;
}

async function createTenant(sql: postgres.Sql): Promise<string> {
  const id = newId();
  await sql.begin(async (tx) => {
    await tx.unsafe(`insert into platform.plans (key, name) values ($1, 'Stock card speed')`, [
      PLAN,
    ]);
    const made = await tx.unsafe(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1::uuid, 'Stock card speed', $2, 'active', d.region, d.id, $3
         from platform.databases d where d.id = 'main' returning id`,
      [id, SUBDOMAIN, PLAN],
    );
    if (made.length !== 1) throw new Error('erp_perf has no database "main"');
  });
  return id;
}

// ---------- the measurement ----------

/** The two members: `all` reads every entry, `warehouse` is the role of design part 16, 4.6. */
export const MEMBERS = ['all', 'warehouse'] as const;
export type Member = (typeof MEMBERS)[number];

export function memberPolicy(
  type: RecordTypeDef,
  member: Member,
  userId: string,
  units: readonly string[],
): AccessPolicy {
  const when = {
    v: 1 as const,
    root: {
      op: 'in' as const,
      left: { field: fieldOf(type, 'warehouse').id },
      right: [{ var: 'user.orgUnitsBelow' }],
    },
  };
  const hidden = type.fields.filter((f) => f.tags?.includes('financial'));
  const rule =
    member === 'all'
      ? { read: { allow: true } }
      : {
          read: { allow: true, when },
          fields: Object.fromEntries(hidden.map((f) => [f.id, 'hidden' as const])),
        };
  return buildAccessPolicy([{ id: newId(), grants: {}, rules: { [type.id]: rule } }], {
    id: userId,
    orgUnits: [...units],
    orgUnitsBelow: [...units],
  });
}

/** The list of one card: newest day first, then by id. */
export function cardQuery(
  type: RecordTypeDef,
  card: Pick<Card, 'product' | 'warehouse'>,
): ListQuery {
  const is = (key: string, value: string) => ({
    op: 'eq' as const,
    left: { field: fieldOf(type, key).id },
    right: { value },
  });
  return {
    typeId: type.id,
    filter: {
      v: 1,
      root: { op: 'and', args: [is('product', card.product), is('warehouse', card.warehouse)] },
    },
    sort: [
      { field: fieldOf(type, 'entry_date').id, dir: 'desc' },
      { field: 'id', dir: 'desc' },
    ],
    limit: PAGE_SIZE,
  };
}

const PAGES = ['page 1', `page ${CURSORS + 1}`] as const;
interface Timing {
  member: Member;
  page: string;
  card: number;
  ms: number;
}
export interface PageReading {
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  runs: number;
}
export const readingFor = (ms: number[]): PageReading => {
  const { p50, p95 } = readingOf(ms);
  return { p50Ms: p50, p95Ms: p95, maxMs: Math.round(Math.max(...ms) * 10) / 10, runs: ms.length };
};

export interface Result {
  entries: number;
  cards: number;
  smallestCard: number;
  page1P95Ms: number;
  page21P95Ms: number;
  /** `<member>, <page>`. */
  pages: Record<string, PageReading>;
  /** `<how the store found the page>`: every timing of it, and what its last plan reads. */
  byPath: Record<string, PageReading & { reads: string[] }>;
}

/** The slower of the two members is the reading of a page. */
export function pageP95(pages: Record<string, PageReading>, page: string): number {
  const all = MEMBERS.map((m) => pages[`${m}, ${page}`]?.p95Ms ?? Number.NaN);
  const worst = Math.max(...all);
  if (Number.isNaN(worst)) throw new Error(`${page} was not measured for every member`);
  return worst;
}

export const targetMet = (r: Pick<Result, 'page1P95Ms' | 'page21P95Ms'>): boolean =>
  r.page1P95Ms <= TARGET_MS && r.page21P95Ms <= TARGET_MS;

/** The index made for the stock card (migration 1602), and whether a timed page was read by it. */
export const CARD_INDEX = 'rt_stock_entry_card_idx';
export const usesCardIndex = (r: Pick<Result, 'byPath'>): boolean =>
  Object.values(r.byPath).some((p) => p.reads.includes(CARD_INDEX));

/** The KPI_LOG.md row of a result. */
export function ks4Row(date: string, tag: string, r: Result): string {
  const slowest = Object.entries(r.byPath).map(([path, p]) => `${path} ${p.p95Ms} ms`);
  return (
    `| ${date} | ${tag} | T16C-KS4 | p95 page 1 ${r.page1P95Ms} ms, page 21 ${r.page21P95Ms} ms | ` +
    `target ${TARGET_MS} ms ${targetMet(r) ? 'met' : 'missed'}; ${r.entries} entries, ` +
    `${MEASURED.length} cards of at least ${r.smallestCard}, the slower of two members; ` +
    `p95 by the way the page was found: ${slowest.join(', ')}; ` +
    `${CARD_INDEX} ${usesCardIndex(r) ? 'used' : 'not used'} |`
  );
}

interface PlanNode {
  'Node Type'?: string;
  'Relation Name'?: string;
  'Index Name'?: string;
  Plans?: PlanNode[];
}
/** What a plan reads: the names of its indexes, and `seq scan of <table>` for a table read whole. */
export function readsOf(node: PlanNode): string[] {
  const own = node['Index Name']
    ? [node['Index Name']]
    : node['Node Type'] === 'Seq Scan'
      ? [`seq scan of ${node['Relation Name']}`]
      : [];
  return [...new Set([...own, ...(node.Plans ?? []).flatMap(readsOf)])].sort();
}

/** How the store finds the page of `query`, and what the plan of its last statement reads. */
async function wayOf(
  db: TenantDb,
  storeOn: (db: TenantDb) => RecordStore,
  query: ListQuery,
): Promise<{ path: string; reads: string[] }> {
  const sent: Sent[] = [];
  resetIndexPlanCounts();
  await storeOn(recording(db, sent)).list(query);
  const counts = indexPlanCounts();
  const path = (['lookup', 'walk1', 'walk2', 'scan'] as const).find((p) => counts[p] > 0);
  const last = sent.filter((s) => s.text.includes('rt_stock_entry')).at(-1);
  if (!path || !last) throw new Error('the list sent no statement over the ledger');
  const [row] = await db.read((tx) =>
    tx.query<{ 'QUERY PLAN': unknown }>(`explain (format json) ${last.text}`, last.params),
  );
  const raw = row?.['QUERY PLAN'];
  const plan = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { Plan: PlanNode }[];
  return { path, reads: plan.flatMap((p) => readsOf(p.Plan)) };
}

export async function measure(
  tenantId: string,
  schema: SchemaView,
  cards: readonly Card[],
  runs = RUNS,
): Promise<Omit<Result, 'entries' | 'cards'>> {
  const type = typeOf(schema, 'stock_entry');
  const measured = cards.filter((c) => c.measured);
  const units = [...new Set(cards.map((c) => c.warehouse))];
  const db = getTenantDb(tenantId, 'client');
  const stores = Object.fromEntries(
    MEMBERS.map((member) => {
      const userId = newId();
      const policy = memberPolicy(type, member, userId, units);
      const actor = { userId, staffId: null, requestId: 'perf-stock' };
      return [member, (on: TenantDb) => createRecordStore({ db: on, schema, policy, actor })];
    }),
  ) as Record<Member, (on: TenantDb) => RecordStore>;

  // The two queries of each card, and the ids each page must hold, read past the store.
  const queries: ListQuery[][] = [];
  const expected: string[][] = [];
  for (const card of measured) {
    const first = cardQuery(type, card);
    let cursor: string | null = null;
    for (let i = 0; i < CURSORS; i++) {
      cursor = (await stores.all(db).list(cursor ? { ...first, cursor } : first)).nextCursor;
      if (!cursor) throw new Error(`a card of ${card.entries} entries ends before page 21`);
    }
    queries.push([first, { ...first, cursor: cursor as string }]);
    for (const offset of [0, CURSORS * PAGE_SIZE]) {
      const rows = await db.read((tx) =>
        tx.query<{ id: string }>(
          `select id::text as id from tenant.rt_stock_entry
            where tenant_id = $1::uuid and product_id = $2::uuid and warehouse_id = $3::uuid
            order by entry_date desc, id desc limit $4 offset $5`,
          [tenantId, card.product, card.warehouse, PAGE_SIZE, offset],
        ),
      );
      expected.push(rows.map((r) => r.id));
    }
  }

  const timings: Timing[] = [];
  for (const member of MEMBERS) {
    const store = stores[member](db);
    for (const [p, page] of PAGES.entries()) {
      // One turn over the cards warms up; every run is another card than the one before.
      for (let i = -measured.length; i < runs; i++) {
        const card = (i + measured.length) % measured.length;
        const start = performance.now();
        const { rows } = await store.list(queries[card]?.[p] as ListQuery);
        const ms = performance.now() - start;
        if (rows.map((r) => r.id).join() !== expected[card * 2 + p]?.join()) {
          throw new Error(`${page} of card ${card} for member "${member}" has other rows`);
        }
        if (i >= 0) timings.push({ member, page, card, ms });
      }
    }
  }

  const byPath: Record<string, { ms: number[]; reads: Set<string> }> = {};
  for (const member of MEMBERS) {
    for (const [p, page] of PAGES.entries()) {
      for (const card of measured.keys()) {
        const way = await wayOf(db, stores[member], queries[card]?.[p] as ListQuery);
        const name = `${way.path} (${member})`;
        byPath[name] ??= { ms: [], reads: new Set() };
        const entry = byPath[name];
        for (const i of way.reads) entry.reads.add(i);
        for (const t of timings) {
          if (t.member === member && t.page === page && t.card === card) entry.ms.push(t.ms);
        }
      }
    }
  }
  const pages: Record<string, PageReading> = {};
  for (const member of MEMBERS) {
    for (const page of PAGES) {
      const of = timings.filter((t) => t.member === member && t.page === page);
      pages[`${member}, ${page}`] = readingFor(of.map((t) => t.ms));
    }
  }
  return {
    smallestCard: Math.min(...measured.map((c) => c.entries)),
    page1P95Ms: pageP95(pages, PAGES[0]),
    page21P95Ms: pageP95(pages, PAGES[1]),
    pages,
    byPath: Object.fromEntries(
      Object.entries(byPath).map(([k, v]) => [
        k,
        { ...readingFor(v.ms), reads: [...v.reads].sort() },
      ]),
    ),
  };
}

export interface Options {
  entries: number;
  keep: boolean;
}
export function optionsOf(argv: readonly string[]): Options {
  const out: Options = { entries: ENTRIES, keep: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--keep') out.keep = true;
    else if (argv[i] === '--entries' && /^[1-9]\d{0,6}$/.test(argv[i + 1] ?? '')) {
      out.entries = Number(argv[++i]);
    } else throw new Error('usage: pnpm perf:stock [--keep] [--entries <n>]');
  }
  if (out.entries < MIN_TRIAL || out.entries > ENTRIES) {
    throw new Error(`--entries takes ${MIN_TRIAL} to ${ENTRIES}`);
  }
  return out;
}

/** Seeds, measures and removes; true when the target is met (or the run was a trial). */
export async function main(options: Options): Promise<boolean> {
  if (recordIndexOff()) throw new Error('RECORD_INDEX=off: the record index is switched off');
  ensureDatabase();
  usePerfEnv();
  const sql = connect(migratorUrl());
  const started = Date.now();
  const say = (text: string) =>
    console.error(`perf:stock: ${text} (${Math.round((Date.now() - started) / 1000)} s)`);
  try {
    if (await removeTenant(sql)) say('a tenant left by an earlier run is removed');
    try {
      const tenantId = await createTenant(sql);
      const schema = stockTypes();
      const ids = (n: number) => Array.from({ length: n }, () => newId());
      const cards = cardsFor(options.entries, ids(PRODUCTS), ids(WAREHOUSES));
      await fillLedger(sql, tenantId, schema, cards);
      await vacuum(sql, await filledTables(sql, tenantId));
      await checkSeed(sql, tenantId, options.entries, typeOf(schema, 'stock_entry'));
      say(`${options.entries} entries on ${cards.length} cards`);
      const result: Result = {
        entries: options.entries,
        cards: cards.length,
        ...(await measure(tenantId, schema, cards)),
      };
      const readable = `T16C-KS4: p95 page 1 ${result.page1P95Ms} ms, page 21 ${result.page21P95Ms} ms at ${result.entries} entries, ${CARD_INDEX} ${usesCardIndex(result) ? 'used' : 'not used'}`;
      if (options.entries !== ENTRIES) {
        console.log(`T16C_KS4_TRIAL ${JSON.stringify(result)}`);
        console.log(`${readable} (a trial: no reading)`);
        return true;
      }
      const met = targetMet(result);
      console.log(`T16C_KS4_RESULT ${JSON.stringify(result)}`);
      console.log(`${readable}; target ${TARGET_MS} ms ${met ? 'met' : 'missed'}`);
      const tag = stepTag(repoRoot, { ...process.env, K3_STEP: process.env.T16C_KS4_STEP });
      logRow(repoRoot, ks4Row(new Date().toISOString().slice(0, 10), tag, result));
      return met;
    } finally {
      if (options.keep) say(`the tenant ${SUBDOMAIN} is kept; the next run removes it`);
      else {
        await removeTenant(sql);
        say('the tenant is removed');
      }
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (isMain(import.meta.url)) {
  try {
    // The pools of `getTenantDb` stay open: the process ends itself.
    process.exit((await main(optionsOf(process.argv.slice(2)))) ? 0 : 1);
  } catch (e) {
    console.error(`T16C-KS4: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
