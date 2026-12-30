// T16C-KS4, `pnpm perf:stock` (T16CS17): the cards of the seed, the options, the policies, the
// reading and the log row; and, on a tenant of a few entries, that the seed's SQL writes what the
// record store keeps beside an entry and that the measurement reads the pages it says.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import {
  commitChange,
  getTenantDb,
  type TenantWriteTx,
  type TestTenant,
} from '../../../packages/db/src/index.ts';
import { connect } from '../../../packages/db/src/migrate.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { maintainIndexMany } from '../../../packages/records/src/store/index-entries.ts';
import { syncLinksMany } from '../../../packages/records/src/store/links.ts';
import {
  CARD_INDEX,
  type Card,
  cardQuery,
  cardsFor,
  ENTRIES,
  filledTables,
  fillLedger,
  indexedFields,
  ks4Row,
  linkFields,
  MEASURED,
  MIN_TRIAL,
  measure,
  memberPolicy,
  optionsOf,
  type PageReading,
  PRODUCTS,
  pageP95,
  type Result,
  RUNS,
  readsOf,
  stockTypes,
  targetMet,
  typeOf,
  usesCardIndex,
  WAREHOUSES,
} from '../stock-ledger.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const ids = (n: number) => Array.from({ length: n }, () => newId());
const schema = stockTypes();
const type = typeOf(schema, 'stock_entry');

describe('the cards of the seed', () => {
  const cards = cardsFor(ENTRIES, ids(PRODUCTS), ids(WAREHOUSES));
  const total = (of: Card[]) => of.reduce((n, c) => n + c.entries, 0);

  it('holds 1,000,000 entries over 200 products and 5 warehouses, each card once', () => {
    expect(total(cards)).toBe(1_000_000);
    expect(new Set(cards.map((c) => c.product)).size).toBe(200);
    expect(new Set(cards.map((c) => c.warehouse)).size).toBe(5);
    expect(new Set(cards.map((c) => `${c.product} ${c.warehouse}`)).size).toBe(cards.length);
    expect(new Set(cards.map((c) => c.n)).size).toBe(cards.length);
  });

  it('measures ten cards of at least 20,000 entries, and no other card is as large', () => {
    const measured = cards.filter((c) => c.measured);
    expect(measured.map((c) => c.entries)).toEqual([...MEASURED]);
    expect(Math.min(...MEASURED)).toBe(20_000);
    const rest = cards.filter((c) => !c.measured).map((c) => c.entries);
    expect(Math.max(...rest)).toBeLessThan(20_000);
    expect(Math.max(...rest)).toBeGreaterThan(20 * Math.min(...rest));
  });

  it('has one product of exactly a lookup and one card without a recent entry', () => {
    const [lookup, quiet] = cards as [Card, Card];
    expect(total(cards.filter((c) => c.product === lookup.product))).toBe(20_000);
    expect(quiet.quiet).toBe(true);
    expect(total(cards.filter((c) => c.product === quiet.product))).toBeGreaterThan(20_000);
    expect(cards.filter((c) => c.quiet)).toHaveLength(1);
  });

  it('keeps its shape and its sum at the smallest trial, past page 21', () => {
    const small = cardsFor(MIN_TRIAL, ids(PRODUCTS), ids(WAREHOUSES));
    expect(total(small)).toBe(MIN_TRIAL);
    const least = Math.min(...small.filter((c) => c.measured).map((c) => c.entries));
    expect(least).toBeGreaterThan(21 * 50);
  });
});

describe('options', () => {
  it('measures a million entries and removes the tenant by default', () => {
    expect(optionsOf([])).toEqual({ entries: 1_000_000, keep: false });
    expect(optionsOf(['--keep', '--entries', '100000'])).toEqual({ entries: 100_000, keep: true });
  });
  it.each([['--entries'], ['--entries', '10'], ['--entries', '2000000'], ['--fast']])(
    'refuses %s %s',
    (...argv) => {
      expect(() => optionsOf(argv)).toThrow(/usage|--entries takes/);
    },
  );
});

describe('the list and its two members', () => {
  const units = ids(2);
  it('filters product and warehouse, newest day first, then the id, 50 rows', () => {
    const field = (key: string) => type.fields.find((f) => f.key === key)?.id;
    const q = cardQuery(type, { product: 'p', warehouse: 'w' });
    expect(q).toMatchObject({ typeId: type.id, limit: 50 });
    expect(q.sort).toEqual([
      { field: field('entry_date'), dir: 'desc' },
      { field: 'id', dir: 'desc' },
    ]);
    expect(JSON.stringify(q.filter)).toContain(String(field('product')));
    expect(JSON.stringify(q.filter)).toContain(String(field('warehouse')));
  });
  it('gives the warehouse role a condition on its units and hides the financial fields', () => {
    const policy = memberPolicy(type, 'warehouse', newId(), units).types[type.id];
    expect(policy?.read.allow).toBe(true);
    for (const u of units) expect(JSON.stringify(policy?.read.when)).toContain(u);
    const money = type.fields.filter((f) => f.type === 'money').map((f) => f.id);
    expect(money).toHaveLength(2);
    expect([...(policy?.hidden ?? [])].sort()).toEqual(money.sort());
  });
  it('lets the other member read every entry and write none', () => {
    const policy = memberPolicy(type, 'all', newId(), units).types[type.id];
    expect(policy?.read).toEqual({ allow: true });
    expect(policy?.create.allow).toBe(false);
  });
});

describe('the reading', () => {
  const page = (p95Ms: number): PageReading => ({ p50Ms: 1, p95Ms, maxMs: p95Ms, runs: 100 });
  const pages = {
    'all, page 1': page(10),
    'warehouse, page 1': page(30),
    'all, page 21': page(300),
    'warehouse, page 21': page(20),
  };
  const result: Result = {
    entries: ENTRIES,
    cards: 996,
    smallestCard: 20_000,
    page1P95Ms: pageP95(pages, 'page 1'),
    page21P95Ms: pageP95(pages, 'page 21'),
    pages,
    byPath: { 'scan (all)': { ...page(300), reads: ['seq scan of rt_stock_entry'] } },
  };
  it('is the slower member of each page', () => {
    expect([result.page1P95Ms, result.page21P95Ms]).toEqual([30, 300]);
    expect(() => pageP95({ 'all, page 1': page(10) }, 'page 1')).toThrow(/not measured/);
  });
  it('takes a hundred runs of each page and member', () => {
    expect(RUNS).toBe(100);
  });
  it('meets the target at 300 ms and misses it over that on either page', () => {
    expect(targetMet(result)).toBe(true);
    expect(targetMet({ ...result, page21P95Ms: 300.1 })).toBe(false);
    expect(targetMet({ ...result, page1P95Ms: 300.1 })).toBe(false);
  });
  it('is one row of the log under the id T16C-KS4', () => {
    const row = ks4Row('2026-12-30', 'T16CS17', result);
    expect(row).toMatch(
      /^\| 2026-12-30 \| T16CS17 \| T16C-KS4 \| p95 page 1 30 ms, page 21 300 ms \| target 300 ms met;/,
    );
    expect(row).toContain(`${CARD_INDEX} not used |`);
    expect(row.split('|')).toHaveLength(7);
    expect(ks4Row('2026-12-30', 'x', { ...result, page1P95Ms: 301 })).toContain('300 ms missed');
  });
  it('names what a plan reads, at any depth', () => {
    const reads = readsOf({
      'Node Type': 'Limit',
      Plans: [
        { 'Node Type': 'Seq Scan', 'Relation Name': 'rt_stock_entry' },
        { 'Node Type': 'Index Scan', 'Relation Name': 'x', 'Index Name': CARD_INDEX },
        { 'Node Type': 'Sort', Plans: [{ 'Node Type': 'Index Scan', 'Index Name': CARD_INDEX }] },
      ],
    });
    expect(reads).toEqual([CARD_INDEX, 'seq scan of rt_stock_entry']);
    expect(usesCardIndex({ byPath: { walk1: { ...page(1), reads } } })).toBe(true);
  });
});

describe('a small ledger in a tenant of its own', () => {
  const [p1, p2, w1, w2] = ids(4) as [string, string, string, string];
  const card = (n: number, product: string, warehouse: string, entries: number): Card => ({
    n,
    product,
    warehouse,
    entries,
    quiet: n === 1,
    cost: 125,
    measured: n < 2,
  });
  const cards = [card(0, p1, w1, 1_100), card(1, p2, w2, 1_060), card(2, p1, w2, 41)];
  const TOTAL = 2_201;
  let tenant: TestTenant;

  const read = <T extends object>(text: string): Promise<T[]> =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        return (await c.query(text)) as T[];
      } finally {
        await c.query('rollback');
      }
    });

  beforeAll(async () => {
    tenant = await createTestTenant();
    const sql = connect(String(process.env.MIGRATOR_TENANT_DATABASE_URL));
    try {
      await fillLedger(sql, tenant.tenantId, schema, cards);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('writes balances that are the sums and the last state of their entries', async () => {
    const rows = await read<Record<string, unknown>>(`
      with e as (
        select *, sum(quantity) over w as q, sum(value) over w as v,
               row_number() over (partition by product_id, warehouse_id
                                  order by entry_date desc, quantity_after desc) as back
          from tenant.rt_stock_entry
        window w as (partition by product_id, warehouse_id)
      )
      select b.product_id::text as product, b.warehouse_id::text as warehouse,
             count(e.*)::int as entries, min(e.quantity_after)::float8 as least,
             bool_and(b.on_hand = e.q and b.value = e.v) as sums,
             bool_or(e.quantity_after = b.on_hand and e.value_after = b.value) as last,
             bool_and(e.value = e.quantity * 125 and e.value_after = e.quantity_after * 125) as valued,
             (current_date - max(e.entry_date))::int as newest,
             (current_date - min(e.entry_date))::int as oldest
        from tenant.rt_stock_balance b
        join e on e.product_id = b.product_id and e.warehouse_id = b.warehouse_id
       group by b.product_id, b.warehouse_id`);
    expect(rows).toHaveLength(cards.length);
    for (const c of cards) {
      const row = rows.find((r) => r.product === c.product && r.warehouse === c.warehouse);
      expect(row).toMatchObject({ entries: c.entries, sums: true, last: true, valued: true });
      expect(Number(row?.least)).toBeGreaterThanOrEqual(0);
      expect(Number(row?.newest)).toBeGreaterThanOrEqual(c.quiet ? 400 : 1);
      expect(Number(row?.oldest)).toBeLessThanOrEqual(3 * 365);
    }
  });

  it('writes the index entries, links and state rows the record store writes', async () => {
    const INDEX = `select record_id::text, field_id::text, v_num::text, v_date::text, v_time::text,
        v_text, v_id::text from tenant.record_index_v2 order by record_id, field_id`;
    const LINKS = `select from_type_id::text, from_record_id::text, field_id::text,
        to_record_id::text from tenant.record_links order by from_record_id, field_id, to_record_id`;
    const seeded = { index: await read(INDEX), links: await read(LINKS) };
    expect(indexedFields(type).map((f) => f.key)).toEqual([
      'move',
      'warehouse',
      'product',
      'entry_date',
    ]);
    expect(seeded.index).toHaveLength(TOTAL * 4);
    expect(seeded.links).toHaveLength(TOTAL * 3);
    const ready = await read<{ field_id: string }>(
      `select field_id::text from tenant.record_index_fields where ready`,
    );
    expect(ready.map((r) => r.field_id).sort()).toEqual(
      indexedFields(type)
        .map((f) => f.id)
        .sort(),
    );

    const columns = linkFields(type).map((f) => `${f.column}::text as "${f.id}"`);
    const rows = await read<Record<string, string>>(
      `select id::text as id, ${columns.join(', ')} from tenant.rt_stock_entry`,
    );
    const written = rows.map(({ id, ...values }) => ({
      id: id as string,
      changes: Object.fromEntries(Object.entries(values).map(([f, to]) => [f, [null, to]])),
    }));
    await commitChange(getTenantDb(tenant.tenantId, 'client'), {
      actor: { userId: null, staffId: null, requestId: 'test.stock-ledger' },
      action: 'test.stock_ledger',
      object: { kind: 'test', id: type.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx: TenantWriteTx) => {
        await tx.query('delete from tenant.record_index_v2 where tenant_id = $1', [tx.tenantId]);
        await tx.query('delete from tenant.record_links where tenant_id = $1', [tx.tenantId]);
        await maintainIndexMany(
          tx,
          type,
          rows.map((r) => r.id as string),
        );
        await syncLinksMany(tx, type, written as Parameters<typeof syncLinksMany>[2]);
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.stock_ledger', payload: {} }],
    });
    expect(await read(INDEX)).toEqual(seeded.index);
    expect(await read(LINKS)).toEqual(seeded.links);
  });

  it('writes the live counts, from which the list guards its scan', async () => {
    const counts = await read<{ type_id: string; n: number }>(
      'select type_id::text, live_count::int as n from tenant.record_counts',
    );
    expect(Object.fromEntries(counts.map((c) => [c.type_id, c.n]))).toEqual({
      [type.id]: TOTAL,
      [typeOf(schema, 'stock_balance').id]: cards.length,
    });
  });

  it('vacuums the part of the index with its entries, or the whole index after a failed fill', async () => {
    const sql = connect(String(process.env.MIGRATOR_TENANT_DATABASE_URL));
    const empty = await createTestTenant();
    try {
      const card = cards[2] as Card;
      await sql.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [empty.tenantId]);
        await tx.unsafe(
          `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready)
           values ($1::uuid, $2::uuid, $3::uuid, false)`,
          [empty.tenantId, type.id, indexedFields(type)[0]?.id as string],
        );
      });
      // The state rows are written after the index entries: those are rolled back with them.
      await expect(fillLedger(sql, empty.tenantId, schema, [card])).rejects.toThrow(
        /record_index_fields/,
      );
      const after = await filledTables(sql, empty.tenantId);
      expect(after).toContain('tenant.record_index_v2');
      const filled = await filledTables(sql, tenant.tenantId);
      expect(filled).not.toContain('tenant.record_index_v2');
      expect(filled.filter((t) => /record_index_v2_p\d+$/.test(t))).toHaveLength(1);
    } finally {
      await sql.end({ timeout: 5 });
      await purgeTenant(empty.tenantId);
    }
  });

  it('times both pages of every measured card for both members', async () => {
    const r = await measure(tenant.tenantId, schema, cards, 4);
    expect(r.smallestCard).toBe(1_060);
    expect(Object.keys(r.pages).sort()).toEqual([
      'all, page 1',
      'all, page 21',
      'warehouse, page 1',
      'warehouse, page 21',
    ]);
    for (const p of Object.values(r.pages)) expect(p).toMatchObject({ runs: 4 });
    expect(Object.values(r.byPath).reduce((n, p) => n + p.runs, 0)).toBe(16);
    expect(Object.values(r.byPath).every((p) => p.reads.length > 0)).toBe(true);
  });
});
