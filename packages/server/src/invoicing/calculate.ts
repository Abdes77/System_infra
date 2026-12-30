// `invoicing.documents.calculate` (design part 15, 4.6; Q15.63): what an invoice amounts to and
// what stands against its figures, for one caller. Every record is read through the caller's own
// store but two things: what a credit note credits, which is read whole as the posting reads it and
// used only for a caller who may see all of it, and the place of a service that a line takes from its
// product, which the line shows to everybody who may read it. Nothing is written and VIES is never
// asked. Server only.
//
// Beside what stands against the figures it says what else a posting would refuse and nobody needs to
// be asked about (`foreseenIssues` of `post.ts`): no issue date, no buyer's name, a currency nobody
// knows, an archived company, and a configuration that gives no number at posting. The figures stay.
// A buyer's name hidden from the caller, on the invoice or on the customer, gives no issue. Only the
// posting says: a VAT number nobody could check, everything about the exchange rate, a locked
// period, a value a field of the header does not take, and a formula that turns a figure over.
import { ForbiddenError } from '@erp/db';
import type { RecordRow } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import type { TaxCategory } from '@erp/tax';
import type { VatDeps } from '../finance/vat.ts';
import { type ComputedInvoice, exemptionTextOf, inOrder, taxPointOf } from './compute.ts';
import {
  columns,
  type InvoicingContext,
  type InvoicingTypes,
  requireInvoicingTypes,
} from './context.ts';
import { InvoicingNotFound } from './errors.ts';
import { cellsOf, hiddenOf, loadInvoiceContext } from './load.ts';
import {
  computeDocument,
  creditedInvoice,
  foreseenIssues,
  placeReaderOf,
  sightOfCredited,
} from './post.ts';
import { rateText, rowsOf } from './rows.ts';
import type { TaxRow } from './tax-engine.ts';
import { unstoredIssues } from './unstored.ts';

export interface CalculatedInvoice extends Omit<ComputedInvoice, 'breakdown' | 'complete'> {
  breakdown: (Omit<TaxRow, 'exemptionText'> & {
    /** The one text of `exemptionTextOf`; of a posted document the text as it is stored. */
    exemptionText: string | null;
  })[];
}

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
    'service_place',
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
 * The figures of a draft with every issue that stands against them or against posting it as it is,
 * or the stored ones of a posted document. `InvoicingNotFound` for an invoice the caller may not
 * read; `ForbiddenError` when a figure or a value behind it is hidden from the caller, on a credit
 * note also of what it credits. Lines a rule hides are not in the answer.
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
  const lines = await rowsOf(ctx.store, types.line, header.id);
  if (cellsOf(types.invoice, header).text('status') !== 'draft') {
    return storedFigures(types, header, lines, await rowsOf(ctx.store, types.tax, header.id));
  }
  // A credit note repeats the tax of its invoice. That is read as the posting reads it, whole; the
  // caller gets figures made of it only when they may see all of it.
  const credits = cellsOf(types.invoice, header).text('kind') === 'credit_note';
  const read = credits ? await ctx.db.read((tx) => creditedInvoice(tx, types, ctx, header)) : null;
  const sight = credits ? await sightOfCredited(ctx, types, read) : 'seen';
  if (sight === 'hidden') throw new ForbiddenError();
  // One the caller may not read is to them one that is not there.
  const source = sight === 'absent' ? null : read;
  const loaded = await loadInvoiceContext(
    ctx,
    {
      header,
      lines,
      schema: ctx.schema,
      types,
      reader: ctx,
      placeReader: placeReaderOf(ctx),
      vat: 'draft',
    },
    deps,
  );
  const answer = await computeDocument(types, header, source, loaded, (credited) => ({
    ...loaded.input,
    ...(credited === undefined ? {} : { credited }),
  }));
  if (answer === null) throw new Error('a draft has no input');
  const { complete: _complete, breakdown, ...figures } = answer.computed;
  const unstored = await unstoredIssues(ctx.schema, types, { header, lines }, ctx.store);
  if (unstored.length > 0) {
    // Figures made without a value would look right and be wrong, and so would their issues.
    const none = { net: null, category: null, rate: null, taxCode: null, reason: null };
    return {
      ...figures,
      lines: figures.lines.map(({ id }) => ({ id, ...none })),
      breakdown: [],
      netTotal: null,
      taxTotal: null,
      total: null,
      issues: foreseenIssues(ctx, types, header, loaded, unstored),
    };
  }
  return {
    ...figures,
    issues: foreseenIssues(ctx, types, header, loaded, figures.issues),
    breakdown: breakdown.map((computed) => {
      // The base amounts a credit note's row may carry are no part of the answer.
      const {
        taxableBase: _1,
        taxBase: _2,
        taxableBaseLeft: _3,
        taxBaseLeft: _4,
        ...row
      } = computed;
      return { ...row, exemptionText: exemptionTextOf(row.exemptionText, loaded.language) };
    }),
  };
}
