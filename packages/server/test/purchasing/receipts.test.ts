// Goods receipts (step T17OS10; design part 17, 4.3): the draft made from an order, its posting and
// its reversal: what each writes, every refusal with nothing left behind, a command sent again, what
// the caller may learn, and all of it at the same time as other work. What the stock hooks are given:
// `receipt-stock.test.ts`; every refusal through the procedures: `receipt-refusals.test.ts`.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { localDay } from '@erp/money';
import type { RoleDef } from '@erp/permissions';
import { ConflictError, type RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod } from '../../src/finance/periods.ts';
import type { PurchasingContext } from '../../src/purchasing/context.ts';
import { cancelOrder, closeOrder } from '../../src/purchasing/orders.ts';
import {
  FROM_ORDER_ACTION,
  POST_RECEIPT_ACTION,
  postReceipt,
  REVERSE_RECEIPT_ACTION,
  receiptFromOrder,
  reverseReceipt,
} from '../../src/purchasing/receipts.ts';
import { testApp } from '../../src/testing.ts';
import { errorOf, refusal } from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  adminWithout,
  asOwner,
  type DocumentKind,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  fieldId,
  fromOrder,
  invoiceBySystem,
  memberOf,
  ORDERED,
  orderEvents,
  type PurchasingWorkspace,
  paperOnly,
  place,
  plantLines,
  postDraft,
  purchasingAudit,
  purchasingWorkspace,
  recalcAsJob,
  reversed,
  type StoredReceipt,
  storedLines,
  storedOrder,
  storedReceipt,
  storedReceipts,
  templateRole,
  traces,
  unitIn,
} from './support.ts';

const NONE = 'no error was thrown';
const STALE = { conflict: 'stale_version' };
const HIDDEN = [{ path: 'id', code: 'hidden_field' }];
const issue = (path: string, code: string) => [{ path, code }];

let w: PurchasingWorkspace;
/** Another tenant, for ids that are somebody else's. */
let other: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  other = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
  to = documentMaker(w);
}, 120_000);
afterEach(async () => {
  for (const { ws } of [w, other]) await expectConsistentOrders(ws.tenantId);
});
afterAll(async () => {
  for (const made of [w, other]) if (made) await purgeTenant(made.ws.tenantId);
}, 60_000);

const as = (role: RoleDef) => memberOf(w.ws, role);
const orderOf = (id: string) => storedOrder(tenantId, id);
const receiptOf = (id: string) => storedReceipt(tenantId, id);
/** Received, cancelled and open of each line of an order. */
const counters = async (id: string) =>
  (await storedLines(tenantId, id)).map((line) =>
    [line.received_quantity, line.cancelled_quantity, line.open_quantity].map(Number),
  );
/** A placed order with a line for each of the quantities. */
async function placed(quantities: number[], header: Parameters<DocumentMaker['order']>[0] = {}) {
  const made = await to.order(
    header,
    quantities.map((quantity) => ({ quantity })),
  );
  await place(w.admin, made.id);
  return made;
}
/** A placed order and a draft receipt with these quantities on its lines, in their order. */
async function drafted(ordered: number[], received: number[], header = {}) {
  const order = await placed(ordered, header);
  const lines = received.map((n, i): [string, number] => [order.lines[i] as string, n]);
  return { order, receipt: await to.receipt(order.id, lines) };
}
const close = (id: string, lineIds?: string[]) =>
  closeOrder(w.admin, { id, commandId: newId(), ...(lineIds ? { lineIds } : {}) });
const cancel = (id: string) => cancelOrder(w.admin, { id, commandId: newId() });

/** Sets columns of a row past the store, as an import by SQL leaves them. */
const plant = (
  table: 'order' | 'receipt' | 'receipt_line',
  id: string,
  set: string,
  params: unknown[] = [],
) =>
  asOwner(
    tenantId,
    (c) =>
      c.query(`update tenant.rt_purchase_${table} set ${set} where id = $1::uuid`, [id, ...params]),
    true,
  );

/** The issues of a refusal, whole: with what is `available`. */
const issuesOf = (error: unknown): unknown =>
  error instanceof ValidationError ? error.issues : refusal(error);
/** Runs what is refused, and proves that nothing of it stayed on the order or in the workspace. */
async function refused(order: string, run: () => Promise<unknown>): Promise<unknown> {
  const before = await traces(tenantId, order);
  const error = await errorOf(run);
  expect(await traces(tenantId, order)).toEqual(before);
  return issuesOf(error);
}

const condition = (key: string, type: 'receipt' | 'receiptLine', value: string | number) => ({
  allow: true,
  when: {
    v: 1,
    root: { op: 'eq', left: { field: fieldId(w.types[type], key) }, right: { value } },
  },
});
/** The admin, for whom an action on a type holds only where `key` has the value. */
async function onlyWhere(
  kind: 'receipt' | 'receiptLine',
  action: 'create' | 'post',
  key: string,
  value: string | number,
) {
  const role = adminWithout(w.types, {});
  const rule = role.rules[w.types[kind].id];
  if (!rule) throw new Error('no rule');
  const when = condition(key, kind, value);
  if (action === 'post') rule.actions = { post: when } as typeof rule.actions;
  else rule.create = when as unknown as typeof rule.create;
  return as(role);
}
// ---------- the draft from an order ----------

describe('a receipt made from an order', () => {
  const make = (ctx: PurchasingContext, orderId: string, commandId = newId()) =>
    fromOrder(ctx, orderId, commandId);

  it('is a draft of the caller with a line for everything still open', async () => {
    const warehouse = await unitIn(tenantId);
    const { id, lines } = await placed([10, 4, 2.5], { deliver_to: warehouse });
    await close(id, [lines[1] as string]);
    const before = await orderOf(id);
    const now = new Date('2026-06-20T22:30:00Z');
    const answer = await receiptFromOrder(w.admin, { orderId: id, commandId: newId() }, now);
    const { header, lines: made } = await receiptOf(answer.id);
    expect(Object.keys(answer)).toEqual(['id']);
    expect(header).toMatchObject({
      status: 'draft',
      number: null,
      version: 1,
      order_id: id,
      warehouse_id: warehouse,
      receipt_date: localDay(now, w.entity.timeZone),
      legal_entity_id: null,
      supplier_id: null,
      owner_id: w.ws.members.admin.userId,
      created_by: w.ws.members.admin.userId,
    });
    expect(
      made.map((line) => [Number(line.position), line.order_line_id, Number(line.quantity)]),
    ).toEqual([
      [1, lines[0], 10],
      [3, lines[2], 2.5],
    ]);
    // Nothing of the order moved.
    expect(await orderOf(id)).toEqual(before);
    const [, , entry, ...more] = await purchasingAudit(tenantId, id);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      action: FROM_ORDER_ACTION,
      actor: w.ws.members.admin.userId,
      detail: { changes: {}, made: { typeId: w.types.receipt.id, id: answer.id } },
    });
    await expectEventPerVersion(tenantId, id);
  });

  it('takes what is open by the counters, whatever the stored open quantity says', async () => {
    const { id, lines } = await placed([10]);
    const set = (open: number) =>
      asOwner(
        tenantId,
        (c) =>
          c.query('update tenant.rt_purchase_order_line set open_quantity = $2 where id = $1', [
            lines[0],
            open,
          ]),
        true,
      );
    await set(3);
    const receipt = await make(w.admin, id);
    await set(10);
    expect(Number((await receiptOf(receipt)).lines[0]?.quantity)).toBe(10);
  });

  it('is refused for an order that takes no goods, at the member that names it', async () => {
    const draft = await to.order();
    const closed = await placed([10]);
    await close(closed.id);
    const cancelled = await placed([10]);
    await cancel(cancelled.id);
    for (const { id } of [draft, closed, cancelled]) {
      expect(await refused(id, () => make(w.admin, id))).toEqual(
        issue('orderId', 'order_not_open'),
      );
    }
    const full = await placed([10]);
    await postDraft(w.admin, await make(w.admin, full.id));
    expect(await refused(full.id, () => make(w.admin, full.id))).toEqual(
      issue('orderId', 'nothing_open'),
    );
  });

  it('is refused to who may not read the order, or not create a receipt or its lines', async () => {
    const { id } = await placed([10]);
    const foreign = (await documentMaker(other).order()).id;
    for (const unknown of [newId(), foreign, 'no id', '']) {
      expect(await refused(id, () => make(w.admin, unknown)), unknown).toBe('NOT_FOUND');
    }
    const blind = await as(adminWithout(w.types, {}, { order: null }));
    expect(await refused(id, () => make(blind, id))).toBe('NOT_FOUND');
    for (const key of ['viewer', 'finance'] as const) {
      const ctx = await as(templateRole(key));
      expect(await refused(id, () => make(ctx, id)), key).toBe('FORBIDDEN');
    }
    for (const kind of ['receipt', 'receiptLine'] as const) {
      const readOnly = { read: { allow: true } } as RoleDef['rules'][string];
      const ctx = await as(adminWithout(w.types, {}, { [kind]: readOnly }));
      expect(await refused(id, () => make(ctx, id)), kind).toBe('FORBIDDEN');
    }
    expect(await refused(id, () => make(w.admin, id, 'x'))).toEqual(
      issue('commandId', 'invalid_format'),
    );
    await make(await as(templateRole('purchasing')), id);
  });

  it('is refused when the caller`s rule for `create` does not hold on a row as it was written', async () => {
    const { id } = await placed([10, 4]);
    const noted = await onlyWhere('receipt', 'create', 'delivery_note', 'x');
    expect(await refused(id, () => make(noted, id))).toBe('FORBIDDEN');
    // It holds on one line and not on the other.
    const tens = await onlyWhere('receiptLine', 'create', 'quantity', 10);
    expect(await refused(id, () => make(tens, id))).toBe('FORBIDDEN');
    const one = await placed([10]);
    const receipt = await make(tens, one.id);
    expect((await receiptOf(receipt)).lines).toHaveLength(1);
  });

  it('takes over nothing the caller may not see', async () => {
    const { id } = await placed([10]);
    const behind: Partial<Record<DocumentKind, string>> = {
      order: 'deliver_to',
      orderLine: 'order position open_quantity',
      receipt: 'order receipt_date warehouse',
      receiptLine: 'receipt position order_line quantity',
    };
    for (const [kind, keys] of Object.entries(behind)) {
      for (const key of keys.split(' ')) {
        const ctx = await as(adminWithout(w.types, { [kind]: [key] }));
        expect(await refused(id, () => make(ctx, id)), `${kind}.${key}`).toBe('FORBIDDEN');
      }
    }
    const secret = await to.order({}, [{}, { description: 'Secret' }]);
    await place(w.admin, secret.id);
    const some = await as(paperOnly(w));
    expect(await refused(secret.id, () => make(some, secret.id))).toBe('FORBIDDEN');
    // Why the order takes no goods is told only to who sees it.
    await close(secret.id);
    for (const key of ['status', 'closed_at']) {
      const ctx = await as(adminWithout(w.types, { order: [key] }));
      expect(await refused(secret.id, () => make(ctx, secret.id)), key).toEqual(
        issue('orderId', 'hidden_field'),
      );
    }
    const beside = await as(adminWithout(w.types, { orderLine: ['unit_price', 'net_amount'] }));
    await make(beside, id);
  });

  it('sent again answers the same receipt, whatever became of it and of the order', async () => {
    const { id } = await placed([10]);
    const commandId = newId();
    const receipt = await make(w.admin, id, commandId);
    expect(await make(w.admin, id, commandId)).toBe(receipt);
    await postDraft(w.admin, receipt);
    const before = await traces(tenantId, id);
    // The order is full: the same command anew would be `nothing_open`.
    expect(await make(w.admin, id, commandId)).toBe(receipt);
    expect(await traces(tenantId, id)).toEqual(before);
    const next = await placed([1]);
    expect(await refused(next.id, () => make(w.admin, next.id, commandId))).toEqual(
      issue('commandId', 'key_reused'),
    );
    const gone = newId();
    const thrown = await make(w.admin, next.id, gone);
    await to.remove('receipt', thrown);
    expect(await make(w.admin, next.id, gone)).toBe(thrown);
    expect(await storedReceipts(tenantId, next.id)).toEqual([]);
  });

  it('twice at once is made once', async () => {
    const { id } = await placed([10, 4]);
    const commandId = newId();
    const [a, b] = await Promise.all([make(w.admin, id, commandId), make(w.admin, id, commandId)]);
    expect(a).toBe(b);
    expect(await storedReceipts(tenantId, id)).toHaveLength(1);
    await expectEventPerVersion(tenantId, id);
  });
});

// ---------- posting ----------

describe('a posted receipt', () => {
  it('has its number, its company, its supplier and what its lines are, and counts on the order', async () => {
    const own = await w.addEntity();
    const { order, receipt } = await drafted([10, 4], [6, 4], { legal_entity: own.id });
    const before = Date.now();
    const row = await postDraft(w.admin, receipt.id);
    const { header, lines } = await receiptOf(receipt.id);
    expect(header).toMatchObject({
      status: 'posted',
      number: 'GR-2026-000001',
      legal_entity_id: own.id,
      supplier_id: w.supplier,
      order_id: order.id,
      receipt_date: ORDERED,
      stock_move_id: null,
      reversed_at: null,
      posted_by: w.ws.members.admin.userId,
    });
    expect(Date.parse(String(header.posted_at))).toBeGreaterThanOrEqual(before - 1_000);
    for (const line of lines) {
      expect(line).toMatchObject({
        product_id: w.products[0],
        description: 'Paper',
        unit: 'C62',
        stock_value: null,
        stock_value_currency: null,
      });
    }
    expect(await counters(order.id)).toEqual([
      [6, 0, 4],
      [4, 0, 0],
    ]);
    expect(await orderOf(order.id)).toMatchObject({
      status: 'posted',
      receipt_state: 'partial',
      invoice_state: 'none',
      closed_at: null,
    });
    expect((await storedLines(tenantId, order.id))[0]?.received_value_base).toBeNull();
    // The answer is the record as the caller reads it.
    expect(row).toMatchObject({
      id: receipt.id,
      typeId: w.types.receipt.id,
      version: header.version,
    });
    expect(row.values[fieldId(w.types.receipt, 'number')]).toBe('GR-2026-000001');

    // The second one brings the rest.
    const rest = await fromOrder(w.admin, order.id);
    await postDraft(w.admin, rest);
    expect((await receiptOf(rest)).header.number).toBe('GR-2026-000002');
    expect(await counters(order.id)).toEqual([
      [10, 0, 0],
      [4, 0, 0],
    ]);
    expect(await orderOf(order.id)).toMatchObject({ receipt_state: 'full', closed_at: null });
  });

  it('leaves one audit row, one event of its own, and an event for every row it wrote', async () => {
    const { order, receipt } = await drafted([10, 4], [6, 4]);
    await postDraft(w.admin, receipt.id);
    const { header } = await receiptOf(receipt.id);
    const [entry, ...more] = await purchasingAudit(tenantId, receipt.id);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      action: POST_RECEIPT_ACTION,
      actor: w.ws.members.admin.userId,
      detail: {
        typeId: w.types.receipt.id,
        version: header.version,
        changes: {
          [fieldId(w.types.receipt, 'number')]: [null, header.number],
          [fieldId(w.types.receipt, 'supplier')]: [null, w.supplier],
        },
      },
    });
    expect(await orderEvents(tenantId, receipt.id, 'receipt')).toEqual([
      {
        topic: 'purchasing.receipt.posted',
        payload: {
          typeId: w.types.receipt.id,
          id: receipt.id,
          orderId: order.id,
          legalEntityId: w.entity.id,
        },
      },
    ]);
    await expectEventPerVersion(tenantId, order.id);
  });

  it('counts in exact steps, from a millionth to the most a line holds', async () => {
    const { order, receipt } = await drafted([0.3], [0.1]);
    const line = order.lines[0] as string;
    await postDraft(w.admin, receipt.id);
    await postDraft(w.admin, (await to.receipt(order.id, [[line, 0.2]])).id);
    const [stored] = await storedLines(tenantId, order.id);
    expect([stored?.received_quantity, stored?.open_quantity].map(Number)).toEqual([0.3, 0]);
    expect((await orderOf(order.id)).receipt_state).toBe('full');
    const beyond = await to.receipt(order.id, [[line, 0.000001]]);
    expect(await refused(order.id, () => postDraft(w.admin, beyond.id))).toEqual([
      { path: `lines.${beyond.lines[0]}.quantity`, code: 'over_receipt', available: '0' },
    ]);

    const most = 999_999_999.999999;
    const all = await to.order({}, [
      { quantity: most, unit_price: { amount: 1, currency: 'SEK' } },
    ]);
    await place(w.admin, all.id);
    const whole = await fromOrder(w.admin, all.id);
    const expectedLines = [
      {
        id: (await receiptOf(whole)).lines[0]?.id as string,
        orderLineId: all.lines[0] as string,
        quantity: '999999999.999999',
      },
    ];
    await postDraft(w.admin, whole, { expectedLines });
    expect(await counters(all.id)).toEqual([[most, 0, 0]]);
  });

  it('writes its header twice, and once when it names the company and the supplier already', async () => {
    const versions = async (id: string) =>
      (
        await asOwner(tenantId, (c) =>
          c.query<{ version: number }>(
            `select (payload ->> 'version')::int as version
               from (select tenant_id, topic, payload from tenant.outbox
                     union all
                     select tenant_id, topic, payload from tenant.outbox_v2) o
              where tenant_id = $1::uuid and topic = 'record.updated' and payload ->> 'id' = $2
              order by 1`,
            [tenantId, id],
          ),
        )
      ).map(({ version }) => version);
    const { order, receipt } = await drafted([10], [6]);
    await postDraft(w.admin, receipt.id);
    expect(await versions(receipt.id)).toEqual([2, 3]);
    expect(await purchasingAudit(tenantId, receipt.id)).toHaveLength(1);
    const next = await to.receipt(order.id, [[order.lines[0] as string, 1]]);
    const company = 'legal_entity_id = $2::uuid, supplier_id = $3::uuid';
    await plant('receipt', next.id, company, [w.entity.id, w.supplier]);
    await postDraft(w.admin, next.id);
    expect(await versions(next.id)).toEqual([2]);
    await expectEventPerVersion(tenantId, order.id);
  });

  it('may have 1,000 lines, and not one more', async () => {
    const { id } = await to.order();
    await plantLines(w, id, 999);
    await place(w.admin, id);
    const receipt = await fromOrder(w.admin, id);
    const extra = newId();
    await asOwner(
      tenantId,
      (c) =>
        c.query(
          `insert into tenant.rt_purchase_receipt_line
             (tenant_id, id, type_id, receipt_id, position, order_line_id, quantity)
           select tenant_id, $2::uuid, type_id, receipt_id, 5000, order_line_id, 1
             from tenant.rt_purchase_receipt_line where receipt_id = $1::uuid limit 1`,
          [receipt, extra],
        ),
      true,
    );
    expect(await refused(id, () => postDraft(w.admin, receipt))).toEqual(
      issue('lines', 'too_many_lines'),
    );
    await to.remove('receiptLine', extra);
    await postDraft(w.admin, receipt);
    expect((await orderOf(id)).receipt_state).toBe('full');
  }, 60_000);
});

describe('a refused posting leaves nothing', () => {
  it('for who asks: no such receipt, no right, another version, another command id', async () => {
    const { order, receipt } = await drafted([10], [1]);
    const call = (over: Partial<Parameters<typeof postReceipt>[1]>, ctx = w.admin) =>
      refused(order.id, () =>
        postReceipt(ctx, { id: receipt.id, expectedVersion: 1, commandId: newId(), ...over }),
      );
    const theirs = documentMaker(other);
    const foreign = await theirs.receipt((await theirs.order()).id, []);
    for (const unknown of [newId(), foreign.id, order.id, 'no id', '']) {
      expect(await call({ id: unknown }), unknown).toBe('NOT_FOUND');
    }
    expect(await call({}, await as(adminWithout(w.types, {}, { receipt: null })))).toBe(
      'NOT_FOUND',
    );
    for (const key of ['viewer', 'finance'] as const) {
      expect(await call({}, await as(templateRole(key))), key).toBe('FORBIDDEN');
    }
    expect(await call({ expectedVersion: 2 })).toEqual(STALE);
    expect(await call({ commandId: 'x' })).toEqual(issue('commandId', 'invalid_format'));
    await postDraft(await as(templateRole('purchasing')), receipt.id);
    // The state is judged before the version.
    expect(await call({})).toEqual(issue('id', 'not_draft'));
    await reversed(w.admin, receipt.id);
    expect(await call({})).toEqual(issue('id', 'not_draft'));
  });

  it('for its order: none, unknown, deleted, foreign, or not for this caller', async () => {
    const { order, receipt } = await drafted([10], [1]);
    const said = (ctx = w.admin) => refused(order.id, () => postDraft(ctx, receipt.id));
    const blind = await as(adminWithout(w.types, {}, { order: null }));
    expect(await said(blind)).toEqual(issue('order', 'unknown_order'));
    const theirs = (await documentMaker(other).order()).id;
    const dead = await to.order();
    await plant('order', dead.id, 'deleted_at = now()');
    for (const id of [null, newId(), theirs, dead.id]) {
      await plant('receipt', receipt.id, 'order_id = $2::uuid', [id]);
      expect(await said(), String(id)).toEqual(issue('order', 'unknown_order'));
    }
    await plant('receipt', receipt.id, 'order_id = $2::uuid', [order.id]);
    await postDraft(w.admin, receipt.id);
  });

  it('for an order that is a draft, closed or cancelled', async () => {
    const draft = await to.order();
    const ofDraft = await to.receipt(draft.id, [[draft.lines[0] as string, 1]]);
    const closed = await drafted([10], [1]);
    await close(closed.order.id);
    const cancelled = await drafted([10], [1]);
    await cancel(cancelled.order.id);
    for (const [order, receipt] of [
      [draft.id, ofDraft.id],
      [closed.order.id, closed.receipt.id],
      [cancelled.order.id, cancelled.receipt.id],
    ] as const) {
      expect(await refused(order, () => postDraft(w.admin, receipt))).toEqual(
        issue('order', 'order_not_open'),
      );
    }
  });

  it('for a warehouse that is foreign, unknown or archived', async () => {
    const { order, receipt } = await drafted([10], [1]);
    for (const [unit, code] of [
      [await unitIn(other.ws.tenantId), 'unknown_org_unit'],
      [newId(), 'unknown_org_unit'],
      [await unitIn(tenantId, true), 'archived_org_unit'],
    ] as const) {
      await plant('receipt', receipt.id, 'warehouse_id = $2::uuid', [unit]);
      expect(await refused(order.id, () => postDraft(w.admin, receipt.id))).toEqual(
        issue('warehouse', code),
      );
    }
    await plant('receipt', receipt.id, 'warehouse_id = $2::uuid', [await unitIn(tenantId)]);
    await postDraft(w.admin, receipt.id);
  });

  it('for what it lacks and for every line, each issue at its place', async () => {
    const empty = await drafted([10], []);
    await to.change('receipt', empty.receipt.id, { receipt_date: null });
    expect(await refused(empty.order.id, () => postDraft(w.admin, empty.receipt.id))).toEqual([
      { path: 'receipt_date', code: 'receipt_date_required' },
      { path: 'lines', code: 'no_lines' },
    ]);

    const strange = await placed([5]);
    const theirs = await traces(tenantId, strange.id);
    const { id, lines } = await placed([10, 4, 3]);
    const [a, b, c] = lines as [string, string, string];
    const receipt = await to.receipt(id, [
      [a, 10.000001],
      [strange.lines[0] as string, 1],
      [a, 1],
      [b, 1],
      [c, 3],
    ]);
    const [over, mismatch, twice, bare] = receipt.lines as [string, string, string, string];
    await plant('receipt_line', bare, 'quantity = null');
    expect(await refused(id, () => postDraft(w.admin, receipt.id))).toEqual([
      { path: `lines.${over}.quantity`, code: 'over_receipt', available: '10' },
      { path: `lines.${mismatch}.order_line`, code: 'order_line_mismatch' },
      { path: `lines.${twice}.order_line`, code: 'duplicate_line' },
      { path: `lines.${bare}.quantity`, code: 'quantity_positive', available: '4' },
    ]);
    // `expectConsistentOrders` would not see counters moved with such a line.
    expect(await traces(tenantId, strange.id)).toMatchObject({
      header: (theirs as { header: unknown }).header,
      lines: (theirs as { lines: unknown }).lines,
    });
  });

  it('for more than is open, which an earlier receipt or a closing made less', async () => {
    const { order, receipt } = await drafted([10, 4], [6]);
    const second = await to.receipt(order.id, [[order.lines[0] as string, 5]]);
    await postDraft(w.admin, receipt.id);
    const at = `lines.${second.lines[0]}.quantity`;
    expect(await refused(order.id, () => postDraft(w.admin, second.id))).toEqual([
      { path: at, code: 'over_receipt', available: '4' },
    ]);
    await close(order.id, [order.lines[0] as string]);
    expect(await refused(order.id, () => postDraft(w.admin, second.id))).toEqual([
      { path: at, code: 'over_receipt', available: '0' },
    ]);
  });

  it('for its day, when the purchases of the company are closed; and uses no number up', async () => {
    const own = await w.addEntity();
    const lock = (area: string) =>
      lockPeriod(w.admin, { legalEntityId: own.id, area, through: '2026-06-30' });
    const { order, receipt } = await drafted([10], [1], { legal_entity: own.id });
    await lock('sales');
    await postDraft(w.admin, receipt.id);
    await lock('purchases');
    const second = await to.receipt(order.id, [[order.lines[0] as string, 1]]);
    expect(await refused(order.id, () => postDraft(w.admin, second.id))).toEqual(
      issue('receipt_date', 'period_locked'),
    );
    await to.change('receipt', second.id, { receipt_date: '2026-07-01' });
    await postDraft(w.admin, second.id);
    expect((await receiptOf(second.id)).header.number).toBe('GR-2026-000002');
  });

  it('under a configuration that is not the published one', async () => {
    const { order, receipt } = await drafted([10], [1]);
    const schema = structuredClone(w.admin.schema);
    const type = schema.types.find((t) => t.id === w.types.receipt.id);
    if (!type) throw new Error('no receipt type');
    type.key = 'x_renamed';
    const ctx = { ...w.admin, schema };
    expect(await refused(order.id, () => postDraft(ctx, receipt.id))).toEqual(STALE);
  });
});

// ---------- reversing ----------

describe('a reversed receipt', () => {
  const posted = async (ordered: number[], received: number[], header = {}) => {
    const made = await drafted(ordered, received, header);
    await postDraft(w.admin, made.receipt.id);
    return made;
  };

  it('opens its quantities on the order again, and keeps its number and its lines', async () => {
    const { order, receipt } = await posted([10, 4], [6, 4]);
    const before = await receiptOf(receipt.id);
    const row = await reversed(w.admin, receipt.id);
    const { header, lines } = await receiptOf(receipt.id);
    expect(header).toMatchObject({
      status: 'reversed',
      number: before.header.number,
      version: before.header.version + 1,
      reversed_at: expect.any(String),
      reversed_by: w.ws.members.admin.userId,
      posted_at: before.header.posted_at,
    });
    expect(lines).toEqual(before.lines);
    expect(row).toMatchObject({ id: receipt.id, version: header.version });
    expect(await counters(order.id)).toEqual([
      [0, 0, 10],
      [0, 0, 4],
    ]);
    expect(await orderOf(order.id)).toMatchObject({ receipt_state: 'none', closed_at: null });
    const audit = await purchasingAudit(tenantId, receipt.id);
    expect(audit.map(({ action }) => action)).toEqual([
      POST_RECEIPT_ACTION,
      REVERSE_RECEIPT_ACTION,
    ]);
    expect((await orderEvents(tenantId, receipt.id, 'receipt')).slice(1)).toEqual([
      { topic: 'purchasing.receipt.reversed', payload: { id: receipt.id, orderId: order.id } },
    ]);
    await expectEventPerVersion(tenantId, order.id);
    // The goods may come again.
    await postDraft(w.admin, await fromOrder(w.admin, order.id));
    expect((await orderOf(order.id)).receipt_state).toBe('full');
  });

  it('of an order closed meanwhile cancels the quantity: nothing is expected there any more', async () => {
    const { order, receipt } = await posted([10], [6]);
    await close(order.id);
    expect(await counters(order.id)).toEqual([[6, 4, 0]]);
    const { closed_at } = await orderOf(order.id);
    await reversed(w.admin, receipt.id);
    expect(await counters(order.id)).toEqual([[0, 10, 0]]);
    expect(await orderOf(order.id)).toMatchObject({ receipt_state: 'none', closed_at });
    await expectEventPerVersion(tenantId, order.id);
  });

  it('of a line closed by its name opens it again, for the order is not closed', async () => {
    const { order, receipt } = await posted([10, 4], [6]);
    await close(order.id, [order.lines[0] as string]);
    expect(await counters(order.id)).toEqual([
      [6, 4, 0],
      [0, 0, 4],
    ]);
    await reversed(w.admin, receipt.id);
    expect(await counters(order.id)).toEqual([
      [0, 4, 6],
      [0, 0, 4],
    ]);
    expect(await orderOf(order.id)).toMatchObject({ receipt_state: 'none', closed_at: null });
    // What came back may come again, and what was cancelled may not.
    const again = await fromOrder(w.admin, order.id);
    expect((await receiptOf(again)).lines.map((line) => Number(line.quantity))).toEqual([6, 4]);
  });

  it('is asked for no period', async () => {
    const own = await w.addEntity();
    const { order, receipt } = await posted([10], [6], { legal_entity: own.id });
    await lockPeriod(w.admin, { legalEntityId: own.id, area: 'all', through: '2026-06-30' });
    await reversed(w.admin, receipt.id);
    expect(await counters(order.id)).toEqual([[0, 0, 10]]);
  });

  it('is refused once its goods are invoiced, with what may still be reversed', async () => {
    const { order, receipt } = await posted([10], [6]);
    const line = order.lines[0] as string;
    const said = () => refused(order.id, () => reversed(w.admin, receipt.id));
    const at = `lines.${receipt.lines[0]}.quantity`;
    await invoiceBySystem(w, order.id, line, 2, 'partial');
    expect(await said()).toEqual([{ path: at, code: 'already_invoiced', available: '4' }]);
    // Invoiced beyond what came, as a line that is no stock line may be.
    await invoiceBySystem(w, order.id, line, 9, 'full');
    expect(await said()).toEqual([{ path: at, code: 'already_invoiced', available: '0' }]);
    await invoiceBySystem(w, order.id, line, 0, 'partial');
    await plant('order', order.id, "invoice_state = 'none'");
    await reversed(w.admin, receipt.id);
  });

  it('is refused for a draft, for one that is reversed already, and to who may not', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const said = (ctx = w.admin, id = receipt.id, commandId = newId()) =>
      refused(order.id, () => reverseReceipt(ctx, { id, commandId }));
    expect(await said()).toEqual(issue('id', 'not_posted'));
    await postDraft(w.admin, receipt.id);
    for (const key of ['viewer', 'finance'] as const) {
      expect(await said(await as(templateRole(key))), key).toBe('FORBIDDEN');
    }
    expect(await said(await as(adminWithout(w.types, {}, { receipt: null })))).toBe('NOT_FOUND');
    for (const unknown of [newId(), order.id, 'no id']) {
      expect(await said(w.admin, unknown), unknown).toBe('NOT_FOUND');
    }
    expect(await said(w.admin, receipt.id, 'x')).toEqual(issue('commandId', 'invalid_format'));
    await reversed(await as(templateRole('purchasing')), receipt.id);
    expect(await said()).toEqual(issue('id', 'already_reversed'));
  });

  it('of an order that is no placed one is a fault, said in words, and writes nothing', async () => {
    const { order, receipt } = await posted([10], [6]);
    await plant('order', order.id, "status = 'reversed'");
    expect(await refused(order.id, () => reversed(w.admin, receipt.id))).toEqual(
      new Error(`the posted receipt ${receipt.id} has no placed order`),
    );
    await plant('order', order.id, "status = 'posted'");
  });
});

// ---------- closing and cancelling with real receipts ----------

describe('an order with receipts', () => {
  it('closed after a part of it: what came stays, the rest is cancelled, and it is received in full', async () => {
    const { order, receipt } = await drafted([10, 4], [6]);
    await postDraft(w.admin, receipt.id);
    await close(order.id, [order.lines[0] as string]);
    expect(await counters(order.id)).toEqual([
      [6, 4, 0],
      [0, 0, 4],
    ]);
    expect(await orderOf(order.id)).toMatchObject({ receipt_state: 'partial', closed_at: null });
    await close(order.id);
    expect(await orderOf(order.id)).toMatchObject({
      receipt_state: 'full',
      closed_at: expect.any(String),
    });
    await expectEventPerVersion(tenantId, order.id);
  });

  it('closed when all has come only ends', async () => {
    const { id } = await placed([10]);
    await postDraft(w.admin, await fromOrder(w.admin, id));
    const before = await storedLines(tenantId, id);
    await close(id);
    expect(await storedLines(tenantId, id)).toEqual(before);
    expect((await orderOf(id)).closed_at).not.toBeNull();
  });

  it('a close that found nothing open closes nothing a reversal opened since', async () => {
    const { order, receipt } = await drafted([10, 4], [10]);
    await postDraft(w.admin, receipt.id);
    const sent = { id: order.id, commandId: newId(), lineIds: [order.lines[0] as string] };
    await closeOrder(w.admin, sent);
    await reversed(w.admin, receipt.id);
    const before = await traces(tenantId, order.id);
    await closeOrder(w.admin, sent);
    expect(await traces(tenantId, order.id)).toEqual(before);
    expect(await counters(order.id)).toEqual([
      [0, 0, 10],
      [0, 0, 4],
    ]);
  });

  it('is not cancelled while one counts, and is once it is reversed', async () => {
    const { order, receipt } = await drafted([10], [6]);
    await postDraft(w.admin, receipt.id);
    expect(await refused(order.id, () => cancel(order.id))).toEqual(issue('id', 'has_receipts'));
    await reversed(w.admin, receipt.id);
    await cancel(order.id);
    expect(await counters(order.id)).toEqual([[0, 10, 0]]);
    expect((await orderOf(order.id)).status).toBe('reversed');
  });
});

// ---------- a command sent again ----------

describe('a command on a receipt sent again', () => {
  it('is answered although it would be refused by now, and is no command for another', async () => {
    const own = await w.addEntity();
    const warehouse = await unitIn(tenantId);
    const { order, receipt } = await drafted([10], [6], { legal_entity: own.id });
    await to.change('receipt', receipt.id, { warehouse });
    const { version } = (await receiptOf(receipt.id)).header;
    const post = { id: receipt.id, expectedVersion: version, commandId: newId() };
    const first = await postReceipt(w.admin, post);
    await close(order.id);
    await lockPeriod(w.admin, { legalEntityId: own.id, area: 'all', through: '2026-06-30' });
    await asOwner(
      tenantId,
      (c) => c.query('update tenant.org_units set archived_at = now() where id = $1', [warehouse]),
      true,
    );
    const before = await traces(tenantId, order.id);
    expect(await postReceipt(w.admin, post)).toEqual(first);
    // Also to who may not read the order by now.
    const blind = await as(adminWithout(w.types, {}, { order: null }));
    expect(await postReceipt(blind, post)).toEqual(first);
    expect(await traces(tenantId, order.id)).toEqual(before);

    const reverse = { id: receipt.id, commandId: newId() };
    const gone = await reverseReceipt(w.admin, reverse);
    const after = await traces(tenantId, order.id);
    expect(await reverseReceipt(w.admin, reverse)).toEqual(gone);
    // The answer is the receipt as it stands.
    expect(await postReceipt(w.admin, post)).toEqual(gone);
    expect(await traces(tenantId, order.id)).toEqual(after);

    const next = await drafted([1], [1]);
    for (const { commandId } of [post, reverse]) {
      expect(
        await refused(next.order.id, () => postDraft(w.admin, next.receipt.id, { commandId })),
      ).toEqual(issue('commandId', 'key_reused'));
    }
    const viewer = await as(templateRole('viewer'));
    expect(await refused(order.id, () => postReceipt(viewer, post))).toBe('FORBIDDEN');
  });

  it('after a refusal is carried out once the reason is gone', async () => {
    const { order, receipt } = await drafted([10], [11]);
    const commandId = newId();
    expect(
      await refused(order.id, () => postDraft(w.admin, receipt.id, { commandId })),
    ).toMatchObject([{ code: 'over_receipt' }]);
    await to.change('receiptLine', receipt.lines[0] as string, { quantity: 10 });
    await postDraft(w.admin, receipt.id, { commandId });
    expect((await orderOf(order.id)).receipt_state).toBe('full');
  });

  it('twice at once is carried out once', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const { version } = (await receiptOf(receipt.id)).header;
    const post = { id: receipt.id, expectedVersion: version, commandId: newId() };
    const reverse = { id: receipt.id, commandId: newId() };
    const twice = async (run: () => Promise<RecordRow>) => {
      const [a, b] = await Promise.all([run(), run()]);
      expect(a).toEqual(b);
    };
    await twice(() => postReceipt(w.admin, post));
    expect(await counters(order.id)).toEqual([[6, 0, 4]]);
    await twice(() => reverseReceipt(w.admin, reverse));
    expect(await counters(order.id)).toEqual([[0, 0, 10]]);
    expect(await purchasingAudit(tenantId, receipt.id)).toHaveLength(2);
    expect(await orderEvents(tenantId, receipt.id, 'receipt')).toHaveLength(2);
  });
});

describe('an id in capitals', () => {
  it('is no id of an order or a receipt, as in every read of a record', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const { version: expectedVersion } = (await receiptOf(receipt.id)).header;
    const id = receipt.id.toUpperCase();
    for (const act of [
      () => fromOrder(w.admin, order.id.toUpperCase()),
      () => postReceipt(w.admin, { id, expectedVersion, commandId: newId() }),
      () => reversed(w.admin, id),
    ]) {
      expect(await refused(order.id, act)).toBe('NOT_FOUND');
    }
  });
});

// ---------- what is hidden from the caller ----------

describe('what is hidden from the caller', () => {
  it('stops no sound receipt, and stays out of the answer', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const blind = await as(
      adminWithout(w.types, {
        receipt: ['number', 'supplier'],
        orderLine: ['open_quantity', 'received_quantity'],
      }),
    );
    const row = await postDraft(blind, receipt.id);
    expect(row.values).not.toHaveProperty(fieldId(w.types.receipt, 'number'));
    await reversed(blind, receipt.id);
    expect(await counters(order.id)).toEqual([[0, 0, 10]]);
  });

  it('hides the cause of a refusal: one answer for every cause', async () => {
    const { order, receipt } = await drafted([10], [11]);
    const empty = await drafted([10], []);
    const behind: Partial<Record<DocumentKind, string>> = {
      receipt: 'status order receipt_date warehouse',
      receiptLine: 'receipt order_line quantity',
      order: 'status closed_at',
      orderLine: 'order quantity received_quantity cancelled_quantity open_quantity',
    };
    for (const [kind, keys] of Object.entries(behind)) {
      for (const key of keys.split(' ')) {
        const ctx = await as(adminWithout(w.types, { [kind]: [key] }));
        for (const one of [{ order, receipt }, empty]) {
          expect(
            await refused(one.order.id, () => postDraft(ctx, one.receipt.id)),
            `${kind}.${key}`,
          ).toEqual(HIDDEN);
        }
      }
    }
    const noLines = await as(adminWithout(w.types, {}, { receiptLine: null }));
    expect(await refused(order.id, () => postDraft(noLines, receipt.id))).toEqual(HIDDEN);
    const noGoods = await as(adminWithout(w.types, {}, { orderLine: null }));
    expect(await refused(order.id, () => postDraft(noGoods, receipt.id))).toEqual([
      { path: `lines.${receipt.lines[0]}.order_line`, code: 'hidden_field' },
    ]);
    // What no refusal rests on may stay hidden.
    const beside = await as(
      adminWithout(w.types, { receipt: ['note', 'number'], orderLine: ['unit_price'] }),
    );
    expect(await refused(empty.order.id, () => postDraft(beside, empty.receipt.id))).toEqual(
      issue('lines', 'no_lines'),
    );
  }, 60_000);

  it('hides why the order takes no goods, and the state only from who may not see it', async () => {
    const { order, receipt } = await drafted([10], [6]);
    await close(order.id);
    const said = (ctx: PurchasingContext) => refused(order.id, () => postDraft(ctx, receipt.id));
    for (const key of ['status', 'closed_at']) {
      expect(await said(await as(adminWithout(w.types, { order: [key] }))), key).toEqual(HIDDEN);
    }
    // The state of the order rests on no quantity.
    const noLines = await as(adminWithout(w.types, {}, { orderLine: null }));
    expect(await said(noLines)).toEqual(issue('order', 'order_not_open'));
    const noOrder = await as(adminWithout(w.types, { receipt: ['order'] }));
    expect(await said(noOrder)).toEqual(HIDDEN);
    expect(await refused(order.id, () => reversed(noOrder, receipt.id))).toEqual(
      issue('id', 'not_posted'),
    );
    const noStatus = await as(adminWithout(w.types, { receipt: ['status'] }));
    expect(await refused(order.id, () => reversed(noStatus, receipt.id))).toEqual(HIDDEN);
  });

  /** What is said of lines whose goods the caller may not see. */
  const hiddenAt = (...lines: (string | undefined)[]) =>
    lines.map((line) => ({ path: `lines.${line}.order_line`, code: 'hidden_field' }));
  const byPath = (said: unknown) =>
    [...(said as { path: string }[])].sort((x, y) => (x.path < y.path ? -1 : 1));

  it('a line of the order a rule keeps from the caller: no goods of it, whatever stands there', async () => {
    const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
    await place(w.admin, id);
    const [paper, secret] = lines as [string, string];
    const some = await as(paperOnly(w));
    // Of the same order, but none of its lines: as the hidden one.
    const foreign = (await to.order({}, [{ description: 'Secret' }])).lines[0] as string;
    for (const quantity of [1, 99]) {
      const receipt = await to.receipt(id, [
        [paper, 1],
        [secret, quantity],
        [secret, quantity],
      ]);
      const [, first, second] = receipt.lines as [string, string, string];
      await plant('receipt_line', second, 'order_line_id = $2::uuid', [foreign]);
      expect(byPath(await refused(id, () => postDraft(some, receipt.id)))).toEqual(
        byPath(hiddenAt(first, second)),
      );
      // Nor is it told whether the lines they send are the right ones.
      for (const expectedLines of [await shownOf(receipt.id), [nowhere()]]) {
        expect(
          byPath(await refused(id, () => postDraft(some, receipt.id, { expectedLines }))),
        ).toEqual(byPath(hiddenAt(first, second)));
      }
    }
  });

  it('a line of the order they may see: they post and reverse it, though another is hidden', async () => {
    const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
    await place(w.admin, id);
    const [paper, secret] = lines as [string, string];
    const some = await as(paperOnly(w));
    await postDraft(some, (await to.receipt(id, [[paper, 1]])).id);
    // A reversal copies nothing, so it asks for no line.
    const theirs = await to.receipt(id, [[secret, 2]]);
    await postDraft(w.admin, theirs.id);
    await reversed(some, theirs.id);
    expect(await counters(id)).toEqual([
      [1, 0, 9],
      [0, 0, 10],
    ]);
  });

  it('a value a posting copies, on the order line or on the receipt line: nothing is posted', async () => {
    const { order, receipt } = await drafted([10, 4], [6, 2]);
    for (const kind of ['orderLine', 'receiptLine'] as const) {
      for (const key of ['product', 'description', 'unit']) {
        const ctx = await as(adminWithout(w.types, { [kind]: [key] }));
        expect(
          byPath(await refused(order.id, () => postDraft(ctx, receipt.id))),
          `${kind}.${key}`,
        ).toEqual(byPath(hiddenAt(...receipt.lines)));
      }
    }
    // Who may not see which order line it is, or the line, is not told which one it is either.
    const blind = await as(
      adminWithout(w.types, { receiptLine: ['order_line'], orderLine: ['unit'] }),
    );
    expect(await refused(order.id, () => postDraft(blind, receipt.id))).toEqual(HIDDEN);
    await postDraft(w.admin, receipt.id);
  });

  it('the company or the supplier, hidden on the order only: nothing is posted that would show it', async () => {
    const { order, receipt } = await drafted([10, 4], [6, 2]);
    const wrong = await drafted([10], [99]);
    for (const key of ['legal_entity', 'supplier']) {
      const ctx = await as(adminWithout(w.types, { order: [key] }));
      const said = (id: string, over = {}) => refused(order.id, () => postDraft(ctx, id, over));
      expect(await said(receipt.id), key).toEqual(issue('order', 'hidden_field'));
      expect(await said(wrong.receipt.id), key).toEqual(issue('order', 'hidden_field'));
      for (const expectedLines of [await shownOf(receipt.id), [nowhere()]]) {
        expect(await said(receipt.id, { expectedLines })).toEqual(issue('order', 'hidden_field'));
      }
      // Who may not see which order it is.
      const blind = await as(adminWithout(w.types, { order: [key], receipt: ['order'] }));
      expect(await refused(order.id, () => postDraft(blind, receipt.id)), key).toEqual(HIDDEN);
      // The goods come first.
      const both = await as(adminWithout(w.types, { order: [key], orderLine: ['unit'] }));
      expect(byPath(await refused(order.id, () => postDraft(both, receipt.id)))).toEqual(
        byPath(hiddenAt(...receipt.lines)),
      );
    }
    // One of the two is enough, though the other is hidden on both.
    const other = await as(
      adminWithout(w.types, { order: ['legal_entity', 'supplier'], receipt: ['supplier'] }),
    );
    expect(await refused(order.id, () => postDraft(other, receipt.id))).toEqual(
      issue('order', 'hidden_field'),
    );
  });

  it('the company or the supplier, hidden on the receipt: it is posted and shows neither', async () => {
    const line = (await placed([10])) as { id: string; lines: string[] };
    let came = 0;
    for (const key of ['legal_entity', 'supplier']) {
      for (const order of [[key], []]) {
        const ctx = await as(adminWithout(w.types, { order, receipt: [key] }));
        const receipt = await to.receipt(line.id, [[line.lines[0] as string, 1]]);
        const row = await postDraft(ctx, receipt.id);
        came += 1;
        expect(row.values, key).not.toHaveProperty(fieldId(w.types.receipt, key));
        expect((await receiptOf(receipt.id)).header).toMatchObject({
          status: 'posted',
          legal_entity_id: w.entity.id,
          supplier_id: w.supplier,
        });
      }
    }
    expect(await counters(line.id)).toEqual([[came, 0, 10 - came]]);
  });

  it('the company, hidden on both: a closed period says nothing of it', async () => {
    const own = await w.addEntity();
    const { order, receipt } = await drafted([10], [1], { legal_entity: own.id });
    await lockPeriod(w.admin, { legalEntityId: own.id, area: 'all', through: '2026-06-30' });
    const said = async (hidden: Parameters<typeof adminWithout>[1]) => {
      const ctx = await as(adminWithout(w.types, hidden));
      return refused(order.id, () => postDraft(ctx, receipt.id));
    };
    expect(await said({ order: ['legal_entity'], receipt: ['legal_entity'] })).toEqual(HIDDEN);
    // Who sees the company of the order may know why.
    for (const hidden of [
      { receipt: ['legal_entity'] },
      { order: ['supplier'], receipt: ['supplier'] },
    ]) {
      expect(await said(hidden)).toEqual(issue('receipt_date', 'period_locked'));
    }
  });

  it('the state of the receipt: a draft, a posted and a reversed one are refused alike', async () => {
    const { id, lines } = await placed([10]);
    const line = lines[0] as string;
    const three = [];
    for (const state of ['draft', 'posted', 'reversed']) {
      const { id: receipt, lines: own } = await to.receipt(id, [[line, 1]]);
      if (state !== 'draft') await postDraft(w.admin, receipt);
      if (state === 'reversed') await reversed(w.admin, receipt);
      three.push({ state, receipt, own });
    }
    /** What only a draft gets as far as, by what is hidden. */
    const cases = [
      { hidden: { receiptLine: ['quantity'] }, sends: true, at: () => 'expectedLines' },
      {
        hidden: { orderLine: ['unit'] },
        sends: false,
        at: (own: string) => `lines.${own}.order_line`,
      },
      { hidden: { order: ['supplier'] }, sends: false, at: () => 'order' },
    ];
    for (const { hidden, sends, at } of cases) {
      const seeing = await as(adminWithout(w.types, hidden));
      const blind = await as(adminWithout(w.types, { ...hidden, receipt: ['status'] }));
      for (const { state, receipt, own } of three) {
        const over = sends ? { expectedLines: [nowhere()] } : {};
        const said = (ctx: PurchasingContext) => refused(id, () => postDraft(ctx, receipt, over));
        expect(await said(blind), state).toEqual(HIDDEN);
        expect(await said(seeing), state).toEqual(
          state === 'draft'
            ? issue(at(own[0] as string), 'hidden_field')
            : issue('id', 'not_draft'),
        );
      }
    }
    // Another version, or other lines than they saw, is found of a draft alone.
    const noStatus = await as(adminWithout(w.types, { receipt: ['status'] }));
    for (const over of [{ expectedVersion: 99 }, { expectedLines: [nowhere()] }]) {
      for (const { state, receipt } of three) {
        expect(await refused(id, () => postDraft(noStatus, receipt, over)), state).toEqual(HIDDEN);
        expect(await refused(id, () => postDraft(w.admin, receipt, over)), state).toEqual(
          state === 'draft' ? STALE : issue('id', 'not_draft'),
        );
      }
    }
    // The reversal: also what only a posted one gets as far as.
    await invoiceBySystem(w, id, line, 1, 'full');
    for (const { state, receipt, own } of three) {
      expect(await refused(id, () => reversed(noStatus, receipt)), state).toEqual(HIDDEN);
      const said = await refused(id, () => reversed(w.admin, receipt));
      if (state === 'draft') expect(said).toEqual(issue('id', 'not_posted'));
      if (state === 'reversed') expect(said).toEqual(issue('id', 'already_reversed'));
      if (state === 'posted') {
        expect(said).toMatchObject([
          { path: `lines.${own[0]}.quantity`, code: 'already_invoiced' },
        ]);
      }
    }
    await invoiceBySystem(w, id, line, 0, 'partial');
    await plant('order', id, "invoice_state = 'none'");
    // It stops no receipt that nothing stands against.
    await postDraft(noStatus, three[0]?.receipt as string);
  }, 60_000);

  it('the state of the order: an open and a closed one are refused alike', async () => {
    const open = await drafted([10], [1]);
    const closed = await drafted([10], [1]);
    await close(closed.order.id);
    for (const hidden of [
      { orderLine: ['unit'], order: [] },
      { orderLine: [], order: ['supplier'] },
    ]) {
      for (const key of ['status', 'closed_at']) {
        const ctx = await as(adminWithout(w.types, { ...hidden, order: [...hidden.order, key] }));
        for (const { order: held, receipt } of [open, closed]) {
          expect(await refused(held.id, () => postDraft(ctx, receipt.id)), key).toEqual(HIDDEN);
        }
      }
    }
    // Other lines than they saw are found of an open order alone; another version before it is read.
    for (const key of ['status', 'closed_at']) {
      const ctx = await as(adminWithout(w.types, { order: [key] }));
      for (const { order: held, receipt } of [open, closed]) {
        const said = (over: Parameters<typeof postDraft>[2]) =>
          refused(held.id, () => postDraft(ctx, receipt.id, over));
        expect(await said({ expectedLines: [nowhere()] }), key).toEqual(HIDDEN);
        expect(await said({ expectedVersion: 99 }), key).toEqual(STALE);
      }
    }
    // Making a receipt: what is hidden, what may not be created and what is not there any more.
    const draft = await to.order();
    const full = await placed([10]);
    await postDraft(w.admin, await fromOrder(w.admin, full.id));
    const said = (ctx: PurchasingContext, id: string) => refused(id, () => fromOrder(ctx, id));
    const noQuantity = await as(
      adminWithout(w.types, { order: ['status'], receiptLine: ['quantity'] }),
    );
    const ofOne = structuredClone(adminWithout(w.types, { order: ['status'] }));
    const rule = ofOne.rules[w.types.receiptLine.id];
    if (!rule) throw new Error('no rule');
    rule.create = condition('quantity', 'receiptLine', 1) as unknown as typeof rule.create;
    for (const ctx of [noQuantity, await as(ofOne)]) {
      for (const { id } of [draft, open.order, closed.order, full]) {
        expect(await said(ctx, id)).toEqual(issue('orderId', 'hidden_field'));
      }
    }
    // Who sees the state is told as before.
    const seeing = await as(adminWithout(w.types, { receiptLine: ['quantity'] }));
    expect(await said(seeing, open.order.id)).toBe('FORBIDDEN');
    expect(await said(seeing, closed.order.id)).toEqual(issue('orderId', 'order_not_open'));
    expect(await said(w.admin, full.id)).toEqual(issue('orderId', 'nothing_open'));
  }, 30_000);

  it('the order itself: its receipt is reversed all the same, and a refusal tells nothing of it', async () => {
    const { order, receipt } = await drafted([10], [6]);
    await postDraft(w.admin, receipt.id);
    const theirs = fieldId(w.types.order, 'supplier_reference');
    const mine = {
      read: {
        allow: true,
        when: {
          v: 1,
          root: { op: 'eq', left: { field: theirs }, right: { value: 'mine' } },
        },
      },
    } as RoleDef['rules'][string];
    const ctx = await as(adminWithout(w.types, {}, { order: mine }));
    await invoiceBySystem(w, order.id, order.lines[0] as string, 6, 'full');
    expect(await refused(order.id, () => reversed(ctx, receipt.id))).toEqual(HIDDEN);
    await invoiceBySystem(w, order.id, order.lines[0] as string, 0, 'partial');
    await plant('order', order.id, "invoice_state = 'none'");
    await reversed(ctx, receipt.id);
    expect(await counters(order.id)).toEqual([[0, 0, 10]]);
  });
});

// ---------- the lines the caller was shown ----------

/** The lines of a receipt as they stand, as a screen sends them. */
const shownOf = async (id: string) =>
  (await receiptOf(id)).lines.map((line) => ({
    id: line.id,
    orderLineId: String(line.order_line_id),
    quantity: String(line.quantity),
  }));
/** A line that is nowhere. */
const nowhere = () => ({ id: newId(), orderLineId: newId(), quantity: '1' });

describe('the lines the caller was shown', () => {
  it('let the receipt be posted when they are those that stand, in any order and spelling', async () => {
    const { order, receipt } = await drafted([10, 4, 1], [6, 2.5, 1]);
    const [a, b, c] = receipt.lines as [string, string, string];
    const [forA, forB, forC] = order.lines as [string, string, string];
    await postDraft(w.admin, receipt.id, {
      expectedLines: [
        { id: c, orderLineId: forC, quantity: '1.000000' },
        { id: b.toUpperCase(), orderLineId: forB.toUpperCase(), quantity: '2.50' },
        { id: a, orderLineId: forA, quantity: '6' },
      ],
    });
    expect(await counters(order.id)).toEqual([
      [6, 0, 4],
      [2.5, 0, 1.5],
      [1, 0, 0],
    ]);
  });

  it('stop a posting when somebody else changed, added or removed a line', async () => {
    const buyer = documentMaker(w, await as(templateRole('purchasing')));
    const { order, receipt } = await drafted([10, 4], [1]);
    const { version: expectedVersion } = (await receiptOf(receipt.id)).header;
    const [line, orderLine] = [receipt.lines[0] as string, order.lines[1] as string];
    const stale = async () => {
      const expectedLines = [{ id: line, orderLineId: order.lines[0] as string, quantity: '1' }];
      expect(
        await refused(order.id, () =>
          postDraft(w.admin, receipt.id, { expectedVersion, expectedLines }),
        ),
      ).toEqual(STALE);
      // Nothing of it shows on the header.
      expect((await receiptOf(receipt.id)).header.version).toBe(expectedVersion);
    };
    await buyer.change('receiptLine', line, { quantity: 1.000001 });
    await stale();
    await buyer.change('receiptLine', line, { quantity: 1 });
    const values = { receipt: receipt.id, position: 2, order_line: orderLine, quantity: 4 };
    const added = await buyer.make('receiptLine', values);
    await stale();
    // The same number of lines, of which one is another.
    await buyer.remove('receiptLine', line);
    await stale();
    await buyer.remove('receiptLine', added);
    await buyer.make('receiptLine', values);
    // Loaded again, with what stands now.
    const expectedLines = await shownOf(receipt.id);
    await postDraft(w.admin, receipt.id, { expectedVersion, expectedLines });
    expect(await counters(order.id)).toEqual([
      [0, 0, 10],
      [4, 0, 0],
    ]);
  });

  it('do not name the same line twice in two spellings', async () => {
    const { order, receipt } = await drafted([10, 4], [1, 1]);
    const line = receipt.lines[0] as string;
    const expectedLines = [line, line.toUpperCase()].map((id) => ({
      id,
      orderLineId: order.lines[0] as string,
      quantity: '1',
    }));
    expect(
      await refused(order.id, () => postDraft(w.admin, receipt.id, { expectedLines })),
    ).toEqual(STALE);
  });

  it('come after what stands against the receipt', async () => {
    const { order, receipt } = await drafted([10], [11]);
    const expectedLines = (await shownOf(receipt.id)).map((line) => ({ ...line, quantity: '1' }));
    expect(
      await refused(order.id, () => postDraft(w.admin, receipt.id, { expectedLines })),
    ).toMatchObject([{ code: 'over_receipt', available: '10' }]);
  });

  it('are no way to ask for what is hidden', async () => {
    const { order, receipt } = await drafted([10, 4], [6, 2]);
    const right = await shownOf(receipt.id);
    const wrong = [nowhere()];
    const sixes = structuredClone(adminWithout(w.types, {}));
    const rule = sixes.rules[w.types.receiptLine.id];
    if (!rule) throw new Error('no rule');
    rule.read = condition('quantity', 'receiptLine', 6) as unknown as typeof rule.read;
    for (const role of [
      adminWithout(w.types, { receiptLine: ['quantity'] }),
      adminWithout(w.types, { receiptLine: ['receipt'] }),
      adminWithout(w.types, { receiptLine: ['order_line'] }),
      // Said of what they sent, also when more is hidden from them.
      adminWithout(w.types, { receiptLine: ['quantity'], order: ['status'] }),
      adminWithout(w.types, {}, { receiptLine: null }),
      sixes,
    ]) {
      const ctx = await as(role);
      for (const expectedLines of [right, right.slice(0, 1), wrong]) {
        expect(
          await refused(order.id, () => postDraft(ctx, receipt.id, { expectedLines })),
        ).toEqual(issue('expectedLines', 'hidden_field'));
      }
    }
    // Without them the same member may post.
    await postDraft(await as(sixes), receipt.id);
  });

  it('change nothing for a command sent again', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const { version: expectedVersion } = (await receiptOf(receipt.id)).header;
    const expectedLines = await shownOf(receipt.id);
    const input = { id: receipt.id, commandId: newId(), expectedVersion, expectedLines };
    const first = await postReceipt(w.admin, input);
    const before = await traces(tenantId, order.id);
    const wrong = [nowhere()];
    expect(await postReceipt(w.admin, { ...input, expectedLines: wrong })).toEqual(first);
    // Not even for who may not see the quantity.
    const blind = await as(adminWithout(w.types, { receiptLine: ['quantity'] }));
    expect((await postReceipt(blind, input)).version).toBe(first.version);
    expect(await traces(tenantId, order.id)).toEqual(before);
  });

  it('stop a posting when a line receives another line of the order, the quantity the same', async () => {
    const { order, receipt } = await drafted([10, 4], [1]);
    const expectedLines = await shownOf(receipt.id);
    await to.change('receiptLine', receipt.lines[0] as string, {
      order_line: order.lines[1] as string,
    });
    expect(
      await refused(order.id, () => postDraft(w.admin, receipt.id, { expectedLines })),
    ).toEqual(STALE);
    // Loaded again, with what stands now.
    await postDraft(w.admin, receipt.id, { expectedLines: await shownOf(receipt.id) });
    expect(await counters(order.id)).toEqual([
      [0, 0, 10],
      [1, 0, 3],
    ]);
  });
});

// ---------- at the same time ----------

describe('what changes between the reading and the lock', () => {
  /** The caller, for whom `change` happens once, after the order was read outside the change. */
  const during = (change: () => Promise<unknown>, ctx: PurchasingContext = w.admin) => {
    let done = false;
    const { store } = ctx;
    const getMany: typeof store.getMany = async (typeId, ids) => {
      const rows = await store.getMany(typeId, ids);
      if (typeId === w.types.order.id && !done) {
        done = true;
        await change();
      }
      return rows;
    };
    return { ...ctx, store: { ...store, getMany } };
  };

  it('the order the receipt names: the caller looks again', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const next = await placed([10]);
    const { version } = (await receiptOf(receipt.id)).header;
    for (const change of [
      // Past the store, so that only the order tells.
      () => plant('receipt', receipt.id, 'order_id = $2::uuid', [next.id]),
      () => to.change('receipt', receipt.id, { note: 'x' }),
    ]) {
      const error = await errorOf(() =>
        postDraft(during(change), receipt.id, { expectedVersion: version }),
      );
      expect(refusal(error)).toEqual(STALE);
      expect((await receiptOf(receipt.id)).header).toMatchObject({ status: 'draft', number: null });
      await plant('receipt', receipt.id, 'order_id = $2::uuid', [order.id]);
    }
    expect(await counters(next.id)).toEqual([[0, 0, 10]]);
  });

  it('the order itself: closed meanwhile, it takes no goods', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const error = await errorOf(() =>
      postDraft(
        during(() => close(order.id)),
        receipt.id,
      ),
    );
    expect(refusal(error)).toEqual(issue('order', 'order_not_open'));
    expect(await counters(order.id)).toEqual([[0, 10, 0]]);
  });

  it('the right: it is asked of the locked receipt again', async () => {
    const ctx = await onlyWhere('receipt', 'post', 'delivery_note', 'mine');
    const { order, receipt } = await drafted([10], [6]);
    const note = (text: string) => plant('receipt', receipt.id, 'delivery_note = $2', [text]);
    expect(await refused(order.id, () => postDraft(ctx, receipt.id))).toBe('FORBIDDEN');
    await note('mine');
    const taken = await errorOf(() =>
      postDraft(
        during(() => note('theirs'), ctx),
        receipt.id,
      ),
    );
    expect(refusal(taken)).toBe('FORBIDDEN');
    expect((await receiptOf(receipt.id)).header.status).toBe('draft');
    await note('mine');
    await postDraft(ctx, receipt.id);
  });
});

describe('what is taken from the caller before the lock', () => {
  /** The caller, for whom `change` happens once, right before the store is asked inside the change. */
  const taking = (ctx: PurchasingContext, change: () => Promise<unknown>) => {
    let done = false;
    const { store } = ctx;
    const once = async <T>(answer: Promise<T>, last: boolean): Promise<T> => {
      const value = await answer;
      if (last && !done) {
        done = true;
        await change();
      }
      return value;
    };
    // The last question outside the change: of the receipt's lines when one is made, else of `post`.
    const allows: typeof store.allows = (typeId, action, id) =>
      once(
        store.allows(typeId, action, id),
        action === 'post' || typeId === w.types.receiptLine.id,
      );
    return { ...ctx, store: { ...store, allows } };
  };
  /** The admin, who reads a type only where its text field `key` says `mine`. */
  const readsMine = async (kind: 'order' | 'receipt', key: string) => {
    const role = adminWithout(w.types, {});
    const rule = role.rules[w.types[kind].id];
    if (!rule) throw new Error('no rule');
    const root = {
      op: 'eq',
      left: { field: fieldId(w.types[kind], key) },
      right: { value: 'mine' },
    };
    rule.read = { allow: true, when: { v: 1, root } } as typeof rule.read;
    return as(role);
  };

  it('the order a receipt is made of: it is not there for them', async () => {
    const ctx = await readsMine('order', 'supplier_reference');
    const refer = (id: string, text: string) =>
      plant('order', id, 'supplier_reference = $2', [text]);
    const { id } = await placed([10]);
    await refer(id, 'mine');
    const taken = taking(ctx, () => refer(id, 'theirs'));
    expect(refusal(await errorOf(() => fromOrder(taken, id)))).toBe('NOT_FOUND');
    // As the same order asked for again.
    expect(await refused(id, () => fromOrder(ctx, id))).toBe('NOT_FOUND');
    await refer(id, 'mine');
    const gone = taking(ctx, () => plant('order', id, 'deleted_at = now()'));
    expect(refusal(await errorOf(() => fromOrder(gone, id)))).toBe('NOT_FOUND');
    await plant('order', id, 'deleted_at = null');
    expect(await storedReceipts(tenantId, id)).toEqual([]);
    await fromOrder(ctx, id);
  });

  it('the receipt: it is not there for them, whatever they might do with it', async () => {
    const ctx = await readsMine('receipt', 'delivery_note');
    const { order, receipt } = await drafted([10], [6]);
    const note = (text: string) => plant('receipt', receipt.id, 'delivery_note = $2', [text]);
    for (const [act, status] of [
      [(by: PurchasingContext) => postDraft(by, receipt.id), 'draft'],
      [(by: PurchasingContext) => reversed(by, receipt.id), 'posted'],
    ] as const) {
      await note('mine');
      const taken = taking(ctx, () => note('theirs'));
      expect(refusal(await errorOf(() => act(taken)))).toBe('NOT_FOUND');
      expect(await refused(order.id, () => act(ctx))).toBe('NOT_FOUND');
      expect((await receiptOf(receipt.id)).header.status).toBe(status);
      await note('mine');
      await act(ctx);
    }
  });

  it('the order of the receipt: a posting says that it knows no such order', async () => {
    const ctx = await readsMine('order', 'supplier_reference');
    const { order, receipt } = await drafted([10], [6]);
    const refer = (text: string) => plant('order', order.id, 'supplier_reference = $2', [text]);
    await refer('mine');
    // Read before the change, so it is asked again of the locked one.
    let done = false;
    const getMany: typeof ctx.store.getMany = async (typeId, ids) => {
      const rows = await ctx.store.getMany(typeId, ids);
      if (typeId === w.types.order.id && !done) {
        done = true;
        await refer('theirs');
      }
      return rows;
    };
    const taken = { ...ctx, store: { ...ctx.store, getMany } };
    expect(refusal(await errorOf(() => postDraft(taken, receipt.id)))).toEqual(
      issue('order', 'unknown_order'),
    );
    expect(await counters(order.id)).toEqual([[0, 0, 10]]);
    await refer('mine');
    await postDraft(ctx, receipt.id);
  });
});

describe('at the same time', () => {
  it('two receipts of the last piece: one is posted, the other is too much', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { id, lines } = await placed([1]);
      const both = [
        await to.receipt(id, [[lines[0] as string, 1]]),
        await to.receipt(id, [[lines[0] as string, 1]]),
      ];
      const errors = await Promise.all(
        both.map((one) => errorOf(() => postDraft(w.admin, one.id))),
      );
      const lost = errors.findIndex((error) => error !== NONE);
      expect(errors.filter((error) => error === NONE)).toHaveLength(1);
      expect(issuesOf(errors[lost])).toEqual([
        {
          path: `lines.${both[lost]?.lines[0]}.quantity`,
          code: 'over_receipt',
          available: '0',
        },
      ]);
      expect(await counters(id)).toEqual([[1, 0, 0]]);
    }
  }, 30_000);

  it('a posting beside a member saving its lines, 20 rounds: saved or refused, never a deadlock', async () => {
    const { id, lines } = await placed([100, 100]);
    let came = [0, 0];
    for (let round = 0; round < 20; round += 1) {
      const receipt = await to.receipt(
        id,
        lines.map((line): [string, number] => [line, 1]),
      );
      const { version } = (await receiptOf(receipt.id)).header;
      const save = (line: string) => errorOf(() => to.change('receiptLine', line, { quantity: 2 }));
      const [posting, ...saves] = await Promise.all([
        errorOf(() => postDraft(w.admin, receipt.id, { expectedVersion: version })),
        ...[...receipt.lines].reverse().map(save),
      ]);
      expect(posting).toBe(NONE);
      let saved = 0;
      for (const error of saves) {
        if (error === NONE) saved += 1;
        // The posting gave the line another version after the member had read it.
        else if (!(error instanceof ConflictError)) {
          expect(refusal(error)).toEqual([expect.objectContaining({ code: 'document_posted' })]);
        }
      }
      const stored: StoredReceipt = await receiptOf(receipt.id);
      const quantities = stored.lines.map((line) => Number(line.quantity));
      expect(quantities.filter((quantity) => quantity === 2)).toHaveLength(saved);
      came = came.map((sum, i) => sum + (quantities[i] as number));
      expect((await counters(id)).map(([received]) => received)).toEqual(came);
    }
    await expectEventPerVersion(tenantId, id);
  }, 60_000);

  it('a posting that names its lines beside a member saving them, 20 rounds: those or none', async () => {
    const { id, lines } = await placed([100, 100]);
    let came = 0;
    for (let round = 0; round < 20; round += 1) {
      const receipt = await to.receipt(
        id,
        lines.map((line): [string, number] => [line, 1]),
      );
      const { version: expectedVersion } = (await receiptOf(receipt.id)).header;
      const expectedLines = receipt.lines.map((line, i) => ({
        id: line,
        orderLineId: lines[i] as string,
        quantity: '1',
      }));
      const save = (line: string) => errorOf(() => to.change('receiptLine', line, { quantity: 2 }));
      const [posting, ...saves] = await Promise.all([
        errorOf(() => postDraft(w.admin, receipt.id, { expectedVersion, expectedLines })),
        ...[...receipt.lines].reverse().map(save),
      ]);
      if (posting === NONE) {
        came += 1;
        for (const error of saves) {
          if (error instanceof ConflictError) continue;
          expect(refusal(error)).toEqual([expect.objectContaining({ code: 'document_posted' })]);
        }
      } else {
        expect(refusal(posting)).toEqual(STALE);
        expect((await receiptOf(receipt.id)).header).toMatchObject({
          status: 'draft',
          number: null,
        });
      }
      // Never a quantity nobody was shown.
      expect((await counters(id)).map(([received]) => received)).toEqual([came, came]);
    }
    await expectEventPerVersion(tenantId, id);
  }, 60_000);

  it('a posting beside other work on its order and its company, 20 rounds: never a deadlock', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { order, receipt } = await drafted([10, 4], [6]);
      const draft = await to.order();
      const [posting, saving, placing, , making] = await Promise.all([
        errorOf(() => postDraft(w.admin, receipt.id)),
        errorOf(() => to.change('orderLine', order.lines[0] as string, { quantity: 1 })),
        errorOf(() => place(w.admin, draft.id)),
        recalcAsJob(w, order.id),
        fromOrder(w.admin, order.id),
      ]);
      expect([posting, placing]).toEqual([NONE, NONE]);
      // The posting gave the line another version after the member had read it.
      if (!(saving instanceof ConflictError)) {
        expect(refusal(saving)).toEqual([expect.objectContaining({ code: 'document_posted' })]);
      }
      expect(await counters(order.id)).toEqual([
        [6, 0, 4],
        [0, 0, 4],
      ]);
      // Made before the posting or after it, of what was open then.
      const made = (await receiptOf(making)).lines.map((line) => Number(line.quantity));
      expect([
        [10, 4],
        [4, 4],
      ]).toContainEqual(made);
      await expectEventPerVersion(tenantId, order.id);
    }
  }, 60_000);

  it('a reversal beside a cancel, 20 rounds: the cancel comes after it or is refused', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { order, receipt } = await drafted([10], [6]);
      await postDraft(w.admin, receipt.id);
      const [reversing, cancelling] = await Promise.all([
        errorOf(() => reversed(w.admin, receipt.id)),
        errorOf(() => cancel(order.id)),
      ]);
      expect(reversing).toBe(NONE);
      if (cancelling !== NONE) expect(refusal(cancelling)).toEqual(issue('id', 'has_receipts'));
      expect(await counters(order.id)).toEqual([cancelling === NONE ? [0, 10, 0] : [0, 0, 10]]);
      await expectEventPerVersion(tenantId, order.id);
    }
  }, 60_000);

  it('a posting, a reversal and a closing of one order, 10 rounds: they stand in a row', async () => {
    for (let round = 0; round < 10; round += 1) {
      const { id, lines } = await placed([10, 4]);
      const first = await to.receipt(id, [[lines[0] as string, 6]]);
      const second = await to.receipt(id, [
        [lines[1] as string, 4],
        [lines[0] as string, 1],
      ]);
      await postDraft(w.admin, first.id);
      const [posting, reversing, closing] = await Promise.all([
        errorOf(() => postDraft(w.admin, second.id)),
        errorOf(() => reversed(w.admin, first.id)),
        errorOf(() => close(id)),
      ]);
      expect([reversing, closing]).toEqual([NONE, NONE]);
      if (posting !== NONE) expect(refusal(posting)).toEqual(issue('order', 'order_not_open'));
      const came = posting === NONE ? [1, 4] : [0, 0];
      expect(await counters(id)).toEqual([
        [came[0], 10 - (came[0] as number), 0],
        [came[1], 4 - (came[1] as number), 0],
      ]);
      await expectEventPerVersion(tenantId, id);
    }
  }, 60_000);

  it('postings of ten receipts of two orders: ten numbers without a gap', async () => {
    const own = await w.addEntity();
    const ids: string[] = [];
    for (const _ of [0, 1]) {
      const { id, lines } = await placed([10], { legal_entity: own.id });
      for (let i = 0; i < 5; i += 1) {
        ids.push((await to.receipt(id, [[lines[0] as string, 2]])).id);
      }
    }
    await Promise.all(ids.map((id) => postDraft(w.admin, id)));
    const numbers = await Promise.all(ids.map(async (id) => (await receiptOf(id)).header.number));
    expect(numbers.sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `GR-2026-${String(i + 1).padStart(6, '0')}`),
    );
  }, 30_000);
});

// ---------- the procedures ----------

describe('purchasing.receipts', () => {
  const call = async (
    who: 'admin' | 'sales' | 'viewer',
    path: 'fromOrder' | 'post' | 'reverse',
    sent: Record<string, unknown>,
  ) =>
    (await testApp()
      .as(w.ws.members[who].session, w.ws.host)
      .call(`purchasing.receipts.${path}`, sent)) as {
      status: number;
      data: { id?: string; code?: string; data?: unknown };
    };

  it('answer the receipt, and the refusals with the contract`s codes', async () => {
    const { id, lines } = await placed([10]);
    const make = { orderId: id, commandId: newId() };
    expect((await call('viewer', 'fromOrder', make)).status).toBe(403);
    // The role `sales` has no rule on orders.
    expect((await call('sales', 'fromOrder', make)).status).toBe(404);
    expect((await call('admin', 'fromOrder', { ...make, id })).status).toBe(400);
    const made = await call('admin', 'fromOrder', make);
    expect(made).toEqual({ status: 200, data: { id: expect.any(String) } });
    expect((await call('admin', 'fromOrder', make)).data).toEqual(made.data);

    const receipt = made.data.id as string;
    const post = { id: receipt, expectedVersion: 1, commandId: newId(), exchangeRate: '1.5' };
    expect((await call('viewer', 'post', post)).status).toBe(403);
    expect((await call('sales', 'post', post)).status).toBe(404);
    expect((await call('admin', 'post', { ...post, exchangeRate: 1.5 })).status).toBe(400);
    expect(await call('admin', 'post', { ...post, expectedVersion: 9 })).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'stale_version' } },
    });
    const over = await to.receipt(id, [[lines[0] as string, 11]]);
    expect(await call('admin', 'post', { ...post, id: over.id, commandId: newId() })).toMatchObject(
      {
        status: 422,
        data: {
          code: 'VALIDATION',
          data: {
            issues: [
              {
                path: `lines.${over.lines[0]}.quantity`,
                code: 'over_receipt',
                available: '10',
              },
            ],
          },
        },
      },
    );
    const reverse = { id: receipt, commandId: newId() };
    expect(await call('admin', 'reverse', reverse)).toMatchObject({
      status: 422,
      data: { code: 'VALIDATION', data: { issues: issue('id', 'not_posted') } },
    });
    const posted = await call('admin', 'post', post);
    expect(posted).toMatchObject({
      status: 200,
      data: { id: receipt, typeId: w.types.receipt.id },
    });
    expect((await call('admin', 'post', post)).data).toEqual(posted.data);
    expect((await call('viewer', 'reverse', reverse)).status).toBe(403);
    const gone = await call('admin', 'reverse', reverse);
    expect(gone).toMatchObject({ status: 200, data: { id: receipt } });
    expect((await call('admin', 'reverse', reverse)).data).toEqual(gone.data);
  });

  it('are not there without the feature', async () => {
    const { order, receipt } = await drafted([10], [6]);
    const sent = {
      fromOrder: { orderId: order.id, commandId: newId() },
      post: { id: receipt.id, expectedVersion: 1, commandId: newId() },
      reverse: { id: receipt.id, commandId: newId() },
    } as const;
    await overrideFeatures(tenantId, { 'purchasing.orders': false });
    try {
      for (const path of Object.keys(sent) as (keyof typeof sent)[]) {
        expect((await call('admin', path, sent[path])).status, path).toBe(404);
      }
      expect(await storedReceipts(tenantId, order.id)).toHaveLength(1);
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
  });
});
