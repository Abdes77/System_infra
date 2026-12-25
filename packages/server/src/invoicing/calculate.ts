// `invoicing.documents.calculate` (design part 15, 4.6; Q15.63): what an invoice amounts to and
// what stands against posting it, for one caller. Everything is read through the caller's own
// store, nothing is written and VIES is never asked. Server only.
import { ForbiddenError } from '@erp/db';
import type { Expr, RecordRow, RecordTypeDef, Sort } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { type TaxCategory, toDecimalString } from '@erp/tax';
import type { VatDeps } from '../finance/vat.ts';
import {
  type ComputedInvoice,
  computeInvoice,
  exemptionTextOf,
  inOrder,
  MAX_LINES,
  taxPointOf,
} from './compute.ts';
import {
  columns,
  type InvoicingContext,
  type InvoicingTypes,
  requireInvoicingTypes,
} from './context.ts';
import { InvoicingNotFound } from './errors.ts';
import { cellsOf, hiddenOf, loadInvoiceContext } from './load.ts';
import type { TaxRow } from './tax-engine.ts';

export interface CalculatedInvoice extends Omit<ComputedInvoice, 'breakdown' | 'complete'> {
  breakdown: (Omit<TaxRow, 'exemptionText'> & {
    /** The one text of `exemptionTextOf`; of a posted document the text as it is stored. */
    exemptionText: string | null;
  })[];
}

/** A page of `store.list`. */
const PAGE = 200;

/**
 * The columns the answer is made of, read or shown. A caller who may not see one of them gets no
 * answer: a hidden figure is not computed anew, and a hidden value taken as empty would give
 * figures that differ from the posting's.
 */
const NEEDED: Record<'invoice' | 'line' | 'tax', readonly string[]> = {
  invoice: [
    'kind',
    'status',
    'legal_entity_id',
    'customer_id',
    'issue_date',
    'delivery_date',
    'currency',
    'buyer_vat_number',
    'buyer_country',
    'net_total',
    'tax_total',
    'total',
  ],
  line: [
    'invoice_id',
    'position',
    'product_id',
    'quantity',
    'unit_price',
    'discount_percent',
    'tax_code',
    'supply',
    'net_amount',
    'tax_category',
    'tax_rate',
    'posted_tax_code',
  ],
  tax: [
    'invoice_id',
    'tax_code',
    'category',
    'rate',
    'taxable',
    'tax',
    'exemption_code',
    'exemption_text',
  ],
};

/** Throws `ForbiddenError` unless the caller may read the three types and every needed column. */
function assertVisible(ctx: InvoicingContext, types: InvoicingTypes): void {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  for (const key of ['invoice', 'line', 'tax'] as const) {
    const type = types[key];
    const hidden = hiddenOf(policy, type);
    const fields = columns(type);
    const readable = (policy.types[type.id] ?? policy.all)?.read.allow === true;
    if (!readable || NEEDED[key].some((column) => hidden.has(fields[column] ?? ''))) {
      throw new ForbiddenError();
    }
  }
}

/**
 * The order in which the pages are asked for; the answer is turned round. It is a way around two
 * faults of the record store's lists. By id ascending, the store's own order, the database may run
 * the page's query again for every line of the workspace when its statistics of the table are older
 * than the workspace's lines. By `createdAt` a page would repeat or lose lines: a cursor holds
 * milliseconds, the column more. Once the store is repaired, this sort and the turning can go.
 */
const FROM_LAST: Sort[] = [{ field: 'id', dir: 'desc' }];

/** The rows of a line type of an invoice the caller may read, by id; one more than allowed at most. */
async function rowsOf(
  { store }: InvoicingContext,
  type: RecordTypeDef,
  invoiceId: string,
): Promise<RecordRow[]> {
  const filter: Expr = {
    v: 1,
    root: {
      op: 'eq',
      left: { field: columns(type).invoice_id as string },
      right: { value: invoiceId },
    },
  };
  const rows: RecordRow[] = [];
  let cursor: string | null = null;
  do {
    const limit = Math.min(PAGE, MAX_LINES + 1 - rows.length);
    const page = await store.list({
      typeId: type.id,
      filter,
      sort: FROM_LAST,
      limit,
      ...(cursor === null ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null && rows.length <= MAX_LINES);
  return rows.reverse();
}

/** A stored rate as the computation writes one: without trailing zeros. */
const rateText = (rate: number | null): string | null =>
  rate === null ? null : toDecimalString(rate, 4);

/** The figures a posted document was posted with. */
function storedFigures(
  types: InvoicingTypes,
  header: RecordRow,
  lines: readonly RecordRow[],
  taxes: readonly RecordRow[],
): CalculatedInvoice {
  const document = cellsOf(types.invoice, header);
  const total = document.money('total');
  const figures = lines.map((row) => {
    const cells = cellsOf(types.line, row);
    return {
      position: cells.number('position'),
      id: row.id,
      net: cells.money('net_amount')?.amount ?? null,
      category: cells.text('tax_category') as TaxCategory | null,
      rate: rateText(cells.number('tax_rate')),
      taxCode: cells.text('posted_tax_code'),
      reason: null,
    };
  });
  return {
    currency: document.text('currency') ?? total?.currency ?? '',
    // A posted document has an issue date.
    taxPoint: taxPointOf(
      { deliveryDate: document.text('delivery_date'), issueDate: document.text('issue_date') },
      '',
    ),
    lines: inOrder(figures).map(({ position: _position, ...line }) => line),
    breakdown: taxes.map((row) => {
      const cells = cellsOf(types.tax, row);
      return {
        category: cells.text('category') as TaxCategory,
        rate: rateText(cells.number('rate')) ?? '0',
        taxCode: cells.text('tax_code'),
        taxable: cells.money('taxable')?.amount ?? 0,
        tax: cells.money('tax')?.amount ?? 0,
        exemptionCode: cells.text('exemption_code'),
        exemptionText: cells.text('exemption_text'),
      };
    }),
    netTotal: document.money('net_total')?.amount ?? null,
    taxTotal: document.money('tax_total')?.amount ?? null,
    total: total?.amount ?? null,
    issues: [],
  };
}

/**
 * The figures of a draft with every issue a posting would raise, or the stored ones of a posted
 * document. `InvoicingNotFound` for an invoice the caller may not read; `ForbiddenError` when a
 * figure or a value behind it is hidden from the caller. Lines a rule hides are not in the answer.
 */
export async function calculateInvoice(
  ctx: InvoicingContext,
  id: string,
  deps: VatDeps = {},
): Promise<CalculatedInvoice> {
  const types = requireInvoicingTypes(ctx.schema);
  const [header] = await ctx.store.getMany(types.invoice.id, [id]);
  if (header === undefined) throw new InvoicingNotFound();
  assertVisible(ctx, types);
  const lines = await rowsOf(ctx, types.line, header.id);
  if (cellsOf(types.invoice, header).text('status') !== 'draft') {
    return storedFigures(types, header, lines, await rowsOf(ctx, types.tax, header.id));
  }
  const { input, language } = await loadInvoiceContext(
    ctx,
    { header, lines, schema: ctx.schema, types, reader: ctx, vat: 'draft' },
    deps,
  );
  const { complete: _complete, breakdown, ...figures } = await computeInvoice(input);
  return {
    ...figures,
    // The base amounts a credit note's row may carry are no part of the answer.
    breakdown: breakdown.map(({ taxableBase: _taxable, taxBase: _tax, ...row }) => ({
      ...row,
      exemptionText: exemptionTextOf(row.exemptionText, language),
    })),
  };
}
