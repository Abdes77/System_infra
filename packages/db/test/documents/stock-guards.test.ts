// The stock moves and their lines (track T16C, migration 1601, docs/design/part-16.md 3.1) and the
// ledger (1602), on the shared test databases: what the guards of 1510 and the grants refuse the app
// roles, what a draft still takes, and the form of the two tables. The columns are read from the
// catalog, so one added later is attacked too. Every case has its own tenant and legal entity and is
// rolled back. The cross-tenant proof is the table-driven isolation suite (K1).
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { rtStockMove, rtStockMoveLine } from '../../src/schema/tenant.ts';
import { newTenantId, tenantDatabases } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant } from '../contract/support.ts';
import {
  closedMove,
  draftMove,
  draftMoveLine,
  MOVE_VALUES,
  postMoveOutcome,
  stockRow,
} from './stock-support.ts';
import {
  type Column,
  columnsOf,
  DAY,
  documentWrite,
  fullRow,
  guardArgs,
  lockPeriod,
  newEntity,
  OK,
  otherValue,
  outcome,
  putOutcome,
  setTenant,
} from './support.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const TABLES = ['rt_stock_move', 'rt_stock_move_line'] as const;
type Table = (typeof TABLES)[number];
const DESCRIBED: Record<Table, PgTable> = {
  rt_stock_move: rtStockMove,
  rt_stock_move_line: rtStockMoveLine,
};
/** The indexes of design 3.1 by their columns and condition; `unique` for a key. */
const LIVE = 'WHERE (deleted_at IS NULL)';
const INDEXES: Record<Table, Record<string, string>> = {
  rt_stock_move: {
    pkey: 'unique (tenant_id, id)',
    type_idx: `(tenant_id, type_id, id) ${LIVE}`,
    owner_idx: `(tenant_id, type_id, owner_id) ${LIVE}`,
    number_key: 'unique (tenant_id, legal_entity_id, number) WHERE (number IS NOT NULL)',
    warehouse_idx: `(tenant_id, warehouse_id, move_date) ${LIVE}`,
    source_key:
      'unique (tenant_id, source_type_id, source_id) WHERE ((source_id IS NOT NULL) AND (reverses_id IS NULL) AND (deleted_at IS NULL))',
    reverses_key:
      'unique (tenant_id, reverses_id) WHERE ((reverses_id IS NOT NULL) AND (deleted_at IS NULL))',
    // Read by the deletion of an account (`lifecycle/documents.ts`).
    posted_idx: `(tenant_id, posted_at, id) WHERE (status <> 'draft'::text)`,
  },
  rt_stock_move_line: {
    pkey: 'unique (tenant_id, id)',
    type_idx: `(tenant_id, type_id, id) ${LIVE}`,
    owner_idx: `(tenant_id, type_id, owner_id) ${LIVE}`,
    parent_idx: `(tenant_id, move_id) ${LIVE}`,
    product_idx: `(tenant_id, product_id) ${LIVE}`,
  },
};
/** Free on a posted move: a write of its status changes them too. */
const BOOKKEEPING = ['version', 'updated_at', 'updated_by'];
/** The system's columns of design 3.1, with the currency of each amount. */
const SYSTEM: Record<Table, string[]> = {
  rt_stock_move: [
    ...['status', 'number', 'legal_entity_id', 'exchange_rate', 'total_value'],
    ...['total_value_currency', 'reverses_id', 'source_type_id', 'source_id'],
    ...['posted_at', 'posted_by'],
  ],
  rt_stock_move_line: [
    ...['unit', 'expected_quantity', 'quantity_delta', 'value', 'value_currency'],
    ...['source_line_id', 'given_value', 'given_value_currency'],
  ],
};
/** What a user writes. */
const FREE: Record<Table, string[]> = {
  rt_stock_move: [
    ...['kind', 'warehouse_id', 'to_warehouse_id', 'move_date', 'reason', 'reference', 'note'],
    'currency',
  ],
  rt_stock_move_line: [
    ...['move_id', 'position', 'product_id', 'quantity', 'counted_quantity', 'unit_cost'],
    ...['unit_cost_currency', 'note'],
  ],
};
const KINDS = ['receipt', 'issue', 'transfer', 'adjustment', 'count'];
const REASONS = [
  ...['purchase', 'sale', 'return', 'production', 'scrap', 'internal_use'],
  ...['correction', 'count', 'other'],
];
/** The values each value check takes and some that it refuses. */
const VALUES: [table: Table, column: string, good: unknown[], bad: unknown[]][] = [
  ['rt_stock_move', 'kind', KINDS, ['', 'Receipt', 'gift']],
  ['rt_stock_move', 'status', ['draft', 'posted', 'reversed'], ['', 'Draft', 'done']],
  ['rt_stock_move', 'reason', [...REASONS, null], ['', 'theft']],
  ['rt_stock_move', 'currency', ['SEK', null], ['', 'sek', 'SE', 'SEKR', 'SEK\n']],
  ['rt_stock_move_line', 'counted_quantity', ['0', '2.5', null], ['-0.000001']],
  ...TABLES.map((t): (typeof VALUES)[number] => [t, 'version', [1], [0]]),
  ...TABLES.map((t): (typeof VALUES)[number] => [t, 'extra', [{}, { a: 1 }], [[], 'x', 1]]),
];
const checkOf = (table: string, column: string) =>
  ({ version: `${table}_version_min`, extra: `${table}_extra_object` })[column] ??
  `${table}_${column}_check`;

interface World {
  c: SqlRunner;
  tenant: string;
  entity: string;
}
/** The value another row of the column would have, one the checks take. */
const change = (column: Column): string =>
  ({ kind: `'transfer'`, reason: `'scrap'`, currency: `'NOK'` })[column.name] ?? otherValue(column);
const set = (table: string, column: string, value: string) =>
  `update tenant.${table} set "${column}" = ${value} where id = $1::uuid`;

for (const db of tenantDatabases()) {
  const world = (fn: (w: World) => Promise<void>, role: DbRole = 'client'): Promise<void> => {
    const tenant = newTenantId();
    return inTenant(role, db.target, tenant, async (c) => {
      await fn({ c, tenant, entity: await newEntity(c, tenant) });
    });
  };

  describe.each(['client', 'admin'] as const)(`posted stock moves as erp_%s (${db.id})`, (role) => {
    it.each(['posted', 'reversed'] as const)(
      'stock guards: no fixed column of a %s move or of its line changes, with the setting too',
      (state) =>
        world(async ({ c, tenant, entity }) => {
          const closed = await closedMove(c, tenant, entity, state);
          const ids: Record<Table, string> = {
            rt_stock_move: closed.move,
            rt_stock_move_line: closed.line,
          };
          for (const table of TABLES) {
            const columns = await columnsOf(c, table);
            expect(columns.length).toBeGreaterThan(20);
            for (const on of [false, true]) {
              await documentWrite(c, on);
              for (const column of columns) {
                const { name } = column;
                const free = name === 'status' || BOOKKEEPING.includes(name);
                if (table === 'rt_stock_move' && free) continue;
                // A row given to another tenant is refused as row security does; the line's move
                // as the parent it then has.
                const code =
                  name === 'tenant_id'
                    ? DENIED
                    : name === 'move_id'
                      ? 'DOCUMENT_PARENT'
                      : 'DOCUMENT_POSTED';
                const got = await outcome(c, set(table, name, change(column)), [ids[table]]);
                expect(got, `${table}.${name}, setting ${on}`).toBe(code);
              }
            }
          }
        }, role),
    );

    it('stock guards: a posted move takes no line, gives none away and is never deleted', () =>
      world(async ({ c, tenant, entity }) => {
        const closed = await closedMove(c, tenant, entity);
        const draft = await draftMove(c, tenant);
        const free = await draftMoveLine(c, tenant, draft);
        const move = 'update tenant.rt_stock_move_line set move_id = $2::uuid where id = $1::uuid';
        for (const on of [false, true]) {
          await documentWrite(c, on);
          const added = stockRow('rt_stock_move_line', tenant, { move_id: closed.move });
          const say = `setting ${on}`;
          expect(await putOutcome(c, 'rt_stock_move_line', added), say).toBe('DOCUMENT_POSTED');
          expect(await outcome(c, move, [free, closed.move]), say).toBe('DOCUMENT_POSTED');
          expect(await outcome(c, move, [closed.line, draft]), say).toBe('DOCUMENT_POSTED');
          for (const table of TABLES) {
            // The rows of a draft are not deleted either: a draft goes with `deleted_at`.
            expect(await outcome(c, `delete from tenant.${table}`), say).toBe(DENIED);
          }
        }
      }, role));

    it('stock guards: the status goes from draft to posted to reversed, by the system alone', () =>
      world(async ({ c, tenant, entity }) => {
        const { move } = await closedMove(c, tenant, entity);
        const draft = await draftMove(c, tenant);
        const to = (status: string) => set('rt_stock_move', 'status', `'${status}'`);
        expect(await outcome(c, to('posted'), [draft])).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await outcome(c, to('reversed'), [move])).toBe('DOCUMENT_SYSTEM_COLUMN');
        await documentWrite(c, true);
        expect(await outcome(c, to('reversed'), [draft])).toBe('DOCUMENT_TRANSITION');
        // Without its number, its time and its entity a move is not posted.
        expect(await outcome(c, to('posted'), [draft])).toBe('DOCUMENT_TRANSITION');
        expect(await outcome(c, to('draft'), [move])).toBe('DOCUMENT_TRANSITION');
        expect(await outcome(c, to('reversed'), [move])).toBe(OK);
        expect(await outcome(c, to('posted'), [move])).toBe('DOCUMENT_TRANSITION');
        const born = stockRow('rt_stock_move', tenant, { status: 'posted' });
        expect(await putOutcome(c, 'rt_stock_move', born)).toBe('DOCUMENT_TRANSITION');
      }, role));

    it('stock guards: a draft takes every column of a user, lines, and its soft deletion', () =>
      world(async ({ c, tenant }) => {
        const move = await draftMove(c, tenant);
        const other = await draftMove(c, tenant);
        const cost = { unit_cost: 100, unit_cost_currency: 'SEK' };
        const ids: Record<Table, string> = {
          rt_stock_move: move,
          rt_stock_move_line: await draftMoveLine(c, tenant, move, cost),
        };
        for (const table of TABLES) {
          const columns = (await columnsOf(c, table)).filter((x) => FREE[table].includes(x.name));
          expect(columns).toHaveLength(FREE[table].length);
          for (const column of columns) {
            const value = column.name === 'move_id' ? `'${other}'` : change(column);
            const got = await outcome(c, set(table, column.name, value), [ids[table]]);
            expect(got, `${table}.${column.name}`).toBe(OK);
          }
        }
        for (const table of ['rt_stock_move', 'rt_stock_move_line'] as const) {
          expect(await outcome(c, set(table, 'deleted_at', 'now()'), [ids[table]])).toBe(OK);
        }
      }, role));

    it.each(TABLES)('stock guards: a system column of %s is refused on a draft', (table) =>
      world(async ({ c, tenant }) => {
        const move = await draftMove(c, tenant);
        const id = table === 'rt_stock_move' ? move : await draftMoveLine(c, tenant, move);
        const own = table === 'rt_stock_move' ? {} : { move_id: move };
        const full = await fullRow(c, table, tenant, MOVE_VALUES);
        const columns = (await columnsOf(c, table)).filter((x) => SYSTEM[table].includes(x.name));
        expect(columns).toHaveLength(SYSTEM[table].length);
        for (const column of columns) {
          if (column.name === 'status') continue; // The case of the status.
          const got = await outcome(c, set(table, column.name, otherValue(column)), [id]);
          expect(got, column.name).toBe('DOCUMENT_SYSTEM_COLUMN');
          const born = stockRow(table, tenant, {
            ...own,
            [column.name]: full[column.name] as JsonObject[string],
          });
          expect(await putOutcome(c, table, born), `${column.name}, new`).toBe(
            'DOCUMENT_SYSTEM_COLUMN',
          );
        }
        // The control: the system writes them.
        await documentWrite(c, true);
        const values = columns.filter((x) => x.name !== 'status');
        const text = `update tenant.${table} set ${values
          .map((x) => `"${x.name}" = r."${x.name}"`)
          .join(', ')} from jsonb_populate_record(null::tenant.${table}, $2::jsonb) r
          where ${table}.id = $1::uuid`;
        expect(await outcome(c, text, [id, full])).toBe(OK);
      }, role),
    );

    it("stock guards: a line of another tenant's move, of none or of an unknown one has no parent", () =>
      world(async ({ c, tenant }) => {
        const other = newTenantId();
        await setTenant(c, other);
        const theirs = await draftMove(c, other);
        expect(await draftMoveLine(c, other, theirs)).toBeTypeOf('string');
        await setTenant(c, tenant);
        const line = await draftMoveLine(c, tenant, await draftMove(c, tenant));
        const move = 'update tenant.rt_stock_move_line set move_id = $2::uuid where id = $1::uuid';
        for (const on of [false, true]) {
          await documentWrite(c, on);
          for (const move_id of [theirs, newId(), null]) {
            const row = stockRow('rt_stock_move_line', tenant, { move_id });
            const say = `${move_id === theirs ? 'theirs' : move_id}, setting ${on}`;
            expect(await putOutcome(c, 'rt_stock_move_line', row), say).toBe('DOCUMENT_PARENT');
            expect(await outcome(c, move, [line, move_id]), say).toBe('DOCUMENT_PARENT');
          }
        }
      }, role));

    it('stock guards: a closed period of the area `inventory` refuses the posting', () =>
      world(async ({ c, tenant, entity }) => {
        const open = await newEntity(c, tenant);
        const all = await newEntity(c, tenant);
        await lockPeriod(c, tenant, entity, DAY, 'inventory');
        await lockPeriod(c, tenant, all, DAY, 'all');
        // Another area says nothing about stock.
        await lockPeriod(c, tenant, open, '2026-12-31', 'sales');
        const move = await draftMove(c, tenant);
        expect(await postMoveOutcome(c, move, entity)).toBe('PERIOD_LOCKED');
        expect(await postMoveOutcome(c, move, all)).toBe('PERIOD_LOCKED');
        expect(await postMoveOutcome(c, move, open)).toBe(OK);
        const later = await draftMove(c, tenant, { move_date: '2026-03-16' });
        expect(await postMoveOutcome(c, later, entity)).toBe(OK);
      }, role));

    it('stock guards: a ledger entry refuses every update and the delete', () =>
      world(async ({ c, tenant }) => {
        expect(await putOutcome(c, 'rt_stock_entry', stockRow('rt_stock_entry', tenant))).toBe(OK);
        for (const on of [false, true]) {
          await documentWrite(c, on);
          for (const { name } of await columnsOf(c, 'rt_stock_entry')) {
            const same = `update tenant.rt_stock_entry set "${name}" = "${name}"`;
            expect(await outcome(c, same), name).toBe(DENIED);
          }
          expect(await outcome(c, 'delete from tenant.rt_stock_entry')).toBe(DENIED);
          expect(await outcome(c, 'truncate tenant.rt_stock_entry')).toBe(DENIED);
        }
        expect(await c.query('select id from tenant.rt_stock_entry')).toHaveLength(1);
      }, role));

    it('stock guards: a number, a source and a reversal are each used once', () =>
      world(async ({ c, tenant, entity }) => {
        const post = async (number: string, of = entity) =>
          postMoveOutcome(c, await draftMove(c, tenant), of, number);
        expect(await post('M-1')).toBe(OK);
        expect(await post('M-1')).toBe(UNIQUE);
        expect(await post('M-1', await newEntity(c, tenant))).toBe(OK);
        await documentWrite(c, true);
        const add = (over: JsonObject) =>
          putOutcome(c, 'rt_stock_move', stockRow('rt_stock_move', tenant, over));
        const source = { source_type_id: 'invoice', source_id: newId() };
        const [first, second] = [newId(), newId()];
        expect(await add(source)).toBe(OK);
        expect(await add(source)).toBe(UNIQUE);
        expect(await add({ ...source, source_type_id: 'order' })).toBe(OK);
        // A deleted draft gives its source free; a reversal keeps the source of its move.
        expect(await add({ ...source, deleted_at: '2026-03-15T00:00:00Z' })).toBe(OK);
        expect(await add({ ...source, reverses_id: first })).toBe(OK);
        expect(await add({ reverses_id: first })).toBe(UNIQUE);
        expect(await add({ reverses_id: first, deleted_at: '2026-03-15T00:00:00Z' })).toBe(OK);
        expect(await add({ reverses_id: second })).toBe(OK);
      }, role));
  });

  describe(`the form of the stock move tables (${db.id})`, () => {
    // As the owner, whom the guards let pass, so that the checks answer.
    const asOwner = (fn: (w: World) => Promise<void>) => world(fn, 'migrator');
    /** The name of the check that refuses the row, or `ok`. */
    const refusedBy = async (c: SqlRunner, table: Table, row: JsonObject): Promise<string> => {
      const { text, params } = insertSql(table, row);
      await c.query('savepoint checked');
      try {
        await c.query(text, params);
        await c.query('release savepoint checked');
        return OK;
      } catch (e) {
        await c.query('rollback to savepoint checked');
        const { code, constraint_name: name } = e as { code?: string; constraint_name?: string };
        return code === CHECK ? String(name) : String(code ?? e);
      }
    };

    it('stock tables: the defaults of a new draft and its line', () =>
      world(async ({ c, tenant }) => {
        await draftMoveLine(c, tenant, await draftMove(c, tenant));
        const [move] = await c.query(
          'select kind, status, number, version, extra::text as extra from tenant.rt_stock_move',
        );
        expect({ ...move }).toEqual({
          kind: 'receipt',
          status: 'draft',
          number: null,
          version: 1,
          extra: '{}',
        });
        const [line] = await c.query(
          'select quantity::text as quantity, value, unit from tenant.rt_stock_move_line',
        );
        expect({ ...line }).toEqual({ quantity: '2.500000', value: null, unit: null });
      }));

    it('stock tables: each check takes its values, refuses others and is named after its column', () =>
      asOwner(async ({ c, tenant }) => {
        for (const [table, column, good, bad] of VALUES) {
          const say = (v: unknown) => `${table}.${column} ${JSON.stringify(v)}`;
          const row = (v: unknown) =>
            stockRow(table, tenant, { [column]: v as JsonObject[string] });
          for (const v of good) expect(await refusedBy(c, table, row(v)), say(v)).toBe(OK);
          for (const v of bad) {
            expect(await refusedBy(c, table, row(v)), say(v)).toBe(checkOf(table, column));
          }
        }
        for (const table of TABLES) {
          const checks = await c.query<{ name: string; columns: number }>(
            `select conname::text as name, cardinality(conkey) as columns from pg_constraint
              where conrelid = to_regclass('tenant.' || $1::text) and contype = 'c'`,
            [table],
          );
          expect(
            checks
              .filter((k) => k.columns === 1)
              .map((k) => k.name)
              .sort(),
          ).toEqual(
            VALUES.filter(([t]) => t === table)
              .map(([, column]) => checkOf(table, column))
              .sort(),
          );
          expect(checks.filter((k) => k.columns > 1 && !k.name.endsWith('_pair'))).toEqual([]);
        }
      }));

    // base-tables.test.ts compares the columns and the checks with the Drizzle description.
    it('stock tables: the indexes are those of the design and those Drizzle describes', () =>
      asOwner(async ({ c }) => {
        for (const table of TABLES) {
          const rows = await c.query<{ name: string; def: string }>(
            `select indexname::text as name, indexdef as def from pg_indexes
              where schemaname = 'tenant' and tablename = $1`,
            [table],
          );
          const found = rows.map(({ name, def }) => [
            name.replace(`${table}_`, ''),
            def.replace(/^CREATE (UNIQUE )?INDEX .* USING btree /, (_, unique) =>
              unique ? 'unique ' : '',
            ),
          ]);
          expect(Object.fromEntries(found), table).toEqual(INDEXES[table]);
          const described = getTableConfig(DESCRIBED[table]);
          expect(described.indexes.map((i) => i.config.name).sort()).toEqual(
            rows
              .map((r) => r.name)
              .filter((n) => !n.endsWith('_pkey'))
              .sort(),
          );
        }
      }));

    it('stock tables: an amount and its currency are set together', () =>
      asOwner(async ({ c, tenant }) => {
        const amounts = [
          ['rt_stock_move', 'total_value'],
          ['rt_stock_move_line', 'unit_cost'],
          ['rt_stock_move_line', 'value'],
          ['rt_stock_move_line', 'given_value'],
        ] as const;
        for (const [table, amount] of amounts) {
          const add = (over: JsonObject) => refusedBy(c, table, stockRow(table, tenant, over));
          const pair = `${table}_${amount}_pair`;
          expect(await add({ [amount]: 100 })).toBe(pair);
          expect(await add({ [`${amount}_currency`]: 'SEK' })).toBe(pair);
          expect(await add({ [amount]: 100, [`${amount}_currency`]: 'SEK' })).toBe(OK);
        }
      }));

    it('stock tables: each guard is given the columns of the design', () =>
      asOwner(async ({ c }) => {
        const sorted = (text: string | undefined) => (text ?? '').split(',').sort();
        const move = await guardArgs(c, 'rt_stock_move');
        expect(move.slice(0, 3)).toEqual(['inventory', 'move_date', 'legal_entity_id']);
        expect(sorted(move[3])).toEqual([...SYSTEM.rt_stock_move].sort());
        expect(move.slice(4)).toEqual(['status']);
        const line = await guardArgs(c, 'rt_stock_move_line');
        expect(line.slice(0, 2)).toEqual(['rt_stock_move', 'move_id']);
        expect(sorted(line[2])).toEqual([...SYSTEM.rt_stock_move_line].sort());
        expect(line).toHaveLength(3);
        const events = await c.query<{ def: string }>(
          `select pg_get_triggerdef(oid) as def from pg_trigger
            where tgrelid = any ($1::regclass[]) and not tgisinternal and tgenabled = 'O'`,
          [TABLES.map((t) => `tenant.${t}`)],
        );
        expect(events).toHaveLength(2);
        for (const { def } of events) {
          expect(def).toMatch(/ BEFORE INSERT OR DELETE OR UPDATE ON .* FOR EACH ROW /);
        }
      }));
  });
}
