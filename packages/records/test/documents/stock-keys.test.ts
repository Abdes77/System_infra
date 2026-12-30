// System rows by key (step T16CS01b; docs/design/part-16.md 4.2; store/documents.ts):
// `lockSystemRowByKey` locks the one live row of a declared key, making it when there is none,
// `lockSystemRowsByKey` does so for up to 2,000 keys at once, and
// `readSystemRows` reads rows of a registered table in the caller's transaction. On the stock
// balances, whose key is the warehouse with the product, and the stock entries, whose rows are written
// once (`history: false`). Last, what else meets the rows of such a table: the other system writes and
// the number fill. Each case has a tenant of its own.
import { InvalidChangeError, type TenantWriteTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { put } from '../../../db/test/documents/support.ts';
import type { FieldValue, RecordRow, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { fillNumbers, NotFoundError, ReferencedError } from '../../src/index.ts';
import { schemaIssues } from '../../src/model/index.ts';
import {
  insertSystemRows,
  lockSystemRowByKey,
  lockSystemRowsByKey,
  readChildren,
  readSystemRows,
  replaceSystemRows,
  type SystemCtx,
  writeSystemColumns,
  writeSystemRows,
} from '../../src/system.ts';
import {
  ENTRY_DAY,
  entryOf,
  plantEntries,
  type StockWorld,
  stockRow,
  stockWorld,
} from './stock-support.ts';
import {
  actor,
  asSystem,
  byId,
  fieldOf,
  hold,
  type Sent,
  typeByKey,
  untilBlockedBy,
} from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const world = (change?: (schema: SchemaView) => void) => stockWorld(tenants, change);
const eur = (amount: number) => ({ amount, currency: 'EUR' });
/** The key of a balance, by field key. */
type Key = { warehouse: string; product: string };
const newKey = (over: Partial<Key> = {}): Key => ({
  warehouse: newId(),
  product: newId(),
  ...over,
});
const LEGAL_ENTITY = newId();
/** What a new balance needs beside its key, by field key. */
const FIRST: Sent = { legal_entity: LEGAL_ENTITY, value: eur(0) };
const ctx = (w: StockWorld, tx: TenantWriteTx): SystemCtx => ({ tx, schema: w.schema, actor });
/** `lockSystemRowByKey` on the balances, with values by field key. */
const lock = (w: StockWorld, c: SystemCtx, key: Sent, init: Sent = FIRST) =>
  lockSystemRowByKey(c, w.balance.id, byId(w.balance, key), byId(w.balance, init));
/** The same in a change of its own. */
const lockNow = (w: StockWorld, key: Sent, init?: Sent) =>
  asSystem(w, (c) => lock(w, c, key, init));
/** `lockSystemRowsByKey` on the balances, with values by field key. */
const lockAll = (w: StockWorld, c: SystemCtx, keys: Sent[], init: Sent | Sent[] = FIRST) =>
  lockSystemRowsByKey(
    c,
    w.balance.id,
    keys.map((key) => byId(w.balance, key)),
    Array.isArray(init) ? init.map((one) => byId(w.balance, one)) : byId(w.balance, init),
  );
const lockAllNow = (w: StockWorld, keys: Sent[], init?: Sent | Sent[]) =>
  asSystem(w, (c) => lockAll(w, c, keys, init));
/** `count` new keys, in ascending order. */
const newKeys = (count: number): Key[] =>
  Array.from({ length: count }, () => newKey()).sort((a, b) =>
    a.warehouse < b.warehouse ? -1 : 1,
  );
/** The key of a balance as it is stored. */
const keyOfRow = (w: StockWorld, row: RecordRow) => ({
  warehouse: row.values[fieldOf(w.balance, 'warehouse').id],
  product: row.values[fieldOf(w.balance, 'product').id],
});
type Opts = Parameters<typeof readSystemRows>[3];
/** `readSystemRows` in a change of its own, with the conditions by field key. */
const read = (w: StockWorld, type: RecordTypeDef, where: Sent, opts?: Opts) =>
  asSystem(w, (c) => readSystemRows(c, type.id, byId(type, where), opts));
const insert = (w: StockWorld, type: RecordTypeDef, rows: Sent[]) =>
  asSystem(w, (c) =>
    insertSystemRows(
      c,
      type.id,
      rows.map((values) => ({ values: byId(type, values) })),
    ),
  );
const ids = (rows: readonly RecordRow[]) => rows.map((r) => r.id);
/** Puts a balance in on the staff's own connection, without its copies. */
const plantBalance = (w: StockWorld, key: Key, id: string) =>
  w.owner((o) =>
    o.query(
      `insert into tenant.rt_stock_balance (tenant_id, id, type_id, warehouse_id, legal_entity_id,
              product_id, value_currency)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, 'EUR')`,
      [w.tenant.tenantId, id, w.balance.id, key.warehouse, LEGAL_ENTITY, key.product],
    ),
  );
/** Deletes a balance softly, on the connection of `query`. */
const removeBalance = (query: (text: string, params: unknown[]) => Promise<unknown>, id: string) =>
  query('update tenant.rt_stock_balance set deleted_at = now() where id = $1::uuid', [id]);

describe('the row of a key', () => {
  it('stock keys: made when it is missing, then found, whatever `init` says', async () => {
    const w = await world();
    const key = newKey();
    const made = await lockNow(w, key, { ...FIRST, on_hand: 2.5, value: eur(250) });
    expect(made.created).toBe(true);
    expect(made.row).toMatchObject({
      typeId: w.balance.id,
      version: 1,
      ownerId: actor.userId,
      createdBy: actor.userId,
      // What the table filled itself is in the answer too.
      values: byId(w.balance, {
        ...key,
        legal_entity: LEGAL_ENTITY,
        on_hand: 2.5,
        value: eur(250),
        below_minimum: false,
      }),
    });
    const before = await w.traces(w.balance, made.row.id);
    const found = await lockNow(w, key, { ...FIRST, on_hand: 99 });
    expect(found).toEqual({ row: made.row, created: false });
    expect(await w.traces(w.balance, made.row.id)).toEqual(before);
    expect(before.history).toMatchObject([{ version: 1, action: 'create' }]);
    // Twice in one change: the second call finds the row the first one made.
    const other = newKey({ product: key.product });
    const twice = await asSystem(w, async (c) => [
      await lock(w, c, other),
      await lock(w, c, other),
    ]);
    expect(twice.map((r) => r.created)).toEqual([true, false]);
    expect(twice[1]?.row).toEqual(twice[0]?.row);
    expect(await w.idsIn(w.balance)).toEqual([made.row.id, twice[0]?.row.id].sort());
  });

  it('stock keys: a new row leaves what `insertSystemRows` leaves, formulas on defaults too', async () => {
    const TWICE = newId();
    const w = await world((schema) => {
      const type = typeByKey(schema, 'stock_balance');
      const computed = { formula: 'on_hand + on_hand' };
      type.fields.push({ id: TWICE, key: 'twice', type: 'number', computed });
    });
    expect(schemaIssues(w.schema)).toEqual([]);
    const cost_rate = `7.${'0'.repeat(12)}`;
    for (const [more, twice] of [
      // The table starts `on_hand` at 0: the formula is computed on the row as it is stored.
      [{ cost_rate }, 0],
      [{ on_hand: 3, average_cost: null, last_entry_at: '2026-03-15T10:00:00.000Z' }, 6],
    ] as const) {
      const [a, b] = [newKey(), newKey()];
      const { row } = await lockNow(w, a, { ...FIRST, ...more });
      const [id] = (await insert(w, w.balance, [{ ...b, ...FIRST, ...more }])) as [string];
      /** The traces without their times, and with names in the place of the ids. */
      const named = async (key: Key, of: string) => {
        let text = JSON.stringify(await w.traces(w.balance, of));
        text = text.replace(/"(created|updated)_at":\s*"[^"]*"/g, '"$1":"-"');
        for (const [value, name] of [
          [of, 'row'],
          [key.warehouse, 'warehouse'],
          [key.product, 'product'],
        ] as const) {
          text = text.replaceAll(value, name);
        }
        return JSON.parse(text);
      };
      const got = await named(a, row.id);
      expect(got).toEqual(await named(b, id));
      expect(got.row.extra).toEqual({ [TWICE]: twice });
      expect(got.links).toEqual([{ field: fieldOf(w.balance, 'product').id, target: 'product' }]);
      // The warehouse and the product are kept in the index.
      expect(got.index).toHaveLength(2);
      expect(got.history).toMatchObject([
        { version: 1, action: 'create', actor: actor.userId, changes: { [TWICE]: [null, twice] } },
      ]);
    }
  });

  it('stock keys: written at the time of the change, or at the one the caller gives', async () => {
    const w = await world();
    const now = () => new Date('2026-03-15T10:00:00.123Z');
    const { row } = await asSystem(w, (c) => lock(w, c, newKey()), { now });
    expect([row.createdAt, row.updatedAt]).toEqual(Array(2).fill('2026-03-15T10:00:00.123Z'));
  });

  it('stock keys: two tenants with the same key have a row each and see their own', async () => {
    const [w, other] = [await world(), await world()];
    const key = newKey();
    const [mine, theirs] = [await lockNow(w, key), await lockNow(other, key)];
    expect([mine.created, theirs.created]).toEqual([true, true]);
    expect(mine.row.id).not.toBe(theirs.row.id);
    for (const [of, { row }] of [
      [w, mine],
      [other, theirs],
    ] as const) {
      expect(await lockNow(of, key)).toEqual({ row, created: false });
      expect(ids(await read(of, of.balance, key))).toEqual([row.id]);
      expect(ids(await read(of, of.balance, {}, { includeDeleted: true }))).toEqual([row.id]);
    }
    // The id of another tenant's row is only a place in the order.
    const [low, high] = [mine, theirs].map((r) => r.row.id).sort() as [string, string];
    const [ofLow, ofHigh] = low === mine.row.id ? [w, other] : [other, w];
    expect(ids(await read(ofHigh, w.balance, key, { after: low }))).toEqual([high]);
    expect(await read(ofLow, w.balance, key, { after: low })).toEqual([]);
  });

  it('stock keys: a deleted row does not hold its key', async () => {
    const w = await world();
    const key = newKey();
    const first = await lockNow(w, key);
    await w.owner((c) => removeBalance(c.query.bind(c), first.row.id));
    const second = await lockNow(w, key);
    expect(second.created).toBe(true);
    expect(second.row.id).not.toBe(first.row.id);
    expect(await lockNow(w, key)).toEqual({ row: second.row, created: false });
    expect(ids(await read(w, w.balance, key))).toEqual([second.row.id]);
  });
});

describe('a key and `init` that do not fit', () => {
  it('stock keys: refused before anything is read or written', async () => {
    const w = await world();
    const { balance } = w;
    const key = newKey();
    const full = byId(balance, key);
    const init = byId(balance, FIRST) as Record<string, FieldValue | null>;
    const keyOf = (values: Sent) => byId(balance, values);
    const withInit = (values: Sent) => ({ ...init, ...(byId(balance, values) as object) });
    const without = (field: string) => {
      const { [fieldOf(balance, field).id]: _, ...rest } = init;
      return rest;
    };
    const cases: [string, Record<string, FieldValue>, Record<string, FieldValue | null>, RegExp][] =
      [
        ['part of a key', keyOf({ warehouse: key.warehouse }), init, /no declared key/],
        ['no field', {}, init, /no declared key/],
        [
          'an undeclared key',
          keyOf({ warehouse: key.warehouse, legal_entity: newId() }),
          byId(balance, { product: key.product, value: eur(0) }),
          /no declared key/,
        ],
        ['a field too many', keyOf({ ...key, on_hand: 0 }), init, /no declared key/],
        ['no value', keyOf({ ...key, product: null }), init, /an empty product/],
        ['an empty text', keyOf({ ...key, product: ' ' }), init, /an empty product/],
        ['undefined', keyOf({ ...key, product: undefined }), init, /product is undefined/],
        ['no id', keyOf({ ...key, product: 'x' }), init, /product: invalid_format/],
        [
          'a field the type has not',
          { ...(keyOf(key) as object), [newId()]: 'x' },
          init,
          /no field/,
        ],
        ['an unknown field in init', full, { ...init, [newId()]: 1 }, /no field/],
        ['a field key in init', full, { ...init, on_hand: 1 }, /no field on_hand/],
        ['the key in init again', full, withInit({ product: key.product }), /given by the key/],
        ['a wrong form in init', full, withInit({ on_hand: '1' }), /on_hand: invalid_type/],
        ['no legal entity', full, without('legal_entity'), /needs a value of legal_entity/],
        ['no first value', full, without('value'), /needs a value of value/],
        ['an emptied value', full, withInit({ value: null }), /needs a value of value/],
      ];
    for (const [name, k, i, message] of cases) {
      const statements: string[] = [];
      const run = asSystem(w, (c) => {
        const tx = watched(c.tx, async (text) => {
          statements.push(text);
        });
        return lockSystemRowByKey({ ...c, tx }, balance.id, k, i);
      });
      const error = await run.then(
        () => null,
        (e: unknown) => e,
      );
      expect(error, name).toBeInstanceOf(InvalidChangeError);
      expect(String(error), name).toMatch(message);
      expect(statements, name).toEqual([]);
    }
    // The refusals stand for a row that exists too.
    await lockNow(w, key);
    await expect(lockNow(w, key, {})).rejects.toBeInstanceOf(InvalidChangeError);
    expect(await w.idsIn(balance)).toHaveLength(1);
  });

  it('stock keys: only a type whose rows the system makes and may change', async () => {
    const w = await world();
    const on = (typeId: string, type: RecordTypeDef, key: Sent) =>
      asSystem(w, (c) => lockSystemRowByKey(c, typeId, byId(type, key), {}));
    const key = { warehouse: newId(), product: newId() };
    await expect(on(w.entry.id, w.entry, key)).rejects.toThrow(/written once/);
    await expect(on(w.reorder.id, w.reorder, key)).rejects.toThrow(/no table of documents/);
    await expect(on(w.move.id, w.move, { warehouse: newId() })).rejects.toThrow(/not the system/);
    await expect(on(w.product.id, w.product, { name: 'x' })).rejects.toBeInstanceOf(
      InvalidChangeError,
    );
    await expect(on(newId(), w.balance, key)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('stock keys: a value its column does not hold leaves nothing when the caller goes on', async () => {
    const w = await world();
    const key = newKey();
    // Seven decimals in a column of six.
    const refused = await asSystem(w, async (c) => {
      const error = await lock(w, c, key, { ...FIRST, on_hand: 0.1234567 }).catch(
        (e: unknown) => e,
      );
      expect(await readSystemRows(c, w.balance.id, byId(w.balance, key))).toEqual([]);
      const made = await lock(w, c, key, { ...FIRST, on_hand: 0.123456 });
      return { error, made };
    });
    expect(refused.error).toBeInstanceOf(InvalidChangeError);
    expect(refused.made.created).toBe(true);
    expect(await w.idsIn(w.balance)).toEqual([refused.made.row.id]);
  });
});

/** `tx`, with `before` run on the text and parameters of each statement and `after` once it has its rows. */
function watched(
  tx: TenantWriteTx,
  before: (text: string, params: readonly unknown[]) => Promise<void>,
  after: (text: string, rows: readonly unknown[]) => Promise<void> = async () => {},
): TenantWriteTx {
  return {
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (async (text: string, params?: unknown[]) => {
      await before(text, params ?? []);
      const rows = await tx.query(text, params as never);
      await after(text, rows);
      return rows;
    }) as TenantWriteTx['query'],
  };
}

describe('two changes at once', () => {
  /** Adds `quantity` to what is on hand, as a posting does: the row of the key locked, then written. */
  const add = async (w: StockWorld, c: SystemCtx, key: Key, quantity: number) => {
    const { row, created } = await lock(w, c, key);
    const on_hand = Number(row.values[fieldOf(w.balance, 'on_hand').id]) + quantity;
    await writeSystemColumns(c, w.balance.id, row.id, byId(w.balance, { on_hand }));
    return { id: row.id, created };
  };

  it('stock keys: a second change waits for the row, one of another key does not', async () => {
    const w = await world();
    const [key, free] = [newKey(), newKey()];
    const { row } = await lockNow(w, key);
    await lockNow(w, free);
    const first = await hold(w, (tx) => add(w, ctx(w, tx), key, 5));
    expect((await lockNow(w, free)).created).toBe(false);
    let answered = false;
    const second = lockNow(w, key).then((got) => {
      answered = true;
      return got;
    });
    await untilBlockedBy(w, first.pid);
    expect(answered).toBe(false);
    await first.commit();
    // It has the row as the first change left it.
    const got = await second;
    expect(got).toMatchObject({ created: false, row: { id: row.id, version: 2 } });
    expect(got.row.values[fieldOf(w.balance, 'on_hand').id]).toBe(5);
  });

  it('stock keys: two inserts of one key are one row, which both hold in turn', async () => {
    const w = await world();
    const key = newKey();
    let made: Awaited<ReturnType<typeof add>> | undefined;
    const first = await hold(w, async (tx) => {
      made = await add(w, ctx(w, tx), key, 5);
    });
    // The row of the first is not committed: the second finds none and waits with its insert.
    const second = asSystem(w, (c) => add(w, c, key, 7));
    await untilBlockedBy(w, first.pid);
    await first.commit();
    expect(made?.created).toBe(true);
    expect(await second).toEqual({ id: made?.id, created: false });
    expect(await w.idsIn(w.balance)).toEqual([made?.id]);
    const { row, history } = await w.traces(w.balance, made?.id ?? '');
    expect(row).toMatchObject({ on_hand: 12, version: 3 });
    expect(history.map((h) => [h.version, h.action])).toEqual([
      [1, 'create'],
      [2, 'update'],
      [3, 'update'],
    ]);
  });

  it('stock keys: many changes at once make one row and lose no quantity', async () => {
    const w = await world();
    const key = newKey();
    const all = await Promise.all(
      Array.from({ length: 6 }, () => asSystem(w, (c) => add(w, c, key, 1))),
    );
    expect(all.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(all.map((r) => r.id)).size).toBe(1);
    const { row, history } = await w.traces(w.balance, all[0]?.id ?? '');
    expect(row).toMatchObject({ on_hand: 6, version: 7 });
    expect(history.filter((h) => h.action === 'create')).toHaveLength(1);
    expect(await w.idsIn(w.balance)).toHaveLength(1);
  });

  it('stock keys: the second makes the row when the first is taken back', async () => {
    const w = await world();
    const key = newKey();
    let gone = '';
    const first = await hold(
      w,
      async (tx) => {
        gone = (await lock(w, ctx(w, tx), key)).row.id;
      },
      () => Promise.reject(new Error('taken back')),
    );
    const second = lockNow(w, key);
    await untilBlockedBy(w, first.pid);
    await expect(first.commit()).rejects.toThrow('taken back');
    const got = await second;
    expect(got.created).toBe(true);
    expect(await w.idsIn(w.balance)).toEqual([got.row.id]);
    expect(got.row.id).not.toBe(gone);
  });

  it.each(['found', 'made'])(
    'stock keys: a row the first change %s and deleted is not the row of the second',
    async (how) => {
      const w = await world();
      const key = newKey();
      if (how === 'found') await lockNow(w, key);
      let gone = '';
      const first = await hold(w, async (tx) => {
        gone = (await lock(w, ctx(w, tx), key)).row.id;
        await removeBalance(tx.query.bind(tx), gone);
      });
      const second = lockNow(w, key);
      await untilBlockedBy(w, first.pid);
      await first.commit();
      const got = await second;
      expect(got.created).toBe(true);
      expect(got.row.id).not.toBe(gone);
      expect(await w.idsIn(w.balance)).toEqual([gone, got.row.id].sort());
    },
  );

  /**
   * One call beside a row that another change makes between the look and the insert, and deletes
   * between the insert and the next look, `times` times.
   */
  const between = async (w: StockWorld, key: Key, times: number) => {
    let left = times;
    let planted = '';
    const looks = (text: string) => /^\s*select/.test(text) && text.includes('for update of r');
    const inserts = (text: string) => text.includes('insert into tenant."rt_stock_balance"');
    const run = asSystem(w, (c) =>
      lock(
        w,
        {
          ...c,
          tx: watched(
            c.tx,
            async () => {},
            async (text, rows) => {
              if (looks(text) && rows.length === 0 && left > 0) {
                left -= 1;
                planted = newId();
                await plantBalance(w, key, planted);
              } else if (inserts(text) && planted !== '') {
                expect(rows).toEqual([]);
                await w.owner((o) => removeBalance(o.query.bind(o), planted));
                planted = '';
              }
            },
          ),
        },
        key,
      ),
    );
    return { got: await run.catch((e: unknown) => e as Error), left };
  };

  it('stock keys: a row that came and went while the insert waited is looked for again', async () => {
    const w = await world();
    const key = newKey();
    const { got, left } = await between(w, key, 2);
    expect(left).toBe(0);
    expect(got).toMatchObject({ created: true, row: { version: 1 } });
    expect(ids(await read(w, w.balance, key))).toHaveLength(1);
    // It does not go on for ever.
    const never = await between(w, newKey(), 100);
    expect(String(never.got)).toMatch(/came and went/);
    expect(never.left).toBeGreaterThan(90);
  });
});

describe('many keys at once', () => {
  it('stock keys: many are answered in the order given, the missing ones made', async () => {
    const w = await world();
    const [a, b, c, d, e] = newKeys(5) as [Key, Key, Key, Key, Key];
    const [first, second] = [(await lockNow(w, d)).row, (await lockNow(w, b)).row];
    const keys = [e, b, a, d, c];
    const got = await lockAllNow(
      w,
      keys,
      keys.map((_, on_hand) => ({ ...FIRST, on_hand })),
    );
    expect(got.map(({ row }) => keyOfRow(w, row))).toEqual(keys);
    expect(got.map(({ created }) => created)).toEqual([true, false, true, false, true]);
    expect([got[3]?.row, got[1]?.row]).toEqual([first, second]);
    const onHand = fieldOf(w.balance, 'on_hand').id;
    expect(got.map(({ row }) => row.values[onHand])).toEqual([0, 0, 2, 0, 4]);
    // The same again, in another order and with one `init` for all: every row as it is.
    const again = await lockAllNow(w, [...keys].reverse());
    expect(again).toEqual([...got].reverse().map(({ row }) => ({ row, created: false })));
    expect(await lockAllNow(w, [])).toEqual([]);
    expect(await w.idsIn(w.balance)).toHaveLength(5);
  });

  it('stock keys: each of many new rows leaves what one alone leaves', async () => {
    const TWICE = newId();
    const w = await world((schema) => {
      const computed = { formula: 'on_hand + on_hand' };
      const { fields } = typeByKey(schema, 'stock_balance');
      fields.push({ id: TWICE, key: 'twice', type: 'number', computed });
    });
    const key = newKey();
    const init = { ...FIRST, on_hand: 3 };
    const { row: alone } = await lockNow(w, key, init);
    const made = (await lockAllNow(w, newKeys(3), init)).map(({ row }) => row);
    const named = async (row: RecordRow) => {
      let text = JSON.stringify(await w.traces(w.balance, row.id));
      text = text
        .replace(/"(created|updated)_at":\s*"[^"]*"/g, '"$1":"-"')
        .replaceAll(row.id, 'row');
      for (const [name, id] of Object.entries(keyOfRow(w, row))) {
        text = text.replaceAll(String(id), name);
      }
      return JSON.parse(text);
    };
    const wanted = await named(alone);
    expect(wanted.row.extra).toEqual({ [TWICE]: 6 });
    expect([wanted.index.length, wanted.links.length, wanted.history.length]).toEqual([2, 1, 1]);
    for (const row of made) expect(await named(row)).toEqual(wanted);
  });

  it('stock keys: a list with a mistake is refused before anything is read', async () => {
    const w = await world();
    const [a, b] = newKeys(2) as [Key, Key];
    const upper = { ...a, product: a.product.toUpperCase() };
    const cases: [string, Sent[], Sent | Sent[], RegExp][] = [
      ['a key twice', [a, b, { ...a }], FIRST, /named twice/],
      // Two ways to write one key are one key.
      ['a key twice in two forms', [a, b, upper], FIRST, /named twice/],
      ['too many', Array(2_001).fill(a), FIRST, /more than 2000 keys/],
      ['an `init` too few', [a, b], [FIRST], /one per key/],
      ['an `init` too many', [a], [FIRST, FIRST], /one per key/],
      ['no key', [], [FIRST], /one per key/],
      ['part of the last key', [a, { warehouse: b.warehouse }], FIRST, /no declared key/],
      ['an empty last `init`', [a, b], [FIRST, {}], /needs a value of legal_entity/],
      ['the key in the last `init`', [a, b], [FIRST, { ...FIRST, ...b }], /given by the key/],
    ];
    for (const [name, keys, init, message] of cases) {
      const statements: string[] = [];
      const run = asSystem(w, (c) => {
        const tx = watched(c.tx, async (text) => {
          statements.push(text);
        });
        return lockAll(w, { ...c, tx }, keys, init);
      });
      const error = await run.catch((e: unknown) => e);
      expect(error, name).toBeInstanceOf(InvalidChangeError);
      expect(String(error), name).toMatch(message);
      expect(statements, name).toEqual([]);
    }
    expect(await w.idsIn(w.balance)).toEqual([]);
  });

  it('stock keys: keys that share a warehouse or a product are different keys', async () => {
    const w = await world();
    const [a, b] = newKeys(2) as [Key, Key];
    const keys = [
      a,
      { ...a, product: b.product },
      { ...b, product: a.product },
      b,
      newKey({ warehouse: a.warehouse }),
    ];
    // Two of them are there before.
    const there = await lockAllNow(w, [keys[3] as Key, keys[1] as Key]);
    const got = await lockAllNow(w, keys);
    expect(got.map(({ row }) => keyOfRow(w, row))).toEqual(keys);
    expect(got.map(({ created }) => created)).toEqual([true, false, true, false, true]);
    expect([got[3]?.row, got[1]?.row]).toEqual(there.map(({ row }) => row));
    expect(await lockAllNow(w, keys)).toEqual(got.map(({ row }) => ({ row, created: false })));
    expect(await w.idsIn(w.balance)).toHaveLength(5);
  });

  it('stock keys: two calls of one change at the same time are refused', async () => {
    const w = await world();
    const [a, b] = newKeys(2) as [Key, Key];
    const done = await asSystem(w, (c) => Promise.allSettled([lock(w, c, a), lock(w, c, b)]));
    expect(done.map((d) => d.status)).toEqual(['fulfilled', 'rejected']);
    const [, second] = done;
    expect(second?.status === 'rejected' && second.reason).toBeInstanceOf(InvalidChangeError);
    expect(await w.idsIn(w.balance)).toHaveLength(1);
  });

  it('stock keys: one refused row leaves none of them, and the setting off', async () => {
    const w = await world();
    const keys = newKeys(3);
    /** What the change saw: an `expect` inside it would be lost, because it ends in an error. */
    const seen: unknown[] = [];
    const got = await asSystem(w, async (c) => {
      const setting = async () => {
        const [row] = await c.tx.query<{ now: string | null }>(
          `select current_setting('erp.document_write', true) as now`,
        );
        return row?.now || 'off';
      };
      for (const bad of [{ on_hand: 0.1234567 }, { cost_rate: '7' }, { on_hand: 1e12 }]) {
        const init = [FIRST, { ...FIRST, ...bad }, FIRST];
        seen.push(
          await lockAll(w, c, keys, init).then(
            () => 'made',
            () => 'refused',
          ),
        );
        seen.push(await setting());
      }
      seen.push((await readSystemRows(c, w.balance.id, {})).length);
      seen.push((await lockAll(w, c, keys)).map(({ created }) => created));
      seen.push(await setting());
      // What the database refused ends the change at its commit, whatever the caller does next.
    }).catch((error: unknown) => error);
    expect(seen).toEqual([
      ...Array(3).fill(['refused', 'off']).flat(),
      ...[0, [true, true, true], 'off'],
    ]);
    expect(got).toBeInstanceOf(Error);
    expect(String(got)).toMatch(/cost_rate_check/);
    expect(await w.idsIn(w.balance)).toEqual([]);
  });

  it('stock keys: as many statements for 1,000 and 2,000 keys as for one', async () => {
    const w = await world();
    let params = 0;
    const count = async (keys: Key[], init: Sent = FIRST) => {
      const texts: string[] = [];
      params = 0;
      const got = await asSystem(w, (c) => {
        const tx = watched(c.tx, async (text, values) => {
          texts.push(text);
          params = Math.max(params, values.length);
        });
        return lockAll(w, { ...c, tx }, keys, init);
      });
      expect(got.map(({ row }) => keyOfRow(w, row))).toEqual(keys);
      return {
        all: texts.length,
        locks: texts.filter((t) => t.includes('for update of r')).length,
        inserts: texts.filter((t) => t.includes('insert into tenant."rt_stock_balance"')).length,
        created: got.filter((r) => r.created).length,
      };
    };
    const [one, many, mixed] = [newKeys(1), newKeys(1_000), newKeys(500)];
    const oneNew = await count(one);
    expect(oneNew).toMatchObject({ locks: 1, inserts: 1, created: 1 });
    expect(oneNew.all).toBeLessThanOrEqual(20);
    const oneFound = await count(one);
    // The savepoint, the lock, the release.
    expect(oneFound).toEqual({ all: 3, locks: 1, inserts: 0, created: 0 });
    const manyNew = await count(many);
    expect(manyNew).toMatchObject({ locks: 1, inserts: 1, created: 1_000 });
    expect(manyNew.all).toBeLessThanOrEqual(oneNew.all);
    expect(await count(many)).toEqual(oneFound);
    const half = await count([...mixed, ...many.slice(0, 500)]);
    expect(half).toEqual({ ...manyNew, created: 500 });
    // The most keys, with a value in every column: far from the 65,535 parameters of a statement.
    const most = newKeys(2_000);
    const mostNew = await count(most, {
      ...{ ...FIRST, on_hand: 1, average_cost: eur(1), cost_rate: `1.${'0'.repeat(12)}` },
      ...{ min_quantity: 1, below_minimum: true, last_entry_at: '2026-03-15T10:00:00.000Z' },
    });
    expect(mostNew).toEqual({ ...manyNew, created: 2_000 });
    expect(params).toBeGreaterThan(2_000);
    expect(params).toBeLessThan(30_000);
    expect(await count(most)).toEqual(oneFound);
  });
});

describe('many keys of two changes', () => {
  it('stock keys: overlapping lists in opposite orders never end in a deadlock', async () => {
    const w = await world();
    const onHand = fieldOf(w.balance, 'on_hand').id;
    /** Adds 1 to each key, in the order given; what is missing is made. */
    const post = (keys: Key[]) =>
      asSystem(w, async (c) => {
        const got = await lockAll(w, c, keys);
        const rows = got.map(({ row }) => ({
          id: row.id,
          values: { [onHand]: Number(row.values[onHand]) + 1 },
        }));
        await writeSystemRows(c, w.balance.id, rows);
        return got.filter((r) => r.created).length;
      });
    for (let round = 0; round < 5; round += 1) {
      const keys = newKeys(60);
      // Some are there before, among those that are not.
      const there = keys.filter((_, i) => i % 7 === round);
      await lockAllNow(w, there);
      const [low, high] = [keys.slice(0, 40), keys.slice(20)];
      const lists = [low, [...high].reverse(), [...low].reverse(), high, [...keys].reverse(), keys];
      const made = await Promise.all(lists.map(post));
      expect(made.reduce((a, b) => a + b, 0)).toBe(keys.length - there.length);
      const rows = await lockAllNow(w, keys);
      // Every list counted, none twice: 3 or 4 of the 6 name the keys at the ends, all of them the middle.
      expect(rows.map(({ row }) => row.values[onHand])).toEqual(
        keys.map((_, i) => (i >= 20 && i < 40 ? 6 : 4)),
      );
    }
  });

  it('stock keys: the missing rows are made in the order of their key', async () => {
    const w = await world();
    const [one, two] = newKeys(2) as [Key, Key];
    // The warehouse decides: the products run against it.
    const [low, high] = [
      { ...one, product: two.product },
      { ...two, product: one.product },
    ];
    expect(low.warehouse < high.warehouse && low.product > high.product).toBe(true);
    // The first write of a type in a tenant registers its index fields; a second one waits for that.
    await lockNow(w, newKey());
    const first = await hold(w, (tx) => lock(w, ctx(w, tx), low));
    const both = lockAllNow(w, [high, low]);
    await untilBlockedBy(w, first.pid);
    // It waits for the lower key and holds nothing of the higher one yet.
    const { created, row } = await lockNow(w, high);
    expect(created).toBe(true);
    await first.commit();
    const got = await both;
    expect(got.map((r) => r.created)).toEqual([false, false]);
    expect(got[0]?.row).toEqual(row);
  });

  it('stock keys: the stored rows are locked in id order, as the index fill locks them', async () => {
    const w = await world();
    const [low, high] = newKeys(2) as [Key, Key];
    // The ids run against the keys.
    const { row: a } = await lockNow(w, high);
    const { row: b } = await lockNow(w, low);
    expect(a.id < b.id).toBe(true);
    const share = (tx: TenantWriteTx, id: string) =>
      tx.query('select 1 from tenant.rt_stock_balance where id = $1::uuid for share', [id]);
    const fill = await hold(
      w,
      (tx) => share(tx, a.id),
      (tx) => share(tx, b.id),
    );
    const both = lockAllNow(w, [low, high]);
    await untilBlockedBy(w, fill.pid);
    // The fill goes on to the second row: in the order of the keys the other change would hold it.
    await fill.commit();
    expect((await both).map(({ row }) => row.id)).toEqual([b.id, a.id]);
  });

  it('stock keys: a key taken meanwhile gives the other locks back before it is waited for', async () => {
    const w = await world();
    const [low, high] = newKeys(2) as [Key, Key];
    // The id of the row to come is the lower one: the other change takes its rows in id order.
    const planted = newId();
    const { row: found } = await lockNow(w, high);
    let other: Awaited<ReturnType<typeof hold>> | undefined;
    let ended: Promise<unknown> | undefined;
    const got = await asSystem(w, async (c) => {
      const [me] = await c.tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      const tx = watched(
        c.tx,
        async () => {},
        async (text) => {
          if (other || !text.includes('for update of r')) return;
          // The row of the lower key is made, and one call for both holds it and wants the other.
          await plantBalance(w, low, planted);
          other = await hold(
            w,
            async () => {},
            (t) => lockAll(w, ctx(w, t), [low, high]),
          );
          ended = other.commit();
          await untilBlockedBy(w, Number(me?.pid));
        },
      );
      return lockAll(w, { ...c, tx }, [low, high]);
    });
    await ended;
    expect(got.map((r) => r.created)).toEqual([false, false]);
    expect(got[0]?.row.id).toBe(planted);
    expect(got[1]?.row).toEqual(found);
  });

  it('stock keys: it goes on as long as each new start finds more of the rows', async () => {
    const w = await world();
    const keys = newKeys(8);
    const later = keys.slice(0, 6);
    const got = await asSystem(w, (c) => {
      const tx = watched(
        c.tx,
        async () => {},
        async (text) => {
          if (!text.includes('for update of r')) return;
          const next = later.shift();
          if (next) await lockNow(w, next);
        },
      );
      return lockAll(w, { ...c, tx }, keys);
    });
    expect(later).toEqual([]);
    expect(got.map((r) => r.created)).toEqual([...Array(6).fill(false), true, true]);
    expect(await w.idsIn(w.balance)).toHaveLength(8);
  });
});

describe('rows of a table', () => {
  const DAY = '2026-04-01';
  const AT = '2026-03-15T10:00:00.000Z';

  it('stock keys: by equal values and by lists, in id order', async () => {
    const w = await world();
    const [warehouse, product, second] = [newId(), newId(), newId()];
    const [a, b, c, d] = (await insert(w, w.entry, [
      entryOf(product, { warehouse, source: 'S1' }),
      entryOf(product, { quantity: -2.5, entry_date: DAY, kind: 'issue', source: 'S2' }),
      entryOf(second, { warehouse, value: eur(-3), entry_type: 'revaluation' }),
      entryOf(second, { value: { amount: 500, currency: 'SEK' } }),
    ])) as [string, string, string, string];
    const cases: [Sent, string[]][] = [
      [{}, [a, b, c, d]],
      [{ product }, [a, b]],
      [{ product: product.toUpperCase() }, [a, b]],
      [{ product: [second, product, newId()] }, [a, b, c, d]],
      [{ product: [second] }, [c, d]],
      [{ product, warehouse }, [a]],
      [{ product: [product, second], warehouse: [warehouse] }, [a, c]],
      [{ product: [] }, []],
      [{ product, warehouse: [] }, []],
      [{ product: newId() }, []],
      [{ source: 'S1' }, [a]],
      [{ source: ['S2', 'S1', 'S"3'] }, [a, b]],
      [{ quantity: -2.5 }, [b]],
      [{ quantity: [5, 7] }, [a, c, d]],
      [{ entry_date: DAY }, [b]],
      [{ entry_date: [DAY, ENTRY_DAY] }, [a, b, c, d]],
      [{ kind: 'issue' }, [b]],
      [{ entry_type: ['revaluation'] }, [c]],
      // An amount is equal in its currency only.
      [{ value: eur(500) }, [a, b]],
      [{ value: [eur(-3), { amount: 500, currency: 'SEK' }] }, [c, d]],
    ];
    for (const [where, wanted] of cases) {
      const rows = await read(w, w.entry, where);
      expect(ids(rows), JSON.stringify(where)).toEqual([...wanted].sort());
    }
    // Each row comes whole, as the store reads it.
    const [row] = await read(w, w.entry, { source: 'S2' });
    expect(row).toEqual(await w.store.get(w.entry.id, b));

    const { row: low } = await lockNow(w, newKey(), {
      ...FIRST,
      below_minimum: true,
      last_entry_at: AT,
    });
    const { row: full } = await lockNow(w, newKey());
    for (const [where, wanted] of [
      [{ below_minimum: true }, [low.id]],
      [{ below_minimum: [false] }, [full.id]],
      [{ last_entry_at: AT }, [low.id]],
      [{ last_entry_at: ['2026-03-15T11:00:00+01:00'] }, [low.id]],
    ] as [Sent, string[]][]) {
      expect(ids(await read(w, w.balance, where)), JSON.stringify(where)).toEqual(wanted);
    }
    // A table whose rows a person makes.
    const values = { warehouse_id: warehouse, product_id: product, min_quantity: 3 };
    const rule = stockRow('rt_stock_reorder', w.tenant.tenantId, {
      ...values,
      type_id: w.reorder.id,
    });
    await w.owner((o) => put(o, 'rt_stock_reorder', rule));
    expect(ids(await read(w, w.reorder, { warehouse, min_quantity: 3 }))).toEqual([rule.id]);
  });

  it('stock keys: a page of the limit, and every row by `after`', async () => {
    const w = await world();
    const product = newId();
    const { live, deleted } = await plantEntries(w, product, 1_030, 100);
    await plantEntries(w, newId(), 3);
    expect([live.length, deleted.length]).toEqual([1_020, 10]);
    // The default is the most: 1,000 rows, and no error for the rest.
    const first = await read(w, w.entry, { product });
    expect(ids(first)).toEqual(live.slice(0, 1_000));
    const rest = await read(w, w.entry, { product }, { after: first.at(-1)?.id });
    expect(ids(rest)).toEqual(live.slice(1_000));
    expect(await read(w, w.entry, { product }, { after: live.at(-1) })).toEqual([]);
    const page = await read(w, w.entry, { product }, { limit: 3, after: live[4] });
    expect(ids(page)).toEqual(live.slice(5, 8));
    // Deleted rows count and stand in the order like any other, when they are asked for.
    const all = [...live, ...deleted].sort();
    const withDeleted = { includeDeleted: true };
    const one = await read(w, w.entry, { product }, withDeleted);
    const two = await read(w, w.entry, { product }, { ...withDeleted, after: one.at(-1)?.id });
    expect([...ids(one), ...ids(two)]).toEqual(all);
    expect(one).toHaveLength(1_000);
  });

  it('stock keys: what cannot be compared, counted or locked is refused', async () => {
    const LIST = newId();
    const OWN = newId();
    const w = await world((schema) => {
      const own = typeByKey(schema, 'stock_entry').fields;
      own.push({ id: OWN, key: 'own', type: 'text' });
      own.push({ id: LIST, key: 'files', type: 'attachment' });
    });
    await insert(w, w.entry, [entryOf(newId())]);
    const { entry } = w;
    const wheres: [Record<string, unknown>, RegExp][] = [
      [{ [newId()]: 'x' }, /no field/],
      [{ product: newId() }, /no field product/],
      [{ [OWN]: 'x' }, /no column/],
      [{ [LIST]: [newId()] }, /no column/],
      [byId(entry, { product: null }), /compared with no value/],
      [byId(entry, { product: '' }), /compared with no value/],
      [byId(entry, { product: undefined }), /undefined/],
      [byId(entry, { product: [newId(), null] }), /compared with no value/],
      [byId(entry, { product: 'x' }), /invalid_format/],
      [byId(entry, { quantity: '5' }), /invalid_type/],
      // An empty list beside it finds nothing, and does not hide the mistake.
      [byId(entry, { warehouse: [], product: 'x' }), /invalid_format/],
    ];
    const asked = (typeId: string, where: unknown, opts?: Opts) =>
      asSystem(w, (c) => readSystemRows(c, typeId, where as never, opts));
    for (const [where, message] of wheres) {
      const error = await asked(entry.id, where).catch((e: unknown) => e);
      expect(error, String(message)).toBeInstanceOf(InvalidChangeError);
      expect(String(error)).toMatch(message);
    }
    for (const limit of [0, -1, 1_001, 1.5, Number.NaN]) {
      await expect(asked(entry.id, {}, { limit }), String(limit)).rejects.toThrow(/the limit/);
    }
    for (const after of ['', 'x', newId().toUpperCase()]) {
      await expect(asked(entry.id, {}, { after }), after).rejects.toBeInstanceOf(
        InvalidChangeError,
      );
    }
    // The role holds no `UPDATE` on the entries: the database would refuse the lock itself.
    const locked = asked(entry.id, {}, { forUpdate: true });
    await expect(locked).rejects.toBeInstanceOf(InvalidChangeError);
    await expect(asked(w.product.id, {})).rejects.toThrow(/no registered table/);
    await expect(asked(newId(), {})).rejects.toBeInstanceOf(NotFoundError);
    expect(await asked(entry.id, {}, { limit: 1_000 })).toHaveLength(1);
  });

  it('stock keys: `forUpdate` holds the rows of the answer until the change ends', async () => {
    const w = await world();
    const product = newId();
    const [a, b] = [
      (await lockNow(w, newKey({ product }))).row,
      (await lockNow(w, newKey({ product }))).row,
    ].sort((x, y) => (x.id < y.id ? -1 : 1)) as [RecordRow, RecordRow];
    const where = byId(w.balance, { product });
    const first = await hold(w, async (tx) => {
      const rows = await readSystemRows(ctx(w, tx), w.balance.id, where, {
        limit: 1,
        forUpdate: true,
      });
      expect(ids(rows)).toEqual([a.id]);
      await writeSystemColumns(ctx(w, tx), w.balance.id, a.id, byId(w.balance, { on_hand: 4 }));
    });
    // Without a lock nobody waits, and sees what is committed; the row beyond the limit is free.
    expect((await read(w, w.balance, { product })).map((r) => r.version)).toEqual([1, 1]);
    const free = await read(w, w.balance, { product }, { after: a.id, forUpdate: true });
    expect(ids(free)).toEqual([b.id]);
    const second = read(w, w.balance, { product }, { forUpdate: true });
    await untilBlockedBy(w, first.pid);
    await first.commit();
    expect((await second).map((r) => [r.id, r.version])).toEqual([
      [a.id, 2],
      [b.id, 1],
    ]);
  });
});

describe('what the rows leave behind', () => {
  it('stock keys: the links of an entry keep its product and its move', async () => {
    const w = await world();
    const product = await w.newProduct();
    const free = await w.newProduct();
    const move = newId();
    const [id] = (await insert(w, w.entry, [entryOf(product, { move })])) as [string];
    const { links, index, history } = await w.traces(w.entry, id);
    const target = (key: string, to: string) => ({ field: fieldOf(w.entry, key).id, target: to });
    expect(links).toEqual([target('move', move), target('product', product)]);
    // The move, the warehouse, the product and the day are kept in the index.
    expect(index).toHaveLength(4);
    expect(history).toEqual([]);
    const gone = w.store.remove(w.product.id, product, { expectedVersion: 1 });
    await expect(gone).rejects.toBeInstanceOf(ReferencedError);
    await expect(gone).rejects.toMatchObject({ code: 'REFERENCED' });
    await w.store.remove(w.product.id, free, { expectedVersion: 1 });
    // So does a balance.
    const held = await w.newProduct();
    await lockNow(w, newKey({ product: held }));
    await expect(w.store.remove(w.product.id, held, { expectedVersion: 1 })).rejects.toBeInstanceOf(
      ReferencedError,
    );
  });

  it('stock keys: no history of an entry, one row per write of a balance', async () => {
    const w = await world();
    const entries = await insert(w, w.entry, [entryOf(newId()), entryOf(newId())]);
    for (const id of entries) expect((await w.traces(w.entry, id)).history).toEqual([]);
    const { row } = await lockNow(w, newKey());
    for (const on_hand of [1, 1, 2]) {
      await asSystem(w, (c) =>
        writeSystemColumns(c, w.balance.id, row.id, byId(w.balance, { on_hand })),
      );
    }
    // The second write changed nothing.
    const { history } = await w.traces(w.balance, row.id);
    expect(history.map((h) => [h.version, h.action])).toEqual([
      [1, 'create'],
      [2, 'update'],
      [3, 'update'],
    ]);
  });

  it('stock keys: all of it is in the transaction of the caller, and goes with it', async () => {
    const w = await world();
    const key = newKey();
    const seen: string[] = [];
    const change = asSystem(w, async (c) => {
      const { row, created } = await lock(w, c, key);
      expect(created).toBe(true);
      const where = byId(w.balance, key);
      seen.push(row.id, ...ids(await readSystemRows(c, w.balance.id, where, { forUpdate: true })));
      // Another connection sees nothing of it yet.
      expect(await w.idsIn(w.balance)).toEqual([]);
      throw new Error('taken back');
    });
    await expect(change).rejects.toThrow('taken back');
    const [id] = seen;
    expect(seen).toEqual([id, id]);
    expect(await w.traces(w.balance, id as string)).toEqual({
      row: undefined,
      history: [],
      links: [],
      search: [],
      index: [],
    });
    expect((await lockNow(w, key)).created).toBe(true);
  });
});

describe('rows that are written once', () => {
  it('stock keys: no system write changes an entry, and none asks the database for a lock', async () => {
    const w = await world();
    const { entry } = w;
    const move = newId();
    const [id] = (await insert(w, entry, [entryOf(newId(), { move })])) as [string];
    const before = await w.traces(entry, id);
    const values = byId(entry, { quantity: 6 });
    const parent = fieldOf(entry, 'move').id;
    const writes: [string, (c: SystemCtx) => Promise<unknown>][] = [
      ['one row', (c) => writeSystemColumns(c, entry.id, id, values)],
      ['nothing changed', (c) => writeSystemColumns(c, entry.id, id, {})],
      ['a list', (c) => writeSystemRows(c, entry.id, [{ id, values }])],
      ['an empty list', (c) => writeSystemRows(c, entry.id, [])],
      ['a whole set', (c) => replaceSystemRows(c, entry.id, parent, move, [], (r) => r.id)],
      ['the rows of a move', (c) => readChildren(c, entry.id, parent, move)],
    ];
    for (const [name, write] of writes) {
      // Caught inside the change: a refusal of the database would end the transaction.
      const error = await asSystem(w, async (c) => {
        const refused = await write(c).then(
          () => null,
          (e: unknown) => e,
        );
        expect(ids(await readSystemRows(c, entry.id, byId(entry, { move })))).toEqual([id]);
        return refused;
      });
      expect(error, name).toBeInstanceOf(InvalidChangeError);
      expect(String(error), name).toMatch(/written once/);
    }
    expect(await w.traces(entry, id)).toEqual(before);
  });

  it('stock keys: the number fill leaves the entries and says how many have no number', async () => {
    const REF = { entry: newId(), balance: newId() };
    const w = await world((schema) => {
      for (const [key, id] of [
        ['stock_entry', REF.entry],
        ['stock_balance', REF.balance],
      ] as const) {
        const autoNumber = { prefix: 'R-' };
        typeByKey(schema, key).fields.push({ id, key: 'ref', type: 'text', autoNumber });
      }
    });
    expect(schemaIssues(w.schema)).toEqual([]);
    const fill = (fieldId: string) =>
      fillNumbers({ db: w.db, schema: w.schema }, { fieldId, limit: 1 });
    expect(await fill(REF.entry)).toEqual({ handled: 0, more: false, unnumbered: 0 });
    // The system gives no number to the rows it makes; one of these brings its own, one is deleted.
    const made = await asSystem(w, (c) =>
      insertSystemRows(c, w.entry.id, [
        { values: byId(w.entry, entryOf(newId())) },
        { values: byId(w.entry, entryOf(newId())) },
        { values: { ...(byId(w.entry, entryOf(newId())) as object), [REF.entry]: 'R-7' } },
      ]),
    );
    await plantEntries(w, newId(), 1, 1);
    const before = await Promise.all(made.map((id) => w.traces(w.entry, id)));
    expect(await fill(REF.entry)).toEqual({ handled: 0, more: false, unnumbered: 2 });
    expect(await Promise.all(made.map((id) => w.traces(w.entry, id)))).toEqual(before);
    // The rows of a table that may change are numbered as ever.
    const { row } = await lockNow(w, newKey());
    expect(await fill(REF.balance)).toEqual({ handled: 1, more: false });
    expect((await w.store.get(w.balance.id, row.id))?.values[REF.balance]).toBe('R-00001');
  });
});
