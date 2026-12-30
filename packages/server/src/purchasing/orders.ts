// The actions on a purchase order (design part 17, 4.2 and 4.3). What an order comes to:
// `purchasing.orders.calculate`, for one caller and through their own store, and the figures of a
// draft, which the job `purchasing.recalc` stores with the same function, so that the two never
// tell two stories. And the three commands: a draft is placed with the next number of its company,
// a placed order is closed or cancelled. Server only.
//
// ONE FORM FOR THE COMMANDS (`command`), those on a receipt too (`receipts.ts`). Outside the change
// only two things refuse at once: a document the caller may not read, and the missing right `post`.
// In the change the command is claimed first, so one sent again is answered, never judged again
// (Q17.18). Everything is judged on the locked rows. Nothing inside the change takes a second
// connection: what only the caller's own store may tell, the supplier and the products, is read
// before it, kept as a finding, and refused only after the claim and when the locked rows still name
// the same records.
//
// WHAT THE CALLER MAY SEE. The right `post` decides, so the order is read as the system and a hidden
// field never stops a command. A refusal that rests on a value hidden from the caller tells nothing
// about it: it is `hidden_field` alone (`forMember`). Every refusal of a document rests on its state,
// another version and a right that is missing on this record alone too: some are reached by a draft
// only and others by the rest, so any second answer would tell the two apart.
//
// LOCK ORDER (`packages/records/src/store/documents.ts`): documents in the order of their ids, their
// lines, the company, the number counter. `lockEntityCurrency` is not called: an order stores no
// amount in the currency of its company.
import { isDeepStrictEqual } from 'node:util';
import { conditionFields } from '@erp/config';
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type OutboxEvent,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { namedRule } from '@erp/permissions';
import {
  type AccessPolicy,
  type AccessRule,
  type Expr,
  GET_MANY_IDS_MAX,
  type Money,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import {
  forCaller,
  lockDocument,
  readChildren,
  type SystemCtx,
  systemPolicy,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { assertPeriodOpen } from '../finance/periods.ts';
import { inOrder, MAX_LINES } from '../invoicing/compute.ts';
import { columns } from '../invoicing/context.ts';
import { InvoicingConflict, InvoicingNotFound } from '../invoicing/errors.ts';
import { recordDetail, rowEvents } from '../invoicing/events.ts';
import { cellsOf, hiddenOf } from '../invoicing/load.ts';
import { everyRow, type ReadAs, storeOn, valuesByField } from '../invoicing/rows.ts';
import { publishedSchemaIn } from '../packs/index.ts';
import {
  isSupplier,
  orderHeaderOf,
  orderLineOf,
  type PurchasingContext,
  type PurchasingFields,
  type PurchasingTypes,
  purchasingTypes,
  requirePurchasingTypes,
} from './context.ts';
import {
  afterCancel,
  afterClose,
  type Counters,
  type Issue,
  orderStates,
  orderTotals,
  placeIssues,
} from './rules.ts';
import { checkOrderStock, type PurchasingChangeCtx } from './stock-hooks.ts';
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

/** True when a policy hides one of `read` (columns) of the type, or the type itself. */
export function hides(policy: AccessPolicy, type: RecordTypeDef, read: readonly string[]): boolean {
  const hidden = hiddenOf(policy, type);
  const readable = (policy.types[type.id] ?? policy.all)?.read.allow === true;
  return !readable || read.some((column) => hidden.has(columns(type)[column] ?? ''));
}

/** Throws `ForbiddenError` unless the caller may read both types and every needed column. */
function assertVisible(ctx: PurchasingContext, types: PurchasingTypes): void {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  for (const key of ['order', 'orderLine'] as const) {
    if (hides(policy, types[key], NEEDED[key])) throw new ForbiddenError();
  }
}

/**
 * The lines of the order `id` that `store` shows, by position (none last) and then id. The reading
 * ends with the page that passes `most`: who gives it refuses more lines than that, however many.
 */
async function linesOf(
  { store }: { store: Pick<RecordStore, 'list'> },
  types: PurchasingTypes,
  id: string,
  most = Number.POSITIVE_INFINITY,
): Promise<RecordRow[]> {
  const { orderLine } = types;
  let read = 0;
  const upTo: Pick<RecordStore, 'list'> = {
    list: async (query) => {
      const page = await store.list(query);
      read += page.rows.length;
      return read > most ? { ...page, nextCursor: null } : page;
    },
  };
  const rows = await everyRow(upTo, orderLine, ofDocument(types, 'orderLine', id));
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
  const draft = cellsOf(types.order, header).text('status') === 'draft';
  // A draft may have any number of lines, and no figures above `MAX_LINES`.
  const lines = await linesOf(ctx, types, header.id, draft ? MAX_LINES : undefined);
  return draft
    ? draftFigures(ctx.schema, types, header, lines)
    : storedFigures(types, header, lines);
}

// ---------- the three commands ----------

export const PLACE_ACTION = 'purchasing.order.place';
export const CLOSE_ACTION = 'purchasing.order.close';
export const CANCEL_ACTION = 'purchasing.order.cancel';

export interface OrderCommand {
  id: string;
  /** A lower-case UUID per action of a person: sent again, it answers what the first call did. */
  commandId: string;
}
export interface PlaceInput extends OrderCommand {
  /** The version of the order the caller saw. */
  expectedVersion: number;
  /**
   * The total the caller was shown. A line changed by somebody else does not raise the version of
   * the header, so this is what tells that the order is another one by now. It does not tell of a
   * change that comes to the same total: another product at the same price, another description.
   */
  expectedTotal?: { amount: number; currency: string } | undefined;
}
export interface CloseInput extends OrderCommand {
  /** Only these lines; every line without it. */
  lineIds?: readonly string[] | undefined;
}

export const refused = (path: string, code: string) => new ValidationError([{ path, code }]);
/** `stale_version`; `at`, the member of the input that is right no more, is for `Told` alone. */
class Stale extends InvoicingConflict {
  constructor(readonly at: string) {
    super('stale_version');
  }
}
export const stale = (at = 'expectedVersion') => new Stale(at);
/** Refuses with every issue of one group together; none refuses nothing. */
export const refuse = (issues: Issue[]): void => {
  if (issues.length > 0) throw new ValidationError(issues);
};

/** Ends the change of a command that was carried out before, with the id it answered. Stays here. */
class Ended extends Error {
  constructor(readonly answered: string) {
    super('the command was carried out before');
  }
}

export interface Outcome {
  before: RecordRow;
  after: RecordRow;
  events: OutboxEvent[];
  /** The new record the command answers; without it, it answers the one it acts on. */
  made?: Pick<RecordRow, 'typeId' | 'id' | 'version'>;
}

/** The rights of the system in place of the caller's: every row and every value. */
export const systemAs = ({ schema, actor }: Pick<ReadAs, 'schema' | 'actor'>): ReadAs => ({
  schema,
  policy: systemPolicy(),
  actor,
});
export const callerAs = ({ schema, policy, actor }: ReadAs): ReadAs => ({ schema, policy, actor });

/** One of the four types on a table. */
export type DocumentKind = keyof PurchasingFields;
/** The column of a line type that names its document. */
export const PARENT = { orderLine: 'order_id', receiptLine: 'receipt_id' } as const;
export type LineKind = keyof typeof PARENT;

/** The lines of the document `id`, as a filter. */
export const ofDocument = (types: PurchasingTypes, kind: LineKind, id: string): Expr => ({
  v: 1,
  root: {
    op: 'eq',
    left: { field: columns(types[kind])[PARENT[kind]] as string },
    right: { value: id },
  },
});

/** How many lines of the order `id` (or receipt) the policy of `as` shows, whatever their number. */
export async function countLines(
  tx: TenantReadTx,
  as: ReadAs,
  types: PurchasingTypes,
  id: string,
  kind: LineKind = 'orderLine',
): Promise<number> {
  const { groups } = await storeOn(tx, as).totals({
    typeId: types[kind].id,
    filter: ofDocument(types, kind, id),
    measures: [{ fn: 'count' }],
    exactCount: true,
  });
  return Number(groups[0]?.values[0] ?? 0);
}

/** The rows of `ids` that `store` shows, however many ids. */
export async function rowsById(
  store: Pick<RecordStore, 'getMany'>,
  typeId: string,
  ids: readonly string[],
): Promise<Map<string, RecordRow>> {
  const rows: RecordRow[] = [];
  for (let at = 0; at < ids.length; at += GET_MANY_IDS_MAX) {
    rows.push(...(await store.getMany(typeId, ids.slice(at, at + GET_MANY_IDS_MAX))));
  }
  return new Map(rows.map((row) => [row.id, row]));
}

/** An order under its lock. */
export interface LockedOrder {
  header: RecordRow;
  status: string;
  /** Its lines, locked too, by position and then id; none of a draft, whose lines nobody moves. */
  lines: RecordRow[];
}

/**
 * Locks the orders `ids` and then their lines, in the one order everybody locks several documents
 * in; an id that is no order is not in the answer, whose keys are the ids as stored. The lines of a
 * draft are not read: a draft may have more of them than `readChildren` takes, and whoever moves the
 * counters of an order refuses a draft by its status.
 */
export async function lockOrders(
  c: SystemCtx,
  ids: readonly string[],
): Promise<Map<string, LockedOrder>> {
  const { order, orderLine } = requirePurchasingTypes(c.schema);
  const locked = new Map<string, LockedOrder>();
  // As stored: in capitals an id would sort elsewhere, and one order under two spellings be two.
  for (const id of [...new Set(ids.map((sent) => sent.toLowerCase()))].sort()) {
    const row = await lockDocument(c, order.id, id);
    if (row === null) continue;
    const { status, ...header } = row;
    locked.set(header.id, { header, status, lines: [] });
  }
  const parent = columns(orderLine).order_id as string;
  for (const [id, one] of locked) {
    if (one.status !== 'draft') one.lines = await readChildren(c, orderLine.id, parent, id);
  }
  return locked;
}

/** The placed order `id` with its lines, locked, or the refusal of any other. */
async function lockPlaced(c: PurchasingChangeCtx, types: PurchasingTypes, id: string) {
  const held = (await lockOrders(c, [id])).get(id);
  if (held === undefined) throw new InvoicingNotFound();
  await assertStillMayPost(c.store, types.order, id);
  if (held.status !== 'posted') throw refused('id', 'not_placed');
  return { ...held, plain: held.lines.map((row) => orderLineOf(row, types)) };
}

/** The right `post` on this order or receipt, by the rows `store` sees. */
export async function assertMayPost(
  store: Pick<RecordStore, 'allows'>,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  if (!(await store.allows(type.id, 'post', id))) throw new ForbiddenError();
}

/**
 * The same of the locked record. `allows` says no of one that is taken from the caller by now as of
 * one they may only read, so what they may not read is asked first: it is not there for them.
 */
export async function assertStillMayPost(
  store: Pick<RecordStore, 'allows' | 'getMany'>,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  if ((await store.getMany(type.id, [id])).length === 0) throw new InvoicingNotFound();
  await assertMayPost(store, type, id);
}

/**
 * Carries out the command `commandId` on the record `id` once: one change with the claim first and
 * `completeCommand` last. Answers the id of the record the command answers, also when it was carried
 * out before. `act` answers at least one event: `commitChange` takes no change without one, and a
 * command that is carried out is kept, also when there was nothing to write.
 */
export async function carryOut(
  { actor, db, features, policy }: PurchasingContext,
  types: PurchasingTypes,
  action: string,
  { id, commandId }: OrderCommand,
  act: (c: PurchasingChangeCtx) => Promise<Outcome>,
): Promise<string> {
  const object = { kind: 'record', id };
  const change: Change<Outcome> = {
    actor,
    action,
    object,
    authorize: async (tx) => {
      const claim = await claimCommand(tx, { commandId, actor, action, object });
      if (!claim.replay) return;
      const { id: answered } = (claim.result ?? {}) as { id?: string };
      // Every command that commits stores its result.
      if (answered === undefined) throw new Error(`the command ${commandId} has no result`);
      throw new Ended(answered);
    },
    validate: async () => {},
    apply: async (tx) => {
      const schema = await publishedSchemaIn(tx);
      if (!isDeepStrictEqual(purchasingTypes(schema), types)) throw stale();
      const done = await act({
        tx,
        schema,
        actor,
        requestId: actor.requestId,
        db,
        // The caller's rights on this very connection.
        store: storeOn(tx, { schema, policy, actor }),
        features,
        tenantId: tx.tenantId,
      });
      const { typeId, id: answered, version } = done.made ?? done.after;
      await completeCommand(tx, commandId, { typeId, id: answered, version });
      return done;
    },
    audit: ({ before, after, made }) => ({
      ...recordDetail(before, after),
      ...(made === undefined ? {} : { made: { typeId: made.typeId, id: made.id } }),
    }),
    events: ({ events }) => events,
  };
  try {
    const { made, after } = await commitChange(db, change);
    return (made ?? after).id;
  } catch (error) {
    if (error instanceof Ended) return error.answered;
    throw error;
  }
}

/** What a command acts on, and what its refusals may tell. */
export interface Subject extends Told {
  kind: 'order' | 'receipt';
}

/**
 * Runs one command on the order or receipt `input.id` for a member and answers it as they may see
 * it. `prepare` reads what needs a connection of its own; it refuses nothing. `act` judges and writes
 * inside the one change.
 */
export async function command<T>(
  ctx: PurchasingContext,
  subject: Subject,
  action: string,
  input: OrderCommand,
  prepare: (types: PurchasingTypes, id: string) => Promise<T>,
  act: (
    c: PurchasingChangeCtx,
    types: PurchasingTypes,
    id: string,
    prepared: T,
  ) => Promise<Outcome>,
): Promise<RecordRow> {
  const types = requirePurchasingTypes(ctx.schema);
  const type = types[subject.kind];
  const shown = async (): Promise<RecordRow> => {
    const [row] = await ctx.store.getMany(type.id, [input.id]);
    if (row === undefined) throw new InvoicingNotFound();
    return row;
  };
  // As stored: the claim, the audit and the events name the row as it is kept.
  const { id } = await shown();
  try {
    await assertMayPost(ctx.store, type, id);
    const prepared = await prepare(types, id);
    const { commandId } = input;
    await carryOut(ctx, types, action, { id, commandId }, (c) => act(c, types, id, prepared));
  } catch (error) {
    // Who has the right on no record at all is told so: that says nothing of this one.
    if (error instanceof ForbiddenError && !(await ctx.store.allows(type.id, 'post'))) throw error;
    if (issuesOf(error) !== null && rightTells(ctx, types, subject.kind)) {
      throw refused('id', 'hidden_field');
    }
    throw await forMember(ctx, types, subject, id, error);
  }
  return shown();
}

// ---------- what the caller is told ----------

export const NO_NUMBER = 'no_number_at_posting';

/** The columns a placing reads, by type: a refusal may rest on any of them. */
const READ = {
  order: ['status', 'legal_entity_id', 'supplier_id', 'order_date', 'warehouse_id', 'currency'],
  orderLine: [
    'order_id',
    'product_id',
    'description',
    'quantity',
    'unit_price',
    'discount_percent',
  ],
} as const;

/** The column behind the last part of an issue's path, where the two names differ. */
const COLUMN: Readonly<Record<string, string>> = {
  legal_entity: 'legal_entity_id',
  supplier: 'supplier_id',
  deliver_to: 'warehouse_id',
  product: 'product_id',
};

/** The code of a `ForbiddenError` where `Told` judges it. */
export const NO_RIGHT = 'forbidden';

/**
 * The refusals that say nothing of a value and still tell the state, for only an order in one state
 * gets as far: a line that is none of a placed one; another version or total, a total that is hidden
 * and a missing numbering of a draft. In another state `not_draft` or `not_placed` stands in their
 * place. The right on a record may itself be a rule about the state, and it is asked before the id of
 * the command is judged: what is said of that id tells that the right holds.
 */
const tellsState = ({ path, code }: Issue): boolean =>
  ['not_draft', 'not_placed', 'unknown_line', 'stale_version', NO_RIGHT, NO_NUMBER].includes(
    code,
  ) || ['expectedTotal', 'commandId'].includes(path);

/** The column an issue's path ends with. */
export const columnAt = ({ path }: Issue): string => {
  const name = path.split('.').at(-1) ?? '';
  return COLUMN[name] ?? name;
};

/** The columns a refusal rests on, by type; a type that is not named says nothing. */
export type Rests = Partial<Record<DocumentKind, readonly string[]>>;

/** What decides whether a member is told the reason of a refusal. */
export interface Told {
  /** What a refusal rests on; null when on nothing of a document. */
  restsOn: (issue: Issue) => Rests | null;
  /** Whether a row of one of `kinds` that the command on `id` reads is kept from the caller. */
  rowsHidden: (
    tx: TenantReadTx,
    ctx: PurchasingContext,
    types: PurchasingTypes,
    id: string,
    kinds: ReadonlySet<DocumentKind>,
  ) => Promise<boolean>;
}

/** Whether the document `id` has a line the caller may not read: fewer than the system counts. */
export async function linesHidden(
  tx: TenantReadTx,
  ctx: PurchasingContext,
  types: PurchasingTypes,
  kind: LineKind,
  id: string,
): Promise<boolean> {
  const all = await countLines(tx, systemAs(ctx), types, id, kind);
  return (await countLines(tx, callerAs(ctx), types, id, kind)) < all;
}

const ORDER: Subject = {
  kind: 'order',
  restsOn: (issue) => {
    const { code } = issue;
    if (tellsState(issue)) return { order: ['status'] };
    if (code === 'has_receipts') {
      return { order: ['status'], orderLine: ['order_id', 'received_quantity'] };
    }
    if (code === 'has_invoices') {
      const counters = ['order_id', 'received_quantity', 'invoiced_quantity'];
      return { order: ['status'], orderLine: counters };
    }
    const column = columnAt(issue);
    return { order: [...READ.order, column], orderLine: [...READ.orderLine, column] };
  },
  rowsHidden: async (tx, ctx, types, id, kinds) =>
    kinds.has('orderLine') && (await linesHidden(tx, ctx, types, 'orderLine', id)),
};

/**
 * Whether the right `post` on such a document goes by what is hidden from the caller, once a state is
 * hidden, that of an order or of a receipt: a condition names a field they may not see, their rule's own
 * or that of the record a link of it leads to, whatever type that is. Any hidden field counts, for a
 * number, a time or a formula may follow the state; one they see tells them nothing new. Then every
 * refusal tells the state, for the right is asked before all that is refused after it.
 */
export function rightTells(
  ctx: Pick<PurchasingContext, 'policy' | 'schema'>,
  { order, receipt }: Pick<PurchasingTypes, 'order' | 'receipt'>,
  kind: Subject['kind'],
): boolean {
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const stateHidden =
    hides(policy, order, ['status', 'closed_at']) || hides(policy, receipt, ['status']);
  const type = kind === 'order' ? order : receipt;
  const own = policy.types[type.id] ?? policy.all;
  if (!stateHidden || own === undefined) return false;
  const byHidden = (of: RecordTypeDef, rule: Pick<AccessRule, 'when'> | undefined): boolean => {
    const hidden = hiddenOf(policy, of);
    return rule?.when !== undefined && conditionFields(rule.when).some((id) => hidden.has(id));
  };
  const right = namedRule(own, 'post');
  const links = right.via ?? [];
  return (
    [right, ...links].some((rule) => byHidden(type, rule)) ||
    links.some(({ field, action }) => {
      const targetId = type.fields.find((f) => f.id === field)?.targetTypeId;
      const target = ctx.schema.types.find((t) => t.id === targetId);
      if (target === undefined) return false;
      const of = policy.types[target.id] ?? policy.all;
      return byHidden(target, of?.read) || (action === 'update' && byHidden(target, of?.update));
    })
  );
}

/** The issues of a refusal, for `Told`; null of an error that is none, or of a record not there. */
function issuesOf(error: unknown): readonly Issue[] | null {
  if (error instanceof ValidationError) return error.issues;
  if (error instanceof ForbiddenError) return [{ path: 'id', code: NO_RIGHT }];
  if (error instanceof InvoicingConflict) {
    return [{ path: error instanceof Stale ? error.at : 'expectedVersion', code: error.reason }];
  }
  return null;
}

/**
 * What the caller is told in place of `error`. When something the refusal rests on is hidden from
 * them, a column or a row their rules leave out, it is the one issue `hidden_field`, whatever stands
 * behind it; `path` names the member of the input that names the document.
 */
export async function forMember(
  ctx: PurchasingContext,
  types: PurchasingTypes,
  { restsOn, rowsHidden }: Told,
  id: string,
  error: unknown,
  path = 'id',
): Promise<unknown> {
  const issues = issuesOf(error);
  if (issues === null) return error;
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const rests = issues.flatMap((issue) => Object.entries(restsOn(issue) ?? {})) as [
    DocumentKind,
    readonly string[],
  ][];
  const masked =
    rests.some(([kind, read]) => hides(policy, types[kind], read)) ||
    (rests.length > 0 &&
      (await ctx.db.read((tx) =>
        rowsHidden(tx, ctx, types, id, new Set(rests.map(([kind]) => kind))),
      )));
  if (masked) return refused(path, 'hidden_field');
  if (!(error instanceof ValidationError)) return error;
  // A refusal of the system's write names its field even when the caller may not see it.
  const caller = {
    db: ctx.db,
    schema: ctx.schema,
    policy,
    actor: ctx.actor,
    now: () => new Date(),
  };
  return [types.order, types.orderLine, types.receipt, types.receiptLine].reduce(
    (refusal, type) => forCaller(caller, type, refusal),
    error,
  );
}

// ---------- placing ----------

let fault: ((tx: TenantWriteTx) => Promise<void> | void) | null = null;

/**
 * Runs `fn` in every placing between the taking of the number and the write of the header; null
 * switches it off. A test makes a placing fail there. Not exported from the package.
 */
export function usePlacingFaultForTests(fn: typeof fault): void {
  if (process.env.NODE_ENV === 'production') throw new Error('not in production');
  fault = fn;
}

/** What the caller's own store said before the change, and of which records. */
interface Findings {
  supplier: string | null;
  /** Why the supplier is refused; null when it is not. */
  supplierCode: 'unknown_supplier' | 'not_supplier' | null;
  /** The products of the lines, sorted, and those of them the caller may not read. */
  products: string[];
  unreadable: ReadonlySet<string>;
}

export const supplierOf = (types: PurchasingTypes, header: RecordRow): string | null =>
  cellsOf(types.order, header).text('supplier_id');
const productOf = (types: PurchasingTypes, line: RecordRow): string | null =>
  cellsOf(types.orderLine, line).text('product_id');
const productsOf = (types: PurchasingTypes, lines: readonly RecordRow[]): string[] =>
  [...new Set(lines.flatMap((line) => productOf(types, line) ?? []))].sort();

/** Reads the supplier and the products with the caller's store, and refuses nothing. */
async function findingsOf(
  ctx: PurchasingContext,
  types: PurchasingTypes,
  id: string,
): Promise<Findings> {
  const named = await ctx.db.read(async (tx) => {
    const store = storeOn(tx, systemAs(ctx));
    const [header] = await store.getMany(types.order.id, [id]);
    if (header === undefined) return { supplier: null, products: [] };
    // Too many lines are refused under the lock, before any product is asked for.
    const few = (await countLines(tx, systemAs(ctx), types, id)) <= MAX_LINES;
    const lines = few ? await linesOf({ store }, types, id) : [];
    return { supplier: supplierOf(types, header), products: productsOf(types, lines) };
  });
  const { supplier, products } = named;
  const suppliers = supplier === null ? [] : [supplier];
  const row = (await rowsById(ctx.store, types.supplier.id, suppliers)).get(supplier ?? '');
  const readable = await rowsById(ctx.store, types.product.id, products);
  const notOne = row === undefined ? 'unknown_supplier' : 'not_supplier';
  return {
    supplier,
    supplierCode: row !== undefined && isSupplier(row, types) ? null : notOne,
    products,
    unreadable: new Set(products.filter((product) => !readable.has(product))),
  };
}

/** Whether the row a header names is not there or archived; `suffix` ends the code. */
const goneIssue = (
  path: string,
  suffix: 'entity' | 'org_unit',
  [row]: readonly { archived: boolean }[],
): Issue[] => {
  if (row === undefined) return [{ path, code: `unknown_${suffix}` }];
  return row.archived ? [{ path, code: `archived_${suffix}` }] : [];
};

/** What stands against the unit a document names at `path`; no unit is no issue. */
export async function unitIssues(
  tx: TenantReadTx,
  path: string,
  unit: string | null,
): Promise<Issue[]> {
  if (unit === null) return [];
  const units = await tx.query<{ archived: boolean }>(
    `select archived_at is not null as archived from tenant.org_units
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, unit],
  );
  return goneIssue(path, 'org_unit', units);
}

/**
 * What stands against the company, the supplier and the warehouse of the locked order. The company's
 * row is held until the change ends, so that nobody archives it meanwhile; both rows are read bound
 * to the tenant, for a value written past the store may name anything.
 */
async function headerIssues(
  { tx }: PurchasingChangeCtx,
  types: PurchasingTypes,
  header: RecordRow,
  found: Findings,
): Promise<Issue[]> {
  const cells = cellsOf(types.order, header);
  const entities = await tx.query<{ archived: boolean }>(
    `select archived_at is not null as archived from tenant.legal_entities
      where tenant_id = $1::uuid and id = $2::uuid for share`,
    [tx.tenantId, cells.text('legal_entity_id')],
  );
  return [
    ...goneIssue('legal_entity', 'entity', entities),
    ...(found.supplierCode === null ? [] : [{ path: 'supplier', code: found.supplierCode }]),
    ...(await unitIssues(tx, 'deliver_to', cells.text('warehouse_id'))),
  ];
}

/** A configuration by which no document can get its number: the issue at the number's field. */
export function numberIssues(type: RecordTypeDef): Issue[] {
  const id = columns(type).number ?? '';
  const field = type.fields.find((f) => f.id === id);
  return field?.autoNumber?.at === 'post' ? [] : [{ path: id, code: NO_NUMBER }];
}

/** The columns a placed order was judged and computed by, which its own writes must not move. */
const FIXED = {
  order: ['currency', 'legal_entity_id', 'supplier_id', 'order_date', 'warehouse_id'],
  orderLine: ['quantity', 'unit_price', 'discount_percent'],
} as const;

/**
 * The first column the document was judged by that a formula of the row changed by the write of the
 * figures (a discount that reads `net_amount`): the document would then contradict itself.
 */
export function moved(
  type: RecordTypeDef,
  read: readonly string[],
  before: RecordRow,
  after: RecordRow,
): string | undefined {
  const ids = columns(type);
  const value = (row: RecordRow, column: string) => row.values[ids[column] ?? ''] ?? null;
  return read.find((column) => !isDeepStrictEqual(value(before, column), value(after, column)));
}

/** What the caller saw of the order, and whether its total is hidden from them. */
type Seen = Pick<PlaceInput, 'expectedVersion' | 'expectedTotal'> & { totalHidden: boolean };

async function place(
  c: PurchasingChangeCtx,
  types: PurchasingTypes,
  id: string,
  { expectedVersion, expectedTotal, totalHidden }: Seen,
  found: Findings,
): Promise<Outcome> {
  const { order, orderLine } = types;
  const locked = await lockDocument(c, order.id, id);
  if (locked === null) throw new InvoicingNotFound();
  const { status, ...before } = locked;
  await assertStillMayPost(c.store, order, id);
  if (status !== 'draft') throw refused('id', 'not_draft');
  if (before.version !== expectedVersion) throw stale();
  // Before anything is computed, so a right and a wrong amount get one answer.
  if (expectedTotal !== undefined && totalHidden) throw refused('expectedTotal', 'hidden_field');
  // Asked first, for `readChildren` throws above `MAX_LINES`.
  if ((await countLines(c.tx, systemAs(c), types, id)) > MAX_LINES) {
    throw refused('lines', 'too_many_lines');
  }
  const lines = await readChildren(c, orderLine.id, columns(orderLine).order_id as string, id);
  // A supplier or a product nobody asked the caller's store about is never placed.
  const same =
    supplierOf(types, before) === found.supplier &&
    isDeepStrictEqual(productsOf(types, lines), found.products);
  if (!same) throw stale();

  refuse(await headerIssues(c, types, before, found));
  refuse(unstoredIssues(c.schema, types));
  const header = orderHeaderOf(before, types);
  const plain = lines.map((row) => orderLineOf(row, types));
  refuse([
    ...placeIssues(header, plain),
    ...lines.flatMap((line) =>
      found.unreadable.has(productOf(types, line) ?? '')
        ? [{ path: `lines.${line.id}.product`, code: 'unknown_product' }]
        : [],
    ),
  ]);
  refuse(numberIssues(order));
  refuse(await checkOrderStock(c, before, lines));
  const cells = cellsOf(order, before);
  const entity = cells.text('legal_entity_id') as string;
  await assertPeriodOpen(c.tx, entity, 'purchase_orders', header.orderDate as string, 'order_date');

  const figures = draftFigures(c.schema, types, before, lines);
  refuse(figures.issues);
  // The order is not the one the caller was shown; it is not said which it is.
  if (
    expectedTotal !== undefined &&
    (expectedTotal.amount !== figures.netTotal?.amount ||
      expectedTotal.currency !== figures.netTotal.currency)
  ) {
    throw stale();
  }
  const nets = new Map(figures.lines.map((line) => [line.id, line.net]));
  const written = await writeSystemRows(
    c,
    orderLine.id,
    plain.map((line) => ({
      id: line.id,
      values: valuesByField(orderLine, {
        net_amount: nets.get(line.id) ?? null,
        warehouse_id: cells.text('warehouse_id'),
        open_quantity: line.quantity,
      }),
    })),
  );
  const now = new Map(written.map((row) => [row.id, row]));
  if (lines.some((row) => moved(orderLine, FIXED.orderLine, row, now.get(row.id) ?? row))) {
    throw refused('lines', 'formula_conflict');
  }
  // After every refusal: a refused placing uses no number up.
  const number = await takePostingNumber(c, order.id, before);
  await fault?.(c.tx);
  const after = await writeSystemColumns(c, order.id, id, {
    ...valuesByField(order, {
      status: 'posted',
      net_total: figures.netTotal,
      receipt_state: 'none',
      invoice_state: 'none',
      posted_at: new Date().toISOString(),
      posted_by: c.actor.userId,
    }),
    [number.fieldId]: number.value,
  });
  const conflict = moved(order, FIXED.order, before, after);
  if (conflict !== undefined) throw refused(conflict, 'formula_conflict');
  return {
    before,
    after,
    events: [
      ...rowEvents(lines, written),
      ...rowEvents([before], [after]),
      {
        topic: 'purchasing.order.placed',
        payload: { typeId: order.id, id, legalEntityId: entity },
      },
    ],
  };
}

/**
 * Places the draft `id` for a member, or refuses and changes nothing; answers the order as they may
 * see it. `InvoicingNotFound` for an order they may not read, `ForbiddenError` without the right
 * `post` on it, `InvoicingConflict` when it is not the version they saw, comes to another total than
 * the one they were shown (when they name it) or names another supplier or other products by now,
 * `ValidationError` for everything that stands against the order. From whom the status is hidden,
 * all but the first are the one issue `hidden_field` at `id`, what is said of the command id too; only
 * that they have the right `post` on no order is said.
 */
export const placeOrder = (ctx: PurchasingContext, input: PlaceInput): Promise<RecordRow> =>
  command(
    ctx,
    ORDER,
    PLACE_ACTION,
    input,
    (types, id) => findingsOf(ctx, types, id),
    (c, types, id, found) => {
      const { expectedVersion, expectedTotal } = input;
      // As the store applies it: a computed field over a hidden one is hidden too.
      const policy = effectivePolicy(ctx.policy, ctx.schema);
      const totalHidden = hides(policy, types.order, ['net_total']);
      return place(c, types, id, { expectedVersion, expectedTotal, totalHidden }, found);
    },
  );

// ---------- closing and cancelling ----------

export const NOTHING = async (): Promise<null> => null;

/**
 * Writes the counters `changed` with the new worth of what is received on a line, where `worth` names
 * one, then the header (a cancelled order's lines never change).
 */
export async function writeStates(
  c: PurchasingChangeCtx,
  { order, orderLine }: PurchasingTypes,
  { header, lines }: LockedOrder,
  changed: ReadonlyMap<string, Counters>,
  values: Parameters<typeof valuesByField>[1],
  worth: ReadonlyMap<string, Money> = new Map(),
): Promise<Outcome> {
  const touched = lines.filter((line) => changed.has(line.id));
  const written = await writeSystemRows(
    c,
    orderLine.id,
    [...changed].map(([id, { received, cancelled, open }]) => {
      const value = worth.get(id);
      const line = {
        received_quantity: received,
        cancelled_quantity: cancelled,
        open_quantity: open,
        ...(value === undefined ? {} : { received_value_base: value }),
      };
      return { id, values: valuesByField(orderLine, line) };
    }),
  );
  // A header that holds these values already is not written and keeps its version.
  const after = await writeSystemColumns(c, order.id, header.id, valuesByField(order, values));
  return {
    before: header,
    after,
    events: [...rowEvents(touched, written), ...rowEvents([header], [after])],
  };
}

async function close(
  c: PurchasingChangeCtx,
  types: PurchasingTypes,
  id: string,
  lineIds: readonly string[] | undefined,
): Promise<Outcome> {
  const held = await lockPlaced(c, types, id);
  // As stored: an id may be sent in capitals.
  const named = lineIds?.map((line) => line.toLowerCase());
  const asked = new Set(named);
  const mine = held.lines.filter((line) => asked.has(line.id)).map((line) => line.id);
  // A line the caller may not read is no line for them.
  const readable = await rowsById(c.store, types.orderLine.id, mine);
  const seen = held.plain.filter((line) => named === undefined || readable.has(line.id));
  const judged = afterClose(seen, named);
  if ('unknown' in judged) {
    throw new ValidationError(
      judged.unknown.map((at) => ({ path: `lineIds.${at}`, code: 'unknown_line' })),
    );
  }
  const { changed } = judged;
  const { receiptState, invoiceState, allClosed } = orderStates(held.plain, changed);
  const ends = allClosed && cellsOf(types.order, held.header).text('closed_at') === null;
  const done = await writeStates(c, types, held, changed, {
    receipt_state: receiptState,
    invoice_state: invoiceState,
    ...(ends ? { closed_at: new Date().toISOString() } : {}),
  });
  // Sent also when nothing was open: the command is kept then as any other, so one sent again closes
  // nothing that is open by that time. `lineIds` names the lines this command closed. None says that
  // it closed none, not that the order ended: `closed_at` of the order says that.
  const closed = {
    topic: 'purchasing.order.closed',
    payload: { id, lineIds: [...changed.keys()] },
  };
  return { ...done, events: [...done.events, closed] };
}

/**
 * Closes the placed order `id`, or the lines named: nothing more is expected on them. The order has
 * ended when no line is open any more, and stays a placed one. Where nothing is open, no record is
 * written, and the command is kept all the same. Refusals as `placeOrder`, with `not_placed` and
 * `unknown_line`.
 */
export const closeOrder = (ctx: PurchasingContext, input: CloseInput): Promise<RecordRow> =>
  command(ctx, ORDER, CLOSE_ACTION, input, NOTHING, (c, types, id) =>
    close(c, types, id, input.lineIds),
  );

async function cancel(c: PurchasingChangeCtx, types: PurchasingTypes, id: string) {
  const held = await lockPlaced(c, types, id);
  const judged = afterCancel(held.plain);
  if ('refused' in judged) throw refused('id', judged.refused);
  const done = await writeStates(c, types, held, judged.changed, {
    status: 'reversed',
    closed_at: new Date().toISOString(),
  });
  const cancelled = { topic: 'purchasing.order.cancelled', payload: { id } };
  return { ...done, events: [...done.events, cancelled] };
}

/**
 * Cancels the placed order `id`, on which nothing was received or invoiced: it keeps its number and
 * its lines. Refusals as `placeOrder`, with `not_placed`, `has_receipts` and `has_invoices`.
 */
export const cancelOrder = (ctx: PurchasingContext, input: OrderCommand): Promise<RecordRow> =>
  command(ctx, ORDER, CANCEL_ACTION, input, NOTHING, cancel);
