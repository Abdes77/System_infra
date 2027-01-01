// Posting an invoice (design part 15, D12 to D16 and 4.6; Q15.65, Q15.70): a draft becomes a legal
// document with the next number of its company, or nothing changes. Two functions, one after the
// other: `preparePosting` reads what takes a connection of its own (the tax rules, the customer and
// the products, VIES, the rate); `writePosting` is one change that locks the document, holds it to
// what was read, computes it again from the locked rows and writes it. Nothing inside the change
// takes a second connection. Server only.
//
// WHAT THE POSTER MAY SEE. The right `post` decides, so the document is read as the system and a
// field hidden from the poster never stops a posting. The customer and the products are read with
// the poster's own store: nothing is copied from them that the poster may not see but the place of a
// service, which its line shows anyway (`place.ts`). The invoice a credit note credits must be one the
// poster may read, though not every value of it. A refusal that rests on values of the document tells
// nothing about a hidden one: it is `hidden_field` alone.
//
// A CREDIT NOTE (Q15.66) is posted by the same two functions. It repeats the tax of the invoice it
// credits, so no pack, engine or VIES decides anything; the invoice is locked with it, its rows are
// read under that lock, and its open amount changes in the same change. The reads and the writes of
// credits that use the system's rights stand here: `creditedInvoice` and `createCreditDraft`.
//
// LOCK ORDER (`packages/records/src/store/documents.ts`): documents in the order of their ids (a
// credit note and its invoice), lines, company, number counter.
import { isDeepStrictEqual } from 'node:util';
import {
  type Change,
  COMMAND_ID,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type OutboxEvent,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { CURRENCY_CODES, localDay } from '@erp/money';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  type FieldValue,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
} from '@erp/records';
import { getEntity, type LegalEntity, lockEntityCurrency } from '@erp/records/entities';
import { plansOf } from '@erp/records/formula/server';
import { effectivePolicy } from '@erp/records/model';
import {
  forCaller,
  insertSystemRows,
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  systemPolicy,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { type TaxCategory, toDecimalString } from '@erp/tax';
import { assertPeriodOpen } from '../finance/periods.ts';
import type { VatDeps } from '../finance/vat.ts';
import { entityIn } from '../money/entities.ts';
import { rateSourceFor } from '../money/rates.ts';
import { publishedSchemaIn } from '../packs/index.ts';
import { openAmount, paymentStateOf } from './amounts.ts';
import {
  type ComputedInvoice,
  type CreditedInvoice,
  computeInvoice,
  exemptionTextOf,
  type InvoiceInput,
  MAX_LINES,
} from './compute.ts';
import {
  columns,
  type InvoiceReader,
  type InvoicingContext,
  type InvoicingTypes,
  invoicingTypes,
  requireInvoicingTypes,
} from './context.ts';
import { InvoicingConflict, InvoicingNotFound } from './errors.ts';
import { recordDetail, rowEvents } from './events.ts';
import { cellsOf, hiddenOf, type LoadedInvoice, loadInvoiceContext } from './load.ts';
import { type Keeper, placeCommand, placeField, SUPPLIER } from './place.ts';
import {
  basesOf,
  countLines,
  customerOn,
  EXCHANGE_DIGITS,
  everyRow,
  type InvoiceDocument,
  type ReadAs,
  rateText,
  readDocument,
  rowsOf,
  storedRate,
  storedTaxRowKey,
  storeOn,
  taxRow,
  taxRowKey,
  taxValues,
  unfit,
  valuesByField,
} from './rows.ts';
import { type InvoicingSettings, invoicingSettingsOf } from './settings.ts';
import { dueDate, paymentReference, TermsError } from './terms.ts';
import { unstoredIssues } from './unstored.ts';

export const POST_ACTION = 'invoicing.document.post';
/** The system's own write of the places lines take from their products. */
const PLACE_ACTION = 'invoicing.line.place';

export interface PostInput {
  id: string;
  /** The version of the invoice the poster saw. */
  expectedVersion: number;
  /** A lower-case UUID per action of a person: sent again, it answers what the first call did. */
  commandId: string;
  /** Units of the company's currency for one of the invoice's; only when the two differ. */
  exchangeRate?: string | undefined;
  /**
   * The total the poster was shown. A line changed by somebody else does not raise the version of
   * the header, so this is what tells that the document is another one by now.
   */
  expectedTotal?: { amount: number; currency: string } | undefined;
}

type Issue = { path: string; code: string };
const refused = (path: string, code: string) => new ValidationError([{ path, code }]);
const stale = () => new InvoicingConflict('stale_version');

// ---------- the seam for tests ----------

let fault: ((tx: TenantWriteTx) => Promise<void> | void) | null = null;

/**
 * Runs `fn` in every posting between the taking of the number and the write of the header; null
 * switches it off. A test makes a posting fail there. Not exported from the package.
 */
export function usePostingFaultForTests(fn: typeof fault): void {
  if (process.env.NODE_ENV === 'production') throw new Error('not in production');
  fault = fn;
}

// ---------- what the document says ----------

/** The columns the computation and the rules of a posting read, by type. */
const READ = {
  invoice: [
    'kind',
    'status',
    'legal_entity_id',
    'customer_id',
    'issue_date',
    'delivery_date',
    'currency',
    'buyer_name',
    'buyer_vat_number',
    'buyer_country',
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
  ],
} as const;

/** The other columns of a person that a posting fills when they are empty. */
const FILLED = [
  'due_date',
  'buyer_registration_number',
  'buyer_peppol_id',
  'buyer_address',
  'buyer_email',
] as const;

/** Refused when the configuration takes no number at posting: a tenant can take the setting away. */
const NO_NUMBER = 'no_number_at_posting';

/** The issue of a configuration by which no invoice can get its number, at the number's field. */
function numberIssues({ invoice }: InvoicingTypes): Issue[] {
  const id = columns(invoice).number ?? '';
  const field = invoice.fields.find((f) => f.id === id);
  return field?.autoNumber?.at === 'post' ? [] : [{ path: id, code: NO_NUMBER }];
}

/** The values the computation reads of each line, to tell whether one changed. */
function linesRead(type: RecordTypeDef, lines: readonly RecordRow[]): Map<string, unknown[]> {
  const ids = columns(type);
  return new Map(
    lines.map((row) => [row.id, READ.line.map((column) => row.values[ids[column] ?? ''] ?? null)]),
  );
}

/** What stands against posting the header alone, before anything is read beside it. */
function headerIssues(types: InvoicingTypes, header: RecordRow): Issue[] {
  const cells = cellsOf(types.invoice, header);
  const currency = cells.text('currency');
  return [
    ...(cells.text('issue_date') === null ? [{ path: 'issue_date', code: 'required' }] : []),
    ...(currency !== null && !CURRENCY_CODES.includes(currency)
      ? [{ path: 'currency', code: 'unknown_currency' }]
      : []),
  ];
}

/** The issue of a company that posts nothing any more. */
const entityIssues = ({ archivedAt }: Pick<LegalEntity, 'archivedAt'>): Issue[] =>
  archivedAt === null ? [] : [{ path: 'legalEntityId', code: 'archived_entity' }];

/** The fields of the type that a formula gives: nobody writes them. */
const formulasOf = (type: RecordTypeDef): ReadonlySet<string> =>
  new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));

const isCredit = (types: InvoicingTypes, header: RecordRow): boolean =>
  cellsOf(types.invoice, header).text('kind') === 'credit_note';

/** Every issue of a computed document, those of its header first. */
function issuesOf(
  types: InvoicingTypes,
  header: RecordRow,
  loaded: LoadedInvoice,
  computed: Pick<ComputedInvoice, 'issues'>,
): Issue[] {
  const name = cellsOf(types.invoice, header).text('buyer_name') ?? loaded.customer.name;
  return [
    ...headerIssues(types, header),
    // The buyer of a credit note is the one of its invoice, whatever that names.
    ...(name === null && !isCredit(types, header)
      ? [{ path: 'buyer_name', code: 'required' }]
      : []),
    ...computed.issues,
  ];
}

/**
 * What a posting would refuse of the draft as `ctx` sees it, for `calculate`: beside `found`, the
 * issues of its figures, all that is known without a question to anybody. A buyer's name the caller
 * may not see, on the invoice or on the customer, is not called missing: nobody knows that here, and
 * it would tell something about it.
 */
export function foreseenIssues(
  ctx: Pick<InvoicingContext, 'policy' | 'schema'>,
  types: InvoicingTypes,
  header: RecordRow,
  loaded: LoadedInvoice,
  found: readonly Issue[],
): Issue[] {
  const unseen =
    loaded.customer.nameHidden ||
    hides(effectivePolicy(ctx.policy, ctx.schema), types.invoice, ['buyer_name']);
  const issues = issuesOf(types, header, loaded, { issues: [...found] });
  return [
    ...numberIssues(types),
    ...entityIssues(loaded.entity),
    ...issues.filter(({ path }) => !(unseen && path === 'buyer_name')),
  ];
}

// ---------- what a credit note credits ----------

/** The columns of its buyer a credit note takes over from the invoice where it leaves them empty. */
const BUYER = [
  'buyer_reference',
  'buyer_name',
  'buyer_vat_number',
  'buyer_registration_number',
  'buyer_country',
  'buyer_peppol_id',
  'buyer_address',
  'buyer_email',
] as const;

/** Beside `READ`, what the refusals of a credit note rest on: of the invoice, its lines and tax. */
const READ_OF_CREDIT = {
  invoice: ['credits_id', 'total', 'credited_amount'],
  line: ['posted_tax_code', 'tax_category', 'tax_rate'],
  tax: ['invoice_id', 'category', 'rate', 'taxable', 'tax'],
} as const;

/** The invoice a credit note credits, as the system reads it. */
export interface CreditSource {
  header: RecordRow;
  credited: CreditedInvoice;
  /** What it was read from: the lines of the invoice, its posted credit notes, the tax rows of all. */
  lines: readonly RecordRow[];
  taxes: readonly RecordRow[];
  notes: readonly RecordRow[];
}

/** A page of ids in one filter. */
const IDS = 100;

/**
 * The invoice the credit note `header` credits, read on `tx` with every value: its tax as it was
 * posted, and the tax rows of its posted credit notes. Null when there is none. Under the invoice's
 * lock it stays what it is. For the computation of a credit note only: nothing of it is shown to
 * somebody `sightOfCredited` does not answer `seen` for.
 */
export async function creditedInvoice(
  tx: TenantReadTx,
  types: InvoicingTypes,
  as: Omit<ReadAs, 'policy'>,
  header: RecordRow,
): Promise<CreditSource | null> {
  const { invoice, line, tax } = types;
  const id = cellsOf(invoice, header).text('credits_id');
  if (id === null) return null;
  const store = storeOn(tx, { schema: as.schema, actor: as.actor, policy: systemPolicy() });
  // By the type of the invoices, never by the target of the field: a tenant may point that elsewhere.
  const [source] = await store.getMany(invoice.id, [id]);
  if (source === undefined) return null;
  const lines = await rowsOf(store, line, id);
  const taxes = await rowsOf(store, tax, id);
  const field = (type: RecordTypeDef, column: string) => ({
    field: columns(type)[column] as string,
  });
  const notes = await everyRow(store, invoice, {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'eq', left: field(invoice, 'credits_id'), right: { value: id } },
        { op: 'eq', left: field(invoice, 'status'), right: { value: 'posted' } },
      ],
    },
  });
  const earlier: RecordRow[] = [];
  for (let from = 0; from < notes.length; from += IDS) {
    const right = notes.slice(from, from + IDS).map((note) => ({ value: note.id }));
    const root = { op: 'in' as const, left: field(tax, 'invoice_id'), right };
    earlier.push(...(await everyRow(store, tax, { v: 1, root })));
  }

  const amounts = (row: RecordRow) => {
    const cells = cellsOf(tax, row);
    const of = (column: string): number => {
      const amount = cells.money(column)?.amount;
      if (amount === undefined) throw new Error(`a posted tax row has no ${column}`);
      return amount;
    };
    return {
      category: cells.text('category') as TaxCategory,
      rate: rateText(cells.number('rate')) as string,
      taxable: of('taxable'),
      tax: of('tax'),
      taxableBase: of('taxable_base'),
      taxBase: of('tax_base'),
    };
  };
  const byCode = new Map<string, CreditedInvoice['lines'][number]>();
  for (const row of cellsOf(invoice, source).text('status') === 'draft' ? [] : lines) {
    const cells = cellsOf(line, row);
    const taxCode = cells.text('posted_tax_code') as string;
    byCode.set(taxCode, {
      taxCode,
      category: cells.text('tax_category') as TaxCategory,
      rate: rateText(cells.number('tax_rate')) as string,
    });
  }
  // Nothing of a draft is credited: its tax rows have no base amounts yet.
  const posted = byCode.size > 0;
  return {
    header: source,
    credited: {
      lines: [...byCode.values()],
      rows: (posted ? taxes : []).map((row) => {
        const cells = cellsOf(tax, row);
        return {
          ...amounts(row),
          taxCode: cells.text('tax_code'),
          exemptionCode: cells.text('exemption_code'),
          exemptionText: cells.text('exemption_text'),
        };
      }),
      earlier: earlier.map(amounts),
    },
    lines,
    taxes: [...taxes, ...earlier],
    notes,
  };
}

/** What stands against crediting `source` with the credit note `header`, whatever its lines say. */
function creditIssues(
  { invoice }: InvoicingTypes,
  header: RecordRow,
  source: CreditSource | null,
  base: string,
): Issue[] {
  const own = cellsOf(invoice, header);
  const at = (path: string, code: string): Issue[] => [{ path, code }];
  if (own.text('credits_id') === null) return at('credits', 'required');
  if (source === null) return at('credits', 'credit_mismatch');
  const from = cellsOf(invoice, source.header);
  if (from.text('kind') !== 'invoice') return at('credits', 'not_creditable');
  if (from.text('status') === 'reversed') return at('credits', 'fully_credited');
  const same =
    from.text('status') === 'posted' &&
    ['legal_entity_id', 'customer_id'].every((c) => own.text(c) === from.text(c)) &&
    (own.text('currency') ?? base) === from.text('currency');
  if (!same) return at('credits', 'credit_mismatch');
  // The credited tax rests on these two; a name or an address may be corrected.
  return ['buyer_country', 'buyer_vat_number'].flatMap((column) => {
    const typed = own.text(column);
    return typed === null || typed === from.text(column) ? [] : at(column, 'credit_mismatch');
  });
}

/**
 * The issues of what the computation gives a line and a tax row that the tenant's own fields on
 * those columns do not take, each once, at its column. The chosen code of a line is written only
 * where the line has none, and never over a formula.
 */
function unfitFigures(
  { line, tax }: InvoicingTypes,
  input: InvoiceInput,
  { lines, breakdown, currency }: ComputedInvoice,
  language: string,
): Issue[] {
  const chosen = new Map(input.lines.map(({ id, taxCode }) => [id, taxCode]));
  const formula = formulasOf(line).has(columns(line).tax_code ?? '');
  const found = [
    ...lines.flatMap(({ id, category, taxCode }) =>
      unfit(line, {
        tax_category: category,
        posted_tax_code: taxCode,
        ...(formula || chosen.get(id) !== null ? {} : { tax_code: taxCode }),
      }),
    ),
    ...breakdown.flatMap((row) =>
      unfit(
        tax,
        taxValues(row, currency, (text) => exemptionTextOf(text, language)),
      ),
    ),
  ];
  return [...new Map(found.map((issue) => [issue.path, issue])).values()];
}

/**
 * Computes a document, a credit note with what it credits; null when `inputOf` has no input. The
 * draft's figures, the job and the posting compute through here, so they agree. With an issue
 * between a credit note and its invoice, and with a figure that a field of the tenant does not take,
 * the lines have no tax, and there are no totals.
 */
export async function computeDocument(
  types: InvoicingTypes,
  header: RecordRow,
  source: CreditSource | null,
  { entity, language }: Pick<LoadedInvoice, 'entity' | 'language'>,
  inputOf: (credited: CreditedInvoice | undefined) => InvoiceInput | null,
): Promise<{ input: InvoiceInput; computed: ComputedInvoice } | null> {
  const issues = isCredit(types, header)
    ? creditIssues(types, header, source, entity.baseCurrency)
    : [];
  const input = inputOf(issues.length === 0 ? source?.credited : undefined);
  if (input === null) return null;
  const computed = await computeInvoice(input);
  if (issues.length > 0) {
    const others = computed.issues.filter(({ path }) => path !== 'credits');
    return { input, computed: { ...computed, issues: [...issues, ...others] } };
  }
  const unfitting = unfitFigures(types, input, computed, language);
  if (unfitting.length === 0) return { input, computed };
  const none = { category: null, rate: null, taxCode: null, reason: null };
  return {
    input,
    computed: {
      ...computed,
      // A word about a tax that is not given would be one about nothing.
      lines: computed.lines.map(({ warnings: _warnings, ...line }) => ({ ...line, ...none })),
      breakdown: [],
      netTotal: null,
      taxTotal: null,
      total: null,
      issues: [...computed.issues, ...unfitting],
    },
  };
}

/** True when a policy hides one of `read` of the type, or the type itself. */
function hides(policy: AccessPolicy, type: RecordTypeDef, read: readonly string[]): boolean {
  const hidden = hiddenOf(policy, type);
  const readable = (policy.types[type.id] ?? policy.all)?.read.allow === true;
  return !readable || read.some((column) => hidden.has(columns(type)[column] ?? ''));
}

/**
 * What the caller may see of what a credit rests on: `seen`, every row and every value; `absent`,
 * no invoice, or one they may not read, which they must not be able to tell apart; `hidden`, the
 * invoice, but not all of it.
 */
export async function sightOfCredited(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  source: CreditSource | null,
): Promise<'seen' | 'absent' | 'hidden'> {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const { invoice, line, tax } = types;
  for (const key of ['invoice', 'line', 'tax'] as const) {
    if (hides(policy, types[key], READ_OF_CREDIT[key])) return 'hidden';
  }
  const shown = async (type: RecordTypeDef, rows: readonly RecordRow[]) => {
    for (let from = 0; from < rows.length; from += IDS) {
      const ids = rows.slice(from, from + IDS).map((row) => row.id);
      if ((await ctx.store.getMany(type.id, ids)).length !== ids.length) return false;
    }
    return true;
  };
  if (source === null || !(await shown(invoice, [source.header]))) return 'absent';
  const all =
    (await shown(invoice, source.notes)) &&
    (await shown(line, source.lines)) &&
    (await shown(tax, source.taxes));
  return all ? 'seen' : 'hidden';
}

// ---------- before the change ----------

/** What a posting read of a draft before its change. */
export interface PreparedPosting {
  document: InvoiceDocument;
  /** The customer's record as the system read it with the document: what `customerOn` answers. */
  customer: unknown;
  /** The invoice a credit note credits. */
  credits: string | null;
  loaded: LoadedInvoice;
  settings: InvoicingSettings;
  exchangeRate: string;
  expectedTotal: PostInput['expectedTotal'];
}

const readerAs = (ctx: InvoicingContext): ReadAs => ({
  schema: ctx.schema,
  policy: systemPolicy(),
  actor: ctx.actor,
});

/** `LoadInput.placeReader` of a caller: for the place of a service on a product, and nothing else. */
export const placeReaderOf = (ctx: InvoicingContext): InvoiceReader => {
  const as = readerAs(ctx);
  return { store: createRecordStore({ ...as, db: ctx.db }), policy: as.policy };
};

/** The rate the document is posted with, as it will be read back. */
async function rateOf(
  ctx: InvoicingContext,
  sent: string | null,
  q: { from: string; entity: LegalEntity; day: string },
): Promise<string> {
  const { from, entity, day } = q;
  if (from === entity.baseCurrency) {
    if (sent !== null) throw refused('exchangeRate', 'not_needed');
    return '1';
  }
  if (sent !== null) return sent;
  const found = await rateSourceFor(ctx.tenant.id, { db: ctx.db }).rateOn({
    from,
    to: entity.baseCurrency,
    day,
    rateType: entity.rateType,
  });
  const rate = found === null ? null : storedRate(found.rate);
  if (rate === null) throw refused('exchangeRate', 'no_rate');
  return rate;
}

/** Refuses a posting whose total is not the one the poster was shown; it does not say which it is. */
function assertExpected(
  expected: PostInput['expectedTotal'],
  { total, currency }: ComputedInvoice,
): void {
  if (expected === undefined) return;
  if (expected.amount !== total || expected.currency !== currency) throw stale();
}

/** The rate the credited invoice was posted with, which its credit notes keep. */
function creditedRate(types: InvoicingTypes, source: CreditSource, sent: string | null): string {
  if (sent !== null) throw refused('exchangeRate', 'not_needed');
  const stored = cellsOf(types.invoice, source.header).number('exchange_rate');
  const written = stored === null ? null : toDecimalString(stored, EXCHANGE_DIGITS);
  const rate = written === null ? null : storedRate(written);
  if (rate === null) throw new Error('a posted invoice has no exchange rate');
  return rate;
}

/**
 * Reads everything a posting needs that takes a connection of its own, and refuses what can be
 * refused now; it claims nothing. Null for a document that is no draft: the change then answers a
 * repeated command, or `not_draft`.
 *
 * One thing it writes, as the job `invoicing.recalc` does and mostly did before: on a line that takes
 * the place of its service from the product, that place, so that the posted line holds what it was
 * taxed by. The draft is the same document with it; it is then read again (`kept`).
 */
export async function preparePosting(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  sentRate: string | null,
  deps: VatDeps = {},
  kept = false,
): Promise<PreparedPosting | null> {
  const as = readerAs(ctx);
  const read = await readDocument(ctx.db, types, as, input.id, async (tx, header) =>
    isCredit(types, header)
      ? { customer: null, source: await creditedInvoice(tx, types, as, header) }
      : { customer: await customerOn(tx, types, as, header), source: null },
  );
  if (read === null) throw new InvoicingNotFound();
  const { beside, ...document } = read;
  const { customer, source: credited } = beside ?? { customer: null, source: null };
  const { header, lines } = document;
  const cells = cellsOf(types.invoice, header);
  if (cells.text('status') !== 'draft') return null;
  // Asked after the row was read and held to its version under the lock: the row that is posted is
  // the row the rule was asked about.
  if (!(await ctx.store.allows(types.invoice.id, 'post', header.id))) throw new ForbiddenError();
  if (header.version !== input.expectedVersion) throw stale();
  // Before anything is computed, so a right and a wrong amount get one answer.
  const { expectedTotal } = input;
  const total = columns(types.invoice).total ?? '';
  if (
    expectedTotal !== undefined &&
    hiddenOf(effectivePolicy(ctx.policy, ctx.schema), types.invoice).has(total)
  ) {
    throw refused('expectedTotal', 'hidden_field');
  }

  // The same types are held to the published ones in the change, so nothing changes it meanwhile.
  const unnumbered = numberIssues(types);
  if (unnumbered.length > 0) throw new ValidationError(unnumbered);
  const own = [
    ...(await unstoredIssues(ctx.schema, types, document, ctx.store)),
    ...headerIssues(types, header),
  ];
  if (own.length > 0) throw new ValidationError(own);
  if (lines.length > MAX_LINES) throw refused('lines', 'too_many_lines');
  // Before the loader, which may ask VIES: a question for a company that posts nothing any more
  // would count for the day's cap. The change asks again under its lock.
  const seller = await getEntity(ctx.db, cells.text('legal_entity_id') ?? '');
  const archived = seller === null ? [] : entityIssues(seller);
  if (archived.length > 0) throw new ValidationError(archived);
  const loaded = await loadInvoiceContext(
    ctx,
    {
      header,
      lines,
      schema: ctx.schema,
      types,
      reader: ctx,
      placeReader: placeReaderOf(ctx),
      vat: 'posting',
    },
    deps,
  );
  const { entity } = loaded;
  // One the poster may not read is to them one that is not there, as `calculate` says it: the credit
  // note would change its open amount and take its buyer over. A hidden value of it stops nothing.
  const [shown] =
    credited === null ? [] : await ctx.store.getMany(types.invoice.id, [credited.header.id]);
  const source = shown === undefined ? null : credited;
  // Another engine may call a provider, and the change below computes the document once more.
  if (loaded.input.engine?.name !== 'pack') throw refused('legalEntityId', 'tax_engine_missing');
  if (loaded.vatIssue !== undefined) throw refused('buyer_vat_number', loaded.vatIssue);
  const judged = await computeDocument(types, header, source, loaded, (tax) => ({
    ...loaded.input,
    ...(tax === undefined ? {} : { credited: tax }),
  }));
  const issues = judged === null ? [] : issuesOf(types, header, loaded, judged.computed);
  if (issues.length > 0) throw new ValidationError(issues);
  if (judged !== null) assertExpected(expectedTotal, judged.computed);
  const exchangeRate =
    source === null
      ? await rateOf(ctx, sentRate, {
          from: cells.text('currency') ?? entity.baseCurrency,
          entity,
          day: cells.text('issue_date') as string,
        })
      : creditedRate(types, source, sentRate);
  if (loaded.places.length > 0) {
    // Another product or another word meanwhile: the poster looks again.
    if (kept) throw stale();
    await keepPlaces(ctx.db, as, types, header.id, loaded.places, 'posting');
    return preparePosting(ctx, types, input, sentRate, deps, true);
  }
  return {
    document,
    customer,
    credits: source?.header.id ?? null,
    expectedTotal,
    loaded,
    settings: await invoicingSettingsOf(ctx.db, entity.id),
    exchangeRate,
  };
}

/**
 * Writes the places on lines of the draft `id` as the system. `InvoicingConflict` when a line or the
 * draft is not what it was read as; a `ValidationError` at the line that does not take its place.
 * Never inside another change.
 *
 * The lines that hold the place every line starts with are written in one change, all or none: line
 * by line the 1,000 lines of a long invoice took longer than a change may. The system writes go no
 * further than that (`overDefault`) and ask no rule of the tenant, so two kinds of lines are saved
 * one by one by the store, and those before a refused one stay: a line whose place the system took
 * from its product before and that takes another one now, and every line of a type with rules.
 */
export async function keepPlaces(
  db: TenantDb,
  as: ReadAs,
  types: InvoicingTypes,
  id: string,
  taken: LoadedInvoice['places'],
  by: Keeper,
): Promise<void> {
  const { line } = types;
  const field = placeField(line);
  if (field === undefined || taken.length === 0) return;
  const actor = { userId: null, staffId: null, requestId: as.actor.requestId };
  const ruled = (plansOf(as.schema).types.get(line.id)?.rules ?? []).length > 0;
  const rowsOfPlaces = (some: LoadedInvoice['places']) =>
    some.map(({ id: row, version, place }) => ({
      id: row,
      expectedVersion: version,
      values: { [field]: place },
      commandId: placeCommand(by, row, version),
    }));
  const together = (one: LoadedInvoice['places'][number]) => !ruled && one.held === SUPPLIER;
  const rows = rowsOfPlaces(taken.filter(together));
  const apart = rowsOfPlaces(taken.filter((one) => !together(one)));
  const kept = async (write: () => Promise<unknown>, at?: string): Promise<void> => {
    try {
      await write();
    } catch (error) {
      if (error instanceof ConflictError || error instanceof NotFoundError) throw stale();
      if (!(error instanceof ValidationError)) throw error;
      // The poster can correct the line as it stands.
      const { rowId = at } = error as { rowId?: string };
      throw refused(`lines.${rowId}`, 'service_place_not_kept');
    }
  };
  if (rows.length > 0) await kept(() => keepTogether(db, { ...as, actor }, types, id, rows));
  const store = createRecordStore({ ...as, db, actor });
  for (const { id: row, ...input } of apart) {
    await kept(() => store.update(line.id, row, input), row);
  }
}

/** The one change of `keepPlaces`: `rows` as `writeSystemRows` takes them. */
async function keepTogether(
  db: TenantDb,
  as: ReadAs,
  types: InvoicingTypes,
  id: string,
  rows: (Parameters<typeof writeSystemRows>[2][number] & { expectedVersion: number })[],
): Promise<void> {
  const { invoice, line } = types;
  const { actor } = as;
  await commitChange<{ header: RecordRow; before: RecordRow[]; after: RecordRow[] }>(db, {
    actor,
    action: PLACE_ACTION,
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const schema = await publishedSchemaIn(tx);
      if (!isDeepStrictEqual(invoicingTypes(schema), types)) throw stale();
      const system: SystemCtx = { tx, schema, actor };
      const header = await lockDocument(system, invoice.id, id);
      if (header?.status !== 'draft') throw stale();
      if ((await countLines(tx, types, { ...as, schema }, id)) > MAX_LINES) throw stale();
      const before = await readChildren(system, line.id, columns(line).invoice_id as string, id);
      const versions = new Map(before.map((row) => [row.id, row.version]));
      if (rows.some((row) => versions.get(row.id) !== row.expectedVersion)) throw stale();
      const after = await writeSystemRows(system, line.id, rows, { overDefault: true });
      return { header, before, after };
    },
    // The values are in the history of the lines, as those of the figures.
    audit: ({ header, after }) => ({
      typeId: invoice.id,
      version: header.version,
      changes: {},
      lines: after.length,
    }),
    events: ({ before, after }) => {
      const written = new Set(after.map((row) => row.id));
      return rowEvents(
        before.filter((row) => written.has(row.id)),
        after,
      );
    },
  });
}

// ---------- the change ----------

/** Ends the change of a command that was carried out before; never leaves this file. */
class Replay extends Error {}

interface Posted {
  before: RecordRow;
  after: RecordRow;
  events: OutboxEvent[];
  warnings: LineWarning[];
}

/**
 * The company of the locked document, held until the change ends. The currency is locked first: it
 * updates the row on the company's first posting, and an update after a shared lock would make two
 * first postings wait for each other.
 */
async function holdEntity(tx: TenantWriteTx, was: LegalEntity): Promise<LegalEntity> {
  await lockEntityCurrency(tx, was.id);
  await tx.query(
    `select 1 from tenant.legal_entities where tenant_id = $1::uuid and id = $2::uuid for share`,
    [tx.tenantId, was.id],
  );
  // A statement of its own, after the wait.
  const entity = await entityIn(tx, was.id);
  if (entity === null) throw stale();
  const archived = entityIssues(entity);
  if (archived.length > 0) throw new ValidationError(archived);
  const same = (['baseCurrency', 'country', 'vatNumber'] as const).every(
    (key) => entity[key] === was[key],
  );
  if (!same) throw stale();
  return entity;
}

const orNull = (text: string | undefined): string | null => (text ? text : null);

/** The company's address, a line of text for each line of an envelope: three at most. */
const addressText = ({ line1, line2, postalCode, city, region }: LegalEntity['address']) =>
  orNull(
    [line1, line2, [postalCode, city, region].filter(Boolean).join(' ')].filter(Boolean).join('\n'),
  );

/** The account an invoice asks to be paid to: `<kind>:<account>`, then `:<bic>` when it has one. */
const accountText = ([first]: InvoicingSettings['accounts']): string | null =>
  first ? [first.kind, first.account, ...(first.bic ? [first.bic] : [])].join(':') : null;

/** The due date, or the refusal of one that is no date any more. */
function dueOn(issueDate: string, days: number): string {
  try {
    return dueDate(issueDate, days);
  } catch (error) {
    if (error instanceof RangeError) throw refused('due_date', 'out_of_range');
    throw error;
  }
}

function referenceOf(number: string, ocr: boolean): string {
  try {
    return paymentReference(number, { ocr });
  } catch (error) {
    if (error instanceof TermsError) throw refused('payment_reference', error.code);
    throw error;
  }
}

/**
 * The values of `given` for the fields that `row` leaves empty; an empty text counts as empty. One
 * that a formula leaves empty cannot be filled: `skipped` names it.
 */
const onlyEmpty = (
  type: RecordTypeDef,
  row: RecordRow,
  given: Record<string, FieldValue | null>,
): { values: Record<string, FieldValue>; skipped: string[] } => {
  const ids = columns(type);
  const computed = formulasOf(type);
  const values: Record<string, FieldValue> = {};
  const skipped: string[] = [];
  for (const [column, value] of Object.entries(given)) {
    const id = ids[column] ?? '';
    if (value === null || (row.values[id] ?? '') !== '') continue;
    if (computed.has(id)) skipped.push(column);
    else values[column] = value;
  }
  return { values, skipped };
};

/**
 * The first column the amounts were computed from that a formula of the row changed by the write of
 * the amounts (a discount that reads `net_amount`): the document would then contradict itself.
 */
function moved(
  type: RecordTypeDef,
  read: readonly string[],
  before: RecordRow,
  after: RecordRow,
): string | undefined {
  const ids = columns(type);
  const computed = formulasOf(type);
  return read.find((column) => {
    const id = ids[column] ?? '';
    const [was, is] = [before.values[id] ?? null, after.values[id] ?? null];
    return computed.has(id) && !isDeepStrictEqual(was, is);
  });
}

/**
 * The operational columns of the invoice `row` after a credit of `total`. It is `reversed` when every
 * tax row is used up, or when all of its money is credited: with a discount row, partial credits can
 * reach the total while rows without VAT are left (with VAT left: `vat_uncredited`). An invoice of 0 is at its total
 * from the start, so for it only the first counts.
 */
function creditedColumns(
  types: InvoicingTypes,
  row: RecordRow,
  total: number,
  complete: boolean,
): Record<string, FieldValue> {
  const cells = cellsOf(types.invoice, row);
  const amountOf = (column: string) => cells.money(column)?.amount ?? 0;
  const currency = cells.text('currency') as string;
  const was = amountOf('total');
  const credited = amountOf('credited_amount') + total;
  const open = openAmount({ total: was, credited, paid: amountOf('paid_amount') });
  const reversed = complete || (was !== 0 && credited === was);
  return {
    credited_amount: { amount: credited, currency },
    open_amount: { amount: open, currency },
    // What was owed before any payment, or a credit alone would read as a part payment.
    payment_state: paymentStateOf(was - credited, open),
    ...(reversed ? { status: 'reversed' } : {}),
  };
}

/** The column of `FILLED` that a formula empties by the write of the header (one that reads it). */
function emptied(type: RecordTypeDef, before: RecordRow, after: RecordRow): string | undefined {
  const ids = columns(type);
  const has = (row: RecordRow, column: string) => (row.values[ids[column] ?? ''] ?? '') !== '';
  return FILLED.find((column) => has(before, column) && !has(after, column));
}

/** Posts the locked draft `before`, on `tx` alone. */
async function post(
  tx: TenantWriteTx,
  ctx: InvoicingContext,
  types: InvoicingTypes,
  { document, customer, credits, loaded, settings, exchangeRate, expectedTotal }: PreparedPosting,
  system: SystemCtx,
  before: RecordRow,
  now: Date,
): Promise<Posted> {
  const as = readerAs(ctx);
  const { id } = before;
  const childrenOf = (type: RecordTypeDef) =>
    readChildren(system, type.id, columns(type).invoice_id as string, id);
  if ((await countLines(tx, types, as, id)) !== document.lines.length) throw stale();
  const lines = await childrenOf(types.line);
  const taxesBefore = await childrenOf(types.tax);
  const entity = await holdEntity(tx, loaded.entity);

  // Held to what was read before: a system read against a system read. What a credit note credits is
  // locked too, so it is read anew, with every credit note posted by now.
  const note = isCredit(types, before);
  const source = note ? await creditedInvoice(tx, types, as, before) : null;
  const same =
    (source?.header.id ?? null) === credits &&
    isDeepStrictEqual(linesRead(types.line, lines), linesRead(types.line, document.lines)) &&
    (note || isDeepStrictEqual(await customerOn(tx, types, as, before), customer));
  const judged = same
    ? await computeDocument(types, before, source, loaded, (credited) =>
        loaded.inputFor({ header: before, lines, credited }),
      )
    : null;
  if (judged === null) throw stale();
  const { input, computed } = judged;
  const issues = issuesOf(types, before, loaded, computed);
  if (issues.length > 0) throw new ValidationError(issues);
  // Again: another credit note posted since the reading can change what is left for this one.
  assertExpected(expectedTotal, computed);

  const { currency, netTotal, taxTotal, total } = computed;
  if (netTotal === null || taxTotal === null || total === null) {
    throw new Error('a document without an issue has its totals');
  }
  const base = entity.baseCurrency;
  const bases = basesOf(computed, { base, exchangeRate });
  if (bases === null) throw refused('total', 'out_of_range');
  const issueDate = cellsOf(types.invoice, before).text('issue_date') as string;
  await assertPeriodOpen(tx, entity.id, 'sales', issueDate, 'issue_date');
  const { customer: buyer } = loaded;
  // Asked of the terms only when the draft names no day itself. Nobody pays a credit note.
  const due =
    !note && cellsOf(types.invoice, before).text('due_date') === null
      ? dueOn(issueDate, buyer.termsDays ?? settings.paymentTermsDays)
      : null;

  const money = (amount: number) => ({ amount, currency });
  const inBase = (amount: number) => ({ amount, currency: base });

  const computedLine = new Map(computed.lines.map((line) => [line.id, line]));
  const lineWrites = lines.map((row) => {
    const line = computedLine.get(row.id);
    if (!line || line.net === null || line.rate === null || line.taxCode === null) {
      throw new Error('a document without an issue has its lines');
    }
    const values = {
      net_amount: money(line.net),
      net_base: inBase(bases.lines.get(row.id) as number),
      tax_category: line.category,
      tax_rate: Number(line.rate),
      posted_tax_code: line.taxCode,
      // A formula may leave the code empty: `posted_tax_code` still says which it was.
      ...onlyEmpty(types.line, row, { tax_code: line.taxCode }).values,
    };
    return { id: row.id, values: valuesByField(types.line, values) };
  });
  const written = await writeSystemRows(system, types.line.id, lineWrites, { fillEmpty: true });
  const lineAfter = new Map(written.map((row) => [row.id, row]));
  if (lines.some((row) => moved(types.line, READ.line, row, lineAfter.get(row.id) ?? row))) {
    throw refused('lines', 'formula_conflict');
  }

  const { changed } = await replaceSystemRows(
    system,
    types.tax.id,
    columns(types.tax).invoice_id as string,
    id,
    computed.breakdown.map((row) => {
      const { key, values } = taxRow(types.tax, row, currency, (text) =>
        exemptionTextOf(text, loaded.language),
      );
      const { taxable, tax } = bases.rows.get(taxRowKey(row)) as { taxable: number; tax: number };
      const base = { taxable_base: inBase(taxable), tax_base: inBase(tax) };
      return { key, values: { ...values, ...valuesByField(types.tax, base) } };
    }),
    storedTaxRowKey(types.tax),
  );
  const taxesAfter = changed ? await childrenOf(types.tax) : taxesBefore;

  // Last, so the row of the counter is held for the header's write only. The number is written by
  // the same function as every other column, so a rollback gives it back.
  const { fieldId: numberField, value: number } = await takePostingNumber(
    system,
    types.invoice.id,
    before,
  );
  await fault?.(tx);

  const buyerFields =
    source === null
      ? {
          buyer_name: buyer.name,
          buyer_vat_number: input.buyer.vatNumber,
          buyer_country: input.buyer.country,
          buyer_registration_number: buyer.registrationNumber,
          buyer_peppol_id: buyer.peppolId,
          buyer_address: buyer.address,
          buyer_email: buyer.email,
        }
      : // As issued, never as the customer is today: the credited tax was that buyer's.
        Object.fromEntries(
          BUYER.map((column) => [column, cellsOf(types.invoice, source.header).text(column)]),
        );
  const filled = onlyEmpty(types.invoice, before, {
    currency,
    due_date: due,
    ...buyerFields,
  });
  // Kept without what the poster was told it has, it would not be the document they posted.
  if (filled.skipped.length > 0) {
    throw new ValidationError(filled.skipped.map((path) => ({ path, code: 'formula_conflict' })));
  }
  // A credit note settles on its invoice: counted open here too, the money would stand twice.
  const open = note ? 0 : openAmount({ total, credited: 0, paid: 0 });
  const header = {
    status: 'posted',
    posted_at: now.toISOString(),
    posted_by: ctx.actor.userId,
    seller_name: entity.legalName || entity.name,
    seller_vat_number: orNull(entity.vatNumber),
    seller_registration_number: orNull(entity.registrationNumber),
    seller_country: entity.country,
    seller_address: addressText(entity.address),
    seller_peppol_id: orNull(settings.peppolId),
    payment_account: accountText(settings.accounts),
    payment_reference: referenceOf(number, settings.ocr),
    exchange_rate: Number(exchangeRate),
    net_total: money(netTotal),
    tax_total: money(taxTotal),
    total: money(total),
    net_total_base: inBase(bases.netTotal),
    tax_total_base: inBase(bases.taxTotal),
    total_base: inBase(bases.total),
    paid_amount: money(0),
    credited_amount: money(0),
    open_amount: money(open),
    payment_state: paymentStateOf(total, open),
    ...filled.values,
  };
  // A value of the buyer the person can type on the invoice in a form the field takes; then nothing
  // is copied. One of the seller only the company or the field can put right. Those of the lines and
  // the tax rows are among the issues of the computation.
  const unfitting = unfit(types.invoice, header);
  if (unfitting.length > 0) throw new ValidationError(unfitting);
  const after = await writeSystemColumns(
    system,
    types.invoice.id,
    id,
    { ...valuesByField(types.invoice, header), [numberField]: number },
    { fillEmpty: true },
  );
  const conflict =
    moved(types.invoice, READ.invoice, before, after) ?? emptied(types.invoice, before, after);
  if (conflict !== undefined) throw refused(conflict, 'formula_conflict');
  const reduced =
    source === null
      ? []
      : [
          await writeSystemColumns(
            system,
            types.invoice.id,
            source.header.id,
            valuesByField(
              types.invoice,
              creditedColumns(types, source.header, total, computed.complete === true),
            ),
          ),
        ];
  const { invoice } = types;
  const kind = cellsOf(invoice, before).text('kind') ?? 'invoice';
  return {
    before,
    after,
    warnings: computed.lines.flatMap((line) =>
      (line.warnings ?? []).map((code) => ({ path: `lines.${line.id}`, code })),
    ),
    events: [
      ...rowEvents(lines, written),
      ...rowEvents(taxesBefore, taxesAfter),
      ...rowEvents([before], [after]),
      ...rowEvents(source === null ? [] : [source.header], reduced),
      {
        topic: 'invoicing.document.posted',
        payload: { typeId: invoice.id, id, kind, legalEntityId: entity.id },
      },
    ],
  };
}

/**
 * The one change of a posting; answers the warnings it was made with. A command carried out before
 * ends it with nothing written and none to tell: they are kept nowhere.
 */
export async function writePosting(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  prepared: PreparedPosting | null,
  now: Date,
): Promise<LineWarning[]> {
  const { commandId } = input;
  const object = { kind: 'record', id: input.id };
  const change: Change<Posted> = {
    actor: ctx.actor,
    action: POST_ACTION,
    object,
    authorize: async (tx) => {
      const claim = { commandId, actor: ctx.actor, action: POST_ACTION, object };
      if ((await claimCommand(tx, claim)).replay) throw new Replay();
    },
    validate: async () => {},
    apply: async (tx) => {
      const schema = await publishedSchemaIn(tx);
      if (!isDeepStrictEqual(invoicingTypes(schema), types)) throw stale();
      const system: SystemCtx = { tx, schema, actor: ctx.actor };
      // Both documents before any line or write, in the order everybody locks several documents in.
      const locked = new Map<string, Awaited<ReturnType<typeof lockDocument>>>();
      const credits = prepared?.credits ?? null;
      for (const one of [input.id, ...(credits === null ? [] : [credits])].sort()) {
        locked.set(one, await lockDocument(system, types.invoice.id, one));
      }
      const before = locked.get(input.id) ?? null;
      if (before === null) throw new InvoicingNotFound();
      const { status, ...row } = before;
      if (status !== 'draft') throw refused('id', 'not_draft');
      if (prepared === null || row.version !== input.expectedVersion) throw stale();
      const posted = await post(tx, ctx, types, prepared, system, row, now);
      const { typeId, id, version } = posted.after;
      await completeCommand(tx, commandId, { typeId, id, version });
      return posted;
    },
    audit: ({ before, after }) => {
      const check = prepared?.loaded.vatCheck;
      return { ...recordDetail(before, after), ...(check ? { vatCheck: { ...check } } : {}) };
    },
    events: ({ events }) => events,
  };
  try {
    return (await commitChange(ctx.db, change)).warnings;
  } catch (error) {
    if (error instanceof Replay) return [];
    throw error;
  }
}

// ---------- the call ----------

/** What a person should confirm of a line, in the form of an issue; it stopped nothing. */
export interface LineWarning {
  path: string;
  code: string;
}
/** The posted record as the poster may see it, with the warnings of its lines when there are any. */
export type PostedInvoice = RecordRow & { warnings?: LineWarning[] };

/** The columns of a line that say its tax: a warning tells of it. */
const TAX_OF_LINE = ['tax_category', 'tax_rate', 'posted_tax_code'] as const;

/**
 * Whether the caller may be told the warnings: no column the computation reads, none that says the
 * tax of a line, and no line of the document is hidden from them.
 */
async function seesWarnings(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  id: string,
  lines: readonly { id: string }[],
): Promise<boolean> {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const ofLine = [...READ.line, ...TAX_OF_LINE];
  if (hides(policy, types.invoice, READ.invoice) || hides(policy, types.line, ofLine)) return false;
  const seen = new Set((await rowsOf(ctx.store, types.line, id)).map((row) => row.id));
  return lines.every((row) => seen.has(row.id));
}

/**
 * What the caller sent, and the configuration: what is said there says nothing about the document but
 * its status, which is asked before this.
 */
const isBeside = ({ path, code }: Issue): boolean =>
  path === 'commandId' || path === 'expectedTotal' || code === 'invalid_rate' || code === NO_NUMBER;

/** Whether an issue stands at a column that is hidden on one of the types that have it. */
const namesHidden = (
  policy: AccessPolicy,
  types: InvoicingTypes,
  issues: readonly Issue[],
): boolean =>
  [types.invoice, types.line, types.tax].some((type) => {
    const named = issues.flatMap(({ path }) => (columns(type)[path] === undefined ? [] : [path]));
    return named.length > 0 && hides(policy, type, named);
  });

/**
 * What the poster is told in place of `error`. When something the posting reads is hidden from
 * them (a column, or a line their rules leave out), every refusal that rests on the document is the
 * one issue `hidden_field`, whatever stands behind it. So is one at any hidden column of the invoice,
 * its lines or its tax rows: it says what the posting would write there, or that the column is empty.
 *
 * From whom the status is hidden, every refusal of the call is that one, whatever it rests on: some
 * are reached by a draft alone (another version or total, no right on this row, no number at posting)
 * and others by a posted invoice alone, so any second answer would tell the two apart.
 */
async function forPoster(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  id: string,
  error: unknown,
): Promise<unknown> {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const refusal = [ValidationError, InvoicingConflict, ForbiddenError].some(
    (kind) => error instanceof kind,
  );
  if (refusal && hides(policy, types.invoice, ['status'])) return refused('id', 'hidden_field');
  if (!(error instanceof ValidationError)) return error;
  const beside = error.issues.every(isBeside);
  let masked =
    !beside &&
    (hides(policy, types.invoice, READ.invoice) ||
      hides(policy, types.line, READ.line) ||
      namesHidden(policy, types, error.issues));
  if (!beside && !masked) {
    const as = readerAs(ctx);
    const document = await readDocument(ctx.db, types, as, id, async (tx, header) =>
      isCredit(types, header) ? { source: await creditedInvoice(tx, types, as, header) } : null,
    );
    const seen = new Set((await rowsOf(ctx.store, types.line, id)).map((row) => row.id));
    masked = document?.lines.some((row) => !seen.has(row.id)) === true;
    if (!masked && document?.beside != null) {
      const { source } = document.beside;
      const credits = cellsOf(types.invoice, document.header).text('credits_id') !== null;
      const sight = credits ? await sightOfCredited(ctx, types, source) : 'seen';
      // The one refusal of an invoice that is not there: nothing else may tell the two apart.
      if (sight === 'absent') return refused('credits', 'credit_mismatch');
      masked = sight === 'hidden';
    }
  }
  if (masked) return refused('id', 'hidden_field');
  // A refusal of the system's write names its field even when the poster may not see it.
  const caller = {
    db: ctx.db,
    schema: ctx.schema,
    policy,
    actor: ctx.actor,
    now: () => new Date(),
  };
  return [types.invoice, types.line, types.tax].reduce(
    (refusal, type) => forCaller(caller, type, refusal),
    error,
  );
}

/**
 * Posts the draft `id` for a member, or refuses and changes nothing; answers the record as the
 * poster may see it. `InvoicingNotFound` for a record they may not read, `ForbiddenError` without
 * the right `post` on it, `InvoicingConflict` when it is not the version they saw or something it
 * rests on changed meanwhile, `ValidationError` for everything that stands against the document. A
 * poster from whom something the tax rests on is hidden is told no warning, and one from whom the
 * status is hidden one refusal for every cause (`forPoster`).
 */
export async function postInvoice(
  ctx: InvoicingContext,
  input: PostInput,
  deps: VatDeps = {},
): Promise<PostedInvoice> {
  const types = requireInvoicingTypes(ctx.schema);
  const invoice = types.invoice.id;
  const shown = async (): Promise<RecordRow> => {
    const [row] = await ctx.store.getMany(invoice, [input.id]);
    if (row === undefined) throw new InvoicingNotFound();
    return row;
  };
  // As stored: the claim, the audit and the events name the row as it is kept.
  const { id } = await shown();
  if (!(await ctx.store.allows(invoice, 'post'))) throw new ForbiddenError();
  if (!COMMAND_ID.test(input.commandId)) throw refused('commandId', 'invalid_format');
  const sent = input.exchangeRate === undefined ? null : storedRate(input.exchangeRate);
  if (input.exchangeRate !== undefined && sent === null) {
    throw refused('exchangeRate', 'invalid_rate');
  }
  const call = { ...input, id };
  let warnings: LineWarning[] = [];
  let lines: readonly RecordRow[] = [];
  try {
    let prepared: PreparedPosting | null = null;
    try {
      prepared = await preparePosting(ctx, types, call, sent, deps);
    } catch (error) {
      // The same command sent twice at once: the other call may have posted it while this one read,
      // and its answer must not become a refusal. The change then answers it.
      const now = await readDocument(ctx.db, types, readerAs(ctx), id);
      if (now === null || cellsOf(types.invoice, now.header).text('status') === 'draft') {
        throw error;
      }
    }
    lines = prepared?.document.lines ?? [];
    warnings = await writePosting(ctx, types, call, prepared, deps.now?.() ?? new Date());
  } catch (error) {
    throw await forPoster(ctx, types, id, error);
  }
  const posted = await shown();
  const told = warnings.length > 0 && (await seesWarnings(ctx, types, id, lines));
  return told ? { ...posted, warnings } : posted;
}

// ---------- the draft of a credit note ----------

/** What a credit note takes over: of the invoice's header, and of each line. */
const COPIED = {
  invoice: ['legal_entity_id', 'customer_id', 'currency', ...BUYER],
  line: [
    'position',
    'product_id',
    'description',
    'quantity',
    'unit',
    'unit_price',
    'discount_percent',
    'supply',
    // Only a template that has the field on the lines: without it nothing is copied. It is the place
    // the line was taxed by, never what the product says today.
    'service_place',
  ],
} as const;

/**
 * The figures of a posted line that its copy starts with, as the job would write them: a formula of
 * the tenant may read them (a discount from `net_amount`), and without them it would give the copy
 * another discount than the line was posted with. Who may not see them does not see them there.
 */
const FIGURES = ['net_amount', 'tax_category', 'tax_rate'] as const;

/** Whether the caller may see every value a credit note takes over, and what decides that it may. */
export function seesCopied(ctx: InvoicingContext, types: InvoicingTypes): boolean {
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  return (
    !hides(policy, types.invoice, ['kind', 'status', ...COPIED.invoice]) &&
    !hides(policy, types.line, ['invoice_id', 'posted_tax_code', ...COPIED.line])
  );
}

export interface CreditDraft {
  source: RecordRow;
  id: string;
  events: OutboxEvent[];
}

/**
 * Makes the draft of a credit note of the posted invoice `id`, on `tx` alone, with all its lines; or
 * refuses. The caller's rules hold on the invoice (`post`) and on the rows as they were written
 * (`create`), as the store's own `create` asks them; what they may not see is never left out in
 * silence.
 */
export async function createCreditDraft(
  tx: TenantWriteTx,
  ctx: InvoicingContext,
  id: string,
  now: Date,
): Promise<CreditDraft> {
  const schema = await publishedSchemaIn(tx);
  const types = requireInvoicingTypes(ctx.schema);
  if (!isDeepStrictEqual(invoicingTypes(schema), types)) throw stale();
  const { invoice, line } = types;
  const system: SystemCtx = { tx, schema, actor: ctx.actor };
  const locked = await lockDocument(system, invoice.id, id);
  if (locked === null) throw new InvoicingNotFound();
  const own = storeOn(tx, { schema, policy: ctx.policy, actor: ctx.actor });
  if (!(await own.allows(invoice.id, 'post', id))) throw new ForbiddenError();
  const { status, ...source } = locked;
  const cells = cellsOf(invoice, source);
  if (status === 'draft') throw refused('id', 'not_posted');
  if (cells.text('kind') !== 'invoice') throw refused('id', 'not_creditable');
  if (status === 'reversed') throw refused('id', 'fully_credited');

  const invoiceField = columns(line).invoice_id as string;
  const lines = await readChildren(system, line.id, invoiceField, id);
  if ((await rowsOf(own, line, id)).length !== lines.length) throw new ForbiddenError();
  const entity = await entityIn(tx, cells.text('legal_entity_id') as string);
  if (entity === null) throw stale();
  /**
   * What the copies of `rows` are written with, by field; a field with a formula works its value out
   * itself. The tenant may have mapped a column with another field since the invoice was posted: what
   * that one does not take is an issue at the column.
   */
  const copiesOf = (
    type: RecordTypeDef,
    rows: readonly RecordRow[],
    copied: readonly string[],
    given: (row: RecordRow) => Record<string, FieldValue | null>,
  ) => {
    const ids = columns(type);
    const computed = formulasOf(type);
    const values = rows.map((row) => {
      const taken = copied.flatMap((column): [string, FieldValue | null][] => {
        const value = row.values[ids[column] ?? ''];
        return value === undefined ? [] : [[column, value]];
      });
      const all = [...taken, ...Object.entries(given(row))];
      return Object.fromEntries(all.filter(([column]) => !computed.has(ids[column] ?? '')));
    });
    const issues = new Map(values.flatMap((of) => unfit(type, of)).map((i) => [i.path, i]));
    if (issues.size > 0) {
      const policy = effectivePolicy(ctx.policy, ctx.schema);
      if (hides(policy, type, [...issues.keys()])) throw refused('id', 'hidden_field');
      throw new ValidationError([...issues.values()]);
    }
    return values.map((of) => ({ values: valuesByField(type, of) }));
  };
  const [made] = await insertSystemRows(
    system,
    invoice.id,
    copiesOf(invoice, [source], COPIED.invoice, () => ({
      kind: 'credit_note',
      credits_id: id,
      issue_date: localDay(now, entity.timeZone),
    })),
  );
  if (made === undefined) throw new Error('the credit note was not made');
  const copies = await insertSystemRows(
    system,
    line.id,
    copiesOf(line, lines, [...COPIED.line, ...FIGURES], (row) => ({
      invoice_id: made,
      // The code the rules decided: it names one tax of the invoice, the chosen one may name two.
      tax_code: cellsOf(line, row).text('posted_tax_code'),
    })),
  );
  if (
    !(await own.allows(invoice.id, 'create', made)) ||
    (await rowsOf(own, line, made, 'create')).length !== copies.length
  ) {
    throw new ForbiddenError();
  }
  const created = ({ id: typeId }: RecordTypeDef, rows: readonly string[]) =>
    rowEvents(
      [],
      rows.map((row) => ({ typeId, id: row, version: 1 })),
    );
  return {
    source,
    id: made,
    events: [...created(invoice, [made]), ...created(line, copies)],
  };
}
