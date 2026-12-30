// Goods receipts (design part 17, 4.3): a draft made from a placed order with what is still open on
// it, its posting, which counts the goods on the order's lines, and the reversal, which takes them
// off again. The arithmetic and its codes are `rules.ts`, the stock is `stock-hooks.ts`, the form of
// a command and what a caller is told of a refusal are those of `orders.ts`. Server only.
//
// LOCK ORDER, one for all of purchasing: the receipt, its orders in the order of their ids with
// their lines (`lockOrders`), the receipt's lines, the company, the number counter. A receipt that is
// being made stands after its order: nobody else can know it before the change ends.
import { ForbiddenError, type OutboxEvent } from '@erp/db';
import { localDay } from '@erp/money';
import type { FieldValue, Money, RecordRow, RecordStore, RecordTypeDef } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import {
  insertSystemRows,
  lockDocument,
  readChildren,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { assertPeriodOpen } from '../finance/periods.ts';
import { columns } from '../invoicing/context.ts';
import { InvoicingNotFound } from '../invoicing/errors.ts';
import { rowEvents } from '../invoicing/events.ts';
import { cellsOf } from '../invoicing/load.ts';
import { everyRow, storeOn, unfit, valuesByField } from '../invoicing/rows.ts';
import { entityIn } from '../money/entities.ts';
import {
  orderLineOf,
  type PurchasingContext,
  type PurchasingTypes,
  receiptLineOf,
  requirePurchasingTypes,
} from './context.ts';
import {
  assertStillMayPost,
  callerAs,
  carryOut,
  columnAt,
  command,
  countLines,
  forMember,
  hides,
  type LockedOrder,
  linesHidden,
  lockOrders,
  MAX_LINES,
  moved,
  NO_NUMBER,
  NO_RIGHT,
  NOTHING,
  numberIssues,
  type OrderCommand,
  type Outcome,
  ofDocument,
  type Rests,
  refuse,
  refused,
  rowsById,
  type Subject,
  stale,
  supplierOf,
  systemAs,
  type Told,
  unitIssues,
  writeStates,
} from './orders.ts';
import {
  afterReceipt,
  afterReversal,
  type Counters,
  openLines,
  orderStates,
  type ReceiptLine,
  receiptIssues,
  reversalIssues,
  type SeenLine,
  sameLines,
} from './rules.ts';
import { type PurchasingChangeCtx, receiptStock, reverseReceiptStock } from './stock-hooks.ts';

export const FROM_ORDER_ACTION = 'purchasing.receipt.create';
export const POST_RECEIPT_ACTION = 'purchasing.receipt.post';
export const REVERSE_RECEIPT_ACTION = 'purchasing.receipt.reverse';

export interface FromOrderInput {
  /** The placed order the goods belong to. */
  orderId: string;
  /** A lower-case UUID per action of a person: sent again, it answers the same receipt. */
  commandId: string;
}
export interface PostReceiptInput extends OrderCommand {
  /** The version of the receipt the caller saw. */
  expectedVersion: number;
  /**
   * The lines the caller was shown, all of them, each with its order line and quantity. A line
   * saved, added or removed by somebody else does not raise the version of the header, so this is
   * what tells that other goods would be counted. Not compared: the note and the position of a line,
   * and what the order line says of its goods. No member changes a line of a placed order, but the
   * product it names may have another name by then.
   */
  expectedLines?: readonly SeenLine[] | undefined;
  /** The rate of the order's currency to the company's; only the stock hook uses it. */
  exchangeRate?: string | undefined;
}

// ---------- what the caller is told ----------

/** The columns of the order and its lines that say what is open. */
const OPEN = {
  order: ['status', 'closed_at'],
  orderLine: ['order_id', 'quantity', 'received_quantity', 'cancelled_quantity', 'open_quantity'],
} as const;
/** The columns a posting and a reversal read, by type: a refusal may rest on any of them. */
const READ = {
  receipt: ['status', 'order_id', 'receipt_date', 'warehouse_id'],
  receiptLine: ['receipt_id', 'order_line_id', 'quantity'],
  order: OPEN.order,
  orderLine: [...OPEN.orderLine, 'invoiced_quantity'],
} as const;

/**
 * A refusal that only a receipt or an order in one state gets as far as tells that state, whatever it
 * says. So everything after `not_draft` rests on the state of the receipt too, and everything after
 * `order_not_open` on that of the order: lines that are others than they were shown, but not another
 * version. The id of the command is judged after the right on this receipt, which may be a rule about
 * its state.
 */
const restsOn = (issue: Parameters<Told['restsOn']>[0]): Rests | null => {
  const { code, path } = issue;
  if (code === 'stale_version' && path === 'expectedLines') {
    return { receipt: ['status'], order: OPEN.order };
  }
  const ofState = [
    'not_draft',
    'not_posted',
    'already_reversed',
    'stale_version',
    NO_RIGHT,
  ].includes(code);
  if (ofState || ['expectedLines', 'commandId'].includes(path)) return { receipt: ['status'] };
  if (code === 'unknown_order') return { receipt: ['status', 'order_id'] };
  const open: Rests = { receipt: ['status', 'order_id'], order: OPEN.order };
  // `showsHidden` and the configuration: nothing of a value.
  if (code === 'order_not_open' || code === NO_NUMBER) return open;
  if (code === 'hidden_field' && path === 'order') return open;
  // `hiddenGoods`: it names a line of the receipt and says that its goods are hidden, no more.
  if (code === 'hidden_field') return { ...open, receiptLine: ['receipt_id', 'order_line_id'] };
  const column = columnAt(issue);
  // Whether a period is closed is a matter of the order's company.
  const entity = code === 'period_locked' || code === 'unknown_entity' ? ['legal_entity_id'] : [];
  return {
    receipt: [...READ.receipt, column],
    receiptLine: [...READ.receiptLine, column],
    order: [...READ.order, column, ...entity],
    orderLine: [...READ.orderLine, column],
  };
};

/** The order the receipt `id` names, read as the system on `tx`; null without one. */
async function orderOf(
  tx: Parameters<typeof storeOn>[0],
  ctx: PurchasingContext,
  { receipt }: PurchasingTypes,
  id: string,
): Promise<string | null> {
  const [row] = await storeOn(tx, systemAs(ctx)).getMany(receipt.id, [id]);
  return row === undefined ? null : cellsOf(receipt, row).text('order_id');
}

const RECEIPT: Subject = {
  kind: 'receipt',
  restsOn,
  rowsHidden: async (tx, ctx, types, id, kinds) => {
    if (kinds.has('receiptLine') && (await linesHidden(tx, ctx, types, 'receiptLine', id))) {
      return true;
    }
    const order = kinds.has('order') ? await orderOf(tx, ctx, types, id) : null;
    if (order === null) return false;
    // A reversal asks nobody whether they may read the order.
    const mine = await storeOn(tx, callerAs(ctx)).getMany(types.order.id, [order]);
    if (mine.length === 0) return true;
    return kinds.has('orderLine') && linesHidden(tx, ctx, types, 'orderLine', order);
  },
};

/** Making a receipt: the caller reads the order, and what it takes over is judged by `seesOpen`. */
const FROM_ORDER: Told = {
  // The id of the command is judged before anything is asked of the order. Only an open order gets as
  // far as any other refusal, one of a right among them.
  restsOn: ({ path }) => (path === 'commandId' ? null : { order: OPEN.order }),
  rowsHidden: async () => false,
};

// ---------- the draft from an order ----------

/** Throws `order_not_open` unless goods may be received on the locked order. */
function assertOpen({ order }: PurchasingTypes, { status, header }: LockedOrder, path: string) {
  if (status !== 'posted' || cellsOf(order, header).text('closed_at') !== null) {
    throw refused(path, 'order_not_open');
  }
}

/** What a receipt takes over of its order, and what it is written into. */
const COPIED = {
  order: ['warehouse_id'],
  orderLine: ['order_id', 'position', 'open_quantity'],
  receipt: ['order_id', 'receipt_date', 'warehouse_id'],
  receiptLine: ['receipt_id', 'position', 'order_line_id', 'quantity'],
} as const;

/** Whether the caller may see every value a receipt takes over: none is left out in silence. */
async function seesOpen(
  c: PurchasingChangeCtx,
  ctx: PurchasingContext,
  types: PurchasingTypes,
  { header, lines }: LockedOrder,
): Promise<boolean> {
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const kinds = ['order', 'orderLine', 'receipt', 'receiptLine'] as const;
  if (kinds.some((kind) => hides(policy, types[kind], COPIED[kind]))) return false;
  return (await countLines(c.tx, callerAs(ctx), types, header.id)) === lines.length;
}

/**
 * `values` (by column) as a new row of `type` takes them. A field with a formula works its value out
 * itself, and what a field of the tenant does not take is refused at its column.
 */
function given(type: RecordTypeDef, values: Record<string, FieldValue | null>) {
  const ids = columns(type);
  const computed = new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));
  const taken = Object.fromEntries(
    Object.entries(values).filter(([column]) => !computed.has(ids[column] ?? '')),
  );
  refuse(unfit(type, taken));
  return { values: valuesByField(type, taken) };
}

/** Makes the draft of a receipt of the order `id` with a line for each of its lines still open. */
async function draft(
  c: PurchasingChangeCtx,
  ctx: PurchasingContext,
  types: PurchasingTypes,
  id: string,
  now: Date,
): Promise<Outcome> {
  const { order, orderLine, receipt, receiptLine } = types;
  const held = (await lockOrders(c, [id])).get(id);
  // Deleted, or out of the caller's sight by now.
  if (held === undefined || (await c.store.getMany(order.id, [id])).length === 0) {
    throw new InvoicingNotFound();
  }
  assertOpen(types, held, 'orderId');
  if (!(await seesOpen(c, ctx, types, held))) throw new ForbiddenError();
  const open = openLines(held.lines.map((row) => orderLineOf(row, types)));
  if (open.length === 0) throw refused('orderId', 'nothing_open');

  const cells = cellsOf(order, held.header);
  const entity = await entityIn(c.tx, cells.text('legal_entity_id') as string);
  if (entity === null) throw new Error(`purchase order ${id} has no legal entity`);
  // The store's own `create` would fill the day in; `insertSystemRows` gives no default.
  const header = given(receipt, {
    order_id: id,
    receipt_date: localDay(now, entity.timeZone),
    warehouse_id: cells.text('warehouse_id'),
  });
  const [made] = await insertSystemRows(c, receipt.id, [header]);
  if (made === undefined) throw new Error('the receipt was not made');
  const ordered = new Map(held.lines.map((row) => [row.id, cellsOf(orderLine, row)]));
  const lines = await insertSystemRows(
    c,
    receiptLine.id,
    open.map(({ id: line, quantity }) =>
      given(receiptLine, {
        receipt_id: made,
        position: ordered.get(line)?.number('position') ?? null,
        order_line_id: line,
        quantity,
      }),
    ),
  );
  // The caller's rule for `create`, on the rows as they were written.
  const creatable: Pick<RecordStore, 'list'> = {
    list: (query) => c.store.list({ ...query, action: 'create' }),
  };
  const theirs = await everyRow(creatable, receiptLine, ofDocument(types, 'receiptLine', made));
  if (theirs.length !== lines.length || !(await c.store.allows(receipt.id, 'create', made))) {
    throw new ForbiddenError();
  }
  const created = ({ id: typeId }: RecordTypeDef, rows: readonly string[]) =>
    rowEvents(
      [],
      rows.map((row) => ({ typeId, id: row, version: 1 })),
    );
  return {
    // Nothing of the order changed; the values of the draft are in its own history.
    before: held.header,
    after: held.header,
    made: { typeId: receipt.id, id: made, version: 1 },
    events: [...created(receipt, [made]), ...created(receiptLine, lines)],
  };
}

/**
 * Makes the draft of a receipt with everything still open on the placed order `orderId`, and answers
 * its id; the same command again answers the same id, whatever became of the draft.
 * `InvoicingNotFound` for an order the caller may not read; `ForbiddenError` without the right to
 * create the receipt or one of its lines, or to see all it takes over; `ValidationError` at `orderId`
 * for an order that is `order_not_open` or has `nothing_open`, and `hidden_field` in place of all that
 * only an open order gets as far as, for who may not see its state.
 */
export async function receiptFromOrder(
  ctx: PurchasingContext,
  { orderId, commandId }: FromOrderInput,
  now: Date = new Date(),
): Promise<{ id: string }> {
  const types = requirePurchasingTypes(ctx.schema);
  const [row] = await ctx.store.getMany(types.order.id, [orderId]);
  if (row === undefined) throw new InvoicingNotFound();
  const { id } = row;
  for (const type of [types.receipt, types.receiptLine]) {
    if (!(await ctx.store.allows(type.id, 'create'))) throw new ForbiddenError();
  }
  try {
    const made = await carryOut(ctx, types, FROM_ORDER_ACTION, { id, commandId }, (c) =>
      draft(c, ctx, types, id, now),
    );
    return { id: made };
  } catch (error) {
    throw await forMember(ctx, types, FROM_ORDER, id, error, 'orderId');
  }
}

// ---------- posting and reversing ----------

/** The receipt `id`, locked, when the caller may post it as it stands now. */
async function lockReceipt(c: PurchasingChangeCtx, { receipt }: PurchasingTypes, id: string) {
  const locked = await lockDocument(c, receipt.id, id);
  if (locked === null) throw new InvoicingNotFound();
  await assertStillMayPost(c.store, receipt, id);
  const { status, ...header } = locked;
  return { status, header, order: cellsOf(receipt, header).text('order_id') };
}

/** The lines of a receipt, locked, as they are stored and as the rules take them. */
async function linesOf(c: PurchasingChangeCtx, types: PurchasingTypes, id: string) {
  const { receiptLine } = types;
  const rows = await readChildren(c, receiptLine.id, columns(receiptLine).receipt_id as string, id);
  return { rows, plain: rows.map((row) => receiptLineOf(row, types)) };
}

/** What the caller's own store said of the order before the change. */
interface Found {
  order: string | null;
  readable: boolean;
}
async function foundOf(ctx: PurchasingContext, types: PurchasingTypes, id: string): Promise<Found> {
  const order = await ctx.db.read((tx) => orderOf(tx, ctx, types, id));
  if (order === null) return { order, readable: false };
  return { order, readable: (await ctx.store.getMany(types.order.id, [order])).length > 0 };
}

/** What the values of a stock hook, minor units of the company's currency, are written as. */
async function moneyOf(
  c: PurchasingChangeCtx,
  entityId: string,
  values: ReadonlyMap<string, number>,
): Promise<Map<string, Money>> {
  if (values.size === 0) return new Map();
  const entity = await entityIn(c.tx, entityId);
  if (entity === null) throw new Error(`no legal entity ${entityId}`);
  const { baseCurrency: currency } = entity;
  return new Map([...values].map(([line, amount]) => [line, { amount, currency }]));
}

/** What the goods received on each order line are worth once `values` came in (1) or went out (-1). */
function worthAfter(
  { orderLine }: PurchasingTypes,
  orderLines: readonly RecordRow[],
  lines: readonly ReceiptLine[],
  values: ReadonlyMap<string, Money>,
  sign: 1 | -1,
): Map<string, Money> {
  const stored = new Map(orderLines.map((row) => [row.id, cellsOf(orderLine, row)]));
  return new Map(
    lines.flatMap(({ id, orderLineId }): [string, Money][] => {
      const value = values.get(id);
      if (value === undefined || orderLineId === null) return [];
      const was = stored.get(orderLineId)?.money('received_value_base')?.amount ?? 0;
      return [[orderLineId, { ...value, amount: was + sign * value.amount }]];
    }),
  );
}

/** Writes the new counters of the order and its states, and answers the events of these rows. */
async function countOnOrder(
  c: PurchasingChangeCtx,
  types: PurchasingTypes,
  held: LockedOrder,
  changed: ReadonlyMap<string, Counters>,
  worth: ReadonlyMap<string, Money>,
): Promise<OutboxEvent[]> {
  const plain = held.lines.map((row) => orderLineOf(row, types));
  const { receiptState, invoiceState } = orderStates(plain, changed);
  const states = { receipt_state: receiptState, invoice_state: invoiceState };
  return (await writeStates(c, types, held, changed, states, worth)).events;
}

/** The columns a posting judged the receipt by, which its own writes must not move. */
const FIXED = {
  receipt: ['order_id', 'receipt_date', 'warehouse_id'],
  receiptLine: ['order_line_id', 'quantity'],
} as const;

/** What a posting copies of an order line onto the receipt line, by column. */
const GOODS = ['product_id', 'description', 'unit'] as const;

/**
 * The lines whose goods the caller may not see: a posting would copy them to where they can read
 * them. Every line when a copied column is hidden from them, on the order line or on the receipt
 * line. Otherwise, when a line of the order is, every line that names none of those they see: whether
 * the one it names is hidden or is no line of the order is not told.
 */
async function hiddenGoods(
  c: PurchasingChangeCtx,
  ctx: PurchasingContext,
  { orderLine, receiptLine }: PurchasingTypes,
  held: LockedOrder,
  lines: readonly ReceiptLine[],
): Promise<Parameters<typeof refuse>[0]> {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const at = ({ id }: ReceiptLine) => ({ path: `lines.${id}.order_line`, code: 'hidden_field' });
  if ([orderLine, receiptLine].some((type) => hides(policy, type, GOODS))) return lines.map(at);
  const ids = held.lines.map((row) => row.id);
  const shown = await rowsById(c.store, orderLine.id, ids);
  if (shown.size === ids.length) return [];
  return lines.filter((line) => !shown.has(line.orderLineId ?? '')).map(at);
}

/** What a posting copies of the order onto the receipt, by column. */
const HEADER = ['legal_entity_id', 'supplier_id'] as const;

/** Whether a posting would show the caller a value on the receipt that is hidden on the order. */
function showsHidden(ctx: PurchasingContext, { order, receipt }: PurchasingTypes): boolean {
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  return HEADER.some(
    (column) => hides(policy, order, [column]) && !hides(policy, receipt, [column]),
  );
}

/** Whether a line of the receipt `id`, or what and how much it receives, is kept from the caller. */
async function expectedHidden(
  c: PurchasingChangeCtx,
  ctx: PurchasingContext,
  types: PurchasingTypes,
  id: string,
): Promise<boolean> {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  return (
    hides(policy, types.receiptLine, READ.receiptLine) ||
    linesHidden(c.tx, ctx, types, 'receiptLine', id)
  );
}

async function post(
  c: PurchasingChangeCtx,
  ctx: PurchasingContext,
  types: PurchasingTypes,
  id: string,
  { expectedVersion, expectedLines, exchangeRate }: PostReceiptInput,
  found: Found,
): Promise<Outcome> {
  const { order, orderLine, receipt, receiptLine } = types;
  const { status, header: before, order: orderId } = await lockReceipt(c, types, id);
  if (status !== 'draft') throw refused('id', 'not_draft');
  if (before.version !== expectedVersion) throw stale();
  // Before anything is compared, so right and wrong lines get one answer.
  if (expectedLines !== undefined && (await expectedHidden(c, ctx, types, id))) {
    throw refused('expectedLines', 'hidden_field');
  }
  // An order nobody asked the caller's store about takes no goods.
  if (orderId !== found.order) throw stale();
  const held =
    orderId !== null && found.readable ? (await lockOrders(c, [orderId])).get(orderId) : undefined;
  // Deleted, or out of the caller's sight by now.
  const seen = held === undefined ? [] : await c.store.getMany(order.id, [held.header.id]);
  if (orderId === null || held === undefined || seen.length === 0) {
    throw refused('order', 'unknown_order');
  }
  assertOpen(types, held, 'order');
  // Asked first, for `readChildren` throws above `MAX_LINES`.
  if ((await countLines(c.tx, systemAs(c), types, id, 'receiptLine')) > MAX_LINES) {
    throw refused('lines', 'too_many_lines');
  }
  const { rows, plain } = await linesOf(c, types, id);
  // Before anything is compared, so the answer is the same whatever the values are.
  refuse(await hiddenGoods(c, ctx, types, held, plain));
  if (showsHidden(ctx, types)) throw refused('order', 'hidden_field');
  const cells = cellsOf(receipt, before);
  refuse(await unitIssues(c.tx, 'warehouse', cells.text('warehouse_id')));
  const date = cells.text('receipt_date');
  const orderLines = held.lines.map((row) => orderLineOf(row, types));
  refuse(receiptIssues(date, plain, orderLines));
  const lineOf = new Map(held.lines.map((row) => [row.id, row]));
  const copies = plain.map((line) => {
    const source = cellsOf(orderLine, lineOf.get(line.orderLineId ?? '') as RecordRow);
    const values = {
      product_id: source.text('product_id'),
      description: source.text('description'),
      unit: source.text('unit'),
    };
    return { id: line.id, values };
  });
  refuse(
    copies.flatMap((copy) =>
      unfit(receiptLine, copy.values).map(({ path, code }) => ({
        path: `lines.${copy.id}.${path}`,
        code,
      })),
    ),
  );
  refuse(numberIssues(receipt));
  // Not the goods the caller was shown; it is not said which they are.
  if (expectedLines !== undefined && !sameLines(expectedLines, plain)) throw stale('expectedLines');
  const entityId = cellsOf(order, held.header).text('legal_entity_id') as string;
  await assertPeriodOpen(c.tx, entityId, 'purchases', date as string, 'receipt_date');

  // The number is counted by the company, and by the stored row.
  const copied = { legal_entity_id: entityId, supplier_id: supplierOf(types, held.header) };
  const named = await writeSystemColumns(c, receipt.id, id, valuesByField(receipt, copied));
  const stands = (after: RecordRow): RecordRow => {
    const conflict = moved(receipt, FIXED.receipt, before, after);
    if (conflict !== undefined) throw refused(conflict, 'formula_conflict');
    return after;
  };
  const number = await takePostingNumber(c, receipt.id, stands(named));
  const stock = await receiptStock(c, {
    receipt: named,
    lines: rows,
    orderLines: lineOf,
    order: held.header,
    number: number.value,
    ...(exchangeRate === undefined ? {} : { exchangeRate }),
  });

  const values = await moneyOf(c, entityId, stock.values);
  const written = await writeSystemRows(
    c,
    receiptLine.id,
    copies.map((copy) => {
      const value = values.get(copy.id);
      const line = { ...copy.values, ...(value === undefined ? {} : { stock_value: value }) };
      return { id: copy.id, values: valuesByField(receiptLine, line) };
    }),
  );
  const now = new Map(written.map((row) => [row.id, row]));
  if (rows.some((row) => moved(receiptLine, FIXED.receiptLine, row, now.get(row.id) ?? row))) {
    throw refused('lines', 'formula_conflict');
  }
  const counted = await countOnOrder(
    c,
    types,
    held,
    afterReceipt(orderLines, plain),
    worthAfter(types, held.lines, plain, values, 1),
  );
  const after = stands(
    await writeSystemColumns(c, receipt.id, id, {
      ...valuesByField(receipt, {
        status: 'posted',
        stock_move_id: stock.moveId,
        posted_at: new Date().toISOString(),
        posted_by: c.actor.userId,
      }),
      [number.fieldId]: number.value,
    }),
  );
  return {
    before,
    after,
    events: [
      ...rowEvents(rows, written),
      ...counted,
      // Two writes of the header are two versions of it.
      ...rowEvents([before], [named]),
      ...rowEvents([named], [after]),
      {
        topic: 'purchasing.receipt.posted',
        payload: { typeId: receipt.id, id, orderId, legalEntityId: entityId },
      },
      ...stock.events,
    ],
  };
}

/**
 * Posts the draft `id` for a member, or refuses and changes nothing; answers the receipt as they may
 * see it. `InvoicingNotFound` for a receipt they may not read, `ForbiddenError` without the right
 * `post` on it, `InvoicingConflict` when it is not the version they saw or has other lines, order
 * lines or quantities than they were shown (when they name them), `ValidationError` for everything
 * that stands against it: `unknown_order` when its order is gone or they may not read it,
 * `hidden_field` at a line whose goods they may not see, or at `order` when the receipt would show
 * them its company or supplier, `over_receipt` with what is still `available`, and the rest of
 * `receiptIssues`. From whom the status of the receipt is hidden, they are masked as for
 * `placeOrder`; so is what only an open order gets as far as, where the state of the order is hidden.
 */
export const postReceipt = (ctx: PurchasingContext, input: PostReceiptInput): Promise<RecordRow> =>
  command(
    ctx,
    RECEIPT,
    POST_RECEIPT_ACTION,
    input,
    (types, id) => foundOf(ctx, types, id),
    (c, types, id, found) => post(c, ctx, types, id, input, found),
  );

async function reverse(c: PurchasingChangeCtx, types: PurchasingTypes, id: string) {
  const { order, receipt } = types;
  const { status, header: before, order: orderId } = await lockReceipt(c, types, id);
  if (status === 'draft') throw refused('id', 'not_posted');
  if (status === 'reversed') throw refused('id', 'already_reversed');
  const held = (await lockOrders(c, orderId === null ? [] : [orderId])).get(orderId ?? '');
  // An order with a posted receipt is never cancelled (`has_receipts`) and never deleted.
  if (orderId === null || held?.status !== 'posted') {
    throw new Error(`the posted receipt ${id} has no placed order`);
  }
  const { rows, plain } = await linesOf(c, types, id);
  const orderLines = held.lines.map((row) => orderLineOf(row, types));
  refuse(reversalIssues(orderLines, plain));

  const stock = await reverseReceiptStock(c, { receipt: before, lines: rows });
  const cells = cellsOf(order, held.header);
  const values = await moneyOf(c, cells.text('legal_entity_id') as string, stock.values);
  const counted = await countOnOrder(
    c,
    types,
    held,
    afterReversal(orderLines, plain, cells.text('closed_at') !== null),
    worthAfter(types, held.lines, plain, values, -1),
  );
  const state = {
    status: 'reversed',
    reversed_at: new Date().toISOString(),
    reversed_by: c.actor.userId,
  };
  const after = await writeSystemColumns(c, receipt.id, id, valuesByField(receipt, state));
  return {
    before,
    after,
    events: [
      ...counted,
      ...rowEvents([before], [after]),
      { topic: 'purchasing.receipt.reversed', payload: { id, orderId } },
      ...stock.events,
    ],
  };
}

/**
 * Reverses the posted receipt `id`: its goods are open on the order again, or cancelled when the
 * order was closed. It keeps its number and its lines. No period is asked for: the counters have no
 * date, and a stock move of the reversal has its own. Refusals as `postReceipt`, with `not_posted`,
 * `already_reversed`, and `already_invoiced` with what is `available`.
 */
export const reverseReceipt = (ctx: PurchasingContext, input: OrderCommand): Promise<RecordRow> =>
  command(ctx, RECEIPT, REVERSE_RECEIPT_ACTION, input, NOTHING, reverse);
