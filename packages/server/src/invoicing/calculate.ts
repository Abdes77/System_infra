// `invoicing.documents.calculate` (design part 15, 4.6; Q15.63): what an invoice amounts to and
// what stands against posting it, for one caller. Everything is read through the caller's own
// store, nothing is written and VIES is never asked. A tax provider is asked by `quoteInvoice` alone,
// the function behind `invoicing.documents.quote`. Server only.
import { ForbiddenError } from '@erp/db';
import type { RecordRow } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import type { TaxCategory } from '@erp/tax';
import type { VatDeps } from '../finance/vat.ts';
import {
  type ComputedInvoice,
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
import { cellsOf, hiddenOf, type LoadedInvoice, loadInvoiceContext } from './load.ts';
import {
  computeDocument,
  computeWithAnswer,
  creditedInvoice,
  creditsProvided,
  lineCountOf,
  sightOfCredited,
} from './post.ts';
import { rateText, rowsOf } from './rows.ts';
import type { TaxRow } from './tax-engine.ts';
import {
  askTaxProvider,
  type ComputedProviderInvoice,
  computeProviderInvoice,
} from './tax-provider-engine.ts';
import type { QuotedDocument } from './tax-quotes.ts';
import { unstoredIssues } from './unstored.ts';
import type { UsTaxRow } from './us-tax/answer.ts';
import { jurisdictionTotals, type UsJurisdictionTotal } from './us-tax/totals.ts';

export interface CalculatedInvoice extends Omit<ComputedInvoice, 'breakdown' | 'complete'> {
  breakdown: (Omit<TaxRow, 'exemptionText'> & {
    /** The one text of `exemptionTextOf`; of a posted document the text as it is stored. */
    exemptionText: string | null;
  })[];
  /** The tax comes from a tax provider and is not known here; it is never 0 for that. */
  taxPending?: boolean;
  /** Only where a provider's rules tax the document. */
  jurisdictions?: JurisdictionTotal[];
}

/** What one jurisdiction takes at one rate; without a level: what no jurisdiction taxes. */
export type JurisdictionTotal = Omit<UsJurisdictionTotal, 'reason'>;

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

/** What `jurisdictions` is made of beside `NEEDED`, asked only where there are some to show. */
const JURISDICTION = [
  'jurisdiction_level',
  'jurisdiction_region',
  'jurisdiction_name',
  'jurisdiction_code',
];

/** Throws `ForbiddenError` when one of `parts` of a jurisdiction is hidden from the caller. */
function assertJurisdictionsVisible(
  ctx: InvoicingContext,
  { tax }: InvoicingTypes,
  parts: readonly string[] = JURISDICTION,
): void {
  const hidden = hiddenOf(effectivePolicy(ctx.policy, ctx.schema), tax);
  const fields = columns(tax);
  if (parts.some((column) => hidden.has(fields[column] ?? ''))) throw new ForbiddenError();
}

/**
 * Throws `ForbiddenError` when a rule hides a line of the draft from the caller. A posting takes every
 * line, so the tax of only some would be paid for, look like the invoice's and be refused there.
 */
async function assertEveryLine(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  id: string,
  seen: number,
): Promise<void> {
  // More than a document may have are not all read, and are refused without a question.
  if (seen > MAX_LINES) return;
  const as = { schema: ctx.schema, actor: ctx.actor };
  if ((await ctx.db.read((tx) => lineCountOf(tx, types, as, id))) > seen) {
    throw new ForbiddenError();
  }
}

const jurisdictionsOf = (rows: readonly UsTaxRow[]): JurisdictionTotal[] =>
  jurisdictionTotals(rows).map(
    ({ taxCode, category, rate, taxable, tax, level, region, name, code }) => ({
      taxCode,
      category,
      rate,
      taxable,
      tax,
      level,
      region,
      name,
      code,
    }),
  );

/** The rows of a posted document that name a line: a provider's rules made them. */
const storedJurisdictions = (types: InvoicingTypes, taxes: readonly RecordRow[]): UsTaxRow[] =>
  taxes.flatMap((row) => {
    const cells = cellsOf(types.tax, row);
    const lineId = cells.text('line_id');
    if (lineId === null) return [];
    return {
      key: row.id,
      lineId,
      taxCode: cells.text('tax_code') as UsTaxRow['taxCode'],
      category: cells.text('category') as UsTaxRow['category'],
      rate: rateText(cells.number('rate')) ?? '0',
      taxable: cells.money('taxable')?.amount ?? 0,
      tax: cells.money('tax')?.amount ?? 0,
      level: cells.text('jurisdiction_level') as UsTaxRow['level'],
      region: cells.text('jurisdiction_region'),
      name: cells.text('jurisdiction_name'),
      code: cells.text('jurisdiction_code'),
      reason: null,
    };
  });

/** The figures a posted document was posted with. */
function storedFigures(
  types: InvoicingTypes,
  header: RecordRow,
  lines: readonly RecordRow[],
  taxes: readonly RecordRow[],
): CalculatedInvoice {
  const document = cellsOf(types.invoice, header);
  const total = document.money('total');
  const provided = storedJurisdictions(types, taxes);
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
    ...(provided.length === 0
      ? {}
      : { taxPending: false, jurisdictions: jurisdictionsOf(provided) }),
    issues: [],
  };
}

const NO_FIGURES = { net: null, category: null, rate: null, taxCode: null, reason: null };
const NO_TOTALS = { breakdown: [], netTotal: null, taxTotal: null, total: null };

/** The figures of a provider's tax as the caller gets them, without what only a posting stores. */
function shownFigures(computed: ComputedProviderInvoice, language: string): CalculatedInvoice {
  const { currency, taxPoint, netTotal, taxTotal, total, taxPending, issues } = computed;
  return {
    currency,
    taxPoint,
    lines: computed.lines.map(({ tax: _tax, netBase: _base, ...line }) => line),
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
    jurisdictions: jurisdictionsOf(computed.breakdown),
    issues,
  };
}

/**
 * The figures of a draft whose tax a provider computes. In the mode `draft` nobody is asked: the tax
 * is known only where no line is one for the provider. What stands against it is said beside the nets.
 */
async function providerFigures(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  { input, language }: Pick<LoadedInvoice, 'input' | 'language'>,
  mode: 'draft' | { quoteOf: QuotedDocument },
  deps: VatDeps,
): Promise<CalculatedInvoice> {
  const asked = await askTaxProvider(ctx, input, mode, deps);
  if (asked.ok && !asked.pending) {
    // As the posting computes, so that both say the same of a figure that does not fit its field.
    const figures = shownFigures(computeWithAnswer(types, input, asked.answer, language), language);
    return { ...figures, taxPending: figures.taxTotal === null };
  }
  const known = {
    ...shownFigures(computeProviderInvoice(input, null), language),
    taxPending: true,
  };
  if (asked.ok) return known;
  // Said where a posting says it; a quote opens no wait.
  const issues = asked.waiting ? [{ path: 'legalEntityId', code: asked.detail }] : asked.issues;
  const refused = new Map(issues.map(({ path, code }) => [path, code]));
  return {
    ...known,
    lines: known.lines.map((line) => {
      const issue = refused.get(`lines.${line.id}`);
      return issue === undefined ? line : { ...line, issue };
    }),
    issues,
  };
}

/**
 * The figures of a draft with every issue a posting would raise, or the stored ones of a posted
 * document. `InvoicingNotFound` for an invoice the caller may not read; `ForbiddenError` when a
 * figure or a value behind it is hidden from the caller, on a credit note also of what it credits.
 * Lines a rule hides are not in the answer.
 */
export const calculateInvoice = (
  ctx: InvoicingContext,
  id: string,
  deps: VatDeps = {},
): Promise<CalculatedInvoice> => figuresFor(ctx, id, 'draft', deps);

/**
 * `calculateInvoice`, for which the tax provider of a draft's company is asked, once: the tax and the
 * total as a posting of now would get them. Nothing is stored but who asked. A question costs money, so it is for
 * who may change or post the invoice and sees all its lines (else `ForbiddenError`), counts against
 * the day's caps (`too_many` or `too_many_person` at `quote`), and is not asked while a value it rests on is not stored. Any
 * other document is answered as `calculateInvoice` does.
 */
export async function quoteInvoice(
  ctx: InvoicingContext,
  id: string,
  deps: VatDeps = {},
): Promise<CalculatedInvoice> {
  const { invoice } = requireInvoicingTypes(ctx.schema);
  // First, whether they may read it: one they may not is one that is not there.
  const [header] = await ctx.store.getMany(invoice.id, [id]);
  if (header === undefined) throw new InvoicingNotFound();
  const may = (action: string) => ctx.store.allows(invoice.id, action, header.id);
  if (!(await may('update')) && !(await may('post'))) throw new ForbiddenError();
  return figuresFor(ctx, id, 'quote', deps);
}

async function figuresFor(
  ctx: InvoicingContext,
  id: string,
  mode: 'draft' | 'quote',
  deps: VatDeps,
): Promise<CalculatedInvoice> {
  const figures = await computedFor(ctx, id, mode, deps);
  if (figures.jurisdictions?.some(({ level }) => level !== null)) {
    assertJurisdictionsVisible(ctx, requireInvoicingTypes(ctx.schema));
  }
  return figures;
}

async function computedFor(
  ctx: InvoicingContext,
  id: string,
  mode: 'draft' | 'quote',
  deps: VatDeps,
): Promise<CalculatedInvoice> {
  const types = requireInvoicingTypes(ctx.schema);
  const [header] = await ctx.store.getMany(types.invoice.id, [id]);
  if (header === undefined) throw new InvoicingNotFound();
  assertVisible(ctx, types);
  const lines = await rowsOf(ctx.store, types.line, header.id);
  if (cellsOf(types.invoice, header).text('status') !== 'draft') {
    const taxes = await rowsOf(ctx.store, types.tax, header.id);
    const figures = storedFigures(types, header, lines, taxes);
    // A hidden level reads as empty, and that says that no jurisdiction taxes it.
    if (figures.jurisdictions !== undefined) {
      assertJurisdictionsVisible(ctx, types, ['jurisdiction_level']);
    }
    return figures;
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
  // A credit note is never a question: it takes back what its invoice was posted with.
  const byProvider = loaded.input.engine.name === 'provider' && !credits;
  const unstored = await unstoredIssues(
    ctx.schema,
    types,
    { header, lines },
    ctx.store,
    byProvider || creditsProvided(types, header, source) ? { policy: ctx.policy } : undefined,
  );
  // Figures made without a value would look right and be wrong, and so would their issues.
  const unknown = <T extends Omit<CalculatedInvoice, 'breakdown'>>(figures: T) => ({
    ...figures,
    lines: figures.lines.map(({ id }) => ({ id, ...NO_FIGURES })),
    ...NO_TOTALS,
    ...(figures.jurisdictions === undefined ? {} : { jurisdictions: [] }),
    issues: unstored,
  });
  if (byProvider) {
    // Before the question: nobody pays for an answer the caller may not see.
    if (mode === 'quote') {
      assertJurisdictionsVisible(ctx, types);
      await assertEveryLine(ctx, types, header.id, lines.length);
    }
    if (unstored.length === 0) {
      const asked =
        mode === 'quote' ? { quoteOf: { typeId: types.invoice.id, id: header.id } } : mode;
      return providerFigures(ctx, types, loaded, asked, deps);
    }
    const figures = await providerFigures(ctx, types, loaded, 'draft', deps);
    return { ...unknown(figures), taxPending: true };
  }
  const answer = await computeDocument(types, header, source, loaded, (credited) => ({
    ...loaded.input,
    ...(credited === undefined ? {} : { credited }),
  }));
  if (answer === null) throw new Error('a draft has no input');
  if ('taxPending' in answer.computed) {
    const figures = shownFigures(answer.computed, loaded.language);
    return unstored.length > 0 ? unknown(figures) : figures;
  }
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
