// System writes on a line table with operational columns (step T17OS03; docs/design/part-17.md D5,
// D6; records.md §6.8 to §6.10): on a line of a placed purchase order the system moves the counters
// and nothing else, on a line of a cancelled one nothing, and a person never moves one. The guard is
// `document_line_guard_op` (migration 1700); the lines of T15D's documents have no such column. Last,
// two connections on one order. Each case has a tenant of its own. `commitChange` is wrapped, so a
// case sees the statements of a member's write and can stop it once it locked the document.
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, InvalidChangeError, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { codeOf } from '../../../db/test/documents/support.ts';
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { type AccessPolicy, applyDeleteRules, createRecordStore } from '../../src/index.ts';
import { columnDefOf, isSystemField } from '../../src/model/typed-tables.ts';
import {
  lockDocument,
  readChildren,
  type SystemCtx,
  systemPolicy,
  writeSystemColumns,
  writeSystemRows,
} from '../../src/system.ts';
import { recordTablesOf } from '../../src/testing.ts';
import { type PurchaseWorld, purchaseWorld } from './purchase-support.ts';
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

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const spy = vi.hoisted(() => ({
  /** The statements of the stages of the store's writes (`record.*`). */
  texts: [] as string[],
  /** Called once, after the first locking statement of the next write of the store. */
  locked: null as ((tx: TenantWriteTx) => Promise<void>) | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const watched = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (async (text: string, params?: unknown[]) => {
      spy.texts.push(text);
      const rows = await tx.query(text, params as never);
      if (spy.locked && /for (share|update) of/.test(text)) {
        const locked = spy.locked;
        spy.locked = null;
        await locked(tx);
      }
      return rows;
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(
        db,
        /^record\.(create|update|delete)$/.test(change.action)
          ? {
              ...change,
              authorize: (tx: TenantWriteTx) => change.authorize(watched(tx)),
              validate: (tx: TenantWriteTx) => change.validate(watched(tx)),
              apply: (tx: TenantWriteTx) => change.apply(watched(tx)),
            }
          : change,
      ),
  };
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  spy.texts = [];
  spy.locked = null;
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});
const world = (change?: (schema: SchemaView) => void) => purchaseWorld(tenants, change);

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const OPERATIONAL = [
  'received_quantity',
  'invoiced_quantity',
  'cancelled_quantity',
  'open_quantity',
  'received_value_base',
  'grni_cleared_base',
];
const isOperational = (type: RecordTypeDef, f: FieldDef) =>
  columnDefOf(type, f)?.operational === true;
/** The keys of the fields of a type by who writes them. */
const keysOf = (type: RecordTypeDef) => {
  const keys = (pick: (f: FieldDef) => boolean) => type.fields.filter(pick).map((f) => f.key);
  return {
    operational: keys((f) => isOperational(type, f)),
    system: keys((f) => isSystemField(type, f) && !isOperational(type, f)),
    person: keys((f) => !isSystemField(type, f)),
  };
};
/** A value for a field that no row of these tests has. */
function sample(type: RecordTypeDef, key: string): unknown {
  const field = fieldOf(type, key);
  const values: Partial<Record<FieldDef['type'], unknown>> = {
    text: 'As sent',
    number: 7,
    money: { amount: 700, currency: 'SEK' },
    date: '2026-04-01',
    reference: newId(),
    orgUnit: newId(),
    choice: field.options?.at(-1)?.id,
  };
  const value = values[field.type];
  if (value === undefined) throw new Error(`no value for ${type.key}.${key}: add one here`);
  return value;
}

type Opts = { fillEmpty?: boolean };
/** Both writes of system columns on one row, in the transaction of `c`. */
const WRITES = {
  writeSystemColumns: (c: SystemCtx, type: RecordTypeDef, id: string, v: Sent, opts?: Opts) =>
    writeSystemColumns(c, type.id, id, byId(type, v), opts),
  writeSystemRows: async (c: SystemCtx, type: RecordTypeDef, id: string, v: Sent, opts?: Opts) => {
    const [row] = await writeSystemRows(c, type.id, [{ id, values: byId(type, v) }], opts);
    if (!row) throw new Error('no row came back');
    return row;
  },
};
const BOTH = Object.keys(WRITES) as (keyof typeof WRITES)[];
const rowsOf = (type: RecordTypeDef, rows: [id: string, values: Sent][]) =>
  rows.map(([id, values]) => ({ id, values: byId(type, values) }));

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}
/** `error` is `document_posted` of the store at `path`. */
function isPosted(error: unknown, what: string, path = 'id'): void {
  expect(error, what).toBeInstanceOf(ValidationError);
  expect((error as ValidationError).issues, what).toEqual([{ path, code: 'document_posted' }]);
  // It is the refusal of the document, not of one row.
  expect(error, what).not.toHaveProperty('rowId');
}
const expectPosted = async (p: Promise<unknown>, what: string, path?: string) =>
  isPosted(await errorOf(p), what, path);

/** An order with a line in this state; `counters` are written on the line before a cancellation. */
async function orderIn(w: PurchaseWorld, state: 'draft' | 'posted' | 'reversed', counters?: Sent) {
  const order = await w.newOrder();
  const line = await w.addOrderLine(order);
  if (state !== 'draft') await w.place(w.order, order);
  if (counters) await asSystem(w, (c) => WRITES.writeSystemColumns(c, w.orderLine, line, counters));
  if (state === 'reversed') await w.reverse(w.order, order);
  return { order, line };
}

describe('what the system writes on a line of an order', () => {
  it('operational columns: the six counters of an order line, and none on a receipt line', async () => {
    const w = await world();
    expect(keysOf(w.orderLine)).toMatchObject({
      operational: OPERATIONAL,
      system: ['net_amount', 'warehouse'],
    });
    expect(keysOf(w.receiptLine)).toMatchObject({
      operational: [],
      system: ['product', 'description', 'unit', 'stock_value'],
    });
  });

  it.each(BOTH)('operational columns: a draft takes every system column, by %s', async (by) => {
    const w = await world();
    const { line } = await orderIn(w, 'draft');
    const { operational, system, person } = keysOf(w.orderLine);
    let version = 1;
    for (const key of [...operational, ...system]) {
      const value = sample(w.orderLine, key);
      const row = await asSystem(w, (c) => WRITES[by](c, w.orderLine, line, { [key]: value }));
      version += 1;
      expect(row.version, key).toBe(version);
      const stored = await w.store.get(w.orderLine.id, line);
      expect(stored?.values, key).toMatchObject(byId(w.orderLine, { [key]: value }));
    }
    const before = await w.everything(w.orderLine, line);
    for (const key of person) {
      const values = { [key]: sample(w.orderLine, key) };
      const error = await errorOf(asSystem(w, (c) => WRITES[by](c, w.orderLine, line, values)));
      expect(error, key).toBeInstanceOf(InvalidChangeError);
    }
    expect(await w.everything(w.orderLine, line)).toEqual(before);
  });

  it.each(BOTH)(
    'operational columns: a placed order takes them and no other, by %s',
    async (by) => {
      const w = await world();
      const { line } = await orderIn(w, 'posted');
      const { operational, system, person } = keysOf(w.orderLine);
      const write = (values: Sent, opts?: Opts) =>
        asSystem(w, (c) => WRITES[by](c, w.orderLine, line, values, opts));
      let version = 1;
      for (const key of operational) {
        const value = sample(w.orderLine, key);
        expect((await write({ [key]: value })).version, key).toBe(version + 1);
        version += 1;
        const stored = await w.store.get(w.orderLine.id, line);
        expect(stored?.values, key).toMatchObject(byId(w.orderLine, { [key]: value }));
      }
      // Both parts of an amount are emptied, and an equal value writes nothing.
      expect((await write({ grni_cleared_base: null })).version).toBe(version + 1);
      expect((await write({ received_quantity: 7, net_amount: null })).version).toBe(version + 1);
      const before = await w.everything(w.orderLine, line);
      expect(before.row).toMatchObject({
        grni_cleared_base: null,
        grni_cleared_base_currency: null,
        received_value_base: 700,
        received_value_base_currency: 'SEK',
      });
      for (const key of system) {
        const values = { [key]: sample(w.orderLine, key) };
        await expectPosted(write(values), key);
        await expectPosted(write({ received_quantity: 8, ...values }), `${key} beside a counter`);
      }
      for (const key of person) {
        const values = { received_quantity: 8, [key]: sample(w.orderLine, key) };
        for (const opts of [{}, { fillEmpty: true }]) {
          expect(await errorOf(write(values, opts)), key).toBeInstanceOf(InvalidChangeError);
        }
      }
      expect(await w.everything(w.orderLine, line)).toEqual(before);
    },
  );

  it.each(BOTH)('operational columns: a cancelled order takes none, by %s', async (by) => {
    const w = await world();
    const { line } = await orderIn(w, 'reversed', { received_quantity: 1, open_quantity: 9 });
    const { operational, system, person } = keysOf(w.orderLine);
    const before = await w.everything(w.orderLine, line);
    const write = (values: Sent) => asSystem(w, (c) => WRITES[by](c, w.orderLine, line, values));
    for (const key of [...operational, ...system]) {
      await expectPosted(write({ [key]: sample(w.orderLine, key) }), key);
    }
    await expectPosted(write({ open_quantity: null }), 'an emptied counter');
    for (const key of person) {
      const error = await errorOf(write({ [key]: sample(w.orderLine, key) }));
      expect(error, key).toBeInstanceOf(InvalidChangeError);
    }
    expect(await w.everything(w.orderLine, line)).toEqual(before);
  });

  it('operational columns: one refused row of a list writes none', async () => {
    const w = await world();
    const order = await w.newOrder();
    const ids = [
      await w.addOrderLine(order),
      await w.addOrderLine(order),
      await w.addOrderLine(order),
    ] as const;
    const [first, second, third] = ids;
    await w.place(w.order, order);
    const all = async () => {
      const out = [];
      for (const id of ids) out.push(await w.everything(w.orderLine, id));
      return out;
    };
    const before = await all();
    const counted = { received_quantity: 2, received_value_base: eur(200) };
    /** The list with `values` in the middle; what refused it, and the versions right after it. */
    const refusedWith = async (values: Sent) => {
      let versions: unknown;
      const error = await errorOf(
        asSystem(w, async (c) => {
          const rows = rowsOf(w.orderLine, [
            [third, counted],
            [second, values],
            [first, counted],
          ]);
          try {
            await writeSystemRows(c, w.orderLine.id, rows);
          } catch (e) {
            // The change could go on: nothing of the list is there.
            versions = await c.tx.query(
              `select version, received_quantity::int as received from tenant.rt_purchase_order_line
                where order_id = $1::uuid order by id`,
              [order],
            );
            throw e;
          }
        }),
      );
      expect(versions).toEqual(ids.map(() => ({ version: 1, received: 0 })));
      expect(await all()).toEqual(before);
      return error;
    };
    isPosted(await refusedWith({ net_amount: eur(1) }), 'a system column');
    isPosted(await refusedWith({ ...counted, warehouse: newId() }), 'one beside a counter');
    // The rest is the refusal of one row, and names it.
    const person = await refusedWith({ quantity: 5 });
    expect(person).toBeInstanceOf(InvalidChangeError);
    expect(person).toMatchObject({ rowId: second });
    expect(await refusedWith({ received_quantity: 1e12 })).toMatchObject({
      code: '22003',
      rowId: second,
    });
    const rounded = await refusedWith({ received_quantity: 0.1234567 });
    expect(rounded).toBeInstanceOf(InvalidChangeError);
    expect(rounded).toMatchObject({ rowId: second });
    // Without the refused row the list is written whole.
    const rows = rowsOf(w.orderLine, [
      [third, counted],
      [first, counted],
    ]);
    const saved = await asSystem(w, (c) => writeSystemRows(c, w.orderLine.id, rows));
    expect(saved.map((r) => [r.id, r.version])).toEqual([
      [third, 2],
      [first, 2],
    ]);
  });

  it.each(BOTH)('operational columns: the lines of a receipt have none, by %s', async (by) => {
    const w = await world();
    const order = await orderIn(w, 'posted');
    const { system, person } = keysOf(w.receiptLine);
    for (const state of ['draft', 'posted', 'reversed'] as const) {
      const receipt = await w.newReceipt(order.order);
      const line = await w.addReceiptLine(receipt, order.line);
      const write = (values: Sent) =>
        asSystem(w, (c) => WRITES[by](c, w.receiptLine, line, values));
      if (state !== 'draft') await w.place(w.receipt, receipt);
      if (state === 'reversed') await w.reverse(w.receipt, receipt);
      const before = await w.everything(w.receiptLine, line);
      for (const [i, key] of system.entries()) {
        const values = { [key]: sample(w.receiptLine, key) };
        if (state === 'draft') expect((await write(values)).version, key).toBe(i + 2);
        else await expectPosted(write(values), `${state}: ${key}`);
      }
      for (const key of person) {
        const error = await errorOf(write({ [key]: sample(w.receiptLine, key) }));
        expect(error, `${state}: ${key}`).toBeInstanceOf(InvalidChangeError);
      }
      const after = await w.everything(w.receiptLine, line);
      if (state !== 'draft') expect(after).toEqual(before);
    }
  });
});

/** Who books what came in; not the actor that made and placed the order. */
const clerk = { userId: newId(), staffId: null, requestId: 'test.receiving' };
const LAYOUTS = ['legacy', 'split'] as const;

describe('the trail of a counter', () => {
  const indexed = (schema: SchemaView) => {
    for (const key of ['open_quantity', 'received_quantity']) {
      fieldOf(typeByKey(schema, 'purchase_order_line'), key).indexed = true;
    }
  };
  /** What the database holds of a line, of its copies and of the changes that name it. */
  async function traces(w: PurchaseWorld, line: string) {
    const { index } = await recordTablesOf(w.db);
    const copies = await w.owner(async (c) => ({
      actors: (
        await c.query<{ actor: string }>(
          `select actor_user_id::text as actor from tenant.record_versions where record_id = $1
            order by version`,
          [line],
        )
      ).map((row) => row.actor),
      index: await c.query(
        `select field_id::text as field, v_num::float8 as value from ${index}
          where record_id = $1 and v_num is not null order by 1`,
        [line],
      ),
      changes: await c.query(
        `select request_id, actor_user_id::text as actor from (
           select request_id, actor_user_id, object_id, action from tenant.audit_log union all
           select request_id, actor_user_id, object_id, action from tenant.audit_log_v2) a
          where object_id = $1::text and action = 'test.receiving'`,
        [line],
      ),
    }));
    return { ...(await w.everything(w.orderLine, line)), ...copies };
  }
  /** What a caller of the system writes does: one change of `clerk` that names the line. */
  const receiving = <T>(w: PurchaseWorld, line: string, apply: (c: SystemCtx) => Promise<T>) =>
    commitChange(w.db, {
      actor: clerk,
      action: 'test.receiving',
      object: { kind: 'record', id: line },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => apply({ tx, schema: w.schema, actor: clerk }),
      audit: () => ({}),
      events: () => [{ topic: 'test.receiving', payload: {} }],
    });
  const placed = async (layout: (typeof LAYOUTS)[number]) => {
    const w = await world(indexed);
    await setRecordStorage(w.tenant.tenantId, layout);
    const { line } = await orderIn(w, 'posted', { open_quantity: 10 });
    return { w, line };
  };
  const entries = (w: PurchaseWorld, open: number, received: number) =>
    [
      { field: fieldOf(w.orderLine, 'open_quantity').id, value: open },
      { field: fieldOf(w.orderLine, 'received_quantity').id, value: received },
    ].sort((x, y) => (x.field < y.field ? -1 : 1));

  it.each(LAYOUTS.flatMap((layout) => BOTH.map((by) => [by, layout] as const)))(
    'operational trail: one version, one history row and the index, by %s in the %s layout',
    async (by, layout) => {
      const { w, line } = await placed(layout);
      const before = await traces(w, line);
      expect(before.row).toMatchObject({ version: 2, updated_by: actor.userId });
      expect(before.index).toEqual(entries(w, 10, 0));
      const values = { received_quantity: 4, open_quantity: 6, received_value_base: eur(400) };
      const row = await receiving(w, line, (c) => WRITES[by](c, w.orderLine, line, values));
      expect(row).toMatchObject({ id: line, version: 3, updatedBy: clerk.userId });
      const after = await traces(w, line);
      expect(after.row).toEqual({
        ...before.row,
        received_quantity: 4,
        open_quantity: 6,
        received_value_base: 400,
        received_value_base_currency: 'EUR',
        version: 3,
        updated_by: clerk.userId,
        updated_at: after.row?.updated_at,
      });
      expect(after.history).toEqual([
        ...before.history,
        {
          version: 3,
          action: 'update',
          changes: byId(w.orderLine, {
            received_quantity: [0, 4],
            open_quantity: [10, 6],
            received_value_base: [null, eur(400)],
          }),
        },
      ]);
      expect(after.actors).toEqual([...before.actors, clerk.userId]);
      expect(after.index).toEqual(entries(w, 6, 4));
      expect(after.links).toEqual(before.links);
      expect(after.changes).toEqual([{ request_id: clerk.requestId, actor: clerk.userId }]);
    },
  );

  it.each(LAYOUTS)(
    'operational trail: rolled back with the change, in the %s layout',
    async (layout) => {
      const { w, line } = await placed(layout);
      const before = await traces(w, line);
      const failed = receiving(w, line, async (c) => {
        for (const [i, by] of BOTH.entries()) {
          const values = { received_quantity: i + 1, open_quantity: 9 - i };
          expect((await WRITES[by](c, w.orderLine, line, values)).version).toBe(3 + i);
        }
        throw new Error('the receipt failed');
      });
      await expect(failed).rejects.toThrow('the receipt failed');
      expect(await traces(w, line)).toEqual(before);
    },
  );

  it.each(LAYOUTS)(
    'operational trail: two writes of one line in one change, in the %s layout',
    async (layout) => {
      const { w, line } = await placed(layout);
      await receiving(w, line, async (c) => {
        const first = { received_quantity: 4, open_quantity: 6 };
        await writeSystemColumns(c, w.orderLine.id, line, byId(w.orderLine, first));
        const second = rowsOf(w.orderLine, [[line, { received_quantity: 9, open_quantity: 1 }]]);
        await writeSystemRows(c, w.orderLine.id, second);
      });
      const { row, history, index } = await traces(w, line);
      expect(row).toMatchObject({ received_quantity: 9, open_quantity: 1, version: 4 });
      expect(history.slice(2)).toEqual(
        [
          { received_quantity: [0, 4], open_quantity: [10, 6] },
          { received_quantity: [4, 9], open_quantity: [6, 1] },
        ].map((changes, i) => ({
          version: 3 + i,
          action: 'update',
          changes: byId(w.orderLine, changes),
        })),
      );
      expect(index).toEqual(entries(w, 1, 9));
    },
  );

  it('operational trail: a formula over a counter follows it on a placed order', async () => {
    const left = newId();
    const w = await world((schema) => {
      typeByKey(schema, 'purchase_order_line').fields.push({
        id: left,
        key: 'left',
        type: 'number',
        computed: { formula: 'quantity - received_quantity' },
      });
    });
    const { line } = await orderIn(w, 'posted', { received_quantity: 4 });
    const live = async () =>
      (await w.store.computed(w.orderLine.id, [line], [left]))[line]?.[left]?.value;
    expect(await live()).toBe(6);
    await asSystem(w, (c) =>
      WRITES.writeSystemColumns(c, w.orderLine, line, { received_quantity: 9 }),
    );
    expect(await live()).toBe(1);
    expect((await w.everything(w.orderLine, line)).row?.extra).toEqual({});
  });
});

describe('the setting of the guards', () => {
  const END = new Error('looked at');

  it.each(BOTH)(
    'operational setting: off in the same change, after a refusal too, by %s',
    async (by) => {
      const w = await world();
      const { line } = await orderIn(w, 'posted');
      const draft = await orderIn(w, 'draft');
      const cancelled = await orderIn(w, 'reversed');
      const looked: string[] = [];
      const run = asSystem(w, async (c) => {
        /** The setting is off, and a counter written by hand is refused. */
        const off = async (what: string) => {
          const [now] = await c.tx.query<{ now: string | null }>(
            `select current_setting('erp.document_write', true) as now`,
          );
          expect(now?.now || 'off', what).toBe('off');
          for (const id of [line, draft.line]) {
            await c.tx.query('savepoint by_hand');
            const byHand = await c.tx
              .query(
                'update tenant.rt_purchase_order_line set received_quantity = 99 where id = $1::uuid',
                [id],
              )
              .then(() => 'ok', codeOf);
            await c.tx.query('rollback to savepoint by_hand');
            expect(byHand, what).toBe('DOCUMENT_SYSTEM_COLUMN');
          }
          looked.push(what);
        };
        const write = (id: string, values: Sent) => WRITES[by](c, w.orderLine, id, values);
        await write(line, { received_quantity: 1 });
        await off('written');
        await write(line, { received_quantity: 1 });
        await off('nothing changed');
        await write(draft.line, { net_amount: eur(1), received_quantity: 1 });
        await off('written on a draft');
        for (const [what, id, values] of [
          ['a system column of a placed order', line, { net_amount: eur(1) }],
          ['a cancelled order', cancelled.line, { received_quantity: 1 }],
          ['a number too large', line, { received_quantity: 1e12 }],
          ['a field of a person', line, { quantity: 1 }],
        ] as const) {
          await c.tx.query('savepoint attempt');
          await errorOf(write(id, values));
          // A list takes itself back; one row leaves that to its caller.
          if (by === 'writeSystemRows') await off(`${what}, before the caller's rollback`);
          await c.tx.query('rollback to savepoint attempt');
          await off(what);
        }
        throw END;
      });
      await expect(run).rejects.toBe(END);
      expect(looked).toHaveLength(by === 'writeSystemRows' ? 11 : 7);
    },
  );
});

/** Everything allowed, as a role of a tenant may be. */
const member: AccessPolicy = {
  types: {},
  all: {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
  },
};
const storeOf = (w: PurchaseWorld, policy: AccessPolicy) =>
  createRecordStore({ db: w.db, schema: w.schema, policy, actor });
const newLine = (order: string, more: Sent = {}): Sent => ({
  order,
  description: 'Late',
  quantity: 1,
  unit_price: eur(5),
  ...more,
});

describe('a person and the counters', () => {
  it.each([
    ['a member', member],
    ['systemPolicy()', systemPolicy()],
  ])('operational person: a sent counter is dropped on a draft, for %s', async (_, policy) => {
    const w = await world();
    const store = storeOf(w, policy);
    const { order, line } = await orderIn(w, 'draft', { received_quantity: 2 });
    const counters = Object.fromEntries(OPERATIONAL.map((k) => [k, sample(w.orderLine, k)]));
    const saved = await store.update(w.orderLine.id, line, {
      expectedVersion: 2,
      values: byId(w.orderLine, { ...counters, description: 'Oak' }),
    });
    expect(saved.version).toBe(3);
    const { row, history } = await w.everything(w.orderLine, line);
    const nothing = {
      invoiced_quantity: 0,
      cancelled_quantity: 0,
      open_quantity: null,
      received_value_base: null,
      grni_cleared_base: null,
    };
    expect(row).toMatchObject({ ...nothing, description: 'Oak', received_quantity: 2 });
    expect(history.at(-1)).toMatchObject({
      changes: byId(w.orderLine, { description: ['Timber', 'Oak'] }),
    });
    const made = await store.create(w.orderLine.id, {
      values: byId(w.orderLine, newLine(order, counters)),
    });
    expect((await w.everything(w.orderLine, made.id)).row).toMatchObject({
      ...nothing,
      description: 'Late',
      received_quantity: 0,
      version: 1,
    });
  });

  it.each([
    ['a member', member],
    ['systemPolicy()', systemPolicy()],
  ])('operational person: a placed or cancelled order refuses it, for %s', async (_, policy) => {
    const w = await world();
    const store = storeOf(w, policy);
    for (const state of ['posted', 'reversed'] as const) {
      const { order, line } = await orderIn(w, state);
      const before = await w.everything(w.orderLine, line);
      for (const key of OPERATIONAL) {
        const values = { [key]: sample(w.orderLine, key) };
        const path = fieldOf(w.orderLine, key).id;
        const update = { expectedVersion: 1, values: byId(w.orderLine, values) };
        await expectPosted(store.update(w.orderLine.id, line, update), `${state}: ${key}`, path);
        // The first field sent is the path, whatever it is.
        const create = { values: byId(w.orderLine, { ...values, ...newLine(order) }) };
        await expectPosted(store.create(w.orderLine.id, create), `${state}: new ${key}`, path);
      }
      expect(await w.everything(w.orderLine, line)).toEqual(before);
      const lines = await asSystem(w, (c) =>
        readChildren(c, w.orderLine.id, fieldOf(w.orderLine, 'order').id, order),
      );
      expect(lines.map((l) => l.id)).toEqual([line]);
    }
  });
});

describe('what comes later than the placing', () => {
  it('operational later: a member`s command sent again is answered and moves nothing, a new one is refused', async () => {
    const w = await world();
    const { order, line } = await orderIn(w, 'draft');
    const store = storeOf(w, member);
    const { id: extra } = await store.create(w.orderLine.id, {
      values: byId(w.orderLine, newLine(order)),
    });
    const save = {
      expectedVersion: 1,
      values: byId(w.orderLine, { description: 'Oak' }),
      commandId: newId(),
    };
    const removal = { expectedVersion: 1, commandId: newId() };
    const create = { values: byId(w.orderLine, newLine(order)), commandId: newId() };
    await store.update(w.orderLine.id, line, save);
    await store.remove(w.orderLine.id, extra, removal);
    const { id: made } = await store.create(w.orderLine.id, create);
    await w.place(w.order, order);
    await asSystem(w, (c) =>
      WRITES.writeSystemColumns(c, w.orderLine, line, { received_quantity: 4 }),
    );
    const all = () => Promise.all([line, extra, made].map((id) => w.everything(w.orderLine, id)));
    const before = await all();
    // What each did is answered, on a line that is fixed by now.
    expect(await store.update(w.orderLine.id, line, save)).toMatchObject({ id: line, version: 3 });
    await store.remove(w.orderLine.id, extra, removal);
    expect((await store.create(w.orderLine.id, create)).id).toBe(made);
    expect(await all()).toEqual(before);
    // The same wish as a command of its own is judged by the order as it is.
    const path = fieldOf(w.orderLine, 'description').id;
    const anew = { ...save, expectedVersion: 3, commandId: newId() };
    await expectPosted(store.update(w.orderLine.id, line, anew), 'save', path);
    await expectPosted(
      store.remove(w.orderLine.id, made, { expectedVersion: 1, commandId: newId() }),
      'remove',
    );
    const late = { ...create, commandId: newId() };
    await expectPosted(
      store.create(w.orderLine.id, late),
      'create',
      fieldOf(w.orderLine, 'order').id,
    );
    expect(await all()).toEqual(before);
  });

  it('operational later: the lines of a removed draft go, those of a placed and a cancelled order stay', async () => {
    const w = await world();
    const store = storeOf(w, member);
    const draft = await orderIn(w, 'draft');
    const second = await w.addOrderLine(draft.order);
    const placed = await orderIn(w, 'posted', { received_quantity: 4, open_quantity: 6 });
    const cancelled = await orderIn(w, 'reversed');
    await store.remove(w.order.id, draft.order, { expectedVersion: 1 });
    const kept = () =>
      Promise.all(
        [placed, cancelled].flatMap(({ order, line }) => [
          w.everything(w.order, order),
          w.everything(w.orderLine, line),
        ]),
      );
    const before = await kept();
    const rules = (recordId: string) =>
      applyDeleteRules(
        { db: w.db, schema: w.schema },
        { typeId: w.order.id, recordId, limit: 200 },
      );
    // An order that was not removed has no rules to apply, whoever asks.
    for (const { order } of [placed, cancelled]) {
      expect(await rules(order)).toEqual({ handled: 0, more: false });
    }
    expect(await rules(draft.order)).toEqual({ handled: 2, more: false });
    for (const id of [draft.line, second]) {
      expect((await w.everything(w.orderLine, id)).row?.deleted_at, id).not.toBeNull();
    }
    expect(await rules(draft.order)).toEqual({ handled: 0, more: false });
    expect(await kept()).toEqual(before);
  });
});

describe('two connections on one order', () => {
  /** The versions a member names of an order and of its line. */
  type Versions = { order: number; line: number };
  /** Those `orderIn` leaves: the placing wrote the order once more. */
  const MADE: Record<'draft' | 'posted', Versions> = {
    draft: { order: 1, line: 1 },
    posted: { order: 2, line: 1 },
  };
  /** What a member does with an order and its line. */
  const MEMBER = {
    save: (w: PurchaseWorld, _: string, line: string, at: Versions) =>
      storeOf(w, member).update(w.orderLine.id, line, {
        expectedVersion: at.line,
        values: byId(w.orderLine, { description: 'Late' }),
      }),
    remove: (w: PurchaseWorld, _: string, line: string, at: Versions) =>
      storeOf(w, member).remove(w.orderLine.id, line, { expectedVersion: at.line }),
    add: (w: PurchaseWorld, order: string) =>
      storeOf(w, member).create(w.orderLine.id, { values: byId(w.orderLine, newLine(order)) }),
    // The lines of a removed draft follow later, by the job of the delete rules.
    'remove order': (w: PurchaseWorld, order: string, _: string, at: Versions) =>
      storeOf(w, member).remove(w.order.id, order, { expectedVersion: at.order }),
  };
  type Act = keyof typeof MEMBER;
  /** Whose version each names; a new line has none. */
  const NAMES: Partial<Record<Act, keyof Versions>> = {
    save: 'line',
    remove: 'line',
    'remove order': 'order',
  };
  const ACTS = Object.keys(MEMBER) as Act[];
  /** `ok`, or what refused it: the codes of the store, else the SQLSTATE of the database. */
  const answerOf = (p: Promise<unknown>): Promise<string> =>
    p.then(
      () => 'ok',
      (e: unknown) =>
        e instanceof ValidationError ? e.issues.map((i) => i.code).join() : codeOf(e),
    );
  const REFUSED = Object.fromEntries(ACTS.map((a) => [a, 'document_posted'])) as Record<
    Act,
    string
  >;

  type Step = (c: SystemCtx, w: PurchaseWorld, order: string, line: string) => Promise<unknown>;
  const count: Step = (c, w, _, line) =>
    WRITES.writeSystemColumns(c, w.orderLine, line, { received_quantity: 4 });
  const status = (c: SystemCtx, w: PurchaseWorld, order: string, to: string, more: Sent = {}) =>
    WRITES.writeSystemColumns(c, w.order, order, { status: to, ...more });

  /** What the system does first, and the versions it leaves. */
  const STEPS: [string, 'draft' | 'posted', Step, Record<Act, string>, Versions][] = [
    [
      'prices a draft',
      'draft',
      (c, w, _, line) => WRITES.writeSystemColumns(c, w.orderLine, line, { net_amount: eur(9) }),
      // The save is merged with the system's; a removal of an older version never is.
      { save: 'ok', remove: 'CONFLICT', add: 'ok', 'remove order': 'ok' },
      { order: 1, line: 2 },
    ],
    [
      'places the order',
      'draft',
      async (c, w, order, line) => {
        await WRITES.writeSystemColumns(c, w.orderLine, line, { open_quantity: 10 });
        const at = { posted_at: '2026-03-15T10:00:00.000Z', posted_by: actor.userId };
        await status(c, w, order, 'posted', { number: `P-${newId()}`, ...at });
      },
      REFUSED,
      { order: 2, line: 2 },
    ],
    ['counts on a placed order', 'posted', count, REFUSED, { order: 2, line: 2 }],
    [
      'cancels the order',
      'posted',
      async (c, w, order, line) => {
        await WRITES.writeSystemColumns(c, w.orderLine, line, { open_quantity: 0 });
        await status(c, w, order, 'reversed');
      },
      REFUSED,
      { order: 3, line: 2 },
    ],
  ];
  // With the versions from before the system, as they looked; and, where the document is fixed, with
  // those the system leaves, so that nothing but its state stands against them.
  const LOCKS = STEPS.flatMap(([what, state, step, expected, left]) =>
    [MADE[state], ...(expected === REFUSED ? [left] : [])].map(
      (named) =>
        [what, named === left ? 'after' : 'before', state, step, expected, left, named] as const,
    ),
  );
  it.each(LOCKS)(
    'operational locks: the system %s, and a member waits, with the versions %s it',
    async (_, _when, state, step, expected, left, named) => {
      const w = await world();
      for (const act of ACTS) {
        const { order, line } = await orderIn(w, state);
        const ctx = (tx: TenantWriteTx): SystemCtx => ({ tx, schema: w.schema, actor });
        const system = await hold(
          w,
          (tx) => lockDocument(ctx(tx), w.order.id, order),
          (tx) => step(ctx(tx), w, order, line),
        );
        spy.texts = [];
        const answer = answerOf(MEMBER[act](w, order, line, named));
        let committed: Promise<string>;
        try {
          await untilBlockedBy(w, system.pid);
          // It waits for the order, with no line locked or written.
          const lines = spy.texts.filter(
            (t) => t.includes('rt_purchase_order_line') && /for update|^(insert|update) /.test(t),
          );
          expect(lines, act).toEqual([]);
        } finally {
          // Also after a failure: a held transaction would keep its locks, and `afterEach` waits.
          committed = answerOf(system.commit());
        }
        expect(await committed, act).toBe('ok');
        const of = NAMES[act];
        const stale = of !== undefined && named[of] !== left[of];
        // Removed when fixed and of another version: both are true, and which the store says first is its
        // own rule. A save of another version is merged with the system's, so only the state is left.
        const either = act !== 'save' && stale && expected[act] === 'document_posted';
        const told = either ? ['CONFLICT', 'document_posted'] : [expected[act]];
        expect(told, act).toContain(await answer);
        const { row } = await w.everything(w.orderLine, line);
        const saved = act === 'save' && expected[act] === 'ok';
        expect(row, act).toMatchObject({
          description: saved ? 'Late' : 'Timber',
          version: saved ? 3 : 2,
          deleted_at: null,
        });
      }
    },
  );

  it.each<['draft' | 'posted', Record<Act, string>, Record<Act, number[]>]>([
    [
      'draft',
      { save: 'ok', remove: 'ok', add: 'ok', 'remove order': 'ok' },
      // The versions of the lines the system then finds, each written by it.
      { save: [3], remove: [], add: [2, 2], 'remove order': [] },
    ],
    ['posted', REFUSED, { save: [2], remove: [2], add: [2], 'remove order': [2] }],
  ])(
    'operational locks: a member comes first on a %s order, and the system waits',
    async (state, expected, found) => {
      const w = await world();
      for (const act of ACTS) {
        const { order, line } = await orderIn(w, state);
        let release: () => void = () => {};
        const gate = new Promise<void>((r) => {
          release = r;
        });
        // The member stops with the order locked and the line not yet.
        const stopped = new Promise<number>((resolve) => {
          spy.locked = async (tx) => {
            const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            resolve(Number(me?.pid));
            await gate;
          };
        });
        const answer = answerOf(MEMBER[act](w, order, line, MADE[state]));
        const pid = await stopped;
        const written: number[] = [];
        const system = answerOf(
          asSystem(w, async (c) => {
            if ((await lockDocument(c, w.order.id, order)) === null) return;
            const parent = fieldOf(w.orderLine, 'order').id;
            for (const { id } of await readChildren(c, w.orderLine.id, parent, order)) {
              const counted = { received_quantity: 4 };
              written.push((await WRITES.writeSystemColumns(c, w.orderLine, id, counted)).version);
            }
          }),
        );
        try {
          await untilBlockedBy(w, pid);
          expect(written, act).toEqual([]);
        } finally {
          release();
        }
        expect([await answer, await system], act).toEqual([expected[act], 'ok']);
        expect(written, act).toEqual(found[act]);
        const { row } = await w.everything(w.orderLine, line);
        const saved = act === 'save' && expected[act] === 'ok';
        expect(row?.description, act).toBe(saved ? 'Late' : 'Timber');
        expect(row?.received_quantity, act).toBe(found[act].length > 0 ? 4 : 0);
      }
    },
  );
});
