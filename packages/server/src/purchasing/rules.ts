// The pure rules of purchase orders and receipts (design part 17, section 4.3): every refusal and
// every new counter that needs no database. Plain values in, plain values out; no argument is
// changed and issues come in the order of the lines given. Quantities are the records' JS numbers,
// read by `parseQty`; the receipt and state arithmetic is `@erp/purchasing`'s.

import { CURRENCY_CODES } from '@erp/money';
import {
  checkReceipt,
  checkReceiptReversal,
  closeLine,
  invoiceStateOf,
  type LineQty,
  openQuantity,
  receiptStateOf,
} from '@erp/purchasing';
import type { Money } from '@erp/records';
import { formatQty, parseQty, qtyToNumber, StockMathError } from '@erp/stock';
import { lineNet, TaxCalcError, toDecimalString } from '@erp/tax';

/** The state of an order header; `@erp/purchasing` exports it only as this return type. */
type LineState = ReturnType<typeof receiptStateOf>;

export interface OrderHeader {
  currency: string | null;
  orderDate: string | null;
}
export interface OrderLine {
  id: string;
  description: string | null;
  quantity: number | null;
  unitPrice: Money | null;
  discountPercent: number | null;
  received: number | null;
  invoiced: number | null;
  cancelled: number | null;
}
export interface ReceiptLine {
  id: string;
  orderLineId: string | null;
  quantity: number | null;
}
export interface Issue {
  path: string;
  code: string;
  available?: string;
}
export interface LineIssue {
  field: 'quantity' | 'unit_price' | 'discount_percent';
  code: string;
}
export interface Counters {
  received: number;
  cancelled: number;
  open: number;
}

/** The code of a `StockMathError`; any other error goes on. */
function quantityCode(error: unknown): string {
  if (error instanceof StockMathError) return error.code;
  throw error;
}

/** Why `quantity` is no quantity of a line, or `null`. Never throws. */
function quantityIssue(quantity: number | null): string | null {
  if (quantity === null || quantity <= 0) return 'quantity_positive';
  try {
    parseQty(quantity);
    return null;
  } catch (error) {
    return quantityCode(error);
  }
}

const refused = (field: LineIssue['field'], code: string) => ({
  net: null,
  issue: { field, code },
});

/** `orderLineNet`; `matchCurrency` false leaves out `currency_mix` (the header has no currency). */
function judgeLine(
  line: OrderLine,
  currency: string | null,
  matchCurrency: boolean,
): { net: Money | null; issue: LineIssue | null } {
  const { quantity, unitPrice } = line;
  const quantityRefusal = quantityIssue(quantity);
  if (quantity === null || quantityRefusal !== null) {
    return refused('quantity', quantityRefusal ?? 'quantity_positive');
  }
  if (unitPrice === null) return refused('unit_price', 'required');
  if (matchCurrency && unitPrice.currency !== currency) {
    return refused('unit_price', 'currency_mix');
  }
  if (!Number.isSafeInteger(unitPrice.amount)) return refused('unit_price', 'out_of_range');
  const discount = line.discountPercent ?? 0;
  if (!(discount >= 0 && discount <= 100)) return refused('discount_percent', 'out_of_range');
  if (toDecimalString(discount, 4) === null) return refused('discount_percent', 'too_precise');
  try {
    const amount = lineNet({ quantity, unitPrice: unitPrice.amount, discountPercent: discount });
    return { net: { amount, currency: unitPrice.currency }, issue: null };
  } catch (error) {
    if (error instanceof TaxCalcError) return refused('quantity', 'out_of_range');
    throw error;
  }
}

/** The net of an order line in the header's currency, or why it has none. Never throws. */
export function orderLineNet(
  line: OrderLine,
  currency: string | null,
): { net: Money | null; issue: LineIssue | null } {
  return judgeLine(line, currency, true);
}

/** The nets of the lines and their sum (`orders.calculate`). Never throws. */
export function orderTotals(
  header: Pick<OrderHeader, 'currency'>,
  lines: readonly OrderLine[],
): {
  lines: { id: string; net: Money | null; issue: string | null }[];
  netTotal: Money | null;
  issues: Issue[];
} {
  const issues: Issue[] = [];
  let sum = 0n;
  const out = lines.map((line) => {
    const { net, issue } = orderLineNet(line, header.currency);
    if (net !== null) sum += BigInt(net.amount);
    if (issue !== null) issues.push({ path: `lines.${line.id}.${issue.field}`, code: issue.code });
    return { id: line.id, net, issue: issue?.code ?? null };
  });
  if (header.currency === null) return { lines: out, netTotal: null, issues };
  const amount = Number(sum);
  if (!Number.isSafeInteger(amount)) {
    issues.push({ path: 'net_total', code: 'out_of_range' });
    return { lines: out, netTotal: null, issues };
  }
  return { lines: out, netTotal: { amount, currency: header.currency }, issues };
}

/** Every refusal of placing an order that needs no database. Never throws. */
export function placeIssues(header: OrderHeader, lines: readonly OrderLine[]): Issue[] {
  const issues: Issue[] = [];
  if (lines.length === 0) issues.push({ path: 'lines', code: 'no_lines' });
  if (!header.orderDate) issues.push({ path: 'order_date', code: 'order_date_required' });
  const { currency } = header;
  const known = currency !== null && CURRENCY_CODES.includes(currency);
  if (!known) issues.push({ path: 'currency', code: 'currency_required' });
  for (const line of lines) {
    if (!line.description?.trim()) {
      issues.push({ path: `lines.${line.id}.description`, code: 'required' });
    }
    const { issue } = judgeLine(line, currency, known);
    if (issue !== null) issues.push({ path: `lines.${line.id}.${issue.field}`, code: issue.code });
  }
  if (known) {
    issues.push(...orderTotals(header, lines).issues.filter((i) => i.path === 'net_total'));
  }
  return issues;
}

/**
 * The quantities of a stored order line; an empty number is 0. Reads a locked row
 * (`numeric(15,6)`), so it lets `StockMathError` through.
 */
export function lineQty(line: OrderLine): LineQty {
  return {
    ordered: parseQty(line.quantity ?? 0),
    cancelled: parseQty(line.cancelled ?? 0),
    received: parseQty(line.received ?? 0),
    invoiced: parseQty(line.invoiced ?? 0),
  };
}

/**
 * The lines on which something may still be received, with that quantity: worked out from the
 * counters, never read from the stored one. Reads locked rows: `StockMathError` goes through.
 */
export function openLines(orderLines: readonly OrderLine[]): { id: string; quantity: number }[] {
  return orderLines.flatMap((line) => {
    const open = openQuantity(lineQty(line));
    return open > 0n ? [{ id: line.id, quantity: qtyToNumber(open) }] : [];
  });
}

function byId(orderLines: readonly OrderLine[]): Map<string, OrderLine> {
  return new Map(orderLines.map((line) => [line.id, line]));
}

/** Every refusal of posting a receipt that needs no database. Never throws. */
export function receiptIssues(
  receiptDate: string | null,
  receiptLines: readonly ReceiptLine[],
  orderLines: readonly OrderLine[],
): Issue[] {
  const issues: Issue[] = [];
  if (!receiptDate) issues.push({ path: 'receipt_date', code: 'receipt_date_required' });
  if (receiptLines.length === 0) issues.push({ path: 'lines', code: 'no_lines' });
  const known = byId(orderLines);
  const seen = new Set<string>();
  for (const line of receiptLines) {
    const at = `lines.${line.id}`;
    const orderLine = line.orderLineId === null ? undefined : known.get(line.orderLineId);
    if (orderLine === undefined) {
      issues.push({ path: `${at}.order_line`, code: 'order_line_mismatch' });
      continue;
    }
    if (seen.has(orderLine.id)) {
      issues.push({ path: `${at}.order_line`, code: 'duplicate_line' });
      continue;
    }
    seen.add(orderLine.id);
    const path = `${at}.quantity`;
    const code = quantityIssue(line.quantity);
    if (code !== null && code !== 'quantity_positive') {
      issues.push({ path, code });
      continue;
    }
    try {
      // `quantity_positive` is checked as 0: the refusal then carries what may be received.
      const qty = code === null ? parseQty(line.quantity as number) : 0n;
      const check = checkReceipt(lineQty(orderLine), qty);
      if (!check.ok) {
        issues.push({ path, code: check.code, available: formatQty(check.available) });
      }
    } catch (error) {
      issues.push({ path, code: quantityCode(error) });
    }
  }
  return issues;
}

/** A line of a receipt as a caller was shown it. */
export interface SeenLine {
  id: string;
  /** The line of the order whose goods it receives. */
  orderLineId: string;
  quantity: string;
}

/**
 * Whether `seen` names exactly `lines`, each once, for the same line of the order and with the same
 * quantity (`1.50` is 1.5). An id may be sent in capitals.
 */
export function sameLines(seen: readonly SeenLine[], lines: readonly ReceiptLine[]): boolean {
  const shown = new Map(seen.map((line) => [line.id.toLowerCase(), line]));
  if (seen.length !== lines.length || shown.size !== lines.length) return false;
  return lines.every(({ id, orderLineId, quantity }) => {
    const line = shown.get(id);
    if (line === undefined || quantity === null) return false;
    if (line.orderLineId.toLowerCase() !== orderLineId) return false;
    return parseQty(line.quantity) === parseQty(quantity);
  });
}

function countersOf(l: LineQty): Counters {
  return {
    received: qtyToNumber(l.received),
    cancelled: qtyToNumber(l.cancelled),
    open: qtyToNumber(openQuantity(l)),
  };
}

/** The order line of a receipt line that the matching `…Issues` already accepted. */
function acceptedLine(known: Map<string, OrderLine>, line: ReceiptLine): OrderLine {
  const orderLine = line.orderLineId === null ? undefined : known.get(line.orderLineId);
  if (orderLine === undefined) throw new Error(`receipt line ${line.id}: not a line of the order`);
  return orderLine;
}

/**
 * The counters of every order line a receipt touches, by order line id. Call it only after
 * `receiptIssues` answered none. Reads locked rows: `StockMathError` and `PurchaseMathError` go
 * through.
 */
export function afterReceipt(
  orderLines: readonly OrderLine[],
  receiptLines: readonly ReceiptLine[],
): Map<string, Counters> {
  const known = byId(orderLines);
  const changed = new Map<string, Counters>();
  for (const line of receiptLines) {
    const orderLine = acceptedLine(known, line);
    const check = checkReceipt(lineQty(orderLine), parseQty(line.quantity as number));
    if (!check.ok) throw new Error(`receipt line ${line.id}: ${check.code}`);
    changed.set(orderLine.id, countersOf(check.after));
  }
  return changed;
}

/**
 * Every refusal of reversing a receipt that needs no database. Never throws. A line invoiced beyond
 * what was received (one that is no stock line may be) has nothing that may be reversed: `available`
 * is then 0, never less.
 */
export function reversalIssues(
  orderLines: readonly OrderLine[],
  receiptLines: readonly ReceiptLine[],
): Issue[] {
  const issues: Issue[] = [];
  const known = byId(orderLines);
  for (const line of receiptLines) {
    const at = `lines.${line.id}`;
    const orderLine = line.orderLineId === null ? undefined : known.get(line.orderLineId);
    if (orderLine === undefined) {
      issues.push({ path: `${at}.order_line`, code: 'order_line_mismatch' });
      continue;
    }
    const path = `${at}.quantity`;
    const code = quantityIssue(line.quantity);
    if (code !== null) {
      issues.push({ path, code });
      continue;
    }
    try {
      const check = checkReceiptReversal(lineQty(orderLine), parseQty(line.quantity as number));
      if (!check.ok) {
        const available = check.available < 0n ? 0n : check.available;
        issues.push({ path, code: check.code, available: formatQty(available) });
      }
    } catch (error) {
      issues.push({ path, code: quantityCode(error) });
    }
  }
  return issues;
}

/**
 * The counters of every order line a reversal touches. On a closed order what comes back is
 * cancelled, else it is open again. Call it only after `reversalIssues` answered none. Reads
 * locked rows: `StockMathError` and `PurchaseMathError` go through.
 */
export function afterReversal(
  orderLines: readonly OrderLine[],
  receiptLines: readonly ReceiptLine[],
  orderClosed: boolean,
): Map<string, Counters> {
  const known = byId(orderLines);
  const changed = new Map<string, Counters>();
  for (const line of receiptLines) {
    const orderLine = acceptedLine(known, line);
    const check = checkReceiptReversal(lineQty(orderLine), parseQty(line.quantity as number));
    if (!check.ok) throw new Error(`receipt line ${line.id}: ${check.code}`);
    changed.set(orderLine.id, countersOf(orderClosed ? closeLine(check.after) : check.after));
  }
  return changed;
}

/**
 * Closes all lines, or the named ones: the counters of those with something open. Ids that are no
 * line give their places in `lineIds` instead. Reads locked rows: `StockMathError` goes through.
 */
export function afterClose(
  orderLines: readonly OrderLine[],
  lineIds?: readonly string[],
): { changed: Map<string, Counters> } | { unknown: number[] } {
  const known = byId(orderLines);
  const unknown = (lineIds ?? []).flatMap((id, i) => (known.has(id) ? [] : [i]));
  if (unknown.length > 0) return { unknown };
  const named = lineIds === undefined ? undefined : new Set(lineIds);
  const changed = new Map<string, Counters>();
  for (const line of orderLines) {
    if (named !== undefined && !named.has(line.id)) continue;
    const qty = lineQty(line);
    if (openQuantity(qty) > 0n) changed.set(line.id, countersOf(closeLine(qty)));
  }
  return { changed };
}

/**
 * Cancels an order nothing was received or invoiced on. Reads locked rows: `StockMathError` goes
 * through.
 */
export function afterCancel(
  orderLines: readonly OrderLine[],
): { changed: Map<string, Counters> } | { refused: 'has_receipts' | 'has_invoices' } {
  const quantities = orderLines.map((line) => ({ id: line.id, qty: lineQty(line) }));
  if (quantities.some(({ qty }) => qty.received !== 0n)) return { refused: 'has_receipts' };
  if (quantities.some(({ qty }) => qty.invoiced !== 0n)) return { refused: 'has_invoices' };
  // With nothing received, closing a line cancels its whole quantity.
  return { changed: new Map(quantities.map(({ id, qty }) => [id, countersOf(closeLine(qty))])) };
}

/**
 * The states of the order with the counters of `changed` in place of the stored ones. Reads locked
 * rows: `StockMathError` goes through.
 */
export function orderStates(
  orderLines: readonly OrderLine[],
  changed?: ReadonlyMap<string, Counters>,
): { receiptState: LineState; invoiceState: LineState; allClosed: boolean } {
  const lines = orderLines.map((line) => {
    const counters = changed?.get(line.id);
    return lineQty(
      counters === undefined
        ? line
        : { ...line, received: counters.received, cancelled: counters.cancelled },
    );
  });
  return {
    receiptState: receiptStateOf(lines),
    invoiceState: invoiceStateOf(lines),
    allClosed: lines.every((l) => openQuantity(l) === 0n),
  };
}
