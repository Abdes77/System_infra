// What a purchase order comes to (design part 17, 4.2 and 4.3): `purchasing.orders.calculate`, for
// one caller and through their own store, and the figures of a draft, which the job
// `purchasing.recalc` stores with the same function, so that the two never tell two stories. Nothing
// is written here. Server only.
import { ForbiddenError } from '@erp/db';
import type { RecordRow, SchemaView } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { inOrder, MAX_LINES } from '../invoicing/compute.ts';
import { columns } from '../invoicing/context.ts';
import { InvoicingNotFound } from '../invoicing/errors.ts';
import { cellsOf, hiddenOf } from '../invoicing/load.ts';
import { everyRow } from '../invoicing/rows.ts';
import {
  orderHeaderOf,
  orderLineOf,
  type PurchasingContext,
  type PurchasingTypes,
  requirePurchasingTypes,
} from './context.ts';
import { type Issue, orderTotals } from './rules.ts';
import { unstoredIssues } from './unstored.ts';

/** The nets of the lines, by position and then id, their sum, and what stands against them. */
export type OrderFigures = ReturnType<typeof orderTotals>;

/** The most lines an order may have, as an invoice: `readChildren` reads no more. */
export { MAX_LINES };

/** Figures that are not given at all, for the reasons `issues`. */
const none = (lines: readonly RecordRow[], issues: Issue[]): OrderFigures => ({
  lines: lines.map(({ id }) => ({ id, net: null, issue: issues[0]?.code ?? null })),
  netTotal: null,
  issues,
});

/**
 * The figures of the draft `header` with all its lines, read whole: `orderTotals`, but none at all
 * when a value they rest on is in no row, or above `MAX_LINES` lines.
 */
export function draftFigures(
  schema: SchemaView,
  types: PurchasingTypes,
  header: RecordRow,
  lines: readonly RecordRow[],
): OrderFigures {
  if (lines.length > MAX_LINES) return none([], [{ path: 'lines', code: 'too_many_lines' }]);
  const unstored = unstoredIssues(schema, types);
  if (unstored.length > 0) return none(lines, unstored);
  const ofLines = lines.map((row) => orderLineOf(row, types));
  return orderTotals(orderHeaderOf(header, types), ofLines);
}

/** The figures a placed order was placed with. */
function storedFigures(
  types: PurchasingTypes,
  header: RecordRow,
  lines: readonly RecordRow[],
): OrderFigures {
  return {
    lines: lines.map((row) => ({
      id: row.id,
      net: cellsOf(types.orderLine, row).money('net_amount'),
      issue: null,
    })),
    netTotal: cellsOf(types.order, header).money('net_total'),
    issues: [],
  };
}

/**
 * The columns the answer is made of, read or shown. A caller who may not see one of them gets no
 * answer: a hidden figure is not computed anew, a figure tells the hidden value behind it, and a
 * hidden value taken as empty would give figures that are wrong.
 */
const NEEDED: Record<'order' | 'orderLine', readonly string[]> = {
  order: ['status', 'currency', 'net_total'],
  orderLine: ['order_id', 'position', 'quantity', 'unit_price', 'discount_percent', 'net_amount'],
};

/** Throws `ForbiddenError` unless the caller may read both types and every needed column. */
function assertVisible(ctx: PurchasingContext, types: PurchasingTypes): void {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  for (const key of ['order', 'orderLine'] as const) {
    const type = types[key];
    const hidden = hiddenOf(policy, type);
    const fields = columns(type);
    const readable = (policy.types[type.id] ?? policy.all)?.read.allow === true;
    if (!readable || NEEDED[key].some((column) => hidden.has(fields[column] ?? ''))) {
      throw new ForbiddenError();
    }
  }
}

/** The lines of the order `id` the caller may read, by position (none last) and then id. */
async function linesOf(
  { store }: PurchasingContext,
  { orderLine }: PurchasingTypes,
  id: string,
): Promise<RecordRow[]> {
  const rows = await everyRow(store, orderLine, {
    v: 1,
    root: {
      op: 'eq',
      left: { field: columns(orderLine).order_id as string },
      right: { value: id },
    },
  });
  const at = (row: RecordRow) => cellsOf(orderLine, row).number('position');
  return inOrder(rows.map((row) => ({ id: row.id, position: at(row), row }))).map((l) => l.row);
}

/**
 * The figures of a draft order with every issue that stands against them, or the stored ones of a
 * placed or cancelled order. `NOT_FOUND` for an order the caller may not read, with the reason
 * `purchasing_not_installed` in a workspace without the types; `ForbiddenError` when a figure or a
 * value behind it is hidden from the caller, decided by the fields they may see and before any
 * figure exists. Lines a rule hides are not in the answer.
 */
export async function calculateOrder(ctx: PurchasingContext, id: string): Promise<OrderFigures> {
  const types = requirePurchasingTypes(ctx.schema);
  const [header] = await ctx.store.getMany(types.order.id, [id]);
  if (header === undefined) throw new InvoicingNotFound();
  assertVisible(ctx, types);
  const lines = await linesOf(ctx, types, header.id);
  return cellsOf(types.order, header).text('status') === 'draft'
    ? draftFigures(ctx.schema, types, header, lines)
    : storedFigures(types, header, lines);
}
