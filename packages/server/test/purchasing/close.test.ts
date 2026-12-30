// Closing and cancelling a placed purchase order (step T17OS08; design part 17, 4.3): what both
// write, every refusal with nothing left behind, a command sent again, and both at the same time.
// Every order here is placed by `placeOrder`. What was received comes from a posted receipt in SQL,
// what was invoiced from the system's own writes.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { RoleDef } from '@erp/permissions';
import type { RecordRow } from '@erp/records';
import {
  lockDocument,
  type SystemCtx,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod } from '../../src/finance/periods.ts';
import { valuesByField } from '../../src/invoicing/rows.ts';
import type { PurchasingContext } from '../../src/purchasing/context.ts';
import {
  CANCEL_ACTION,
  CLOSE_ACTION,
  cancelOrder,
  closeOrder,
  lockOrders,
} from '../../src/purchasing/orders.ts';
import { testApp } from '../../src/testing.ts';
import { errorOf, refusal } from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  adminWithout,
  asOwner,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  fieldId,
  insertPostedReceipt,
  memberOf,
  orderEvents,
  type PurchasingWorkspace,
  place,
  plantLines,
  purchasingAudit,
  purchasingWorkspace,
  storedLines,
  storedOrder,
  templateRole,
  traces,
} from './support.ts';

const HIDDEN = [{ path: 'id', code: 'hidden_field' }];
const issue = (path: string, code: string) => [{ path, code }];
const COMMANDS = { close: closeOrder, cancel: cancelOrder } as const;
type Command = keyof typeof COMMANDS;
const EACH = Object.keys(COMMANDS) as Command[];

let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
  to = documentMaker(w);
}, 120_000);
afterEach(() => expectConsistentOrders(tenantId));
afterAll(() => purgeTenant(tenantId), 60_000);

const as = (role: RoleDef) => memberOf(w.ws, role);
const orderOf = (id: string) => storedOrder(tenantId, id);
/** The counters of each line: ordered, received, invoiced, cancelled, open. */
const counters = async (id: string) =>
  (await storedLines(tenantId, id)).map((line) =>
    [
      line.quantity,
      line.received_quantity,
      line.invoiced_quantity,
      line.cancelled_quantity,
      line.open_quantity,
    ].map(Number),
  );
/** A placed order with a line for each of the quantities. */
async function placed(...quantities: number[]) {
  const made = await to.order(
    {},
    quantities.map((quantity) => ({ quantity })),
  );
  await place(w.admin, made.id);
  return made;
}
const run = (
  command: Command,
  id: string,
  more: { commandId?: string; lineIds?: string[] } = {},
  ctx: PurchasingContext = w.admin,
): Promise<RecordRow> => COMMANDS[command](ctx, { id, commandId: newId(), ...more });

/** Refuses a command, and proves that nothing of it stayed. */
async function refused(
  command: Command,
  id: string,
  more: Parameters<typeof run>[2] = {},
  ctx: PurchasingContext = w.admin,
): Promise<unknown> {
  const before = await traces(tenantId, id);
  const error = await errorOf(() => run(command, id, more, ctx));
  expect(await traces(tenantId, id)).toEqual(before);
  return refusal(error);
}

const received = (id: string, line: string, quantity: number) =>
  insertPostedReceipt(tenantId, id, [{ orderLineId: line, quantity }], { workspace: w });
/** What an invoice will write (track T17I): the quantity of the line and the state of the order. */
async function invoiced(id: string, line: string, quantity: number, state: 'partial' | 'full') {
  const { order, orderLine } = w.types;
  const { actor, schema } = w.admin;
  await commitChange(w.ws.db, {
    actor,
    action: 'test.invoice',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const c: SystemCtx = { tx, schema, actor };
      await lockDocument(c, order.id, id);
      const values = valuesByField(orderLine, { invoiced_quantity: quantity });
      await writeSystemRows(c, orderLine.id, [{ id: line, values }]);
      await writeSystemColumns(c, order.id, id, valuesByField(order, { invoice_state: state }));
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.invoice', payload: {} }],
  });
}

// ---------- closing ----------

describe('closing an order', () => {
  it('cancels what is open on every line, and the order has ended', async () => {
    const { id, lines } = await placed(10, 4);
    const { version } = await orderOf(id);
    const before = Date.now();
    const row = await run('close', id);
    expect(await counters(id)).toEqual([
      [10, 0, 0, 10, 0],
      [4, 0, 0, 4, 0],
    ]);
    const header = await orderOf(id);
    // It stays a placed order.
    expect(header).toMatchObject({ status: 'posted', version: version + 1 });
    expect(Date.parse(String(header.closed_at))).toBeGreaterThanOrEqual(before - 1_000);
    expect(row).toMatchObject({ id, version: header.version });
    const [, entry, ...more] = await purchasingAudit(tenantId, id);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      action: CLOSE_ACTION,
      actor: w.ws.members.admin.userId,
      detail: {
        version: header.version,
        changes: { [fieldId(w.types.order, 'closed_at')]: [null, expect.any(String)] },
      },
    });
    const [event, ...others] = (await orderEvents(tenantId, id)).slice(1);
    expect(others).toEqual([]);
    // The lines come by position.
    expect(event).toEqual({
      topic: 'purchasing.order.closed',
      payload: { id, lineIds: lines },
    });
    await expectEventPerVersion(tenantId, id);
  });

  it('of one line leaves the order open, until the last one is closed', async () => {
    const { id, lines } = await placed(10, 4);
    const [first, second] = lines as [string, string];
    // An id may be sent in capitals.
    await run('close', id, { lineIds: [first.toUpperCase()] });
    expect(await counters(id)).toEqual([
      [10, 0, 0, 10, 0],
      [4, 0, 0, 0, 4],
    ]);
    expect((await orderOf(id)).closed_at).toBeNull();
    // A line with nothing open is left alone beside one that has.
    await run('close', id, { lineIds: [first, second] });
    expect(await counters(id)).toEqual([
      [10, 0, 0, 10, 0],
      [4, 0, 0, 4, 0],
    ]);
    expect((await orderOf(id)).closed_at).not.toBeNull();
    const closed = (await orderEvents(tenantId, id)).slice(1);
    expect(closed.map(({ payload }) => payload.lineIds)).toEqual([[first], [second]]);
    expect((await storedLines(tenantId, id)).map((line) => line.version)).toEqual([3, 3]);
    await expectEventPerVersion(tenantId, id);
  });

  it('that was received in part: nothing more is expected, so it is received in full', async () => {
    const { id, lines } = await placed(10, 4);
    await received(id, lines[0] as string, 6);
    expect((await orderOf(id)).receipt_state).toBe('partial');
    await run('close', id);
    expect(await counters(id)).toEqual([
      [10, 6, 0, 4, 0],
      [4, 0, 0, 4, 0],
    ]);
    expect(await orderOf(id)).toMatchObject({ receipt_state: 'full', invoice_state: 'none' });
  });

  it('of what is received in part on one line keeps the state of the rest', async () => {
    const { id, lines } = await placed(10, 4);
    await received(id, lines[0] as string, 6);
    await run('close', id, { lineIds: [lines[0] as string] });
    expect(await counters(id)).toEqual([
      [10, 6, 0, 4, 0],
      [4, 0, 0, 0, 4],
    ]);
    expect(await orderOf(id)).toMatchObject({ receipt_state: 'partial', closed_at: null });
  });

  it('on which all has come only ends it: no line changes', async () => {
    const { id, lines } = await placed(10);
    await received(id, lines[0] as string, 10);
    const before = await storedLines(tenantId, id);
    await run('close', id);
    expect(await storedLines(tenantId, id)).toEqual(before);
    expect(await orderOf(id)).toMatchObject({ status: 'posted', closed_at: expect.any(String) });
    expect((await orderEvents(tenantId, id)).at(-1)?.payload).toEqual({ id, lineIds: [] });
  });

  it('that is closed already writes nothing: the same row, version and events', async () => {
    const { id, lines } = await placed(10);
    const first = await run('close', id);
    const before = await traces(tenantId, id);
    expect(await run('close', id)).toEqual(first);
    expect(await run('close', id, { lineIds: lines })).toEqual(first);
    expect(await traces(tenantId, id)).toEqual(before);
  });

  it('closes 1,000 lines', async () => {
    const { id, lines } = await to.order();
    await plantLines(w, id, 999);
    await place(w.admin, id);
    const named = (await storedLines(tenantId, id)).map((line) => line.id);
    await run('close', id, { lineIds: named });
    expect((await counters(id)).every(([quantity, , , gone]) => quantity === gone)).toBe(true);
    expect((await orderOf(id)).closed_at).not.toBeNull();
    expect(named).toContain(lines[0]);
  }, 60_000);

  it('refuses a line that is none of the order, each at its place, and closes none', async () => {
    const { id, lines } = await placed(10);
    const other = await placed(1);
    const strange = newId();
    expect(
      await refused('close', id, {
        lineIds: [other.lines[0] as string, lines[0] as string, strange, 'no id'],
      }),
    ).toEqual([
      { path: 'lineIds.0', code: 'unknown_line' },
      { path: 'lineIds.2', code: 'unknown_line' },
      { path: 'lineIds.3', code: 'unknown_line' },
    ]);
  });
});

// ---------- cancelling ----------

describe('cancelling an order', () => {
  it('cancels every line whole, and keeps the number', async () => {
    const { id } = await placed(10, 4);
    const { number, version } = await orderOf(id);
    const row = await run('cancel', id);
    expect(await counters(id)).toEqual([
      [10, 0, 0, 10, 0],
      [4, 0, 0, 4, 0],
    ]);
    const header = await orderOf(id);
    expect(header).toMatchObject({
      status: 'reversed',
      number,
      version: version + 1,
      closed_at: expect.any(String),
      net_total: 84_000,
    });
    expect(row).toMatchObject({ id, version: header.version });
    const audit = await purchasingAudit(tenantId, id);
    expect(audit.map(({ action }) => action).slice(1)).toEqual([CANCEL_ACTION]);
    expect((await orderEvents(tenantId, id)).slice(1)).toEqual([
      { topic: 'purchasing.order.cancelled', payload: { id } },
    ]);
    await expectEventPerVersion(tenantId, id);
  });

  it('is possible for a closed order nothing came of, whose lines hold their counters already', async () => {
    const { id } = await placed(10, 4);
    await run('close', id);
    const lines = await storedLines(tenantId, id);
    await run('cancel', id);
    expect(await storedLines(tenantId, id)).toEqual(lines);
    expect(await orderOf(id)).toMatchObject({ status: 'reversed' });
    await expectEventPerVersion(tenantId, id);
  });

  it('is refused once something was received or invoiced, a draft receipt being no reason', async () => {
    const some = await placed(10, 4);
    await received(some.id, some.lines[1] as string, 1);
    expect(await refused('cancel', some.id)).toEqual(issue('id', 'has_receipts'));
    const billed = await placed(10);
    await invoiced(billed.id, billed.lines[0] as string, 10, 'full');
    expect(await refused('cancel', billed.id)).toEqual(issue('id', 'has_invoices'));
    // Received is said before invoiced.
    await received(billed.id, billed.lines[0] as string, 2);
    expect(await refused('cancel', billed.id)).toEqual(issue('id', 'has_receipts'));
    const drafted = await placed(10);
    await to.receipt(drafted.id, [[drafted.lines[0] as string, 3]]);
    await run('cancel', drafted.id);
    expect((await orderOf(drafted.id)).status).toBe('reversed');
  });
});

// ---------- both ----------

describe('closing and cancelling', () => {
  it('ask for a placed order: a draft and a cancelled one are refused', async () => {
    const draft = await to.order();
    // More lines than a document may have: the state is said, and no line is read.
    await plantLines(w, draft.id, 1_000);
    const gone = await placed(10);
    await run('cancel', gone.id);
    for (const command of EACH) {
      for (const { id } of [draft, gone]) {
        expect(await refused(command, id), command).toEqual(issue('id', 'not_placed'));
      }
    }
    // The state comes before the lines named.
    expect(await refused('close', gone.id, { lineIds: [newId()] })).toEqual(
      issue('id', 'not_placed'),
    );
  }, 30_000);

  it('ask for the right `post`, and for an order the caller may read', async () => {
    const { id } = await placed(10);
    const none = await as(adminWithout(w.types, {}, { order: null }));
    for (const command of EACH) {
      for (const key of ['viewer', 'finance'] as const) {
        const role = await as(templateRole(key));
        expect(await refused(command, id, {}, role), `${command} ${key}`).toBe('FORBIDDEN');
      }
      expect(await refused(command, id, {}, none), command).toBe('NOT_FOUND');
      for (const unknown of [newId(), 'no id', '']) {
        expect(refusal(await errorOf(() => run(command, unknown)))).toBe('NOT_FOUND');
      }
      expect(await refused(command, id, { commandId: 'x' }), command).toEqual(
        issue('commandId', 'invalid_format'),
      );
    }
    await run('close', id, {}, await as(templateRole('purchasing')));
    expect((await orderOf(id)).closed_at).not.toBeNull();
  });

  it('ask for the right `post` of the locked order again', async () => {
    const reference = fieldId(w.types.order, 'supplier_reference');
    const role = adminWithout(w.types, {});
    const rule = role.rules[w.types.order.id];
    if (!rule) throw new Error('no rule');
    const root = { op: 'eq', left: { field: reference }, right: { value: 'mine' } };
    rule.actions = { post: { allow: true, when: { v: 1, root } } } as typeof rule.actions;
    const ctx = await as(role);
    const { store } = ctx;
    for (const command of EACH) {
      const { id } = await to.order({ supplier_reference: 'mine' });
      await place(w.admin, id);
      const refer = (to: string) =>
        asOwner(
          tenantId,
          (c) =>
            c.query(
              'update tenant.rt_purchase_order set supplier_reference = $2 where id = $1::uuid',
              [id, to],
            ),
          true,
        );
      // The order is taken from the caller right after they were let in.
      const allows: typeof store.allows = async (...asked) => {
        const answer = await store.allows(...asked);
        await refer('theirs');
        return answer;
      };
      const error = await errorOf(() =>
        run(command, id, {}, { ...ctx, store: { ...store, allows } }),
      );
      expect(refusal(error), command).toBe('FORBIDDEN');
      expect(await orderOf(id), command).toMatchObject({ status: 'posted', closed_at: null });
      await refer('mine');
      await run(command, id, {}, ctx);
      expect((await orderOf(id)).closed_at, command).not.toBeNull();
    }
  });

  it('tell no reason that rests on what is hidden from the caller', async () => {
    const { id, lines } = await placed(10, 4);
    await received(id, lines[0] as string, 1);
    const draft = await to.order();
    const cannot = (hidden: Parameters<typeof adminWithout>[1]) =>
      as(adminWithout(w.types, hidden));
    const noStatus = await cannot({ order: ['status'] });
    const noReceived = await cannot({ orderLine: ['received_quantity'] });
    for (const command of EACH) {
      expect(await refused(command, draft.id, {}, noStatus), command).toEqual(HIDDEN);
      expect(await refused(command, draft.id, {}, noReceived), command).toEqual(
        issue('id', 'not_placed'),
      );
    }
    expect(await refused('cancel', id, {}, noReceived)).toEqual(HIDDEN);
    const noPrice = await cannot({ orderLine: ['unit_price'] });
    expect(await refused('cancel', id, {}, noPrice)).toEqual(issue('id', 'has_receipts'));
    // A hidden counter stops no closing.
    await run('close', id, {}, noReceived);
    expect((await orderOf(id)).receipt_state).toBe('full');
  });

  it('take a line the caller may not read for no line, and close it with the whole order', async () => {
    const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
    await place(w.admin, id);
    const shown = {
      read: {
        allow: true,
        when: {
          v: 1,
          root: {
            op: 'eq',
            left: { field: fieldId(w.types.orderLine, 'description') },
            right: { value: 'Paper' },
          },
        },
      },
    } as RoleDef['rules'][string];
    const ctx = await as(adminWithout(w.types, {}, { orderLine: shown }));
    expect(await refused('close', id, { lineIds: [...lines].reverse() }, ctx)).toEqual(
      issue('lineIds.0', 'unknown_line'),
    );
    await run('close', id, { lineIds: [lines[0] as string] }, ctx);
    await run('close', id, {}, ctx);
    expect(await counters(id)).toEqual([
      [10, 0, 0, 10, 0],
      [10, 0, 0, 10, 0],
    ]);
  });

  it('ask for no open period: neither changes a dated amount', async () => {
    const own = await w.addEntity();
    const make = async () => {
      const { id } = await to.order({ legal_entity: own.id });
      await place(w.admin, id);
      return id;
    };
    const [a, b] = [await make(), await make()];
    await lockPeriod(w.admin, { legalEntityId: own.id, area: 'all', through: '2026-06-30' });
    await run('close', a);
    await run('cancel', b);
    expect((await orderOf(a)).closed_at).not.toBeNull();
    expect((await orderOf(b)).status).toBe('reversed');
  });
});

// ---------- a command sent again ----------

describe('a command sent again', () => {
  it('is answered whatever the order became, and is no command for another', async () => {
    const { id, lines } = await placed(10, 4);
    const close = { commandId: newId(), lineIds: [lines[0] as string] };
    const first = await run('close', id, close);
    expect(await run('close', id, close)).toEqual(first);
    const cancel = { commandId: newId() };
    const gone = await run('cancel', id, cancel);
    const after = await traces(tenantId, id);
    // Both would be refused by now; the answer is the order as it stands.
    expect(await run('close', id, close)).toEqual(gone);
    expect(await run('cancel', id, cancel)).toEqual(gone);
    expect(await traces(tenantId, id)).toEqual(after);
    const next = await placed(1);
    for (const { commandId } of [close, cancel]) {
      expect(await refused('close', next.id, { commandId })).toEqual(
        issue('commandId', 'key_reused'),
      );
    }
    expect(await refused('close', id, cancel)).toEqual(issue('commandId', 'key_reused'));
  });

  it('twice at once is carried out once', async () => {
    for (const command of EACH) {
      const { id } = await placed(10);
      const commandId = newId();
      const [a, b] = await Promise.all([
        run(command, id, { commandId }),
        run(command, id, { commandId }),
      ]);
      expect(a, command).toEqual(b);
      expect(await purchasingAudit(tenantId, id), command).toHaveLength(2);
      expect(await orderEvents(tenantId, id), command).toHaveLength(2);
    }
  });
});

describe('at the same time', () => {
  it('a close and a cancel, many rounds: they stand in a row, and never deadlock', async () => {
    for (let round = 0; round < 10; round += 1) {
      const { id } = await placed(10, 4);
      const [closing, cancelling] = await Promise.all(
        EACH.map((command) => errorOf(() => run(command, id))),
      );
      // A closed order nothing came of can still be cancelled; a cancelled one cannot be closed.
      expect(cancelling).toBe('no error was thrown');
      if (closing !== 'no error was thrown') {
        expect(refusal(closing)).toEqual(issue('id', 'not_placed'));
      }
      expect((await orderOf(id)).status).toBe('reversed');
      expect(await counters(id)).toEqual([
        [10, 0, 0, 10, 0],
        [4, 0, 0, 4, 0],
      ]);
      const audit = (await purchasingAudit(tenantId, id)).slice(1);
      expect(audit).toHaveLength(closing === 'no error was thrown' ? 2 : 1);
      await expectEventPerVersion(tenantId, id);
    }
  }, 60_000);

  it('two closings by two commands: one writes, the other finds nothing open', async () => {
    const { id } = await placed(10);
    const both = await Promise.all([run('close', id), run('close', id)]);
    expect(both[0]).toEqual(both[1]);
    expect((await orderEvents(tenantId, id)).slice(1)).toHaveLength(1);
  });
});

describe('lockOrders', () => {
  const locked = <T>(fn: (c: SystemCtx) => Promise<T>) => {
    const { actor, schema } = w.admin;
    let out: T | undefined;
    return commitChange(w.ws.db, {
      actor,
      action: 'test.lock',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        out = await fn({ tx, schema, actor });
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.lock', payload: {} }],
    }).then(() => out as T);
  };

  it('gives each order once with its lines by position, and no line of a draft', async () => {
    const [a, b] = [await placed(10, 4), await placed(1)];
    const draft = await to.order();
    const ids = [b.id, a.id, newId(), draft.id, a.id];
    const found = await locked((c) => lockOrders(c, ids));
    expect([...found.keys()]).toEqual([a.id, b.id, draft.id].sort());
    const said = (id: string) => {
      const one = found.get(id);
      return [one?.status, one?.header.id, one?.lines.map((line) => line.id)];
    };
    expect(said(a.id)).toEqual(['posted', a.id, a.lines]);
    expect(said(b.id)).toEqual(['posted', b.id, b.lines]);
    expect(said(draft.id)).toEqual(['draft', draft.id, []]);
  });

  it('taken by two changes in opposite orders never deadlocks', async () => {
    const ids = [(await placed(1, 2)).id, (await placed(3)).id, (await placed(4)).id];
    for (let round = 0; round < 10; round += 1) {
      const sizes = await Promise.all([
        locked(async (c) => (await lockOrders(c, ids)).size),
        locked(async (c) => (await lockOrders(c, [...ids].reverse())).size),
      ]);
      expect(sizes).toEqual([3, 3]);
    }
  }, 30_000);
});

// ---------- the procedures ----------

describe('purchasing.orders.close and purchasing.orders.cancel', () => {
  const call = async (
    who: 'admin' | 'sales' | 'viewer',
    command: Command,
    sent: Record<string, unknown>,
  ) =>
    (await testApp()
      .as(w.ws.members[who].session, w.ws.host)
      .call(`purchasing.orders.${command}`, sent)) as {
      status: number;
      data: { code?: string; data?: unknown };
    };

  it('answer the record, and the refusals with the contract`s codes', async () => {
    for (const command of EACH) {
      const { id } = await placed(10);
      const sent = { id, commandId: newId() };
      expect((await call('viewer', command, sent)).status, command).toBe(403);
      // The role `sales` has no rule on orders.
      expect((await call('sales', command, sent)).status, command).toBe(404);
      expect((await call('admin', command, { ...sent, id: newId() })).status).toBe(404);
      expect((await call('admin', command, { ...sent, status: 'x' })).status).toBe(400);
      const done = await call('admin', command, sent);
      expect(done).toMatchObject({ status: 200, data: { id, typeId: w.types.order.id } });
      expect((await call('admin', command, sent)).data).toEqual(done.data);
    }
    const { id, lines } = await placed(10);
    const strange = { id, commandId: newId(), lineIds: [lines[0], newId()] };
    expect(await call('admin', 'close', strange)).toMatchObject({
      status: 422,
      data: { code: 'VALIDATION', data: { issues: issue('lineIds.1', 'unknown_line') } },
    });
    for (const lineIds of [[], [lines[0], lines[0]]]) {
      expect((await call('admin', 'close', { ...strange, lineIds })).status).toBe(400);
    }
  });

  it('are not there without the feature', async () => {
    const { id } = await placed(10);
    await overrideFeatures(tenantId, { 'purchasing.orders': false });
    try {
      for (const command of EACH) {
        const res = await call('admin', command, { id, commandId: newId() });
        expect(res.status, command).toBe(404);
      }
      expect(await orderOf(id)).toMatchObject({ status: 'posted', closed_at: null });
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
  });
});
