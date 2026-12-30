// Posting an invoice (design part 15, D12 to D16 and 4.6; Q15.65, Q15.70): a draft becomes a legal
// document with the next number of its company, or nothing changes. Two functions, one after the
// other: `preparePosting` reads what takes a connection of its own (the tax rules, the customer and
// the products, VIES, the rate); `writePosting` is one change that locks the document, holds it to
// what was read, computes it again from the locked rows and writes it. Nothing inside the change
// takes a second connection. Server only.
//
// WHAT THE POSTER MAY SEE. The right `post` decides, so the document is read as the system and a
// field hidden from the poster never stops a posting. The customer and the products are read with
// the poster's own store: nothing is copied from them that the poster may not see. The invoice a
// credit note credits must be one the poster may read, though not every value of it. A refusal that
// rests on values of the document tells nothing about a hidden one: it is `hidden_field` alone.
//
// A CREDIT NOTE (Q15.66) is posted by the same two functions. It repeats the tax of the invoice it
// credits, so no pack, engine or VIES decides anything; the invoice is locked with it, its rows are
// read under that lock, and its open amount changes in the same change. The reads and the writes of
// credits that use the system's rights stand here: `creditedInvoice` and `createCreditDraft`. Of an
// invoice whose tax came from a provider it takes back the stored tax per line and jurisdiction
// (Q15.135): what is stored of the invoice decides that, never the company as it is now, and the
// provider is not asked.
//
// A COMPANY WHOSE TAX A PROVIDER COMPUTES (Q15.133) is posted by the same two functions, or its draft
// waits: never with a guessed tax. The provider is asked by `preparePosting`, as the last thing before
// the change, for the rows it read; the change computes with that answer only when the rows it locked
// have the same hash, and calls nobody. Without an answer `writeWait` opens the draft's wait. What
// the jobs do with a waiting or a posted document afterwards uses the system's rights too and stands
// at the end: `retryPosting`, `endTaxWait`, `readTaxDocument` and `setTaxTransactionRef`.
//
// LOCK ORDER (`packages/records/src/store/documents.ts`): documents in the order of their ids (a
// credit note and its invoice), lines, the open wait, company, number counter.
import { isDeepStrictEqual } from 'node:util';
import {
  type Actor,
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
import type { AccessPolicy, FieldValue, RecordRow, RecordTypeDef, SchemaView } from '@erp/records';
import { getEntity, type LegalEntity, lockEntityCurrency } from '@erp/records/entities';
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
import type { TaxCategory } from '@erp/tax';
import { assertPeriodOpen } from '../finance/periods.ts';
import { registrationsIn } from '../finance/registrations.ts';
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
  type InvoicingContext,
  type InvoicingTypes,
  invoicingTypes,
  requireInvoicingTypes,
} from './context.ts';
import { InvoicingConflict, InvoicingNotFound, InvoicingTotalChanged } from './errors.ts';
import { recordDetail, rowEvents } from './events.ts';
import {
  cellsOf,
  hiddenOf,
  type LoadedInvoice,
  loadInvoiceContext,
  ownShipTo,
  SHIP_TO,
  sameProductFacts,
  upgraded,
} from './load.ts';
import {
  asksAgain,
  type CountedQuestions,
  documentHash,
  type PostDeps,
  type ProviderPosting,
  type RetryDeps,
  SHIP_TO_COLUMNS,
  taxedByProvider,
  taxForPosting,
  type WaitingPosting,
  waiterOf,
} from './provider-posting.ts';
import {
  basesOf,
  type CustomerReading,
  countLines,
  customerOn,
  everyRow,
  type InvoiceDocument,
  postedRate,
  providerCreditOf,
  type ReadAs,
  rateText,
  readDocument,
  rowsOf,
  storedProviderRowKey,
  storedRate,
  storedTaxRowKey,
  storeOn,
  taxedByUsRules,
  taxRow,
  taxRowKey,
  taxValues,
  unfit,
  valuesByField,
} from './rows.ts';
import { type InvoicingSettings, invoicingSettingsOf } from './settings.ts';
import {
  type ComputedProviderInvoice,
  computeProviderCredit,
  computeProviderInvoice,
  type ProviderTaxAnswer,
} from './tax-provider-engine.ts';
import { postingQuestions } from './tax-quotes.ts';
import {
  endWait,
  lockWait,
  openWait,
  openWaitOf,
  type TaxWait,
  type WaitEnd,
} from './tax-waits.ts';
import { dueDate, paymentReference, TermsError } from './terms.ts';
import { unstoredIssues } from './unstored.ts';
import { twinsInKeyOrder } from './us-tax/keys.ts';
import { shipToOf } from './us-tax/ship-to.ts';

export type { PostDeps, WaitingPosting } from './provider-posting.ts';

export const POST_ACTION = 'invoicing.document.post';
const WAIT_ACTION = 'invoicing.document.tax_wait';
const WAIT_END_ACTION = 'invoicing.document.tax_wait_end';
const TRANSACTION_ACTION = 'invoicing.document.tax_transaction';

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

/** The same for the engine `provider`: the ship-to beside them, and no tax code of a line. */
const READ_FOR_PROVIDER = {
  invoice: [...READ.invoice, ...SHIP_TO_COLUMNS],
  line: READ.line.filter((column) => column !== 'tax_code'),
} as const;
const FILLED_FOR_PROVIDER = [...FILLED, ...SHIP_TO_COLUMNS] as const;

/** The most tax rows of one document: what the system reads and replaces at once. */
const MAX_TAX_ROWS = 1000;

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

/** The fields of the type that a formula gives: nobody writes them. */
const formulasOf = (type: RecordTypeDef): ReadonlySet<string> =>
  new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));

const isCredit = (types: InvoicingTypes, header: RecordRow): boolean =>
  cellsOf(types.invoice, header).text('kind') === 'credit_note';

/** The buyer's name is the one thing of the buyer that no tax asks for. */
function buyerIssues(types: InvoicingTypes, header: RecordRow, loaded: LoadedInvoice): Issue[] {
  const name = cellsOf(types.invoice, header).text('buyer_name') ?? loaded.customer.name;
  // The buyer of a credit note is the one of its invoice, whatever that names.
  return name === null && !isCredit(types, header)
    ? [{ path: 'buyer_name', code: 'required' }]
    : [];
}

/** Every issue of a computed document, those of its header first. */
function issuesOf(
  types: InvoicingTypes,
  header: RecordRow,
  loaded: LoadedInvoice,
  computed: Pick<ComputedInvoice, 'issues'>,
): Issue[] {
  return [
    ...headerIssues(types, header),
    ...buyerIssues(types, header, loaded),
    ...computed.issues,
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
/** The same, and the ship-to of an invoice whose tax came from a provider: as posted, empty or not. */
const buyerOf = (provided: boolean): readonly string[] =>
  provided ? [...BUYER, ...SHIP_TO_COLUMNS] : BUYER;

/** Beside `READ`, what the refusals of a credit note rest on: of the invoice, its lines and tax. */
const READ_OF_CREDIT = {
  invoice: ['credits_id', 'total', 'credited_amount'],
  line: ['posted_tax_code', 'tax_category', 'tax_rate'],
  tax: ['invoice_id', 'category', 'rate', 'taxable', 'tax'],
} as const;
/** The same of an invoice whose tax came from a provider, which is credited line by line. */
const READ_OF_PROVIDER_CREDIT = {
  invoice: [...READ_OF_CREDIT.invoice, 'buyer_region'],
  line: [...READ_OF_CREDIT.line, 'net_amount', 'credits_line_id'],
  tax: [...READ_OF_CREDIT.tax, 'line_id'],
} as const;

/** The invoice a credit note credits, as the system reads it. */
export interface CreditSource {
  header: RecordRow;
  credited: CreditedInvoice;
  /** What it was read from: the lines of the invoice, its posted credit notes, the tax rows of all. */
  lines: readonly RecordRow[];
  taxes: readonly RecordRow[];
  notes: readonly RecordRow[];
  /** Its tax came from a provider: it is credited by `lines`, `noteLines` and `taxes` alone. */
  provided: boolean;
  /** The lines of its posted credit notes; read only when it is `provided`. */
  noteLines: readonly RecordRow[];
}

/** A page of ids in one filter. */
const IDS = 100;

/**
 * How many lines the document `id` has, those a rule hides from the caller too. A number to compare
 * with what the caller sees, never shown: `quoteInvoice` asks nothing for a document it holds in part.
 */
export const lineCountOf = (
  tx: TenantReadTx,
  types: InvoicingTypes,
  as: Omit<ReadAs, 'policy'>,
  id: string,
): Promise<number> => countLines(tx, types, { ...as, policy: systemPolicy() }, id);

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
  const provided = taxedByUsRules(types, source, lines);
  const earlier: RecordRow[] = [];
  const noteLines: RecordRow[] = [];
  for (let from = 0; from < notes.length; from += IDS) {
    const right = notes.slice(from, from + IDS).map((note) => ({ value: note.id }));
    const of = (type: RecordTypeDef) =>
      everyRow(store, type, {
        v: 1,
        root: { op: 'in', left: field(type, 'invoice_id'), right },
      });
    earlier.push(...(await of(tax)));
    if (provided) noteLines.push(...(await of(line)));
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
    provided,
    noteLines,
  };
}

/** Whether the document is a credit note that takes back a provider's tax. */
export const creditsProvided = (
  types: InvoicingTypes,
  header: RecordRow,
  source: CreditSource | null,
): source is CreditSource => source?.provided === true && isCredit(types, header);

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
  // The credited tax rests on these, and the sales of a state are added up by its region; a name or an
  // address may be corrected.
  const kept = ['buyer_country', 'buyer_vat_number', ...(source.provided ? ['buyer_region'] : [])];
  return kept.flatMap((column) => {
    const typed = own.text(column);
    return typed === null || typed === from.text(column) ? [] : at(column, 'credit_mismatch');
  });
}

/**
 * The issues of what the computation gives a line and a tax row that the tenant's own fields on
 * those columns do not take, each once, at its column. The chosen code of a line is written only
 * where the line has none, never over a formula, and never for a provider's tax.
 */
function unfitFigures(
  { line, tax }: InvoicingTypes,
  input: InvoiceInput,
  computed: ComputedInvoice | ComputedProviderInvoice,
  language: string,
): Issue[] {
  const { lines, breakdown, currency } = computed;
  const provided = 'taxPending' in computed;
  const chosen = new Map(input.lines.map(({ id, taxCode }) => [id, taxCode]));
  const formula = formulasOf(line).has(columns(line).tax_code ?? '');
  const found = [
    ...lines.flatMap(({ id, category, taxCode }) =>
      unfit(line, {
        tax_category: category,
        posted_tax_code: taxCode,
        ...(provided || formula || chosen.get(id) !== null ? {} : { tax_code: taxCode }),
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
): Promise<{ input: InvoiceInput; computed: ComputedInvoice | ComputedProviderInvoice } | null> {
  const issues = isCredit(types, header)
    ? creditIssues(types, header, source, entity.baseCurrency)
    : [];
  const input = inputOf(issues.length === 0 ? source?.credited : undefined);
  if (input === null) return null;
  // Before our own rules, which would take a provider's rows of one rate for one. An invoice without
  // such rows is credited by ours, whatever taxes the company now.
  if (creditsProvided(types, header, source)) {
    const { header: from, lines, noteLines, taxes } = source;
    // A tenant can take the fields away again: then nobody can say which line a row is of.
    const against = upgraded(types)
      ? issues
      : [...issues, { path: 'legalEntityId', code: 'invoicing_not_upgraded' }];
    const credit =
      against.length > 0 ? null : providerCreditOf(types, from, lines, noteLines, taxes);
    const computed = computeProviderCredit(input, credit, against);
    return { input, computed: fitting(types, input, computed, language) };
  }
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
      lines: computed.lines.map((line) => ({ ...line, ...none })),
      breakdown: [],
      netTotal: null,
      taxTotal: null,
      total: null,
      issues: [...computed.issues, ...unfitting],
    },
  };
}

/**
 * The figures of an invoice from the answer of its tax provider, for the rows the provider was asked
 * for; pure, so a posting runs it again under its lock. With a figure that a field of the tenant does
 * not take, or with more tax rows than a document may have, there is no tax and no total.
 */
export function computeWithAnswer(
  types: InvoicingTypes,
  input: InvoiceInput,
  answer: ProviderTaxAnswer,
  language: string,
): ComputedProviderInvoice {
  return fitting(types, input, computeProviderInvoice(input, answer), language);
}

/** `computed`, or without a tax and a total when its rows cannot be stored as they are. */
function fitting(
  types: InvoicingTypes,
  input: InvoiceInput,
  computed: ComputedProviderInvoice,
  language: string,
): ComputedProviderInvoice {
  if (computed.issues.length > 0) return computed;
  const issues = [
    ...(computed.breakdown.length > MAX_TAX_ROWS
      ? [{ path: 'lines', code: 'too_many_tax_rows' }]
      : []),
    ...unfitFigures(types, input, computed, language),
  ];
  if (issues.length === 0) return computed;
  const none = {
    category: null,
    rate: null,
    taxCode: null,
    reason: null,
    tax: null,
    netBase: null,
  };
  return {
    ...computed,
    lines: computed.lines.map((line) => ({ ...line, ...none })),
    breakdown: [],
    netTotal: null,
    taxTotal: null,
    total: null,
    base: null,
    issues,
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
  const read = source?.provided === true ? READ_OF_PROVIDER_CREDIT : READ_OF_CREDIT;
  for (const key of ['invoice', 'line', 'tax'] as const) {
    if (hides(policy, types[key], read[key])) return 'hidden';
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
    (await shown(line, source.noteLines)) &&
    (await shown(tax, source.taxes));
  return all ? 'seen' : 'hidden';
}

// ---------- before the change ----------

/** What a posting read of a draft before its change. */
export interface PreparedPosting {
  document: InvoiceDocument;
  /** The customer's record as the system read it with the document: what `customerOn` answers. */
  customer: CustomerReading | null;
  /** The invoice a credit note credits. */
  credits: string | null;
  loaded: LoadedInvoice;
  settings: InvoicingSettings;
  exchangeRate: string;
  expectedTotal: PostInput['expectedTotal'];
  /** Only for a company whose tax a provider computes. */
  provider?: ProviderPosting;
}

/** What acts with the system's rights: the caller of a posting, or a job. */
interface SystemReader {
  schema: SchemaView;
  actor: Actor;
}
const readerAs = (ctx: SystemReader): ReadAs => ({
  schema: ctx.schema,
  policy: systemPolicy(),
  actor: ctx.actor,
});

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
  { total, currency }: Pick<ComputedInvoice, 'total' | 'currency'>,
): void {
  if (expected === undefined) return;
  if (expected.amount !== total || expected.currency !== currency)
    throw new InvoicingTotalChanged();
}

/** The rate the credited invoice was posted with, which its credit notes keep. */
function creditedRate(types: InvoicingTypes, source: CreditSource, sent: string | null): string {
  if (sent !== null) throw refused('exchangeRate', 'not_needed');
  return postedRate(types.invoice, source.header);
}

/**
 * The rest of `preparePosting` for a company whose tax a provider computes: what stands against the
 * document whatever its tax is, the rate, and last the one question. Nobody can compare the total
 * with one that is not known yet, so a draft that waits keeps the one the poster was shown.
 */
async function prepareWithProvider(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  { document, loaded, hash }: { document: InvoiceDocument; loaded: LoadedInvoice; hash: string },
  { expectedTotal }: PostInput,
  sentRate: string | null,
  deps: RetryDeps & CountedQuestions,
): Promise<Pick<PreparedPosting, 'settings' | 'exchangeRate'> & { provider: ProviderPosting }> {
  const { header } = document;
  const { entity } = loaded;
  // Every column is asked for, whatever the poster may see: a hidden discount taken for none would be
  // posted. `forPoster` names no hidden one. Of the customer and the products `ctx.store` tells only
  // what the poster may see, and the tax does not go by a hidden value of theirs.
  const unsound = [
    ...(await unstoredIssues(ctx.schema, types, document, ctx.store, { policy: systemPolicy() })),
    ...headerIssues(types, header),
  ];
  if (unsound.length > 0) throw new ValidationError(unsound);
  const cells = cellsOf(types.invoice, header);
  const currency = cells.text('currency') ?? entity.baseCurrency;
  const settings = await invoicingSettingsOf(ctx.db, entity.id);
  const day = cells.text('issue_date') as string;
  const exchangeRate = await rateOf(ctx, sentRate, { from: currency, entity, day });
  const input = { ...loaded.input, exchangeRate };

  const answer = await taxForPosting(ctx, input, buyerIssues(types, header, loaded), deps);
  const principal = waiterOf(ctx.actor, deps.principal);
  if (answer === null) {
    if (principal === null) throw refused('legalEntityId', 'provider_unavailable');
    // No total of this document whatever its tax is, so there is nothing to wait for.
    if (
      expectedTotal !== undefined &&
      (expectedTotal.currency !== currency || !Number.isSafeInteger(expectedTotal.amount))
    ) {
      throw new InvoicingTotalChanged();
    }
  } else {
    const computed = computeWithAnswer(types, input, answer, loaded.language);
    const issues = issuesOf(types, header, loaded, computed);
    if (issues.length > 0) throw new ValidationError(issues);
    assertExpected(expectedTotal, computed);
  }
  const { retryOf } = deps;
  return {
    settings,
    exchangeRate,
    provider: { hash, answer, principal, ...(retryOf === undefined ? {} : { retryOf }) },
  };
}

/**
 * Reads everything a posting needs that takes a connection of its own, and refuses what can be
 * refused now; it claims and writes nothing. Null for a document that is no draft: the change then
 * answers a repeated command, or `not_draft`. An answer whose `provider` has no answer cannot be
 * posted: its draft waits.
 */
export async function preparePosting(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  sentRate: string | null,
  deps: RetryDeps & CountedQuestions = {},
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
  if (header.version !== input.expectedVersion) {
    const principal = waiterOf(ctx.actor, deps.principal);
    const asked = { hash: documentHash(types, document), principal };
    if (!(await asksAgain(ctx.db, { ...input, id: header.id }, asked))) throw stale();
  }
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
  const asProvided = creditsProvided(types, header, credited)
    ? { policy: systemPolicy() }
    : undefined;
  const own = [
    ...(await unstoredIssues(ctx.schema, types, document, ctx.store, asProvided)),
    ...headerIssues(types, header),
  ];
  // A provider's tax rests on other values, which are asked for below.
  if (own.length > 0 && !(await taxedByProvider(ctx.db, cells.text('legal_entity_id') ?? ''))) {
    throw new ValidationError(own);
  }
  if (lines.length > MAX_LINES) throw refused('lines', 'too_many_lines');
  // Before the loader, which may ask VIES: a question for a company that posts nothing any more
  // would count for the day's cap. The change asks again under its lock.
  const seller = await getEntity(ctx.db, cells.text('legal_entity_id') ?? '');
  if (seller !== null && seller.archivedAt !== null) {
    throw refused('legalEntityId', 'archived_entity');
  }
  const loaded = await loadInvoiceContext(
    ctx,
    { header, lines, schema: ctx.schema, types, reader: ctx, vat: 'posting' },
    deps,
  );
  const { entity } = loaded;
  // A credit note asks nobody: what its invoice was posted with decides its tax.
  if (loaded.input.engine.name === 'provider' && !isCredit(types, header)) {
    const of = { document, loaded, hash: documentHash(types, document) };
    const provided = await prepareWithProvider(ctx, types, of, input, sentRate, deps);
    return { document, customer, credits: null, expectedTotal, loaded, ...provided };
  }
  // Only a change of the configuration between the two questions leaves some.
  if (own.length > 0) throw new ValidationError(own);
  // One the poster may not read is to them one that is not there, as `calculate` says it: the credit
  // note would change its open amount and take its buyer over. A hidden value of it stops nothing.
  const [shown] =
    credited === null ? [] : await ctx.store.getMany(types.invoice.id, [credited.header.id]);
  const source = shown === undefined ? null : credited;
  if (loaded.vatIssue !== undefined) throw refused('buyer_vat_number', loaded.vatIssue);
  const judged = await computeDocument(types, header, source, loaded, (tax) => ({
    ...loaded.input,
    ...(tax === undefined ? {} : { credited: tax }),
  }));
  const issues = judged === null ? [] : issuesOf(types, header, loaded, judged.computed);
  if (issues.length > 0) throw new ValidationError(issues);
  if (judged !== null) assertExpected(expectedTotal, judged.computed);
  return {
    document,
    customer,
    credits: source?.header.id ?? null,
    expectedTotal,
    loaded,
    settings: await invoicingSettingsOf(ctx.db, entity.id),
    exchangeRate:
      source === null
        ? await rateOf(ctx, sentRate, {
            from: cells.text('currency') ?? entity.baseCurrency,
            entity,
            day: cells.text('issue_date') as string,
          })
        : creditedRate(types, source, sentRate),
  };
}

// ---------- the change ----------

/** Ends the change of a command that was carried out before; never leaves this file. */
class Replay extends Error {}

interface Posted {
  before: RecordRow;
  after: RecordRow;
  events: OutboxEvent[];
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
  if (entity.archivedAt !== null) throw refused('legalEntityId', 'archived_entity');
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
 * reach the total while rows are left whose rest nobody can credit. An invoice of 0 is at its total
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

/** The column of `filled` that a formula empties by the write of the header (one that reads it). */
function emptied(
  type: RecordTypeDef,
  filled: readonly string[],
  before: RecordRow,
  after: RecordRow,
): string | undefined {
  const ids = columns(type);
  const has = (row: RecordRow, column: string) => (row.values[ids[column] ?? ''] ?? '') !== '';
  return filled.find((column) => has(before, column) && !has(after, column));
}

/**
 * The ship-to a posting writes on an invoice that names none: the customer's, all of its parts or
 * none, as the provider was asked with it. An invoice that says one part keeps what it says.
 */
function shipToFilled(
  type: RecordTypeDef,
  header: RecordRow,
  { provider }: InvoiceInput,
): Record<string, string | null> {
  if (provider === undefined || shipToOf(ownShipTo(cellsOf(type, header)), null).from !== 'none') {
    return {};
  }
  const { shipTo } = provider;
  return Object.fromEntries(
    (Object.keys(SHIP_TO) as (keyof typeof SHIP_TO)[]).map((part) => [
      SHIP_TO[part][0],
      shipTo[part],
    ]),
  );
}

/** Ends the open wait of a document that is posted now; its row is locked before the company's. */
async function endOpenWait(tx: TenantWriteTx, id: string, now: Date): Promise<void> {
  const wait = await openWaitOf(tx, id);
  if (wait !== null) await endWait(tx, wait.id, { state: 'done', issue: '', now });
}

/** Posts the locked draft `before`, on `tx` alone. */
async function post(
  tx: TenantWriteTx,
  ctx: InvoicingContext,
  types: InvoicingTypes,
  prepared: PreparedPosting,
  system: SystemCtx,
  before: RecordRow,
  now: Date,
): Promise<Posted> {
  const { document, customer, credits, loaded, settings, exchangeRate, expectedTotal, provider } =
    prepared;
  const as = readerAs(ctx);
  const { id } = before;
  const childrenOf = (type: RecordTypeDef) =>
    readChildren(system, type.id, columns(type).invoice_id as string, id);
  if ((await countLines(tx, types, as, id)) !== document.lines.length) throw stale();
  const lines = await childrenOf(types.line);
  // The rows the provider was asked for, or none of its figures: also a value no tax rests on.
  if (provider !== undefined && documentHash(types, { header: before, lines }) !== provider.hash) {
    throw stale();
  }
  // `now` is when the change was begun: the answer was read before it, and may have ended since.
  const expiresAt = provider?.answer?.expiresAt ?? null;
  if (expiresAt !== null && !(Date.parse(expiresAt) > now.getTime())) throw stale();
  const taxesBefore = await childrenOf(types.tax);
  // Also of a draft that waited and was given to a company without a provider since.
  const taxState = cellsOf(types.invoice, before).text('tax_state');
  const waited = taxState === 'waiting' || taxState === 'failed';
  if (provider?.retryOf !== undefined && (await lockWait(tx, provider.retryOf)) === null) {
    throw stale();
  }
  if (provider !== undefined || waited) await endOpenWait(tx, id, now);
  const entity = await holdEntity(tx, loaded.entity);

  // Held to what was read before: a system read against a system read. What a credit note credits is
  // locked too, so it is read anew, with every credit note posted by now.
  const note = isCredit(types, before);
  const source = note ? await creditedInvoice(tx, types, as, before) : null;
  const same =
    (source?.header.id ?? null) === credits &&
    isDeepStrictEqual(linesRead(types.line, lines), linesRead(types.line, document.lines)) &&
    (note || sameCustomer(await customerOn(tx, types, as, before), customer, provider)) &&
    (provider === undefined || (await sameTaxFacts(tx, types, as, loaded, lines)));
  const judged = !same
    ? null
    : provider !== undefined
      ? withAnswer(types, provider, loaded, exchangeRate, { header: before, lines })
      : await computeDocument(types, before, source, loaded, (credited) =>
          loaded.inputFor({ header: before, lines, credited }),
        );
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
  // The tax of a provider, by line and jurisdiction: of its invoice, or of the credit note of one.
  const provided = 'taxPending' in computed;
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
      // A formula may leave the code empty: `posted_tax_code` still says which it was. The code of a
      // provider's tax is none a person can choose.
      ...(provided ? {} : onlyEmpty(types.line, row, { tax_code: line.taxCode }).values),
    };
    return { id: row.id, values: valuesByField(types.line, values) };
  });
  const written = await writeSystemRows(system, types.line.id, lineWrites, { fillEmpty: true });
  const lineAfter = new Map(written.map((row) => [row.id, row]));
  const read = provided ? READ_FOR_PROVIDER : READ;
  if (lines.some((row) => moved(types.line, read.line, row, lineAfter.get(row.id) ?? row))) {
    throw refused('lines', 'formula_conflict');
  }

  const { changed } = await replaceSystemRows(
    system,
    types.tax.id,
    columns(types.tax).invoice_id as string,
    id,
    breakdownOf(computed).map((row) => {
      const { key, values } = taxRow(types.tax, row, currency, (text) =>
        exemptionTextOf(text, loaded.language),
      );
      const { taxable, tax } = bases.rows.get(taxRowKey(row)) as { taxable: number; tax: number };
      const base = { taxable_base: inBase(taxable), tax_base: inBase(tax) };
      return { key, values: { ...values, ...valuesByField(types.tax, base) } };
    }),
    provided ? storedProviderRowKey(types.tax, taxesBefore) : storedTaxRowKey(types.tax),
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
          // A part of the ship-to for a provider: never put beside an address the invoice says itself.
          ...(provider === undefined
            ? { buyer_country: input.buyer.country }
            : shipToFilled(types.invoice, before, input)),
          buyer_registration_number: buyer.registrationNumber,
          buyer_peppol_id: buyer.peppolId,
          buyer_address: buyer.address,
          buyer_email: buyer.email,
        }
      : // As issued, never as the customer is today: the credited tax was that buyer's.
        Object.fromEntries(
          buyerOf(source.provided).map((column) => [
            column,
            cellsOf(types.invoice, source.header).text(column),
          ]),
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
    ...(provider === undefined
      ? {}
      : {
          tax_calculation_ref: provider.answer?.calculationId ?? null,
          tax_account_ref: provider.answer?.accountRef ?? null,
        }),
    ...(provider !== undefined || waited ? { tax_state: 'none' } : {}),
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
  const kept = provided ? FILLED_FOR_PROVIDER : FILLED;
  const conflict =
    moved(types.invoice, read.invoice, before, after) ??
    emptied(types.invoice, kept, before, after);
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
    events: [
      ...rowEvents(lines, written),
      ...rowEvents(taxesBefore, taxesAfter),
      ...rowEvents([before], [after]),
      ...rowEvents(source === null ? [] : [source.header], reduced),
      {
        topic: 'invoicing.document.posted',
        payload: { typeId: invoice.id, id, kind, legalEntityId: entity.id },
      },
      // Beside it, only for a document the provider has to be told of: `invoicing.tax_record`.
      ...(provided && computed.lines.some(askedOfProvider)
        ? [recordEvent(invoice, id, 'invoicing.tax.posted', { kind, legalEntityId: entity.id })]
        : []),
    ],
  };
}

/** Whether the customer still says what the engine that computes the tax reads of one. */
function sameCustomer(
  now: CustomerReading | null,
  was: CustomerReading | null,
  provider: ProviderPosting | undefined,
): boolean {
  if (provider !== undefined) return isDeepStrictEqual(now, was);
  return isDeepStrictEqual(now?.every ?? null, was?.every ?? null);
}

/**
 * Whether what no row of the document holds still stands as it did when the provider was asked: the
 * products, and the registrations of the company, whose row `tx` holds. Without this a product made
 * taxable, or a state registered, during the question would be posted without its tax.
 */
async function sameTaxFacts(
  tx: TenantWriteTx,
  types: InvoicingTypes,
  as: ReadAs,
  { input, entity }: LoadedInvoice,
  lines: readonly RecordRow[],
): Promise<boolean> {
  const { day } = input.taxContext;
  const registrations = await registrationsIn(tx, entity.id, day);
  const reader = { store: storeOn(tx, as), policy: as.policy };
  return (
    isDeepStrictEqual(registrations, input.entity.registrations) &&
    (await sameProductFacts(reader, types, lines, input))
  );
}

/** The figures of the locked rows from the provider's answer; null when they need another input. */
function withAnswer(
  types: InvoicingTypes,
  { answer }: ProviderPosting,
  loaded: LoadedInvoice,
  exchangeRate: string,
  rows: InvoiceDocument,
): { input: InvoiceInput; computed: ComputedProviderInvoice } | null {
  if (answer === null) throw new Error('a draft without its tax waits and is never posted');
  const read = loaded.inputFor(rows);
  if (read === null) return null;
  const input = { ...read, exchangeRate };
  return { input, computed: computeWithAnswer(types, input, answer, loaded.language) };
}

/** The tax rows in the order they are written: a provider's twins in the order of their keys. */
const breakdownOf = (computed: ComputedInvoice | ComputedProviderInvoice) =>
  'taxPending' in computed ? twinsInKeyOrder(computed.breakdown) : computed.breakdown;

/**
 * Holds the locked draft to the one that was read, whose version was the one the poster saw. The same
 * request sent twice at once may meet the wait the other one opened, which raised the version; then
 * the rule on `post` is asked once more, of the row as it is now.
 */
async function assertSameDraft(
  tx: TenantWriteTx,
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  { document, provider }: PreparedPosting,
  row: RecordRow,
): Promise<void> {
  if (row.version === document.header.version) return;
  const again = provider !== undefined && (await asksAgain(tx, input, provider));
  const own = storeOn(tx, { schema: ctx.schema, policy: ctx.policy, actor: ctx.actor });
  if (!again || !(await own.allows(types.invoice.id, 'post', row.id))) throw stale();
}

/** The one change of a posting. A command carried out before ends it with nothing written. */
export async function writePosting(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  prepared: PreparedPosting | null,
  now: Date,
): Promise<void> {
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
      if (prepared === null) throw stale();
      await assertSameDraft(tx, ctx, types, input, prepared, row);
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
    await commitChange(ctx.db, change);
  } catch (error) {
    if (!(error instanceof Replay)) throw error;
  }
}

// ---------- the wait ----------

/** Ends a change with nothing written: the document is no draft any more, or the wait is not open. */
class Settled extends Error {}

const recordEvent = (type: RecordTypeDef, id: string, topic: string, more = {}): OutboxEvent => ({
  topic,
  payload: { typeId: type.id, id, ...more },
});

/**
 * Lets the draft wait for its tax provider: one open wait of the document, opened or renewed with this
 * request, and `tax_state` in the same change. The command is not claimed: claimed, it would answer
 * "waiting" for ever, and the posting that comes claims it. Null, with nothing written, when the
 * document is no draft any more.
 */
async function writeWait(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  prepared: PreparedPosting,
  sentRate: string | null,
  now: Date,
): Promise<WaitingPosting | null> {
  const { provider, document, loaded } = prepared;
  if (provider === undefined || provider.principal === null) {
    throw new Error('only a draft of a tax provider waits, and for somebody');
  }
  const { hash, principal } = provider;
  const { invoice, line } = types;
  type Waits = { before: RecordRow; after: RecordRow; wait: TaxWait };
  try {
    const { after, wait } = await commitChange<Waits>(ctx.db, {
      actor: ctx.actor,
      action: WAIT_ACTION,
      object: { kind: 'record', id: input.id },
      // The right to post was asked of the row that is held below.
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const schema = await publishedSchemaIn(tx);
        if (!isDeepStrictEqual(invoicingTypes(schema), types)) throw stale();
        const system: SystemCtx = { tx, schema, actor: ctx.actor };
        const locked = await lockDocument(system, invoice.id, input.id);
        if (locked === null) throw new InvoicingNotFound();
        const { status, ...before } = locked;
        if (status !== 'draft') throw new Settled();
        await assertSameDraft(tx, ctx, types, input, prepared, before);
        const { id } = before;
        if ((await countLines(tx, types, readerAs(ctx), id)) !== document.lines.length) {
          throw stale();
        }
        const lines = await readChildren(system, line.id, columns(line).invoice_id as string, id);
        if (documentHash(types, { header: before, lines }) !== hash) throw stale();
        const wait = await openWait(tx, {
          documentId: id,
          legalEntityId: loaded.entity.id,
          principal,
          commandId: input.commandId,
          exchangeRate: sentRate,
          expectedTotal: input.expectedTotal ?? null,
          contentHash: hash,
          issue: 'provider_unavailable',
          now,
        });
        const waiting = valuesByField(invoice, { tax_state: 'waiting' });
        const after = await writeSystemColumns(system, invoice.id, id, waiting);
        return { before, after, wait };
      },
      audit: ({ before, after }) => recordDetail(before, after),
      // A renewal changes nothing of the record, and is told all the same.
      events: ({ before, after }) => [
        ...rowEvents([before], [after]),
        recordEvent(invoice, after.id, 'invoicing.tax.waiting', {
          legalEntityId: loaded.entity.id,
        }),
      ],
    });
    return {
      status: 'waiting_tax_provider',
      version: after.version,
      nextAttemptAt: wait.nextAttemptAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Settled) return null;
    throw error;
  }
}

// ---------- the call ----------

/** What the caller sent, and the configuration: what is said there says nothing about the document. */
const isBeside = ({ path, code }: Issue): boolean =>
  path === 'commandId' ||
  path === 'expectedTotal' ||
  // The day's cap of the caller (`postingQuestions`).
  path === 'quote' ||
  code === 'invalid_rate' ||
  code === NO_NUMBER;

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
 */
async function forPoster(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  id: string,
  error: unknown,
): Promise<unknown> {
  if (!(error instanceof ValidationError)) return error;
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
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
 * poster may see it, or `WaitingPosting` for a draft whose tax provider does not answer: that one is
 * not posted, and is tried again. `InvoicingNotFound` for a record they may not read,
 * `ForbiddenError` without the right `post` on it, `InvoicingConflict` when it is not the version
 * they saw or something it rests on changed meanwhile, `ValidationError` for everything that stands
 * against the document.
 */
export async function postInvoice(
  ctx: InvoicingContext,
  input: PostInput,
  deps: PostDeps = {},
): Promise<RecordRow | WaitingPosting> {
  return carryOut(ctx, input, deps, (types, call, prepared, sent, now) =>
    writeWait(ctx, types, call, prepared, sent, now),
  );
}

/** `postInvoice`, with what becomes of a draft without an answer; null: it is no draft any more. */
async function carryOut<W>(
  ctx: InvoicingContext,
  input: PostInput,
  deps: RetryDeps,
  unanswered: (
    types: InvoicingTypes,
    call: PostInput,
    prepared: PreparedPosting,
    sentRate: string | null,
    now: Date,
  ) => Promise<W | null>,
): Promise<RecordRow | W> {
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
  // A person's posting that asks the provider and posts nothing is a quote under another name, and
  // the same call again asks again: those are counted, and end for the day at the person's cap. The
  // job's retry is not theirs: it ends its wait, or counts an attempt of it.
  const questions =
    deps.retryOf === undefined
      ? postingQuestions(ctx, () => deps.now?.() ?? new Date())
      : undefined;
  const counted: RetryDeps & CountedQuestions = { ...deps, ...questions };
  try {
    let prepared: PreparedPosting | null = null;
    try {
      prepared = await preparePosting(ctx, types, call, sent, counted);
      if (prepared?.provider?.answer === null) {
        const now = deps.now?.() ?? new Date();
        const waits = await unanswered(types, call, prepared, sent, now);
        if (waits !== null) {
          await questions?.settled();
          return waits;
        }
        prepared = null;
      }
    } catch (error) {
      // The same command sent twice at once: the other call may have posted it while this one read,
      // and its answer must not become a refusal. The change then answers it.
      const now = await readDocument(ctx.db, types, readerAs(ctx), id);
      if (now === null || cellsOf(types.invoice, now.header).text('status') === 'draft') {
        throw error;
      }
      prepared = null;
    }
    if (prepared !== null && deps.stillAllowed && !(await deps.stillAllowed())) {
      throw new ForbiddenError();
    }
    await writePosting(ctx, types, call, prepared, deps.now?.() ?? new Date());
  } catch (error) {
    throw await forPoster(ctx, types, id, error);
  }
  await questions?.settled();
  return shown();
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
    // Only a template that has the field on the lines: without it nothing is copied.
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
  // Asked here and not in `seesCopied`: of an invoice of our own rules the ship-to is not copied.
  const provided = taxedByUsRules(types, source, lines);
  if (provided && hides(effectivePolicy(ctx.policy, schema), invoice, SHIP_TO_COLUMNS)) {
    throw new ForbiddenError();
  }
  // A tenant on the template before migration 1540 has no field for it.
  const linked = columns(line).credits_line_id !== undefined;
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
    copiesOf(invoice, [source], [...COPIED.invoice, ...buyerOf(provided)], () => ({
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
      ...(linked ? { credits_line_id: row.id } : {}),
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

// ---------- what the jobs of the tax provider do with a document ----------

/**
 * Tries the posting a draft waits for once more, as the principal of `wait`: `ctx` is theirs, built
 * now. It posts only what they asked for: the wait must still be open with their command, and the
 * draft must have its hash. `provider_unavailable`: the provider does not answer, and nothing was
 * written; the wait is the job's to postpone. `InvoicingTotalChanged` when the total is not the one
 * they were shown; every other refusal is that of `postInvoice`. `stillAllowed` is asked after the
 * provider's answer: nobody waits for this posting, so a right lost meanwhile stops it.
 */
export async function retryPosting(
  ctx: InvoicingContext,
  wait: TaxWait,
  deps: VatDeps & Pick<RetryDeps, 'stillAllowed'> = {},
): Promise<RecordRow | 'provider_unavailable'> {
  const { documentId, commandId, exchangeRate, expectedTotal, principal } = wait;
  const input: PostInput = {
    id: documentId,
    // No version of a record: only the open wait lets this request in.
    expectedVersion: 0,
    commandId,
    ...(exchangeRate === null ? {} : { exchangeRate }),
    ...(expectedTotal === null ? {} : { expectedTotal }),
  };
  return carryOut(
    ctx,
    input,
    { ...deps, principal, retryOf: wait },
    async () => 'provider_unavailable' as const,
  );
}

/** What a job acts with on a document: no member's rights. */
export interface TaxJobContext {
  db: TenantDb;
  actor: Actor;
}

/**
 * Ends the open wait `wait` with the document's `tax_state` in one change, and answers how it ended;
 * null, with nothing written, when it is not open any more or was renewed since it was read. `failed`
 * holds only for a draft that is still the one whose posting was asked: another one ends `done`, as
 * `changed`, `deleted`, or without an issue once it is posted. `invoicing.tax.failed` tells of a
 * failure, with the code and nothing of the document.
 */
export async function endTaxWait(
  ctx: TaxJobContext,
  wait: TaxWait,
  end: WaitEnd,
  now: Date = new Date(),
): Promise<WaitEnd | null> {
  type Ended = {
    type: RecordTypeDef;
    before: RecordRow | null;
    after: RecordRow | null;
    end: WaitEnd;
  };
  const id = wait.documentId;
  try {
    const ended = await commitChange<Ended>(ctx.db, {
      actor: ctx.actor,
      action: WAIT_END_ACTION,
      object: { kind: 'record', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const schema = await publishedSchemaIn(tx);
        const types = requireInvoicingTypes(schema);
        const { invoice, line } = types;
        const system: SystemCtx = { tx, schema, actor: ctx.actor };
        const locked = await lockDocument(system, invoice.id, id);
        let truth: WaitEnd = end;
        if (locked === null) truth = { state: 'done', issue: 'deleted' };
        else if (locked.status !== 'draft') truth = { state: 'done', issue: '' };
        else if (end.state === 'failed') {
          const as = readerAs({ schema, actor: ctx.actor });
          const few = (await countLines(tx, types, as, id)) <= MAX_LINES;
          const lines = few
            ? await readChildren(system, line.id, columns(line).invoice_id as string, id)
            : [];
          const same = few && documentHash(types, { header: locked, lines }) === wait.contentHash;
          if (!same) truth = { state: 'done', issue: 'changed' };
        }
        if ((await lockWait(tx, wait)) === null) throw new Settled();
        await endWait(tx, wait.id, { ...truth, now });
        if (locked === null) return { type: invoice, before: null, after: null, end: truth };
        const { status: _status, ...before } = locked;
        // A tenant may have taken its field on the column away since: then nothing shows the state.
        const mapped = columns(invoice).tax_state !== undefined;
        const state = truth.state === 'failed' ? 'failed' : 'none';
        const values = mapped ? valuesByField(invoice, { tax_state: state }) : {};
        const after = await writeSystemColumns(system, invoice.id, id, values);
        return { type: invoice, before, after, end: truth };
      },
      audit: ({ type, before, after }) =>
        before === null || after === null
          ? { typeId: type.id, changes: {} }
          : recordDetail(before, after),
      events: ({ type, before, after, end: { state, issue } }) => {
        const of = { legalEntityId: wait.legalEntityId, issue };
        return [
          ...(before === null || after === null ? [] : rowEvents([before], [after])),
          state === 'failed'
            ? recordEvent(type, id, 'invoicing.tax.failed', of)
            : recordEvent(type, id, 'invoicing.tax.wait_ended', of),
        ];
      },
    });
    return ended.end;
  } catch (error) {
    if (error instanceof Settled) return null;
    throw error;
  }
}

/** The references of the tax provider a document keeps; an empty one is null. */
export interface TaxRefs {
  calculationRef: string | null;
  accountRef: string | null;
  transactionRef: string | null;
}
export interface TaxDocumentLine {
  id: string;
  /** Minor units of the document's currency. */
  net: number | null;
  /** The code it was posted with. */
  taxCode: string | null;
  /** On a credit note: the line of the invoice it credits. */
  creditsLineId: string | null;
}
/** Whether the provider was asked about this posted line: `US_NT` is what our own rules decided. */
export const askedOfProvider = ({ taxCode }: Pick<TaxDocumentLine, 'taxCode'>): boolean =>
  taxCode === 'US_ST' || taxCode === 'US_EX';
/** A document as the jobs of the tax provider need it: no text and no customer. */
export interface TaxDocument extends TaxRefs {
  id: string;
  version: number;
  kind: string;
  status: string;
  legalEntityId: string | null;
  /** The day of the posting in the time zone of its company, as the document's own dates are. */
  postedOn: string | null;
  /** `documentHash`, to be held against the one of a wait. */
  contentHash: string;
  lines: TaxDocumentLine[];
  taxes: {
    lineId: string | null;
    taxCode: string | null;
    category: string | null;
    rate: string | null;
    taxable: number | null;
    tax: number | null;
  }[];
  /** What a credit note credits; `credited` is what the other posted credit notes took of a line. */
  invoice: (TaxRefs & { id: string; lines: (TaxDocumentLine & { credited: number })[] }) | null;
}

/**
 * The day a document was posted, where its company is; null for a draft, and when a workspace has
 * taken the field of the moment away.
 */
async function postedDayOf(
  tx: TenantReadTx,
  cells: ReturnType<typeof cellsOf>,
): Promise<string | null> {
  const [at, legalEntityId] = [cells.text('posted_at'), cells.text('legal_entity_id')];
  if (at === null || legalEntityId === null) return null;
  const entity = await entityIn(tx, legalEntityId);
  return entity === null ? null : localDay(new Date(at), entity.timeZone);
}

/**
 * The document `id` read as the system, in one read; null when this tenant has no such live one. For
 * the jobs that follow a posting: nothing of it is shown to a person.
 */
export async function readTaxDocument(
  ctx: TaxJobContext & { schema: SchemaView },
  id: string,
): Promise<TaxDocument | null> {
  const types = requireInvoicingTypes(ctx.schema);
  const { invoice, line, tax } = types;
  const refsOf = (row: RecordRow): TaxRefs => {
    const cells = cellsOf(invoice, row);
    return {
      calculationRef: cells.text('tax_calculation_ref'),
      accountRef: cells.text('tax_account_ref'),
      transactionRef: cells.text('tax_transaction_ref'),
    };
  };
  const lineOf = (row: RecordRow): TaxDocumentLine => {
    const cells = cellsOf(line, row);
    return {
      id: row.id,
      net: cells.money('net_amount')?.amount ?? null,
      taxCode: cells.text('posted_tax_code'),
      creditsLineId: cells.text('credits_line_id'),
    };
  };
  const beside = async (tx: TenantReadTx, header: RecordRow) => {
    const as = readerAs(ctx);
    const taxes = await rowsOf(storeOn(tx, as), tax, header.id);
    const postedOn = await postedDayOf(tx, cellsOf(invoice, header));
    const source = await creditedInvoice(tx, types, as, header);
    if (source === null) return { taxes, postedOn, invoice: null };
    const taken = new Map<string, number>();
    for (const note of source.notes) {
      if (note.id === header.id) continue;
      for (const row of await rowsOf(storeOn(tx, as), line, note.id)) {
        const { creditsLineId, net } = lineOf(row);
        if (creditsLineId === null || net === null) continue;
        taken.set(creditsLineId, (taken.get(creditsLineId) ?? 0) + net);
      }
    }
    return {
      taxes,
      postedOn,
      invoice: {
        id: source.header.id,
        ...refsOf(source.header),
        lines: source.lines.map((row) => ({ ...lineOf(row), credited: taken.get(row.id) ?? 0 })),
      },
    };
  };
  const read = await readDocument(ctx.db, types, readerAs(ctx), id, beside);
  if (read?.beside === undefined) return null;
  const { header, lines } = read;
  const cells = cellsOf(invoice, header);
  return {
    id: header.id,
    version: header.version,
    kind: cells.text('kind') ?? 'invoice',
    status: cells.text('status') ?? 'draft',
    legalEntityId: cells.text('legal_entity_id'),
    postedOn: read.beside.postedOn,
    ...refsOf(header),
    contentHash: documentHash(types, { header, lines }),
    lines: lines.map(lineOf),
    taxes: read.beside.taxes.map((row) => {
      const of = cellsOf(tax, row);
      return {
        lineId: of.text('line_id'),
        taxCode: of.text('tax_code'),
        category: of.text('category'),
        rate: rateText(of.number('rate')),
        taxable: of.money('taxable')?.amount ?? null,
        tax: of.money('tax')?.amount ?? null,
      };
    }),
    invoice: read.beside.invoice,
  };
}

/**
 * Keeps the reference of the transaction the provider recorded for a posted document, where there is
 * none; false, with nothing written, where there is one, for a draft and for a document that is gone.
 */
export async function setTaxTransactionRef(
  ctx: TaxJobContext,
  id: string,
  transactionRef: string,
): Promise<boolean> {
  if (transactionRef.trim() === '') throw new TypeError('a tax transaction without a reference');
  type Kept = { before: RecordRow; after: RecordRow };
  try {
    await commitChange<Kept>(ctx.db, {
      actor: ctx.actor,
      action: TRANSACTION_ACTION,
      object: { kind: 'record', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const schema = await publishedSchemaIn(tx);
        const { invoice } = requireInvoicingTypes(schema);
        const system: SystemCtx = { tx, schema, actor: ctx.actor };
        const locked = await lockDocument(system, invoice.id, id);
        if (locked === null || locked.status === 'draft') throw new Settled();
        const { status: _status, ...before } = locked;
        if (cellsOf(invoice, before).text('tax_transaction_ref') !== null) throw new Settled();
        const values = valuesByField(invoice, { tax_transaction_ref: transactionRef });
        return { before, after: await writeSystemColumns(system, invoice.id, id, values) };
      },
      audit: ({ before, after }) => recordDetail(before, after),
      events: ({ before, after }) => rowEvents([before], [after]),
    });
    return true;
  } catch (error) {
    if (error instanceof Settled) return false;
    throw error;
  }
}
