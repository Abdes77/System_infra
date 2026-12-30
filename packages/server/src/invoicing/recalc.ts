// The job `invoicing.recalc` (design part 15, D15 and 4.6; Q15.64): a draft's line amounts, tax rows
// and totals follow its lines within a moment. It takes every `record.*` event, so the type is
// judged first, before any read of the event's record. It reads and writes as the system, in one
// change under the document's lock, never asks VIES, and writes only what changed: its own writes
// change no field of a person, which starts no computation, so its events end the loop. A posted
// document is never touched, and a posting never reads what stands here.
//
// The tax of a provider is never asked for here: such a draft gets its line nets and its net total, the
// tax and the total stay empty, and what another engine left is taken away. `tax_state` is not touched.
// Where the provider is switched off nobody can tax the draft: no totals, as without an engine.
//
// The customer and the products are read as the system too. Nothing of them is stored or answered,
// only the category and the rate they lead to.
//
// A `ValidationError` of `loadInvoiceContext` (no pack, no entity, no engine for the pack) is an
// answer about the draft: its amounts are emptied and the job is done. So is a value the amounts rest
// on that no row holds (`unstored.ts`). Any other error is retried.
import { isDeepStrictEqual } from 'node:util';
import { type OutboxEvent, type TenantDb, type TenantWriteTx, ValidationError } from '@erp/db';
import { type JobContext, jobEvent } from '@erp/jobs';
import {
  createRecordStore,
  type FieldValue,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { isSystemField } from '@erp/records/model';
import {
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  systemPolicy,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import type { VatDeps } from '../finance/vat.ts';
import { publishedSchemaIn } from '../packs/index.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';
import { type ComputedInvoice, exemptionTextOf, MAX_LINES } from './compute.ts';
import { columns, type InvoicingTypes, invoicingTypes } from './context.ts';
import { recordDetail, rowEvents } from './events.ts';
import { cellsOf, type LoadedInvoice, loadInvoiceContext } from './load.ts';
import { computeDocument, creditedInvoice, creditsProvided } from './post.ts';
import {
  countLines,
  holds,
  type InvoiceDocument,
  type ReadAs,
  readDocument,
  storedProviderRowKey,
  storedTaxRowKey,
  taxRow,
  valuesByField,
} from './rows.ts';
import {
  type ComputedProviderInvoice,
  computeProviderInvoice,
  taxProviderOn,
} from './tax-provider-engine.ts';
import { unstoredIssues } from './unstored.ts';

export const INVOICING_RECALC_JOB = 'invoicing.recalc';

export interface RecalcOptions extends VatDeps {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/** How often one run starts again because the draft changed while its context was read. */
const TURNS = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** Ends the change with nothing written: no draft any more, or nothing to change. */
class Settled extends Error {}
/** The draft or the configuration is not the one the context was read for: read it again. */
class Moved extends Error {}

// ---------- which invoices an event is about ----------

interface Written {
  typeId: string;
  id: string;
  /** The version the event tells of; null in the job's own continuation. */
  version: number | null;
}

/** The record an event names, or null; the ids are looked up in the run's own tenant only. */
function writtenOf(event: JobContext['event']): Written | null {
  const { typeId, id, version } = Object(event?.payload) as Record<string, unknown>;
  if (!isId(typeId) || !isId(id)) return null;
  return { typeId, id, version: typeof version === 'number' ? version : null };
}

/**
 * The invoices whose figures the write may have changed, from the history of the record: the
 * version the event tells of, and the last one up to it that set the line's invoice, which a removed
 * line has too. A line moved to another invoice counts for both. None when that version is a write
 * of the system, this job's included: it changed a system field and beside it only formulas over the
 * row, which follow in the same write. A formula a figure rests on may read the figure (a discount
 * from `net_amount`): counted as a change, the job would start itself without end. No person
 * writes a system field, so no save of theirs is taken for one of the system.
 */
async function invoicesOf(
  db: TenantDb,
  type: RecordTypeDef,
  { id, version }: Written,
  parentField: string | null,
): Promise<string[]> {
  if (version === null) return parentField === null ? [id] : [];
  const rows = await db.read((tx) =>
    tx.query<{ version: number; fields: string[]; moved: [string | null, string | null] | null }>(
      `select v.version, array(select jsonb_object_keys(v.changes)) as fields,
              v.changes -> $5::text as moved
         from tenant.record_versions v
        where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
          and v.version <= $4::int and (v.version = $4::int or v.changes ? $5::text)
        order by v.version desc
        limit 2`,
      [tx.tenantId, type.id, id, version, parentField ?? ''],
    ),
  );
  const own = rows.find((row) => Number(row.version) === version);
  const system = new Set(type.fields.filter((f) => isSystemField(type, f)).map((f) => f.id));
  const computed = new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));
  if (
    own?.fields.some((field) => system.has(field)) &&
    own.fields.every((field) => system.has(field) || computed.has(field))
  ) {
    return [];
  }
  if (parentField === null) return [id];
  const set = rows.find((row) => row.moved !== null);
  if (!set?.moved) return [];
  const [from, to] = set.moved;
  return [...new Set(set === own ? [from, to] : [to])].filter(isId);
}

// ---------- the amounts of one draft ----------

/** What was read before the change, for the rows as they stood then. */
interface Read {
  types: InvoicingTypes;
  /** Null: more lines than a document may have. `refusedAt`: no figures, for that version. */
  basis: { loaded: LoadedInvoice; providerOff: boolean } | { refusedAt: number } | null;
}

async function readBasis(
  ctx: JobContext,
  as: ReadAs,
  types: InvoicingTypes,
  document: InvoiceDocument & {
    /** A credit note that takes back a provider's tax. */
    beside?: boolean | undefined;
  },
  deps: VatDeps,
): Promise<Read['basis']> {
  if (document.lines.length > MAX_LINES) return null;
  const call = { db: ctx.db, actor: as.actor, tenant: { id: ctx.tenantId, name: '' }, limits: {} };
  const reader = { store: createRecordStore({ ...as, db: ctx.db }), policy: as.policy };
  try {
    const given = { ...document, schema: as.schema, types, reader, vat: 'draft' as const };
    const loaded = await loadInvoiceContext(call, given, deps);
    // A provider's tax rests on other values than ours: what counts is asked for the engine.
    const provided =
      loaded.input.kind === 'credit_note'
        ? document.beside === true
        : loaded.input.engine.name === 'provider';
    const provider = provided ? { policy: as.policy } : undefined;
    const unstored = await unstoredIssues(as.schema, types, document, reader.store, provider);
    if (unstored.length > 0) return { refusedAt: document.header.version };
    const byProvider = loaded.input.kind === 'invoice' && provided;
    return { loaded, providerOff: byProvider && !(await taxProviderOn(ctx.tenantId)) };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { refusedAt: document.header.version };
  }
}

type Columns = Record<string, FieldValue | null>;
interface Figures {
  lines: { row: RecordRow; values: Columns }[];
  taxes: ReturnType<typeof taxRow>[];
  totals: Columns;
  /** The tax rows are a provider's: one per line and jurisdiction. */
  provided: boolean;
}

const NO_TOTALS: Columns = { net_total: null, tax_total: null, total: null };
const NO_TAX: Columns = { net_amount: null, tax_category: null, tax_rate: null };

/**
 * The figures of a computed draft; with an issue there are no tax rows and no totals. A tax or a total
 * that is not known is empty, never 0.
 */
function figuresOf(
  {
    types,
    computed,
    loaded,
  }: Pick<Read, 'types'> & {
    computed: ComputedInvoice | ComputedProviderInvoice;
    loaded: LoadedInvoice;
  },
  lines: readonly RecordRow[],
): Figures {
  const { currency, netTotal, taxTotal, total, breakdown, issues } = computed;
  const money = (amount: number | null) => (amount === null ? null : { amount, currency });
  const byId = new Map(computed.lines.map((line) => [line.id, line]));
  const sound = issues.length === 0;
  const { language } = loaded;
  return {
    lines: lines.map((row) => {
      const line = byId.get(row.id);
      if (line === undefined) return { row, values: NO_TAX };
      const rate = line.rate === null ? null : Number(line.rate);
      const tax = { tax_category: line.category, tax_rate: rate };
      return { row, values: { net_amount: money(line.net), ...tax } };
    }),
    taxes: sound
      ? breakdown.map((row) =>
          taxRow(types.tax, row, currency, (t) => exemptionTextOf(t, language)),
        )
      : [],
    totals: sound
      ? { net_total: money(netTotal), tax_total: money(taxTotal), total: money(total) }
      : NO_TOTALS,
    provided: 'taxPending' in computed,
  };
}

interface Outcome {
  before: RecordRow;
  after: RecordRow;
  events: OutboxEvent[];
}

/** Writes the figures of the invoice `id` as it stands under its lock, or throws why not. */
async function write(
  tx: TenantWriteTx,
  { types, basis }: Read,
  { policy, actor }: ReadAs,
  id: string,
): Promise<Outcome> {
  const schema = await publishedSchemaIn(tx);
  if (!isDeepStrictEqual(invoicingTypes(schema), types)) throw new Moved();
  const system: SystemCtx = { tx, schema, actor };
  const before = await lockDocument(system, types.invoice.id, id);
  if (before?.status !== 'draft') throw new Settled();

  const childrenOf = (type: RecordTypeDef) =>
    readChildren(system, type.id, columns(type).invoice_id as string, id);
  const tooMany = (await countLines(tx, types, { schema, policy, actor }, id)) > MAX_LINES;
  const lines = tooMany ? [] : await childrenOf(types.line);
  const taxes = await childrenOf(types.tax);

  let figures: Figures = {
    lines: lines.map((row) => ({ row, values: NO_TAX })),
    taxes: [],
    totals: NO_TOTALS,
    provided: false,
  };
  if (!tooMany) {
    if (basis === null) throw new Moved();
    if ('loaded' in basis) {
      const { loaded, providerOff } = basis;
      // What a credit note credits is read here: its posted credit notes may be more by now.
      const source = await creditedInvoice(tx, types, { schema, actor }, before);
      const inputOf = (credited?: Parameters<typeof loaded.inputFor>[0]['credited']) =>
        loaded.inputFor({ header: before, lines, credited });
      let computed: ComputedInvoice | ComputedProviderInvoice | undefined;
      if (loaded.input.engine.name === 'provider' && loaded.input.kind === 'invoice') {
        const input = inputOf();
        computed = input === null ? undefined : computeProviderInvoice(input, null);
      } else {
        computed = (await computeDocument(types, before, source, loaded, inputOf))?.computed;
      }
      if (computed === undefined) throw new Moved();
      figures = figuresOf({ types, loaded, computed }, lines);
      if (providerOff) figures.totals = NO_TOTALS;
    } else if (basis.refusedAt !== before.version) {
      throw new Moved();
    }
  }

  // One call for all lines: a row that already holds its figures is not written.
  const written = await writeSystemRows(
    system,
    types.line.id,
    figures.lines.map(({ row, values }) => ({
      id: row.id,
      values: valuesByField(types.line, values),
    })),
  );
  const { changed } = await replaceSystemRows(
    system,
    types.tax.id,
    columns(types.tax).invoice_id as string,
    id,
    figures.taxes,
    figures.provided ? storedProviderRowKey(types.tax, taxes) : storedTaxRowKey(types.tax),
  );
  const taxesNow = changed ? await childrenOf(types.tax) : taxes;
  const totals = valuesByField(types.invoice, figures.totals);
  const after = holds(before, totals)
    ? before
    : await writeSystemColumns(system, types.invoice.id, id, totals);
  const events = [
    ...rowEvents(lines, written),
    ...rowEvents(taxes, taxesNow),
    ...rowEvents([before], [after]),
  ];
  if (events.length === 0) throw new Settled();
  return { before, after, events };
}

// ---------- the job ----------

/**
 * Brings the figures of the invoice `id` up to date; true when something was written, and with it
 * the event `then`, in the same change.
 */
async function recalcInvoice(
  ctx: JobContext,
  schemaOf: () => Promise<SchemaView>,
  id: string,
  deps: VatDeps,
  then: OutboxEvent[],
): Promise<boolean> {
  const actor = { userId: null, staffId: null, requestId: ctx.idempotencyKey };
  for (let turn = 0; turn < TURNS; turn += 1) {
    const schema = await schemaOf();
    const types = invoicingTypes(schema);
    if (types === null) return false;
    const as: ReadAs = { schema, policy: systemPolicy(), actor };
    const document = await readDocument(ctx.db, types, as, id, async (tx, header) =>
      creditsProvided(types, header, await creditedInvoice(tx, types, as, header)),
    );
    if (document === null) return false;
    if (cellsOf(types.invoice, document.header).text('status') !== 'draft') return false;
    const read: Read = { types, basis: await readBasis(ctx, as, types, document, deps) };
    try {
      await ctx.commit<Outcome>({
        actor,
        action: INVOICING_RECALC_JOB,
        object: { kind: 'record', id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => write(tx, read, as, id),
        audit: ({ before, after }) => recordDetail(before, after),
        events: ({ events }) => [...events, ...then],
      });
      return true;
    } catch (error) {
      if (error instanceof Settled) return false;
      if (!(error instanceof Moved)) throw error;
    }
  }
  // Tried again by the queue.
  throw new Error('the draft kept changing while its figures were computed');
}

/** The handler of `invoicing.recalc`. */
export async function recalcInvoices(ctx: JobContext, options: RecalcOptions = {}): Promise<void> {
  const { schemaOf = defaultSchemaOf, ...rest } = options;
  // One reading of the clock for the whole run: its tax point and the age of a VAT check are of one day.
  const at = rest.now?.() ?? new Date();
  const deps: VatDeps = { ...rest, now: () => at };
  const written = writtenOf(ctx.event);
  if (written === null) return;
  const schema = await schemaOf(ctx.tenantId);
  const types = invoicingTypes(schema);
  if (types === null) return;
  const { invoice, line } = types;
  let ids: string[];
  if (written.typeId === invoice.id) ids = await invoicesOf(ctx.db, invoice, written, null);
  else if (written.typeId === line.id) {
    ids = await invoicesOf(ctx.db, line, written, columns(line).invoice_id ?? null);
  } else return;
  for (const [i, id] of ids.entries()) {
    // The commit also records the event as done, so what is left goes on in a job of its own.
    const then = ids.slice(i + 1).map((next) => {
      return jobEvent(INVOICING_RECALC_JOB, { typeId: invoice.id, id: next });
    });
    if (await recalcInvoice(ctx, () => schemaOf(ctx.tenantId), id, deps, then)) return;
  }
}
