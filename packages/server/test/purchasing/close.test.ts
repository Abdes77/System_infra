// Closing and cancelling a placed purchase order (step T17OS08; design part 17, 4.3): what both
// write, every refusal with nothing left behind, a command sent again, and both at the same time.
// Every order here is placed by `placeOrder`. What was received comes from a posted receipt in SQL,
// what was invoiced from the system's own writes.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { ConflictError, type RecordRow } from '@erp/records';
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
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { errorOf, refusal } from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import {
  adminWithout,
  asOwner,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  fieldId,
  insertPostedReceipt,
  leftIn,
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
/** Another tenant, for ids that are somebody else's. */
let elsewhere: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
const tenants: string[] = [];
beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
  elsewhere = await purchasingWorkspace();
  tenants.push(tenantId, elsewhere.ws.tenantId);
  to = documentMaker(w);
}, 120_000);
afterEach(async () => {
  for (const id of [tenantId, elsewhere.ws.tenantId]) await expectConsistentOrders(id);
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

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
type Columns = Parameters<typeof valuesByField>[1];
/** Writes system columns of one line and of its order, as the system does it for another document. */
async function bySystem(id: string, line: string, ofLine: Columns, ofOrder: Columns) {
  const { order, orderLine } = w.types;
  const { actor, schema } = w.admin;
  await commitChange(w.ws.db, {
    actor,
    action: 'test.system',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const c: SystemCtx = { tx, schema, actor };
      await lockDocument(c, order.id, id);
      await writeSystemRows(c, orderLine.id, [
        { id: line, values: valuesByField(orderLine, ofLine) },
      ]);
      await writeSystemColumns(c, order.id, id, valuesByField(order, ofOrder));
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.system', payload: {} }],
  });
}
/** What an invoice will write (track T17I): the quantity of the line and the state of the order. */
const invoiced = (id: string, line: string, quantity: number, state: 'partial' | 'full') =>
  bySystem(id, line, { invoiced_quantity: quantity }, { invoice_state: state });

/** A member who reads only the lines `Paper` of an order. */
const onlyPaper = () => {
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
  return as(adminWithout(w.types, {}, { orderLine: shown }));
};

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

  it('that is closed already changes no record, and its event names no line', async () => {
    const { id, lines } = await placed(10);
    const first = await run('close', id);
    const stored = async () => [await orderOf(id), await storedLines(tenantId, id)];
    const before = await stored();
    expect(await run('close', id)).toEqual(first);
    expect(await run('close', id, { lineIds: lines })).toEqual(first);
    expect(await stored()).toEqual(before);
    // The commands are kept: each has its audit row, which holds no change, and its event.
    expect((await purchasingAudit(tenantId, id)).slice(2)).toEqual(
      [1, 2].map(() => ({
        action: CLOSE_ACTION,
        actor: w.ws.members.admin.userId,
        detail: { typeId: w.types.order.id, version: first.version, changes: {} },
      })),
    );
    expect((await orderEvents(tenantId, id)).slice(2)).toEqual(
      [1, 2].map(() => ({ topic: 'purchasing.order.closed', payload: { id, lineIds: [] } })),
    );
    await expectEventPerVersion(tenantId, id);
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

  it.each([
    ['the right `post`', 'FORBIDDEN'],
    ['the order itself', 'NOT_FOUND'],
  ])('ask for %s again when the order is locked', async (taken, said) => {
    const reference = fieldId(w.types.order, 'supplier_reference');
    const role = adminWithout(w.types, {});
    const rule = role.rules[w.types.order.id];
    if (!rule) throw new Error('no rule');
    const root = { op: 'eq', left: { field: reference }, right: { value: 'mine' } };
    const mine = { allow: true, when: { v: 1, root } };
    if (taken === 'the order itself') rule.read = mine as typeof rule.read;
    else rule.actions = { post: mine } as typeof rule.actions;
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
      expect(refusal(error), command).toBe(said);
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

  it('tell the state by a line that is none only to who may see it', async () => {
    const draft = await to.order();
    const open = await placed(10);
    const gone = await placed(10);
    await run('cancel', gone.id);
    const another = await placed(1);
    const noStatus = await as(adminWithout(w.types, { order: ['status'] }));
    // A line of another order, an id that is none, and what is no id.
    for (const line of [another.lines[0] as string, newId(), 'no id']) {
      for (const { id, lines } of [draft, open, gone]) {
        for (const lineIds of [[line], [lines[0] as string, line]]) {
          expect(await refused('close', id, { lineIds }, noStatus)).toEqual(HIDDEN);
        }
        expect(await refused('close', id, { lineIds: [line] })).toEqual(
          id === open.id ? issue('lineIds.0', 'unknown_line') : issue('id', 'not_placed'),
        );
      }
    }
    // Who sees the state is told of the line, whatever else is hidden from them.
    const noFigure = await as(
      adminWithout(w.types, { order: ['net_total'], orderLine: ['open_quantity', 'quantity'] }),
    );
    expect(await refused('close', open.id, { lineIds: [newId()] }, noFigure)).toEqual(
      issue('lineIds.0', 'unknown_line'),
    );
    // A hidden state stops no closing of a line that is one.
    await run('close', open.id, { lineIds: open.lines }, noStatus);
    expect((await orderOf(open.id)).closed_at).not.toBeNull();
  }, 30_000);

  it('take a line the caller may not read for no line, and close it with the whole order', async () => {
    const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
    await place(w.admin, id);
    const ctx = await onlyPaper();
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

  it('tell nothing of what was received on a line the caller may not read', async () => {
    const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
    await place(w.admin, id);
    await received(id, lines[1] as string, 3);
    const ctx = await onlyPaper();
    expect(await refused('cancel', id, {}, ctx)).toEqual(HIDDEN);
    expect(await refused('close', id, { lineIds: lines }, ctx)).toEqual(
      issue('lineIds.1', 'unknown_line'),
    );
  });

  it('answer a real line and none alike to who may read no line at all', async () => {
    const { id, lines } = await placed(10);
    const ctx = await as(adminWithout(w.types, {}, { orderLine: null }));
    for (const line of [lines[0] as string, newId()]) {
      expect(await refused('close', id, { lineIds: [line] }, ctx)).toEqual(
        issue('lineIds.0', 'unknown_line'),
      );
    }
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

  it('that found nothing open closes nothing that is open by then', async () => {
    const { id, lines } = await placed(10, 4);
    const line = lines[0] as string;
    const receipt = await received(id, line, 10);
    const sent = { commandId: newId(), lineIds: [line] };
    await run('close', id, sent);
    expect((await orderEvents(tenantId, id)).at(-1)).toEqual({
      topic: 'purchasing.order.closed',
      payload: { id, lineIds: [] },
    });
    // The receipt is taken back, as the reversal does it (T17OS10): the line is open again.
    await asOwner(
      tenantId,
      (c) =>
        c.query("update tenant.rt_purchase_receipt set status = 'reversed' where id = $1::uuid", [
          receipt.id,
        ]),
      true,
    );
    await bySystem(
      id,
      line,
      { received_quantity: 0, open_quantity: 10 },
      { receipt_state: 'none' },
    );
    const before = await traces(tenantId, id);
    expect(await run('close', id, sent)).toMatchObject({ id });
    expect(await traces(tenantId, id)).toEqual(before);
    // The control: another command closes it.
    await run('close', id, { lineIds: [line] });
    expect(await counters(id)).toEqual([
      [10, 0, 0, 10, 0],
      [4, 0, 0, 0, 4],
    ]);
    // And after a cancel the first one is answered still.
    const gone = await run('cancel', id);
    expect(await run('close', id, sent)).toEqual(gone);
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
    const { id, lines } = await placed(10);
    const both = await Promise.all([run('close', id), run('close', id)]);
    expect(both[0]).toEqual(both[1]);
    // Each says what it closed; which of them began first is not said.
    const named = (await orderEvents(tenantId, id))
      .filter(({ topic }) => topic === 'purchasing.order.closed')
      .map(({ payload }) => payload.lineIds as string[]);
    expect(named.sort((a, b) => a.length - b.length)).toEqual([[], lines]);
    expect((await storedLines(tenantId, id)).map((line) => line.version)).toEqual([3]);
    await expectEventPerVersion(tenantId, id);
  });

  it('a cancel and a member saving a line, 20 rounds: the save is refused, never a deadlock', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { id, lines } = await placed(10, 4);
      const save = (line: string) => errorOf(() => to.change('orderLine', line, { quantity: 2 }));
      const [cancelling, ...saves] = await Promise.all([
        errorOf(() => run('cancel', id)),
        ...[...lines].reverse().map(save),
      ]);
      expect(cancelling).toBe('no error was thrown');
      for (const error of saves) {
        // The cancelling gave the line another version after the member had read it.
        if (error instanceof ConflictError) continue;
        expect(refusal(error)).toEqual([expect.objectContaining({ code: 'document_posted' })]);
      }
      expect((await orderOf(id)).status).toBe('reversed');
      expect(await counters(id)).toEqual([
        [10, 0, 0, 10, 0],
        [4, 0, 0, 4, 0],
      ]);
      await expectEventPerVersion(tenantId, id);
    }
  }, 60_000);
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
    // The same order in capitals is no other order.
    const ids = [b.id, a.id.toUpperCase(), newId(), draft.id, a.id];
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
    who: 'admin' | 'sales' | 'viewer' | 'mover',
    command: Command | 'place',
    sent: Record<string, unknown>,
  ) =>
    (await testApp()
      .as((who === 'mover' ? w.ws.mover : w.ws.members[who]).session, w.ws.host)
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

  it('take a line of another workspace for no line', async () => {
    const theirs = await documentMaker(elsewhere).order();
    await place(elsewhere.admin, theirs.id);
    const foreign = theirs.lines[0] as string;
    const { id, lines } = await placed(10);
    const stored = async () => [
      await traces(tenantId, id),
      await traces(elsewhere.ws.tenantId, theirs.id),
    ];
    const before = await stored();
    for (const line of [foreign, newId()]) {
      const sent = { id, commandId: newId(), lineIds: [line, lines[0]] };
      const { status, data } = await call('admin', 'close', sent);
      expect({ status, data }).toMatchObject({
        status: 422,
        data: { code: 'VALIDATION', data: { issues: issue('lineIds.0', 'unknown_line') } },
      });
      expect(JSON.stringify(data)).not.toContain(line);
    }
    expect(await stored()).toEqual(before);
  });

  it('and the placing: another member`s command id is refused, and answers nothing of theirs', async () => {
    const { mover } = w.ws;
    await setUserRoles(w.ws.db, w.admin.actor, mover.userId, [templateRole('purchasing').id]);
    const { id } = await to.order();
    const commandId = newId();
    const { version: expectedVersion } = await orderOf(id);
    await place(w.admin, id, { commandId, expectedVersion });
    const before = await traces(tenantId, id);
    for (const [command, sent] of [
      ['place', { id, commandId, expectedVersion }],
      ['close', { id, commandId }],
      ['cancel', { id, commandId }],
    ] as const) {
      const { status, data } = await call('mover', command, sent);
      expect({ status, issues: data.data }, command).toEqual({
        status: 422,
        issues: { issues: issue('commandId', 'key_reused') },
      });
    }
    expect(await traces(tenantId, id)).toEqual(before);
    // The control: with an id of their own they may.
    expect((await call('mover', 'close', { id, commandId: newId() })).status).toBe(200);
  });

  it('and the placing: where the workspace has no such types, each says so', async () => {
    const email = `${unique('plain')}@example.test`;
    const plain = await seedTenant({
      subdomain: unique('plain'),
      plan: 'standard',
      users: [email],
    });
    tenants.push(plain.tenantId);
    const role = newId();
    const actor = { userId: null, staffId: null, requestId: 'test.purchasing' };
    const db = getTenantDb(plain.tenantId);
    const body = { name: { en: 'All' }, grants: { customize: true }, rules: {} };
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: {
        schemaVersion: 1,
        objects: [{ id: role, kind: 'role', key: 'x_all', rev: 1, body } as ConfigObject],
      },
    });
    await setUserRoles(db, actor, plain.users[email] as string, [role]);
    await overrideFeatures(plain.tenantId, { 'purchasing.orders': true });
    const session = await signInAs(email, plain.host);
    const before = await leftIn(plain.tenantId);
    for (const [command, more] of [
      ['place', { expectedVersion: 1 }],
      ['close', {}],
      ['cancel', {}],
    ] as const) {
      const sent = { id: newId(), commandId: newId(), ...more };
      const answer = await testApp()
        .as(session, plain.host)
        .call(`purchasing.orders.${command}`, sent);
      expect(answer, command).toMatchObject({
        status: 404,
        data: { code: 'NOT_FOUND', data: { reason: 'purchasing_not_installed' } },
      });
      // The control: the reason is told of no order that is only not there.
      const unknown = await call('admin', command, sent);
      expect([unknown.status, unknown.data.data], command).toEqual([404, undefined]);
    }
    expect(await leftIn(plain.tenantId)).toEqual(before);
  }, 30_000);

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
