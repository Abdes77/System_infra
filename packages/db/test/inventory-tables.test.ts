// The stock tables of part 16 (migrations 1600, 1602 and 1603, docs/design/part-16.md 3.1), as the
// app roles: every check refuses a bad row (one case per check), one live balance per warehouse and
// product, the card index serves the record store's order, a ledger entry is neither changed nor
// deleted, and a balance and a warehouse are never deleted. The cross-tenant proof is the
// table-driven isolation suite (K1), which reads these tables from the catalog.
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';

const TABLES = [
  'inventory_warehouses',
  'rt_stock_entry',
  'rt_stock_balance',
  'rt_stock_reorder',
] as const;
type Table = (typeof TABLES)[number];

/** A new row of the table's factory for `tenant`, with `over` laid over it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row as JsonObject),
  ...over,
});

/** The SQLSTATE of a statement run in a savepoint, or 'accepted'. */
async function run(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

function put(c: SqlRunner, table: Table, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  return run(c, text, params);
}

const count = async (c: SqlRunner, table: Table): Promise<number | undefined> =>
  (await c.query<{ n: number }>(`select count(*)::int as n from ${tbl(table)}`))[0]?.n;

/** One bad row per check, and per half of a check that has two; the code it is refused with. */
const BAD: [Table, string, JsonObject, string][] = [
  ['inventory_warehouses', 'address over 1000 characters', { address: 'x'.repeat(1001) }, CHECK],
  ['rt_stock_entry', 'version 0', { version: 0 }, CHECK],
  ['rt_stock_entry', 'extra that is an array', { extra: [] }, CHECK],
  ['rt_stock_entry', 'an unknown kind', { kind: 'gift' }, CHECK],
  ['rt_stock_entry', 'an unknown entry_type', { entry_type: 'opening' }, CHECK],
  ['rt_stock_entry', 'an unknown reason', { reason: 'theft' }, CHECK],
  // Both halves of these amounts are `not null`, which answers before the pair check.
  ['rt_stock_entry', 'value without a currency', { value_currency: null }, NOT_NULL],
  ['rt_stock_entry', 'a currency without a value', { value: null }, NOT_NULL],
  ['rt_stock_entry', 'value_after without a currency', { value_after_currency: null }, NOT_NULL],
  ['rt_stock_entry', 'a currency without a value_after', { value_after: null }, NOT_NULL],
  ['rt_stock_balance', 'version 0', { version: 0 }, CHECK],
  ['rt_stock_balance', 'extra that is a string', { extra: 'x' }, CHECK],
  ['rt_stock_balance', 'value without a currency', { value_currency: null }, NOT_NULL],
  ['rt_stock_balance', 'average_cost without a currency', { average_cost: 500 }, CHECK],
  ['rt_stock_balance', 'a currency without average_cost', { average_cost_currency: 'USD' }, CHECK],
  ['rt_stock_balance', 'cost_rate of eleven decimals', { cost_rate: '5.00000000000' }, CHECK],
  [
    'rt_stock_balance',
    'cost_rate of 21 digits',
    { cost_rate: `${'9'.repeat(21)}.${'0'.repeat(12)}` },
    CHECK,
  ],
  ['rt_stock_balance', 'cost_rate without a point', { cost_rate: '5x000000000000' }, CHECK],
  ['rt_stock_reorder', 'version 0', { version: 0 }, CHECK],
  ['rt_stock_reorder', 'extra that is an array', { extra: [] }, CHECK],
  ['rt_stock_reorder', 'min_quantity below 0', { min_quantity: '-0.000001' }, CHECK],
  ['rt_stock_reorder', 'reorder_quantity below 0', { reorder_quantity: '-1' }, CHECK],
];

for (const db of tenantDatabases()) {
  describe(`the stock tables (${db.id})`, () => {
    const tenant = newTenantId();
    const other = newTenantId();
    const asClient = <T>(of: string, fn: (c: SqlRunner) => Promise<T>) =>
      inTenant('client', db.target, of, fn);

    it('accept a row of each factory, with the defaults of design 3.1', async () => {
      await asClient(tenant, async (c) => {
        for (const table of TABLES) {
          expect(await put(c, table, rowOf(table, tenant)), table).toBe('accepted');
        }
        const [w] = await c.query(
          `select allow_negative, address, version, updated_by from ${tbl('inventory_warehouses')}`,
        );
        expect(w).toEqual({ allow_negative: false, address: '', version: 1, updated_by: null });
        const [e] = await c.query(
          `select entry_type, reason, line_id, quantity::text as quantity, version,
                  extra::text as extra from ${tbl('rt_stock_entry')}`,
        );
        expect(e).toEqual({
          entry_type: 'move',
          reason: null,
          line_id: null,
          quantity: '2.500000',
          version: 1,
          extra: '{}',
        });
        const [b] = await c.query(
          `select on_hand::text as on_hand, value::text as value, average_cost, cost_rate,
                  min_quantity, below_minimum, last_entry_at from ${tbl('rt_stock_balance')}`,
        );
        expect(b).toEqual({
          on_hand: '0.000000',
          value: '0',
          average_cost: null,
          cost_rate: null,
          min_quantity: null,
          below_minimum: false,
          last_entry_at: null,
        });
      });
    });

    it('accept the edges of each check', async () => {
      const edges: [Table, JsonObject][] = [
        ['inventory_warehouses', { address: 'x'.repeat(1000), allow_negative: true }],
        ...['receipt', 'issue', 'transfer', 'adjustment', 'count'].map(
          (kind): [Table, JsonObject] => ['rt_stock_entry', { kind }],
        ),
        ...[
          'purchase',
          'sale',
          'return',
          'production',
          'scrap',
          'internal_use',
          'correction',
          'count',
          'other',
        ].map((reason): [Table, JsonObject] => ['rt_stock_entry', { reason }]),
        ['rt_stock_entry', { entry_type: 'revaluation', quantity: '0', value: -1 }],
        ['rt_stock_balance', { average_cost: 500, average_cost_currency: 'USD' }],
        ['rt_stock_balance', { on_hand: '-3', cost_rate: `-${'9'.repeat(20)}.${'0'.repeat(12)}` }],
        ['rt_stock_reorder', { min_quantity: '0', reorder_quantity: '0' }],
      ];
      await asClient(tenant, async (c) => {
        for (const [table, over] of edges) {
          const answer = await put(c, table, rowOf(table, tenant, over));
          expect(answer, `${table} ${JSON.stringify(over)}`).toBe('accepted');
        }
      });
    });

    it.each(BAD)('%s refuses %s', async (table, _name, over, code) => {
      await asClient(tenant, async (c) => {
        expect(await put(c, table, rowOf(table, tenant, over))).toBe(code);
      });
    });

    it('hold one live balance per warehouse and product of a tenant', async () => {
      const pair = { warehouse_id: newId(), product_id: newId() };
      const deleted = { ...pair, deleted_at: '2026-01-01T00:00:00Z' };
      const balance = (of: string, over: JsonObject) => rowOf('rt_stock_balance', of, over);
      await asClient(tenant, async (c) => {
        expect(await put(c, 'rt_stock_balance', balance(tenant, deleted))).toBe('accepted');
        expect(await put(c, 'rt_stock_balance', balance(tenant, pair))).toBe('accepted');
        expect(await put(c, 'rt_stock_balance', balance(tenant, pair))).toBe(UNIQUE);
        expect(await put(c, 'rt_stock_balance', balance(tenant, deleted))).toBe('accepted');
        for (const over of [{ warehouse_id: newId() }, { product_id: newId() }]) {
          const row = balance(tenant, { ...pair, ...over });
          expect(await put(c, 'rt_stock_balance', row)).toBe('accepted');
        }
        // The same pair in a second tenant, while the first tenant's row stands.
        await c.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        expect(await put(c, 'rt_stock_balance', balance(other, pair))).toBe('accepted');
      });
    });

    it('allow two reorder rules for one warehouse and product', async () => {
      const pair = { warehouse_id: newId(), product_id: newId() };
      await asClient(tenant, async (c) => {
        for (const min_quantity of ['5', '8']) {
          const row = rowOf('rt_stock_reorder', tenant, { ...pair, min_quantity });
          expect(await put(c, 'rt_stock_reorder', row)).toBe('accepted');
        }
        expect(await count(c, 'rt_stock_reorder')).toBe(2);
      });
    });

    it('serve the stock card in the order of the record store from its index', async () => {
      const card = { warehouse_id: newId(), product_id: newId() };
      await asClient(tenant, async (c) => {
        for (const entry_date of ['2026-01-02', '2026-01-03', '2026-01-02']) {
          const row = rowOf('rt_stock_entry', tenant, { ...card, entry_date });
          expect(await put(c, 'rt_stock_entry', row)).toBe('accepted');
        }
        await c.query('set local enable_seqscan = off');
        await c.query('set local enable_bitmapscan = off');
        // On a few rows the planner may prefer a smaller index and a sort, by the size the card
        // index has grown to: with sorting off, a sort shows that no index gives the order.
        await c.query('set local enable_sort = off');
        await c.query('set local enable_incremental_sort = off');
        // The order the record store writes for `entry_date desc, id desc`
        // (packages/records/src/store/list.ts).
        const plan = await c.query<Record<string, string>>(
          `explain select r.id from ${tbl('rt_stock_entry')} r
            where r.tenant_id = $1::uuid and r.product_id = $2::uuid and r.warehouse_id = $3::uuid
              and r.deleted_at is null
            order by r.entry_date desc nulls last, r.id desc nulls last, r.id asc limit 51`,
          [tenant, card.product_id, card.warehouse_id],
        );
        const text = plan.map((line) => line['QUERY PLAN']).join('\n');
        expect(text).toContain('rt_stock_entry_card_idx');
        expect(text).not.toContain('Sort');
      });
    });

    describe.each(['client', 'admin'] as const)('as erp_%s', (role) => {
      it.each([
        ['rt_stock_entry', 'update', 'set quantity = 1'],
        ['rt_stock_entry', 'delete', ''],
        ['rt_stock_balance', 'delete', ''],
        ['inventory_warehouses', 'delete', ''],
      ] as const)('refuse on %s the statement %s, on own rows too', async (table, verb, set) => {
        await inTenant(role, db.target, tenant, async (c) => {
          expect(await put(c, table, rowOf(table, tenant))).toBe('accepted');
          const text =
            verb === 'update' ? `update ${tbl(table)} ${set}` : `delete from ${tbl(table)}`;
          expect(await run(c, text)).toBe(DENIED);
          expect(await run(c, `${text} where tenant_id = $1::uuid`, [tenant])).toBe(DENIED);
          expect(await count(c, table)).toBe(1);
        });
      });

      it('allow the writes the system and the users need', async () => {
        await inTenant(role, db.target, tenant, async (c) => {
          for (const table of TABLES) {
            expect(await put(c, table, rowOf(table, tenant)), table).toBe('accepted');
          }
          for (const text of [
            `update ${tbl('inventory_warehouses')} set allow_negative = true`,
            `update ${tbl('rt_stock_balance')} set on_hand = 4, version = version + 1`,
            `update ${tbl('rt_stock_reorder')} set min_quantity = 7`,
            `delete from ${tbl('rt_stock_reorder')}`,
          ]) {
            expect(await run(c, text), text).toBe('accepted');
          }
          expect(await count(c, 'rt_stock_reorder')).toBe(0);
        });
      });
    });
  });
}
