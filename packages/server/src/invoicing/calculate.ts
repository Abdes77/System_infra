// `invoicing.documents.calculate` (design part 15, 4.6; Q15.63): what an invoice amounts to and
// what stands against posting it, for one caller. Everything is read through the caller's own
// store, nothing is written and VIES is never asked. Server only.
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
import { cellsOf, hiddenOf, type LoadedInvoice, loadInvoiceContext } from './load.ts';
import { computeDocument, computeWithAnswer, creditedInvoice, sightOfCredited } from './post.ts';
import { rateText, rowsOf } from './rows.ts';
import type { TaxRow } from './tax-engine.ts';
import { askTaxProvider, computeProviderInvoice } from './tax-provider-engine.ts';
import { unstoredIssues } from './unstored.ts';

export interface CalculatedInvoice extends Omit<ComputedInvoice, 'breakdown' | 'complete'> {
  breakdown: (Omit<TaxRow, 'exemptionText'> & {
    /** The one text of `exemptionTextOf`; of a posted document the text as it is stored. */
    exemptionText: string | null;
  })[];
  /** Of a draft whose tax a provider computes: not asked yet, so there is a net and no tax. */
  taxPending?: boolean;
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

const NO_FIGURES = { net: null, category: null, rate: null, taxCode: null, reason: null };
const NO_TOTALS = { breakdown: [], netTotal: null, taxTotal: null, total: null };

/** The figures of a draft whose tax a provider computes: known without asking it, or pending. */
async function providerFigures(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  { input, language }: Pick<LoadedInvoice, 'input' | 'language'>,
  deps: VatDeps,
): Promise<CalculatedInvoice> {
  const asked = await askTaxProvider(ctx, input, 'draft', deps);
  const answer = asked.ok && !asked.pending ? asked.answer : null;
  // With an answer as the posting computes, so that both say the same of a field that does not fit.
  const { currency, taxPoint, ...computed } =
    answer === null
      ? computeProviderInvoice(input, null)
      : computeWithAnswer(types, input, answer, language);
  const lines = computed.lines.map(({ tax: _tax, netBase: _base, ...line }) => line);
  if (!asked.ok) {
    // A draft is never told to wait: it asks nobody.
    const issues = asked.waiting ? [{ path: 'total', code: 'tax_waiting' }] : asked.issues;
    const refused = new Map(issues.map(({ path, code }) => [path, code]));
    return {
      currency,
      taxPoint,
      lines: lines.map((line) => {
        const issue = refused.get(`lines.${line.id}`);
        return issue === undefined ? line : { id: line.id, ...NO_FIGURES, issue };
      }),
      ...NO_TOTALS,
      taxPending: false,
      issues,
    };
  }
  const { netTotal, taxTotal, total, taxPending, issues } = computed;
  return {
    currency,
    taxPoint,
    lines,
    breakdown: computed.breakdown.map((row) => ({
      category: row.category,
      rate: row.rate,
      taxCode: row.taxCode,
      taxable: row.taxable,
      tax: row.tax,
      exemptionCode: row.exemptionCode,
      exemptionText: exemptionTextOf(row.exemptionText, language),
    })),
    netTotal,
    taxTotal,
    total,
    taxPending,
    issues,
  };
}

/**
 * The figures of a draft with every issue a posting would raise, or the stored ones of a posted
 * document. `InvoicingNotFound` for an invoice the caller may not read; `ForbiddenError` when a
 * figure or a value behind it is hidden from the caller, on a credit note also of what it credits.
 * Lines a rule hides are not in the answer.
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
    { header, lines, schema: ctx.schema, types, reader: ctx, vat: 'draft' },
    deps,
  );
  const byProvider = loaded.input.engine.name === 'provider';
  const unstored = await unstoredIssues(
    ctx.schema,
    types,
    { header, lines },
    ctx.store,
    byProvider ? { policy: ctx.policy } : undefined,
  );
  // Figures made without a value would look right and be wrong, and so would their issues.
  const unknown = <T extends Omit<CalculatedInvoice, 'breakdown'>>(figures: T) => ({
    ...figures,
    lines: figures.lines.map(({ id }) => ({ id, ...NO_FIGURES })),
    ...NO_TOTALS,
    issues: unstored,
  });
  if (byProvider) {
    const figures = await providerFigures(ctx, types, loaded, deps);
    return unstored.length > 0 ? { ...unknown(figures), taxPending: false } : figures;
  }
  const answer = await computeDocument(types, header, source, loaded, (credited) => ({
    ...loaded.input,
    ...(credited === undefined ? {} : { credited }),
  }));
  if (answer === null) throw new Error('a draft has no input');
  const { complete: _complete, breakdown, ...figures } = answer.computed;
  if (unstored.length > 0) return unknown(figures);
  return {
    ...figures,
    // The base amounts a credit note's row may carry are no part of the answer.
    breakdown: breakdown.map(({ taxableBase: _taxable, taxBase: _tax, ...row }) => ({
      ...row,
      exemptionText: exemptionTextOf(row.exemptionText, loaded.language),
    })),
  };
}
