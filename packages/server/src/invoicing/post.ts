// Posting an invoice (design part 15, D12 to D16 and 4.6; Q15.65, Q15.70): a draft becomes a legal
// document with the next number of its company, or nothing changes. Two functions, one after the
// other: `preparePosting` reads what takes a connection of its own (the tax rules, the customer and
// the products, VIES, the rate); `writePosting` is one change that locks the document, holds it to
// what was read, computes it again from the locked rows and writes it. Nothing inside the change
// takes a second connection. Server only.
//
// WHAT THE POSTER MAY SEE. The right `post` decides, so the document is read as the system and a
// field hidden from the poster never stops a posting. The customer and the products are read with
// the poster's own store: nothing is copied from them that the poster may not see. A refusal that
// rests on values of the document tells nothing about a hidden one: it is `hidden_field` alone.
//
// LOCK ORDER (`packages/records/src/store/documents.ts`): document, lines, company, number counter.
import { isDeepStrictEqual } from 'node:util';
import {
  type Change,
  COMMAND_ID,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type OutboxEvent,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { CURRENCY_CODES } from '@erp/money';
import type { FieldValue, RecordRow, RecordTypeDef } from '@erp/records';
import { getEntity, type LegalEntity, lockEntityCurrency } from '@erp/records/entities';
import { effectivePolicy, normalizeValue } from '@erp/records/model';
import {
  forCaller,
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  systemPolicy,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { assertPeriodOpen } from '../finance/periods.ts';
import type { VatDeps } from '../finance/vat.ts';
import { entityIn } from '../money/entities.ts';
import { rateSourceFor } from '../money/rates.ts';
import { publishedSchemaIn } from '../packs/index.ts';
import { openAmount, paymentStateOf } from './amounts.ts';
import { type ComputedInvoice, computeInvoice, exemptionTextOf, MAX_LINES } from './compute.ts';
import {
  columns,
  type InvoicingContext,
  type InvoicingTypes,
  invoicingTypes,
  requireInvoicingTypes,
} from './context.ts';
import { InvoicingConflict, InvoicingNotFound } from './errors.ts';
import { recordDetail, rowEvents } from './events.ts';
import { cellsOf, hiddenOf, type LoadedInvoice, loadInvoiceContext } from './load.ts';
import {
  basesOf,
  countLines,
  customerOn,
  type InvoiceDocument,
  type ReadAs,
  readDocument,
  rowsOf,
  storedRate,
  storedTaxRowKey,
  taxRow,
  taxRowKey,
  valuesByField,
} from './rows.ts';
import { type InvoicingSettings, invoicingSettingsOf } from './settings.ts';
import { dueDate, paymentReference, TermsError } from './terms.ts';
import { unstoredIssues } from './unstored.ts';

export const POST_ACTION = 'invoicing.document.post';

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

/** Every issue of a computed document, those of its header first. */
function issuesOf(
  types: InvoicingTypes,
  header: RecordRow,
  loaded: LoadedInvoice,
  computed: ComputedInvoice,
): Issue[] {
  const name = cellsOf(types.invoice, header).text('buyer_name') ?? loaded.customer.name;
  return [
    ...headerIssues(types, header),
    ...(name === null ? [{ path: 'buyer_name', code: 'required' }] : []),
    ...computed.issues,
  ];
}

// ---------- before the change ----------

/** What a posting read of a draft before its change. */
export interface PreparedPosting {
  document: InvoiceDocument;
  /** The customer's record as the system read it with the document: what `customerOn` answers. */
  customer: unknown;
  loaded: LoadedInvoice;
  settings: InvoicingSettings;
  exchangeRate: string;
}

const readerAs = (ctx: InvoicingContext): ReadAs => ({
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
  { total, currency }: ComputedInvoice,
): void {
  if (expected === undefined) return;
  if (expected.amount !== total || expected.currency !== currency) throw stale();
}

/**
 * Reads everything a posting needs that takes a connection of its own, and refuses what can be
 * refused now; it claims and writes nothing. Null for a document that is no draft: the change then
 * answers a repeated command, or `not_draft`.
 */
export async function preparePosting(
  ctx: InvoicingContext,
  types: InvoicingTypes,
  input: PostInput,
  sentRate: string | null,
  deps: VatDeps = {},
): Promise<PreparedPosting | null> {
  const as = readerAs(ctx);
  const read = await readDocument(ctx.db, types, as, input.id, (tx, header) =>
    customerOn(tx, types, as, header),
  );
  if (read === null) throw new InvoicingNotFound();
  const { beside: customer, ...document } = read;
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
  if (seller !== null && seller.archivedAt !== null) {
    throw refused('legalEntityId', 'archived_entity');
  }
  const loaded = await loadInvoiceContext(
    ctx,
    { header, lines, schema: ctx.schema, types, reader: ctx, vat: 'posting' },
    deps,
  );
  const { entity } = loaded;
  // Another engine may call a provider, and the change below computes the document once more.
  if (loaded.input.engine?.name !== 'pack') throw refused('legalEntityId', 'tax_engine_missing');
  if (loaded.vatIssue !== undefined) throw refused('buyer_vat_number', loaded.vatIssue);
  const computed = await computeInvoice(loaded.input);
  const issues = issuesOf(types, header, loaded, computed);
  if (issues.length > 0) throw new ValidationError(issues);
  // The change computes from the same rows or refuses, so it needs no second comparison.
  assertExpected(expectedTotal, computed);
  return {
    document,
    customer,
    loaded,
    settings: await invoicingSettingsOf(ctx.db, entity.id),
    exchangeRate: await rateOf(ctx, sentRate, {
      from: cells.text('currency') ?? entity.baseCurrency,
      entity,
      day: cells.text('issue_date') as string,
    }),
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
  const computed = new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));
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
 * The issues of values copied to the invoice that its own fields do not take. A tenant may map a
 * column with a field of another type (an address of one line): the system write would refuse the
 * whole posting without a word a person can use. The options of a choice are not asked, as there.
 */
function unfit(type: RecordTypeDef, values: Readonly<Record<string, FieldValue>>): Issue[] {
  const ids = columns(type);
  return Object.entries(values).flatMap(([column, value]) => {
    const field = type.fields.find((f) => f.id === ids[column]);
    if (field === undefined || field.type === 'choice' || field.type === 'multiChoice') return [];
    const result = normalizeValue(field, value);
    return result.ok ? [] : [{ path: column, code: result.code }];
  });
}

/**
 * True when a formula of the row changed a value the amounts were computed from, by the write of the
 * amounts (a discount that reads `net_amount`): the document would then contradict itself.
 */
function moved(
  type: RecordTypeDef,
  read: readonly string[],
  before: RecordRow,
  after: RecordRow,
): string | undefined {
  const ids = columns(type);
  const computed = new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));
  return read.find((column) => {
    const id = ids[column] ?? '';
    const [was, is] = [before.values[id] ?? null, after.values[id] ?? null];
    return computed.has(id) && !isDeepStrictEqual(was, is);
  });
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
  { document, customer, loaded, settings, exchangeRate }: PreparedPosting,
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

  // Held to what was read before: a system read against a system read.
  const same =
    isDeepStrictEqual(linesRead(types.line, lines), linesRead(types.line, document.lines)) &&
    isDeepStrictEqual(await customerOn(tx, types, as, before), customer);
  const input = same ? loaded.inputFor({ header: before, lines }) : null;
  if (input === null) throw stale();
  const computed = await computeInvoice(input);
  const issues = issuesOf(types, before, loaded, computed);
  if (issues.length > 0) throw new ValidationError(issues);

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
  // Asked of the terms only when the draft names no day itself.
  const due =
    cellsOf(types.invoice, before).text('due_date') === null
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

  const filled = onlyEmpty(types.invoice, before, {
    currency,
    due_date: due,
    buyer_name: buyer.name,
    buyer_vat_number: input.buyer.vatNumber,
    buyer_country: input.buyer.country,
    buyer_registration_number: buyer.registrationNumber,
    buyer_peppol_id: buyer.peppolId,
    buyer_address: buyer.address,
    buyer_email: buyer.email,
  });
  // Kept without what the poster was told it has, it would not be the document they posted.
  if (filled.skipped.length > 0) {
    throw new ValidationError(filled.skipped.map((path) => ({ path, code: 'formula_conflict' })));
  }
  // The person can type it on the invoice in a form the field takes; then nothing is copied.
  const unfitting = unfit(types.invoice, filled.values);
  if (unfitting.length > 0) throw new ValidationError(unfitting);
  const open = openAmount({ total, credited: 0, paid: 0 });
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
  const { invoice } = types;
  const kind = cellsOf(invoice, before).text('kind') ?? 'invoice';
  return {
    before,
    after,
    events: [
      ...rowEvents(lines, written),
      ...rowEvents(taxesBefore, taxesAfter),
      ...rowEvents([before], [after]),
      {
        topic: 'invoicing.document.posted',
        payload: { typeId: invoice.id, id, kind, legalEntityId: entity.id },
      },
    ],
  };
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
      const before = await lockDocument(system, types.invoice.id, input.id);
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
    await commitChange(ctx.db, change);
  } catch (error) {
    if (!(error instanceof Replay)) throw error;
  }
}

// ---------- the call ----------

/** What the caller sent, and the configuration: what is said there says nothing about the document. */
const isBeside = ({ path, code }: Issue): boolean =>
  path === 'commandId' || path === 'expectedTotal' || code === 'invalid_rate' || code === NO_NUMBER;

/**
 * What the poster is told in place of `error`. When something the posting reads is hidden from
 * them (a column, or a line their rules leave out), every refusal that rests on the document is the
 * one issue `hidden_field`, whatever stands behind it. So is one at a hidden column the posting
 * would fill: it comes only while that column is empty.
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
  const hides = (type: RecordTypeDef, read: readonly string[]) => {
    const hidden = hiddenOf(policy, type);
    return read.some((column) => hidden.has(columns(type)[column] ?? ''));
  };
  const lineRule = policy.types[types.line.id] ?? policy.all;
  const beside = error.issues.every(isBeside);
  let masked =
    !beside &&
    (hides(types.invoice, READ.invoice) ||
      hides(types.line, READ.line) ||
      hides(
        types.invoice,
        FILLED.filter((column) => error.issues.some(({ path }) => path === column)),
      ) ||
      lineRule?.read.allow !== true);
  if (!beside && !masked) {
    const document = await readDocument(ctx.db, types, readerAs(ctx), id);
    const seen = new Set((await rowsOf(ctx.store, types.line, id)).map((row) => row.id));
    masked = document?.lines.some((row) => !seen.has(row.id)) === true;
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
 * rests on changed meanwhile, `ValidationError` for everything that stands against the document.
 */
export async function postInvoice(
  ctx: InvoicingContext,
  input: PostInput,
  deps: VatDeps = {},
): Promise<RecordRow> {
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
    await writePosting(ctx, types, call, prepared, deps.now?.() ?? new Date());
  } catch (error) {
    throw await forPoster(ctx, types, id, error);
  }
  return shown();
}
