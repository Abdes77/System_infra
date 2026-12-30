// Isolation inputs of part 17 (docs/design/part-17.md 4.2), used by the generated suite of the
// tenant API (isolation/procedures.test.ts): the procedures of `purchasing.*`, with tenant B's order
// or order line id in place of A's, or B's receipt. The world's order stays a draft: a calculation does
// not use it up, and each command, on an order or on a receipt, gets an order of its own, which
// `prepare` copies from it.
import { newId } from '@erp/db/id';
import { objectOf } from '../procedures/support.ts';
import type { PrepareCall, ProcedureInputs, TenantIds } from './types.ts';

interface Spare {
  /** The order and the line of A it stands in for. */
  of: { order: string; line: string };
  order: string;
  line: string;
  version: number;
  /** What the order comes to; of the order of the world, which no `prepare` made, any amount. */
  total: { amount: number; currency: string };
}
const NONE: Spare = {
  of: { order: '', line: '' },
  order: '',
  line: '',
  version: 1,
  total: { amount: 14_133, currency: 'SEK' },
};
/** The order `prepare` made for the next call: a draft to place, and placed ones to close or cancel. */
let toPlace = NONE;
let toClose = NONE;
let toCancel = NONE;

/** The placed order `prepare` made to receive, and the receipts it made to post and to reverse. */
let toReceive = NONE;
interface SpareReceipt {
  /** The receipt, its line and the order line of A it stands in for. */
  of: { receipt: string; line: string; orderLine: string };
  id: string;
  line: string;
  orderLine: string;
  quantity: string;
}
const NO_RECEIPT: SpareReceipt = {
  of: { receipt: '', line: '', orderLine: '' },
  id: '',
  line: '',
  orderLine: '',
  quantity: '3',
};
let toPost = NO_RECEIPT;
let toReverse = NO_RECEIPT;

const receiptIn = (t: TenantIds, spare: SpareReceipt) =>
  t.purchaseReceiptId === spare.of.receipt ? spare.id : t.purchaseReceiptId;
const receiptLineIn = (t: TenantIds, spare: SpareReceipt) =>
  t.purchaseReceiptLineId === spare.of.line ? spare.line : t.purchaseReceiptLineId;
const orderIn = (t: TenantIds, spare: Spare) =>
  t.purchaseOrderId === spare.of.order ? spare.order : t.purchaseOrderId;
const lineIn = (t: TenantIds, spare: Spare) =>
  t.purchaseOrderLineId === spare.of.line ? spare.line : t.purchaseOrderLineId;

async function answered<T>(call: PrepareCall, path: string, input: unknown): Promise<T> {
  const res = (await call(path, input)) as { status: number; data?: unknown };
  if (res.status !== 200) {
    throw new Error(`${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  }
  return res.data as T;
}

/**
 * The day of a spare order. Not that of A's: a test of the same world may have closed its periods by
 * then (assistant/card.test.ts closes them all through February).
 */
const DAY = '2026-06-15';

/** A new draft order of `DAY` with one line, with what else a person set on A's. */
async function draftLike(call: PrepareCall, t: TenantIds): Promise<Spare> {
  const copied = async (type: string, id: string, keys: string[], more = {}) => {
    const typeId = objectOf('record_type', type).id;
    const row = await answered<{ values: Record<string, unknown> }>(call, 'records.get', {
      typeId,
      id,
    });
    const fields = keys.map((key) => objectOf('field', key, typeId).id);
    const values = Object.fromEntries(fields.map((field) => [field, row.values[field]]));
    return answered<{ id: string; version: number }>(call, 'records.create', {
      typeId,
      values: { ...values, ...more },
    });
  };
  const orderType = objectOf('record_type', 'purchase_order').id;
  const order = await copied(
    'purchase_order',
    t.purchaseOrderId,
    ['legal_entity', 'supplier', 'currency'],
    { [objectOf('field', 'order_date', orderType).id]: DAY },
  );
  const lineType = objectOf('record_type', 'purchase_order_line').id;
  const line = await copied(
    'purchase_order_line',
    t.purchaseOrderLineId,
    ['product', 'description', 'quantity', 'unit_price'],
    { [objectOf('field', 'order', lineType).id]: order.id },
  );
  // As a screen does: the total shown is the one that is sent.
  const { netTotal } = await answered<{ netTotal: Spare['total'] }>(
    call,
    'purchasing.orders.calculate',
    { id: order.id },
  );
  const of = { order: t.purchaseOrderId, line: t.purchaseOrderLineId };
  return { of, order: order.id, line: line.id, version: order.version, total: netTotal };
}

const place = ({ order, version, total }: Spare) => ({
  id: order,
  expectedVersion: version,
  commandId: newId(),
  expectedTotal: total,
});
async function placedLike(call: PrepareCall, t: TenantIds): Promise<Spare> {
  const draft = await draftLike(call, t);
  await answered(call, 'purchasing.orders.place', place(draft));
  return draft;
}

/** A receipt of an order of its own, as the product makes one: version 1 of a draft, dated today. */
async function receiptLike(call: PrepareCall, t: TenantIds): Promise<SpareReceipt> {
  const { order, line: orderLine } = await placedLike(call, t);
  const { id } = await answered<{ id: string }>(call, 'purchasing.receipts.fromOrder', {
    orderId: order,
    commandId: newId(),
  });
  const typeId = objectOf('record_type', 'purchase_receipt_line').id;
  const field = (key: string) => objectOf('field', key, typeId).id;
  const { rows } = await answered<{ rows: { id: string; values: Record<string, unknown> }[] }>(
    call,
    'records.list',
    {
      typeId,
      filter: { v: 1, root: { op: 'eq', left: { field: field('receipt') }, right: { value: id } } },
    },
  );
  const [line] = rows;
  if (line === undefined) throw new Error('the receipt has no line');
  return {
    of: {
      receipt: t.purchaseReceiptId,
      line: t.purchaseReceiptLineId,
      orderLine: t.purchaseOrderLineId,
    },
    id,
    line: line.id,
    orderLine,
    quantity: String(line.values[field('quantity')]),
  };
}
/** As a screen does: the lines shown are the ones that are sent. */
const post = ({ id, line, orderLine, quantity }: Omit<SpareReceipt, 'of'>) => ({
  id,
  expectedVersion: 1,
  commandId: newId(),
  expectedLines: [{ id: line, orderLineId: orderLine, quantity }],
});

export const procedures: ProcedureInputs = {
  'purchasing.orders.calculate': {
    input: (t) => ({ id: t.purchaseOrderId }),
    swap: { purchaseOrderId: 'purchaseOrderId' },
  },
  'purchasing.orders.place': {
    input: (t) => place({ ...toPlace, order: orderIn(t, toPlace) }),
    swap: { purchaseOrderId: 'purchaseOrderId' },
    prepare: async (call, t) => {
      toPlace = await draftLike(call, t);
    },
  },
  'purchasing.orders.close': {
    input: (t) => ({
      id: orderIn(t, toClose),
      commandId: newId(),
      lineIds: [lineIn(t, toClose)],
    }),
    swap: { purchaseOrderId: 'purchaseOrderId', purchaseOrderLineId: 'purchaseOrderLineId' },
    prepare: async (call, t) => {
      toClose = await placedLike(call, t);
    },
    // The world's own order is a draft, of which no line is looked at.
    prepareSwapped: true,
  },
  'purchasing.orders.cancel': {
    input: (t) => ({ id: orderIn(t, toCancel), commandId: newId() }),
    swap: { purchaseOrderId: 'purchaseOrderId' },
    prepare: async (call, t) => {
      toCancel = await placedLike(call, t);
    },
  },
  'purchasing.receipts.fromOrder': {
    input: (t) => ({ orderId: orderIn(t, toReceive), commandId: newId() }),
    swap: { purchaseOrderId: 'purchaseOrderId' },
    prepare: async (call, t) => {
      toReceive = await placedLike(call, t);
    },
    // B's order is a draft and B's receipt one of it: past the boundary each would be 422.
    swapRefusal: { purchaseOrderId: 404 },
  },
  'purchasing.receipts.post': {
    input: (t) =>
      post({
        id: receiptIn(t, toPost),
        line: receiptLineIn(t, toPost),
        orderLine:
          t.purchaseOrderLineId === toPost.of.orderLine ? toPost.orderLine : t.purchaseOrderLineId,
        quantity: toPost.quantity,
      }),
    swap: {
      purchaseReceiptId: 'purchaseReceiptId',
      purchaseReceiptLineId: 'purchaseReceiptLineId',
      purchaseOrderLineId: 'purchaseOrderLineId',
    },
    prepare: async (call, t) => {
      toPost = await receiptLike(call, t);
    },
    // For the lines of B: they are compared only for a receipt of A that could be posted.
    prepareSwapped: true,
    swapRefusal: { purchaseReceiptId: 404, purchaseReceiptLineId: 409, purchaseOrderLineId: 409 },
  },
  'purchasing.receipts.reverse': {
    input: (t) => ({ id: receiptIn(t, toReverse), commandId: newId() }),
    swap: { purchaseReceiptId: 'purchaseReceiptId' },
    prepare: async (call, t) => {
      toReverse = await receiptLike(call, t);
      await answered(call, 'purchasing.receipts.post', post(toReverse));
    },
    swapRefusal: { purchaseReceiptId: 404 },
  },
};
