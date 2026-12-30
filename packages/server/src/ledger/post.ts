// Posting (docs/design/part-18.md D4, D6, D7, D17, 4.2 "post.ts"): a draft becomes a legal entry.
// `postEntry` is the one way there, for a person (`postManualEntry`) and for the system
// (`createSystemEntry`). `checkEntryFor` says before it what a posting would refuse.
//
// ORDER of `postEntry`, the same for every posting: the entry; its lines, all at once; the legal
// entity; its accounts in id order, `for share` as the trigger of 1802 takes them again; the number
// counter (the lock order of the system writes in @erp/records). Every check and read comes before
// the number, and after it only the lines and the header are written: the counter's row stays locked
// until the change ends, and the next posting of the entity and year waits for it. The number comes
// before the lines, against design 4.2, because each line carries it (`entry_number`).
//
// `postEntry` and `createSystemEntry` work on the caller's transaction alone: a second connection
// inside a change would empty the pool when many postings run at once. A refusal must end the caller's
// change: one that catches it and commits all the same could leave the number it took as a gap.
import {
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type Json,
  type OutboxEvent,
  ValidationError,
  type ValidationIssue,
  writeAuditEntry,
} from '@erp/db';
import { checkEntry, type EntryLine, entryTotals } from '@erp/ledger';
import {
  ConflictError,
  type Expr,
  type FieldValue,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  savedEvents,
  type ValuesPatch,
} from '@erp/records';
import {
  entitiesIn,
  type LegalEntity,
  lockEntitiesIn,
  lockEntityCurrency,
} from '@erp/records/entities';
import { effectivePolicy } from '@erp/records/model';
import {
  forCaller,
  insertSystemRows,
  lockDocument,
  readChildren,
  type SystemCtx,
  systemReads,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { assertPeriodOpen } from '../finance/periods.ts';
import { MoneyEntityNotFound } from '../money/entities.ts';
import { appliedPackIn, requirePack } from '../packs/index.ts';
import { accountsByIds, mayAll } from './accounts.ts';
import { type LedgerCallContext, type LedgerTypes, requireLedgerTypes } from './context.ts';
import {
  entryLinesOf,
  headerTotals,
  lineCopies,
  type PostingAccount,
  type PostingEntity,
  postingIssues,
  textOf,
} from './lines.ts';

/** The most lines of an entry: `readChildren` reads no more, and the trigger of 1802 takes no more. */
export const ENTRY_LINES_MAX = 1_000;

/** The kinds a person posts and reverses; every other kind is made and corrected from its source. */
export const MANUAL_KINDS: readonly unknown[] = ['manual', 'opening'];

// ---------- what a posting leaves to its caller ----------

/** The audit of one row the system wrote, as the record store audits a write of its own. */
export interface RowAudit {
  action: 'record.create' | 'record.update';
  id: string;
  detail: { typeId: string; version: number; changes: Record<string, [Json, Json]> };
}

/**
 * What the caller's change must still write for the rows of a posting (the head of the system writes in
 * @erp/records): `events` are events of the change, in this order, or feeds, stored totals and
 * workflows never hear of the rows; `audit` has one entry per row written, the posted header last.
 */
export interface Written {
  events: OutboxEvent[];
  audit: RowAudit[];
}
export interface PostedEntry extends Written {
  /** The posted entry with every field: whoever answers a person reads it again as that person. */
  entry: RecordRow;
}

/** Writes the audit rows of `rows` in the change of `c`; its own row stands beside them. */
export async function auditRows(c: SystemCtx, rows: readonly RowAudit[]): Promise<void> {
  for (const { action, id, detail } of rows) {
    await writeAuditEntry(c.tx, {
      actor: c.actor,
      action,
      object: { kind: 'record', id },
      detail,
    });
  }
}

/** The values that `after` has and `before` had not, as `[old, new]` by field id. */
function changesOf(before: RecordRow['values'], after: ValuesPatch): Record<string, [Json, Json]> {
  const json = (value: FieldValue | null | undefined) => (value ?? null) as Json;
  return Object.fromEntries(
    Object.entries(after)
      .filter(([id, value]) => JSON.stringify(json(value)) !== JSON.stringify(json(before[id])))
      .map(([id, value]) => [id, [json(before[id]), json(value)]]),
  );
}

/** The audit of one row the system changed. */
export const updated = (before: RecordRow, after: RecordRow): RowAudit => ({
  action: 'record.update',
  id: after.id,
  detail: {
    typeId: after.typeId,
    version: after.version,
    changes: changesOf(before.values, after.values),
  },
});

const created = (typeId: string, id: string, values: ValuesPatch): RowAudit => ({
  action: 'record.create',
  id,
  detail: { typeId, version: 1, changes: changesOf({}, values) },
});

// ---------- refusals ----------

export const refused = (path: string, code: string) => new ValidationError([{ path, code }]);

/** One entry per source and kind (1802): the store's map does not name this index. */
const isSecondOfSource = (error: unknown): boolean => {
  const e = error as { code?: unknown; constraint_name?: unknown } | null;
  return e?.code === '23505' && e.constraint_name === 'rt_ledger_entry_source_key';
};

/** SQLSTATE of a number too large for its column: a month's balance is a sum in a `bigint`. */
const isOutOfRange = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === '22003';

/**
 * The database's refusal of the lines or the header with the paths of a posting: of a row, at
 * `lines.<i>` and the key of its field; of the entry, as the store maps it.
 */
function postingRefusal(error: unknown, types: LedgerTypes, lineIds: readonly string[]): unknown {
  const at = lineIds.indexOf(String((error as { rowId?: unknown } | null)?.rowId));
  const line = at < 0 ? 'lines' : `lines.${at}`;
  if (isOutOfRange(error)) return refused(line, 'out_of_range');
  if (!(error instanceof ValidationError) || at < 0) return error;
  const keyOf = (id: string) => types.line.type.fields.find((f) => f.id === id)?.key;
  return new ValidationError(
    error.issues.map((issue) => {
      const key = keyOf(issue.path);
      return { ...issue, path: key === undefined ? line : `${line}.${key}` };
    }),
  );
}

// ---------- the posting ----------

const linesOf = (types: LedgerTypes, entryId: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: types.line.f.entry }, right: { value: entryId } },
});

const accountIdsOf = (types: LedgerTypes, lines: readonly RecordRow[]): string[] => [
  ...new Set(lines.flatMap((l) => textOf(l.values[types.line.f.account]) ?? [])),
];

const postingEntity = (entity: LegalEntity, packId: string): PostingEntity => ({
  baseCurrency: entity.baseCurrency,
  archivedAt: entity.archivedAt,
  packId,
});

/** The entry's lines, all of them locked; the entry is locked by the caller. */
async function lockedLines(
  c: SystemCtx,
  types: LedgerTypes,
  entryId: string,
): Promise<RecordRow[]> {
  const { type, f } = types.line;
  // Counted first: `readChildren` throws a fault of the code when there are more.
  const { groups } = await systemReads(c).totals({
    typeId: type.id,
    filter: linesOf(types, entryId),
    measures: [{ fn: 'count' }],
  });
  if (Number(groups[0]?.values[0] ?? 0) > ENTRY_LINES_MAX) throw refused('lines', 'too_many_lines');
  return readChildren(c, type.id, f.entry, entryId, ENTRY_LINES_MAX);
}

/**
 * Holds the accounts `ids` as the trigger of 1802 does, before they are read and judged: a change of
 * an account that commits between the read and the trigger would leave a line with the VAT figure of
 * the kind the account had before, which no trigger compares. It reads nothing of them.
 */
async function lockAccounts(c: SystemCtx, ids: readonly string[]): Promise<void> {
  await c.tx.query(
    `select 1 from tenant.rt_ledger_account r
      where r.tenant_id = $1::uuid and r.id = any($2::uuid[])
      order by r.id for share`,
    [c.tx.tenantId, ids],
  );
}

/**
 * Posts the draft `entryId` in the caller's change: every check, the number, the copies on the lines
 * and the header (the head of this file). It checks nobody's right to post: the caller answers for that.
 *
 * Refused, with nothing written: `NotFoundError`; `not_draft` at `id`; another version than
 * `expectedVersion`: `ConflictError`, whose row has every field; `too_many_lines`; `required`,
 * `unknown_entity`, `pack_not_applied` at `legal_entity`; every issue of `postingIssues` at once;
 * `period_locked` at `entry_date`. What the triggers refuse all the same comes with the codes of the
 * store at `id`, and a month that no longer fits its column as `out_of_range` at `lines`: a number was
 * taken by then, so the caller's change must fail with it.
 *
 * The caller's change emits `events` and audits every row of `audit` (`Written`).
 */
export async function postEntry(
  c: SystemCtx,
  entryId: string,
  opts: { expectedVersion?: number } = {},
): Promise<PostedEntry> {
  const { tx } = c;
  const types = requireLedgerTypes(c.schema);
  const { type, f } = types.entry;

  const header = await lockDocument(c, type.id, entryId);
  if (!header) throw new NotFoundError('journal entry not found');
  if (header.status !== 'draft') throw refused('id', 'not_draft');
  if (opts.expectedVersion !== undefined && header.version !== opts.expectedVersion) {
    throw new ConflictError(header);
  }
  const lines = await lockedLines(c, types, header.id);

  const entityId = textOf(header.values[f.legal_entity]);
  const date = textOf(header.values[f.entry_date]);
  if (entityId === undefined) throw refused('legal_entity', 'required');
  // `entitiesIn` with the row held: an archiving, a new base currency or another pack that commits
  // while this posting runs would otherwise slip in after the checks below.
  const entity = (await lockEntitiesIn(tx, [entityId])).get(entityId);
  if (!entity) throw refused('legal_entity', 'unknown_entity');
  const pack = await appliedPackIn(tx, entity.id);
  if (!pack) throw refused('legal_entity', 'pack_not_applied');
  const accountIds = accountIdsOf(types, lines);
  await lockAccounts(c, accountIds);
  const accounts = await accountsByIds(c, accountIds);
  const issues: ValidationIssue[] = postingIssues({
    types,
    lines,
    accounts,
    entity: postingEntity(entity, pack.packId),
  });
  if (date === undefined) issues.push({ path: 'entry_date', code: 'required' });
  if (issues.length > 0 || date === undefined) throw new ValidationError(issues);
  await assertPeriodOpen(tx, entity.id, 'ledger', date, 'entry_date');
  await lockEntityCurrency(tx, entity.id);

  const { currency, total } = headerTotals(entryLinesOf(types, lines), entity.baseCurrency);
  const postedAt = (c.now?.() ?? new Date()).toISOString();
  const number = await takePostingNumber(c, type.id, header);
  // From here on the lines and the header are written, and nothing else is read or waited for.
  const lineIds = lines.map((line) => line.id);
  try {
    const written = await writeSystemRows(
      c,
      types.line.type.id,
      lineCopies({ types, header, lines, accounts, number: number.value, currency }),
    );
    const entry = await writeSystemColumns(c, type.id, header.id, {
      [f.status]: 'posted',
      [number.fieldId]: number.value,
      [f.currency]: currency,
      [f.total]: total,
      [f.posted_at]: postedAt,
      [f.posted_by]: c.actor.userId,
    });
    return {
      entry,
      events: [
        ...savedEvents('updated', types.line.type.id, written),
        ...savedEvents('updated', type.id, [entry]),
        {
          topic: 'ledger.entry.posted',
          payload: {
            typeId: type.id,
            id: entry.id,
            kind: textOf(entry.values[f.kind]) ?? '',
            legalEntityId: entity.id,
          },
        },
      ],
      audit: [
        ...written.map((line, i) => updated(lines[i] as RecordRow, line)),
        updated(header, entry),
      ],
    };
  } catch (error) {
    throw postingRefusal(error, types, lineIds);
  }
}

// ---------- an entry the system makes ----------

export interface SystemEntryInput {
  legalEntityId: string;
  /** A real day, `YYYY-MM-DD`. */
  date: string;
  kind: string;
  description: string;
  reference?: string;
  /** What the entry was made from: the key of its source, the id of the row and its number. */
  source?: { key: string; id: string; ref: string };
  /** The entry this one reverses. */
  reverses?: string;
  /** Amounts in the entity's base currency. */
  lines: readonly EntryLine[];
}

/** The values of a line in its stored form; a side of 0 and an empty member have none. */
function lineValues(
  types: LedgerTypes,
  entryId: string,
  line: EntryLine,
  i: number,
  currency: string,
): ValuesPatch {
  const { f } = types.line;
  const side = (amount: number) => (amount === 0 ? null : { amount, currency });
  const values: ValuesPatch = {
    [f.entry]: entryId,
    [f.position]: i + 1,
    [f.account]: line.accountId || null,
    [f.description]: line.description || null,
    [f.debit]: side(line.debit),
    [f.credit]: side(line.credit),
    [f.cost_center]: line.costCenterId || null,
    [f.project]: line.projectId || null,
    [f.partner]: line.partnerId || null,
    [f.vat_number]: line.vatNumber || null,
    [f.tax_code]: line.taxCode || null,
    ...(f.amount_currency ? { [f.amount_currency]: line.amountCurrency ?? null } : {}),
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));
}

/**
 * Makes an entry of any kind with its lines and posts it, in the caller's change.
 *
 * IT CHECKS NOBODY'S RIGHT, neither to the entry type nor to post, and takes any `kind`. Its two
 * callers do: the reversal (`reverse.ts`) asks for the action `post`, and the automatic posting works
 * for a source whose own change was allowed. Never call it with input that came from a person as it is.
 *
 * Refused as `postEntry` refuses; lines `checkEntry` refuses are not written at all, and a second
 * entry of one source and kind is `not_unique` at `source_id`, which ends the change. The caller's
 * change emits `events` and audits every row of `audit` (`Written`).
 */
export async function createSystemEntry(
  c: SystemCtx,
  input: SystemEntryInput,
): Promise<{ id: string; number: string } & Written> {
  const types = requireLedgerTypes(c.schema);
  const { type, f } = types.entry;
  const issues = checkEntry(input.lines);
  if (issues.length > 0) throw new ValidationError(issues);
  // Not held yet: `postEntry` holds the entity after the lines and judges the currency again.
  const entity = (await entitiesIn(c.tx, [input.legalEntityId])).get(
    input.legalEntityId.toLowerCase(),
  );
  if (!entity) throw refused('legal_entity', 'unknown_entity');

  const { source } = input;
  const header: ValuesPatch = {
    [f.kind]: input.kind,
    [f.legal_entity]: entity.id,
    [f.entry_date]: input.date,
    [f.description]: input.description,
    ...(f.reference && input.reference ? { [f.reference]: input.reference } : {}),
    ...(source
      ? { [f.source]: source.key, [f.source_id]: source.id, [f.source_ref]: source.ref }
      : {}),
    ...(input.reverses ? { [f.reverses]: input.reverses } : {}),
  };
  const [id] = await insertSystemRows(c, type.id, [{ values: header }]).catch((error: unknown) => {
    throw isSecondOfSource(error) ? refused('source_id', 'not_unique') : error;
  });
  if (id === undefined) throw new Error('the journal entry was not inserted');
  const lineType = types.line.type.id;
  const lines = input.lines.map((l, i) => lineValues(types, id, l, i, entity.baseCurrency));
  const lineIds = await insertSystemRows(
    c,
    lineType,
    lines.map((values) => ({ values })),
  );

  const posted = await postEntry(c, id);
  const first = (rowId: string) => ({ id: rowId, version: 1 });
  return {
    id,
    number: String(posted.entry.values[f.number]),
    events: [
      ...savedEvents('created', type.id, [first(id)]),
      ...savedEvents('created', lineType, lineIds.map(first)),
      ...posted.events,
    ],
    audit: [
      created(type.id, id, header),
      ...lines.map((values, i) => created(lineType, lineIds[i] as string, values)),
      ...posted.audit,
    ],
  };
}

// ---------- what a person learns ----------

/** `effectivePolicy`: a field computed from a hidden one is hidden too, as in the store itself. */
const personOf = (ctx: LedgerCallContext) => ({
  ...{ db: ctx.db, schema: ctx.schema, actor: ctx.actor, now: () => new Date() },
  policy: effectivePolicy(ctx.policy, ctx.schema),
});

/** Whether the caller's policy hides one of the fields `ids` of `type`. */
function hides(
  person: ReturnType<typeof personOf>,
  { type }: LedgerTypes['account' | 'entry' | 'line'],
  ids: readonly string[],
): boolean {
  const asked = new ValidationError(ids.map((path) => ({ path, code: '' })));
  return forCaller(person, type, asked).issues.some((issue) => issue.path === '');
}

const LINE_PATH = /^lines\.\d+(?:\.(\w+))?$/;

/**
 * The refusal of a posting, or of a reversal, as the caller may see it. A posting judges as the system, so an issue can
 * be about a value the caller may not read: a field hidden from them, or a line or an account their
 * rules may leave out. Such an issue keeps its code and has the path `''`, as the record store answers
 * (records.md §6.8), once however often it occurs: neither the line nor their number is told.
 */
export function refusalFor(
  ctx: LedgerCallContext,
  types: LedgerTypes,
  refusal: ValidationError,
): ValidationError {
  const person = personOf(ctx);
  const { account, entry, line } = types;
  const about = (issue: ValidationIssue): boolean => {
    const at = LINE_PATH.exec(issue.path);
    if (!at) {
      const field = entry.f[issue.path as keyof typeof entry.f];
      return field !== undefined && hides(person, entry, [field]);
    }
    if (!mayAll(person.policy, line.type.id, 'read')) return true;
    const own = at[1] === undefined ? undefined : line.f[at[1] as keyof typeof line.f];
    // An issue of the whole line is about its two sides.
    if (hides(person, line, own === undefined ? [line.f.debit, line.f.credit] : [own])) return true;
    if (own !== line.f.account) return false;
    return (
      !mayAll(person.policy, account.type.id, 'read') ||
      (issue.code === 'inactive_account' && hides(person, account, [account.f.active])) ||
      (issue.code === 'account_other_pack' && hides(person, account, [account.f.pack]))
    );
  };
  // `forCaller` for the paths that are field ids: a number that is taken.
  const shown = forCaller(person, entry.type, refusal).issues.map((issue) =>
    about(issue) ? { ...issue, path: '' } : issue,
  );
  return new ValidationError(
    shown.filter(
      ({ path, code }, i) =>
        path !== '' || shown.findIndex((other) => other.path === '' && other.code === code) === i,
    ),
  );
}

// ---------- a person posts ----------

/**
 * `requirePack` for the legal entity of an entry. It names the entity by the member of its other
 * callers and an unknown one as `NOT_FOUND`; here both are issues of the entry, at `legal_entity`. The
 * check, the posting and the reversal all ask through this, so that they answer alike.
 */
export async function requireEntryPack(ctx: Pick<LedgerCallContext, 'db'>, entityId: string) {
  try {
    return await requirePack(ctx, entityId, 'accounting');
  } catch (error) {
    if (error instanceof MoneyEntityNotFound) throw refused('legal_entity', 'unknown_entity');
    if (!(error instanceof ValidationError)) throw error;
    throw new ValidationError(error.issues.map((issue) => ({ ...issue, path: 'legal_entity' })));
  }
}

/** Rolls the change of a repeated command back: nothing is written. */
class Replayed extends Error {
  constructor() {
    super('the entry was posted by this command');
  }
}

/**
 * `ledger.entries.post`: posts the draft `id` for the caller, who must be able to read it (`NOT_FOUND`)
 * and hold the action `post` on it (`FORBIDDEN`); all of that is asked before anything is written. A
 * kind that is made from a source is `use_source`. The same `commandId` again posts nothing and answers
 * the entry as it is. The answer and every refusal are as the caller may see them; `NOT_FOUND` too when
 * the caller's rules no longer show the entry once it is posted.
 */
export async function postManualEntry(
  ctx: LedgerCallContext,
  input: { id: string; expectedVersion: number; commandId: string },
): Promise<RecordRow> {
  const types = requireLedgerTypes(ctx.schema);
  const { type, f } = types.entry;
  const { actor, schema, store } = ctx;
  const { id, expectedVersion, commandId } = input;
  const shown = async (): Promise<RecordRow> => {
    const row = await store.get(type.id, id);
    if (!row) throw new NotFoundError('journal entry not found');
    return row;
  };
  await shown();
  // Kind and entity as stored: both may be hidden from a caller who may post. Read before `allows` is
  // asked: when the version is still the caller's under the lock, the right was judged on that version.
  const [stored] = await ctx.db.read((tx) => systemReads({ tx, schema }).getMany(type.id, [id]));
  if (!stored) throw new NotFoundError('journal entry not found');
  if (!(await store.allows(type.id, 'post', id))) throw new ForbiddenError();
  if (!MANUAL_KINDS.includes(stored.values[f.kind])) throw refused('id', 'use_source');
  // A posted entry goes on: this may be the command that posted it.
  if (stored.values[f.status] === 'draft' && stored.version !== expectedVersion) {
    throw new ConflictError(await shown());
  }
  // Before the change: it takes a connection of its own. Without an entity `postEntry` refuses.
  const entityId = textOf(stored.values[f.legal_entity]);
  if (entityId !== undefined) {
    await requireEntryPack(ctx, entityId).catch((error: unknown) => {
      throw error instanceof ValidationError ? refusalFor(ctx, types, error) : error;
    });
  }

  const action = 'ledger.entry.post';
  const object = { kind: 'record', id };
  try {
    await commitChange(ctx.db, {
      actor,
      action,
      object,
      authorize: async () => {},
      validate: async (tx) => {
        const claim = await claimCommand(tx, { commandId, actor, action, object });
        if (claim.replay) throw new Replayed();
      },
      apply: async (tx) => {
        const c: SystemCtx = { tx, schema, actor };
        const posted = await postEntry(c, id, { expectedVersion });
        await completeCommand(tx, commandId, {
          typeId: type.id,
          id,
          version: posted.entry.version,
        });
        await auditRows(c, posted.audit.slice(0, -1));
        return posted;
      },
      // The row of the header is the change's own.
      audit: ({ audit }) => (audit.at(-1) as RowAudit).detail,
      events: ({ events }) => events,
    });
  } catch (error) {
    if (error instanceof ConflictError) throw new ConflictError(await shown());
    if (error instanceof ValidationError) throw refusalFor(ctx, types, error);
    if (!(error instanceof Replayed)) throw error;
  }
  return shown();
}

// ---------- the check before it ----------

/** A sum over fields the caller may not see would tell them; without them it would be wrong. */
export class LedgerFieldsHidden extends ForbiddenError {
  readonly reason = 'ledger_fields_hidden';
  constructor() {
    super('ledger fields hidden');
    this.name = 'LedgerFieldsHidden';
  }
}

export interface EntryCheck {
  debit: number;
  credit: number;
  difference: number;
  /** The base currency of the entry's legal entity; empty when the entry names none. */
  currency: string;
  issues: { path: string; code: string }[];
}

/** Up to one line more than an entry may have, in the order `readChildren` gives a posting. */
async function visibleLines(
  store: RecordStore,
  types: LedgerTypes,
  entryId: string,
): Promise<RecordRow[]> {
  const { type, f } = types.line;
  const rows: RecordRow[] = [];
  let cursor: string | null = null;
  do {
    const page: { rows: RecordRow[]; nextCursor: string | null } = await store.list({
      typeId: type.id,
      filter: linesOf(types, entryId),
      limit: Math.min(LIST_LIMIT_MAX, ENTRY_LINES_MAX + 1 - rows.length),
      ...(cursor === null ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null && rows.length <= ENTRY_LINES_MAX);
  const at = ({ values }: RecordRow): number => {
    const position = values[f.position];
    return typeof position === 'number' ? position : Number.POSITIVE_INFINITY;
  };
  return rows.sort((a, b) => (at(a) === at(b) ? (a.id < b.id ? -1 : 1) : at(a) < at(b) ? -1 : 1));
}

/** Both sides of all lines the caller may read, however many there are. */
async function sumsOf(store: RecordStore, types: LedgerTypes, entryId: string) {
  const { type, f } = types.line;
  const { groups } = await store.totals(
    {
      typeId: type.id,
      filter: linesOf(types, entryId),
      measures: [
        { fn: 'sum', field: f.debit },
        { fn: 'sum', field: f.credit },
      ],
    },
    { fresh: true },
  );
  const [debit, credit] = [0, 1].map((i) => {
    const value = groups[0]?.values[i];
    return Array.isArray(value) ? value.reduce((sum, { amount }) => sum + amount, 0) : 0;
  }) as [number, number];
  return { debit, credit, difference: debit - credit };
}

async function visibleAccounts(
  store: RecordStore,
  types: LedgerTypes,
  ids: readonly string[],
): Promise<Map<string, PostingAccount>> {
  const found = new Map<string, PostingAccount>();
  for (let from = 0; from < ids.length; from += GET_MANY_IDS_MAX) {
    const page = ids.slice(from, from + GET_MANY_IDS_MAX);
    for (const row of await store.getMany(types.account.type.id, page)) found.set(row.id, row);
  }
  return found;
}

/**
 * `ledger.entries.check`: what the entry sums to and what `postEntry` would refuse of its lines and its
 * legal entity, at the same paths. The lock of a period is the posting's own answer. Entry, lines and
 * accounts come through the caller's own store, so a caller whose rules leave out lines or accounts
 * gets the sums and issues of what they see. A field without which the answer would be wrong and that
 * is hidden from them, or a type of these they may not read at all, refuses it:
 * `ledger_fields_hidden`. It writes nothing and locks nothing.
 */
export async function checkEntryFor(ctx: LedgerCallContext, id: string): Promise<EntryCheck> {
  const types = requireLedgerTypes(ctx.schema);
  const { account, entry, line } = types;
  const { store } = ctx;
  const row = await store.get(entry.type.id, id);
  if (!row) throw new NotFoundError('journal entry not found');
  const person = personOf(ctx);
  if (
    !(await store.allows(line.type.id, 'read')) ||
    !(await store.allows(account.type.id, 'read')) ||
    hides(person, entry, [entry.f.legal_entity]) ||
    hides(
      person,
      line,
      (['entry', 'position', 'account', 'debit', 'credit'] as const).map((key) => line.f[key]),
    ) ||
    hides(person, account, [account.f.active, account.f.pack])
  ) {
    throw new LedgerFieldsHidden();
  }

  const lines = await visibleLines(store, types, id);
  const entityId = textOf(row.values[entry.f.legal_entity]);
  const known =
    entityId === undefined
      ? undefined
      : (await ctx.db.read((tx) => entitiesIn(tx, [entityId]))).get(entityId);
  const currency = known?.baseCurrency ?? '';
  if (lines.length > ENTRY_LINES_MAX) {
    const issues = [{ path: 'lines', code: 'too_many_lines' }];
    return { ...(await sumsOf(store, types, id)), currency, issues };
  }
  const totals = { ...entryTotals(entryLinesOf(types, lines)), currency };
  const shown = (issues: readonly ValidationIssue[]) => ({
    ...totals,
    issues: issues.map(({ path, code }) => ({ path, code })),
  });
  if (entityId === undefined) return shown([{ path: 'legal_entity', code: 'required' }]);
  const books = await requireEntryPack(ctx, entityId).catch((error: unknown) => {
    if (error instanceof ValidationError) return error;
    throw error;
  });
  if (books instanceof ValidationError) return shown(books.issues);
  const issues: ValidationIssue[] = postingIssues({
    types,
    lines,
    accounts: await visibleAccounts(store, types, accountIdsOf(types, lines)),
    entity: postingEntity(books.entity, books.applied.packId),
  });
  const { entry_date } = entry.f;
  if (textOf(row.values[entry_date]) === undefined && !hides(person, entry, [entry_date])) {
    issues.push({ path: 'entry_date', code: 'required' });
  }
  return shown(issues);
}
