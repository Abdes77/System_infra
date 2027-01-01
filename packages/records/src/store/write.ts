// The write side of the record store (docs/contracts/records.md §6.8 to §6.12). Every method is
// one `Change` passed to `commitChange`: `authorize` asks the policy, `validate` checks the input,
// `apply` writes the row, `audit` lists the changed field ids with old and new values and
// `events` emits the record event. A refusal at any stage leaves no row, audit entry or event.
// With a `commandId` the change is committed through `withCommand` (§6.14): sent again, it is
// answered without a second write.
import {
  type Change,
  ForbiddenError,
  type Json,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
  type CreateInput,
  FIELD_TYPES,
  type FieldDef,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  ReferencedError,
  type RemoveInput,
  type UpdateInput,
  type Values,
  type ValuesPatch,
} from '../contract.ts';
import { typedTableOf, withDefaults } from '../model/typed-tables.ts';
import { validateValues } from '../model/values.ts';
import { isLongText } from '../sql/field-sql.ts';
import {
  dropLocked,
  holdsOn,
  type WriteAccess,
  type WriteAction,
  writeAccessOrNull,
} from './access.ts';
import { afterRemove, afterSave, type WriteChanges } from './after-write.ts';
import { withCommand } from './commands.ts';
import {
  applyDefaults,
  changedComputed,
  checkRules,
  computeStored,
  dropComputed,
  hasRules,
  hasStored,
  txTime,
} from './computed.ts';
import { type LockedRow, lockParents, lockWithParents, stateColumns } from './document-locks.ts';
import type { DocumentStatus } from './document-state.ts';
import { defaultEntityIn, type LegalEntity } from './entities.ts';
import {
  checkEntityValues,
  fillDefaultEntity,
  givenByDefaultEntity,
  withoutLockedEntityIssues,
} from './entity-values.ts';
import {
  get,
  ofTenant,
  type ReadAccess,
  readAccessOrNull,
  rowColumns,
  type StoreContext,
  tableOf,
  toRow,
  typeOf,
  UUID,
} from './get.ts';
import { callerVersion, changedSince } from './history.ts';
import { blockedBy } from './links.ts';
import { mergePlan, needsHistory, sameValue } from './merge.ts';
import { assignNumbers, dropNumbered, withoutNumberedRequired } from './numbering.ts';
import { checkOrgUnitValues, fillDefaultOrgUnit } from './org-units.ts';
import {
  checkParents,
  databaseRefusal,
  dropSystem,
  firstSent,
  forCaller,
  hasTableDefaults,
  parentIn,
  parentStates,
  refusePosted,
  refuseSystemRows,
  tableDefaults,
  withoutSystemFields,
} from './system-fields.ts';

const VERSION_MAX = 2_147_483_647;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;
const CASTS = {
  text: 'text',
  numeric: 'numeric',
  date: 'date',
  timestamptz: 'timestamptz',
  boolean: 'boolean',
  jsonb: 'jsonb',
  uuid: 'uuid',
} as const;

type Changes = WriteChanges;
interface Written {
  row: RecordRow;
  changes: Changes;
}
type RawRow = Parameters<typeof toRow>[1];

/** Runs the statement that writes a row of `type`; what the database refuses is the store's answer. */
async function written<R>(
  ctx: StoreContext,
  type: RecordTypeDef,
  statement: Promise<R>,
): Promise<R> {
  try {
    return await statement;
  } catch (e) {
    const refusal = databaseRefusal(type, e);
    throw refusal === null ? e : forCaller(ctx, type, refusal);
  }
}

/** The stored column text and cast of a field kind. */
function columnOf(field: FieldDef): string | null {
  if (field.column === undefined) return null;
  if (!IDENT.test(field.column)) throw new Error(`field ${field.key} names no valid column`);
  return field.column;
}

/**
 * A values patch as writes on the row: `cols` (column, SQL cast, parameter) for typed columns,
 * `json` for what lives in `data` or `extra` (a `null` clears a key). In the split layout
 * (`split`) the long-text values of a `json` type go to `long` instead, and a `null` of one is
 * listed in `cleared` (design part-02 2.20).
 */
export function splitValues(type: RecordTypeDef, values: ValuesPatch, split: boolean) {
  const cols: { column: string; cast: string; value: unknown }[] = [];
  const json: Record<string, unknown> = {};
  const long: Record<string, unknown> = {};
  const cleared: string[] = [];
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const [id, value] of Object.entries(values)) {
    const field = fields.get(id);
    if (!field) throw new Error(`type ${type.key} has no field ${id}`);
    const column = type.storage === 'table' ? columnOf(field) : null;
    if (split && isLongText(type, field)) {
      if (value === null) cleared.push(id);
      else long[id] = value;
    } else if (column === null) {
      json[id] = value;
    } else if (field.type === 'money') {
      const money = value as { amount: number; currency: string } | null;
      cols.push({ column, cast: 'bigint', value: money ? money.amount : null });
      cols.push({
        column: `${column}_currency`,
        cast: 'text',
        value: money ? money.currency : null,
      });
    } else {
      const kind = FIELD_TYPES[field.type].kind;
      const cast = CASTS[kind as keyof typeof CASTS];
      cols.push({
        column,
        cast,
        value: kind === 'jsonb' && value !== null ? JSON.stringify(value) : value,
      });
    }
  }
  return { cols, json, long, cleared, jsonColumn: type.storage === 'json' ? 'data' : 'extra' };
}

/** A row to insert: its id and its values by field id, in stored form. */
export interface NewRow {
  id: string;
  values: ValuesPatch;
}

/**
 * Inserts `rows` of `type` in one statement and answers them as stored, in the order of `rows`:
 * made and owned by `userId`, version 1, at `at` (default: the time of the transaction). A column
 * that only some of the rows name takes the table's own default in the others. It writes the rows
 * alone: the caller goes on with `afterSave` for each.
 */
export async function insertRows(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  userId: string | null,
  rows: readonly NewRow[],
  at: string | null = null,
): Promise<RawRow[]> {
  const [first] = rows;
  if (!first) return [];
  const split = tx.storage.records === 'split';
  const params: unknown[] = [tx.tenantId, first.id, type.id, userId];
  const mark = (value: unknown, cast: string): string => {
    params.push(value);
    return `$${params.length}::${cast}`;
  };
  const time = at === null ? 'now()' : mark(at, 'timestamptz');
  const marks = rows.map(({ id, values }): Map<string, string> => {
    const { cols, json, long, jsonColumn } = splitValues(type, values, split);
    const row = new Map([
      ['tenant_id', '$1::uuid'],
      ['id', id === first.id ? '$2::uuid' : mark(id, 'uuid')],
      ['type_id', '$3::uuid'],
      ['owner_id', '$4::uuid'],
      ['created_at', time],
      ['created_by', '$4::uuid'],
      ['updated_at', time],
      ['updated_by', '$4::uuid'],
      ['version', '1'],
      [jsonColumn, mark(JSON.stringify(json), 'jsonb')],
    ]);
    for (const c of cols) row.set(c.column, mark(c.value, c.cast));
    if (split && type.storage === 'json') row.set('data_long', mark(JSON.stringify(long), 'jsonb'));
    return row;
  });
  const names = [...new Set(marks.flatMap((row) => [...row.keys()]))];
  const lists = marks.map((row) => `(${names.map((n) => row.get(n) ?? 'default').join(', ')})`);
  const stored = await tx.query<RawRow & Record<string, unknown>>(
    `insert into ${tableOf(type)} as r (${names.join(', ')}) values ${lists.join(', ')}
           returning ${rowColumns(type)}`,
    params,
  );
  const byId = new Map(stored.map((r) => [r.id, r]));
  return rows.map(({ id }) => {
    const raw = byId.get(id);
    if (!raw) throw new Error('record insert returned no row');
    return raw;
  });
}

export const asJson = (changes: Changes): Json => changes as unknown as Json;

/** The stored values `stored` with `patch` over them: a `null` removes the value. */
export function storedOf(stored: Values, patch: ValuesPatch): Values {
  const out: Values = { ...stored };
  for (const [field, value] of Object.entries(patch)) {
    if (value === null || value === undefined) Reflect.deleteProperty(out, field);
    else out[field] = value;
  }
  return out;
}

/**
 * The answer to a create or update sent again (records.md §6.14): the record as `get` finds it
 * for the caller now; `NotFoundError` when there is none or the caller may not read it now.
 */
export async function readAgain(
  ctx: StoreContext,
  type: RecordTypeDef,
  id: string | undefined,
): Promise<RecordRow> {
  const row = id !== undefined && readAccessOrNull(ctx, type) ? await get(ctx, type.id, id) : null;
  if (!row) throw new NotFoundError('record not found');
  return row;
}

/** The identifiers of a write, as the command log keeps them. */
export const idsOf = (type: RecordTypeDef, w: Written) => ({
  typeId: type.id,
  id: w.row.id,
  version: w.row.version,
});

/**
 * The row of a record that exists and that the caller may read (permissions.md §4.3), locked for
 * this transaction; null when there is none. The read condition is part of the `WHERE`, as in
 * `get`. A line of a document is only read here: `lockLine` locks its document first.
 */
async function lockRow(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: unknown,
  read: ReadAccess,
  lock = 'for update of r',
): Promise<LockedRow | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const params: unknown[] = [type.id, id];
  const where = [
    'r.type_id = $1::uuid',
    'r.id = $2::uuid',
    'r.deleted_at is null',
    ofTenant(tx, params),
    ...read.conditions(params),
  ];
  const [raw] = await tx.query<LockedRow & Record<string, unknown>>(
    `select ${rowColumns(type)}${stateColumns(type)} from ${tableOf(type)} r where ${where.join(' and ')}
     ${lock}`,
    params,
  );
  return raw ?? null;
}

/**
 * `lockRow` for a line of a document: nothing is locked for a caller who may not read the line;
 * else its document (and `moveTo`, where an update puts it) is locked before it, and the row is
 * found again through the read condition once it is locked.
 */
async function lockLine(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  read: ReadAccess,
  moveTo: string | null | undefined,
): Promise<LockedRow | null> {
  if (!(await lockRow(tx, type, id, read, ''))) return null;
  const extra = typeof moveTo === 'string' ? [moveTo] : [];
  const { rows } = await lockWithParents(tx, type, [id], extra, read.conditions);
  return rows[0] ?? null;
}

export function expectedVersionIssues(expected: unknown): ValidationIssue[] {
  const ok =
    typeof expected === 'number' &&
    Number.isInteger(expected) &&
    expected >= 1 &&
    expected <= VERSION_MAX;
  return ok ? [] : [{ path: 'expectedVersion', code: 'out_of_range' }];
}

/**
 * The write access for `action`, or `ForbiddenError`: no policy for the type, `allow` not `true`
 * or a condition that does not compile (permissions.md §4.2, §4.3 step 1).
 */
function writeAccess(ctx: StoreContext, type: RecordTypeDef, action: WriteAction): WriteAccess {
  const access = writeAccessOrNull(ctx, type, action);
  if (!access) throw new ForbiddenError();
  return access;
}

/**
 * records.md §6.8 with permissions.md §4.2: the permission (a required field the caller may not
 * give included) before validation, the condition against the new row after it. The read rule
 * does not limit `create`.
 */
export async function create(
  ctx: StoreContext,
  typeId: string,
  input: CreateInput,
): Promise<RecordRow> {
  const type = typeOf(ctx, typeId);
  refuseSystemRows(type);
  /** The type without its system fields: nothing below requires or fills one (records.md §6.8). */
  const open = withoutSystemFields(type);
  let access: WriteAccess | undefined;
  /** The tenant's default entity, when `authorize` had to read it. */
  let entity: LegalEntity | undefined;
  const hasId = input.id !== undefined;
  const id = hasId ? (input.id as string) : newId();
  let values: ValuesPatch = {};

  const change: Change<Written> = {
    actor: ctx.actor,
    action: 'record.create',
    object: { kind: 'record', id },
    authorize: async (tx) => {
      const allowed = writeAccess(ctx, type, 'create');
      // A numbered field is never required of the caller (records.md §6.8): the store gives its
      // value, so a caller who may not write or see it can still create the record.
      const mustGive = withoutNumberedRequired(open).fields;
      const cannotGive = mustGive.filter((f) => f.required && allowed.locked.has(f.id));
      if (cannotGive.length > 0) {
        // Nor is a `legalEntity` field without a default formula, while the tenant has a default
        // entity to give it (records.md §6.8). Any other such field refuses.
        if (!cannotGive.every(givenByDefaultEntity)) throw new ForbiddenError();
        entity = (await defaultEntityIn(tx)) ?? undefined;
        if (entity === undefined) throw new ForbiddenError();
      }
      access = allowed;
    },
    validate: async (tx) => {
      const { locked } = access as WriteAccess;
      const issues: ValidationIssue[] = [];
      if (hasId && (typeof id !== 'string' || !UUID.test(id))) {
        issues.push({ path: 'id', code: 'invalid_id' });
      } else if (hasId) {
        const taken = await tx.query(
          `select 1 from ${tableOf(type)} where tenant_id = $2::uuid and id = $1::uuid`,
          [id, tx.tenantId],
        );
        if (taken.length > 0) issues.push({ path: 'id', code: 'id_taken' });
      }
      // A sent number is dropped, like a locked value; the store gives it in `apply` (design D11).
      // So is a sent computed value: the store computes it in `apply` (design part-07 4.7).
      // So is a value sent for a system field, whoever sends it (design part-15 D4).
      // Then the defaults fill the fields without a sent value, a locked one too: the value is
      // the configuration's, never the caller's (design part-07 4.7; permissions.md §4.1).
      const given = dropSystem(
        type,
        dropComputed(type, dropNumbered(type, dropLocked(input.values ?? {}, locked))),
      );
      const sent = dropSystem(type, applyDefaults(ctx, type, given, { id }));
      // An empty required `legalEntity` field gets the default entity, a locked one too.
      const filled = await fillDefaultEntity(tx, open, sent, entity);
      const result = validateValues(withoutNumberedRequired(open), filled, 'create');
      issues.push(...withoutLockedEntityIssues(open, result.issues, locked));
      if (issues.length > 0) throw new ValidationError(issues);
      // Each org unit given must be a live unit of this tenant (design part 12, 2.6).
      await checkOrgUnitValues(tx, open, result.values);
      // Each legal entity must be a live one of this tenant (design part 14, 4.5).
      values = await checkEntityValues(tx, open, result.values, undefined, locked);
      // A line is made only in a draft its maker may read; the document is locked first, before
      // the counters and the row (design part-15 D5).
      const parent = parentIn(type, values);
      await lockParents(tx, type, typeof parent === 'string' ? [parent] : []);
      await checkParents(ctx, tx, type, [parent], firstSent(input.values));
    },
    apply: async (tx) => {
      // The creator's primary unit fills an empty `orgUnitDefault: 'creator'` field; the condition
      // below is tested on the row with it.
      values = await fillDefaultOrgUnit(
        tx,
        open,
        values,
        ctx.actorOrgUnitId,
        ctx.actor.userId ?? null,
      );
      // The next number of every numbered field, from its counter row in this transaction.
      values = await assignNumbers(tx, open, values);
      // The row as it is inserted (validated values and numbers): the `save` fields are computed
      // on it, then the rules hold on it with those values, before anything is written.
      const stored = hasStored(ctx.schema, type);
      const ruled = hasRules(ctx.schema, type);
      if (stored || ruled) {
        const at = await txTime(tx);
        const defaults = await tableDefaults(tx, type);
        const newRow = (v: ValuesPatch): RecordRow => ({
          id,
          typeId: type.id,
          ownerId: ctx.actor.userId,
          createdAt: at,
          createdBy: ctx.actor.userId,
          updatedAt: at,
          updatedBy: ctx.actor.userId,
          version: 1,
          values: storedOf(defaults, v),
        });
        if (stored) {
          const computed = computeStored(ctx, type, newRow(values));
          const given = Object.entries(computed).filter(([, v]) => v !== null);
          values = dropSystem(type, { ...values, ...Object.fromEntries(given) });
        }
        // A rule that does not hold refuses the create; nothing is written (design 2.24, 4.7).
        if (ruled) await checkRules(ctx, tx, type, newRow(values));
      }
      const [raw] = await written(
        ctx,
        type,
        insertRows(tx, type, ctx.actor.userId, [{ id, values }]),
      );
      if (!raw) throw new Error('record insert returned no row');
      const allowed = access as WriteAccess;
      const changes: Changes = {};
      // On a document or line table the columns the table filled itself are stored values too.
      const inserted = hasTableDefaults(type) ? { ...raw.vals, ...values } : values;
      for (const [field, value] of Object.entries(inserted)) changes[field] = [null, value];
      const row = toRow(type, raw, allowed);
      // The search index, the record index, the link rows of the reference values (design D7)
      // and the history row follow the stored row in the same transaction.
      // The condition holds on the row as it is stored, or everything is rolled back. It is
      // tested once the link rows are written, so a link-rule branch through a `multiReference`
      // field sees the new value (design part 12, 2.9), and before the unique keys and the files
      // are claimed: `not_unique` and `unknown_file` come after the permission checks
      // (records.md §6.8).
      await afterSave(
        tx,
        type,
        id,
        raw,
        changes,
        {
          ...callerVersion(ctx, type, id, row.version, 'create', changes),
          commandId: input.commandId ?? null,
        },
        async () => {
          if (!(await holdsOn(tx, type, id, allowed.condition))) throw new ForbiddenError();
        },
      );
      // The changes are listed in stored form; the row is what the caller may see.
      return { row, changes };
    },
    audit: (w) => ({ typeId: type.id, version: w.row.version, changes: asJson(w.changes) }),
    events: (w) => [
      {
        topic: 'record.created',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  // The store makes the record id, so a create's command is for the type; the stored result
  // names the record a replay reads.
  return withCommand(ctx, input, change, {
    object: { kind: 'type', id: type.id },
    ids: (w) => idsOf(type, w),
    done: (w) => w.row,
    again: (stored) => readAgain(ctx, type, stored?.id),
  });
}

/**
 * Shared by `update` and `remove` (permissions.md §4.3): find the record as `get` would and lock
 * it, then ask the action's permission and condition on the stored row; `write` checks
 * `expectedVersion`. On a line table the line's document is locked before the line, and with it the
 * one `moveTo` names, where an update puts the line.
 */
export function locked(
  ctx: StoreContext,
  type: RecordTypeDef,
  id: string,
  action: WriteAction,
  moveTo: () => string | null | undefined = () => undefined,
) {
  const state: {
    raw?: LockedRow;
    read?: ReadAccess;
    access?: WriteAccess;
    /** The state of the document, or of those a line leaves and enters; set by `refuseFixed`. */
    documents?: (DocumentStatus | undefined)[];
  } = {};
  const table = typedTableOf(type);
  /** A stored row as this caller may see it: without hidden fields (§3.4, §4.4). */
  const row = (raw: RawRow): RecordRow => toRow(type, raw, state.read as ReadAccess);
  /** `document_posted` at `path` unless every document `refuseFixed` found is a draft. */
  const allDrafts = (path: string): void => {
    for (const status of state.documents ?? []) refusePosted(status, path);
  };
  return {
    state,
    row,
    async authorize(tx: TenantWriteTx): Promise<void> {
      // A record the caller may not read does not exist for them, on an unreadable type too.
      const read = readAccessOrNull(ctx, type);
      const lock = () =>
        table?.parent
          ? lockLine(tx, type, id, read as ReadAccess, moveTo())
          : lockRow(tx, type, id, read as ReadAccess);
      const raw = read ? await lock() : null;
      if (!read || !raw) throw new NotFoundError('record not found');
      const access = writeAccess(ctx, type, action);
      if (!(await holdsOn(tx, type, id, access.condition))) throw new ForbiddenError();
      state.raw = raw;
      state.read = read;
      state.access = access;
    },
    /**
     * What is told before the input is judged of a document that is not a draft and of a line of
     * one (records.md §6.9 to §6.11), on the locked rows and after the permission checks of
     * `authorize`. `document_parent` whatever the version sent; `document_posted` only to who sent
     * the stored version. Any other version goes on as on a draft: its refusals are those of a
     * draft, and `allDrafts` stops the save that would be merged.
     */
    async refuseFixed(tx: TenantWriteTx, path: string, sentVersion: unknown): Promise<void> {
      const raw = state.raw as LockedRow;
      const to = table?.parent ? moveTo() : undefined;
      const parents = [raw.doc_parent, ...(typeof to === 'string' ? [to] : [])];
      state.documents = table?.document
        ? [raw.doc_status]
        : await parentStates(ctx, tx, type, parents);
      if (sentVersion === Number(raw.version)) allDrafts(path);
    },
    allDrafts,
    /** The locked fields of the action; known once `authorize` passed. */
    locked(): ReadonlySet<string> {
      return (state.access as WriteAccess).locked;
    },
    /**
     * The write that needs the stored version to be `expected`; conflict when it is not. `update`
     * passes the locked row's version once the merge rule allowed the save.
     */
    async write(
      tx: TenantWriteTx,
      expected: number,
      sets: string[],
      params: unknown[],
    ): Promise<RawRow> {
      const base = params.length;
      const [raw] = await written(
        ctx,
        type,
        tx.query<RawRow & Record<string, unknown>>(
          `update ${tableOf(type)} as r set ${sets.join(', ')}
         where r.type_id = $${base + 1}::uuid and r.id = $${base + 2}::uuid
           and r.deleted_at is null and r.version = $${base + 3}::int
           and r.tenant_id = $${base + 4}::uuid
         returning ${rowColumns(type)}`,
          [...params, type.id, id, expected, tx.tenantId],
        ),
      );
      // The stored row was found through the read rule, so the caller may read it (§4.4).
      if (!raw) throw new ConflictError(row(state.raw as RawRow));
      return raw;
    },
  };
}

/**
 * records.md §6.9 in the order of permissions.md §4.3: the record as `get` finds it, the rule on
 * the stored row, validation without the locked keys, the version, the rule on the new row.
 */
export async function update(
  ctx: StoreContext,
  typeId: string,
  id: string,
  input: UpdateInput,
): Promise<RecordRow> {
  const type = typeOf(ctx, typeId);
  refuseSystemRows(type);
  /** The sent values the caller may write: no locked, numbered, computed or system field. */
  const sentWithout = (fields: ReadonlySet<string>) =>
    dropSystem(
      type,
      dropComputed(type, dropNumbered(type, dropLocked(input.values ?? {}, fields))),
    );
  // Where the save puts a line, for a caller who may update the type at all.
  const step = locked(ctx, type, id, 'update', () => {
    const access = writeAccessOrNull(ctx, type, 'update');
    return access === null ? undefined : parentIn(type, sentWithout(access.locked));
  });
  let values: ValuesPatch = {};

  const change: Change<Written> = {
    actor: ctx.actor,
    action: 'record.update',
    object: { kind: 'record', id },
    authorize: (tx) => step.authorize(tx),
    validate: async (tx) => {
      await step.refuseFixed(tx, firstSent(input.values), input.expectedVersion);
      const issues = expectedVersionIssues(input.expectedVersion);
      const result = validateValues(type, sentWithout(step.locked()), 'update');
      if (issues.length + result.issues.length > 0) {
        throw new ValidationError([...issues, ...result.issues]);
      }
      // A line cannot be left without its document.
      if (parentIn(type, result.values) === null) await checkParents(ctx, tx, type, [null], 'id');
      // An org unit that changes must be a live unit of this tenant; one that stays is kept.
      const stored = (step.state.raw as RawRow).vals ?? {};
      await checkOrgUnitValues(tx, type, result.values, stored);
      // So must a legal entity that changes; an update never fills one. An emptied value of a column
      // that is never empty is the table's default.
      values = await checkEntityValues(tx, type, withDefaults(type, result.values), stored);
    },
    apply: async (tx) => {
      const before = step.state.raw as RawRow;
      // The version rule (records.md §6.9, design D5): an older `expectedVersion` is merged when
      // none of the fields this save changes was changed since. The row is locked, so the
      // history rows of the versions after `expectedVersion` cannot change under this read.
      const cur = Number(before.version);
      const exp = input.expectedVersion;
      const touched = needsHistory(cur, exp) ? await changedSince(tx, type, id, exp, cur) : null;
      const plan = mergePlan({ version: cur, values: before.vals ?? {} }, exp, values, touched);
      // The stored row was found through the read rule, so the caller may read it (§4.4).
      if ('stale' in plan) throw new ConflictError(step.row(before));
      if ('clash' in plan) throw new ConflictError(step.row(before), undefined, plan.clash);
      // Only now, of a save that would be merged: whatever refused it before said the same of a
      // draft (records.md §6.9).
      step.allDrafts(firstSent(input.values));
      // The `save` fields, computed on the row as it is written: the stored row with the patch
      // over it (after a merge, the merged row). Only changed values are written.
      let patch: ValuesPatch = plan.apply;
      const ruled = hasRules(ctx.schema, type);
      if (hasStored(ctx.schema, type) || ruled) {
        const stored: Values = before.vals ?? {};
        const at = await txTime(tx);
        const merged = (p: ValuesPatch): RecordRow => ({
          ...toRow(type, before, { values: (v) => v }),
          updatedAt: at,
          updatedBy: ctx.actor.userId,
          version: cur + 1,
          values: storedOf(stored, p),
        });
        if (hasStored(ctx.schema, type)) {
          const computed = computeStored(ctx, type, merged(plan.apply));
          patch = dropSystem(type, { ...plan.apply, ...changedComputed(stored, computed) });
        }
        // The rules hold on the merged row with its computed values, a stored value the patch
        // did not send included; one that does not refuses the update, the row unchanged.
        if (ruled) await checkRules(ctx, tx, type, merged(patch));
      }
      const { cols, json, long, cleared, jsonColumn } = splitValues(
        type,
        patch,
        tx.storage.records === 'split',
      );
      const params: unknown[] = [ctx.actor.userId];
      const sets = ['updated_at = now()', 'updated_by = $1::uuid', 'version = r.version + 1'];
      for (const c of cols) {
        params.push(c.value);
        sets.push(`${c.column} = $${params.length}::${c.cast}`);
      }
      // A long-text value that is set or cleared leaves `data` too, where a value saved before the
      // split may still sit: the read takes `data_long` first, then `data` (2.20).
      const moved = [...Object.keys(long), ...cleared];
      let from = `r.${jsonColumn}`;
      if (moved.length > 0) {
        params.push(JSON.stringify(moved));
        from = `(r.data - array(select jsonb_array_elements_text($${params.length}::jsonb)))`;
        const keep =
          cleared.length > 0
            ? `(r.data_long - array(select jsonb_array_elements_text($${params.length + 1}::jsonb)))`
            : 'r.data_long';
        if (cleared.length > 0) params.push(JSON.stringify(cleared));
        params.push(JSON.stringify(long));
        sets.push(`data_long = ${keep} || $${params.length}::jsonb`);
      }
      if (Object.keys(json).length > 0) {
        params.push(JSON.stringify(json));
        sets.push(`${jsonColumn} = jsonb_strip_nulls(${from} || $${params.length}::jsonb)`);
      } else if (moved.length > 0) {
        sets.push(`data = ${from}`);
      }
      const raw = await step.write(tx, cur, sets, params);
      const old: Values = before.vals ?? {};
      const changes: Changes = {};
      for (const [field, value] of Object.entries(patch)) {
        const was = old[field] ?? null;
        if (!sameValue(was, value)) changes[field] = [was, value];
      }
      const row = step.row(raw);
      const version = {
        ...callerVersion(ctx, type, id, row.version, 'update', changes),
        commandId: input.commandId ?? null,
      };
      // A user cannot move a record out of what they may update: the new row (the merged row
      // after a merge) decides too. It is tested once the link rows follow the new values, so a
      // link-rule branch through a `multiReference` field sees them, and before the unique keys
      // and the files are claimed (records.md §6.8); a refusal rolls back all.
      const condition = (step.state.access as WriteAccess).condition;
      // A merged save records the version it was based on.
      await afterSave(
        tx,
        type,
        id,
        raw,
        changes,
        { ...version, ...(plan.merged ? { baseVersion: exp } : {}) },
        async () => {
          if (!(await holdsOn(tx, type, id, condition))) throw new ForbiddenError();
        },
      );
      return { row, changes };
    },
    audit: (w) => ({ typeId: type.id, version: w.row.version, changes: asJson(w.changes) }),
    events: (w) => [
      {
        topic: 'record.updated',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  return withCommand(ctx, input, change, {
    object: { kind: 'record', id },
    ids: (w) => idsOf(type, w),
    done: (w) => w.row,
    again: () => readAgain(ctx, type, id),
  });
}

/**
 * records.md §6.10: a soft delete under the version rule of `update`; the `delete` rule is checked
 * against the stored row only (permissions.md §4.3); `ReferencedError` after the version check.
 */
export async function remove(
  ctx: StoreContext,
  typeId: string,
  id: string,
  input: RemoveInput,
): Promise<void> {
  const type = typeOf(ctx, typeId);
  refuseSystemRows(type);
  const step = locked(ctx, type, id, 'delete');

  const change: Change<Written> = {
    actor: ctx.actor,
    action: 'record.delete',
    object: { kind: 'record', id },
    authorize: (tx) => step.authorize(tx),
    validate: async (tx) => {
      await step.refuseFixed(tx, 'id', input.expectedVersion);
      const issues = expectedVersionIssues(input.expectedVersion);
      if (issues.length > 0) throw new ValidationError(issues);
    },
    apply: async (tx) => {
      const raw = await step.write(
        tx,
        input.expectedVersion,
        [
          'deleted_at = now()',
          'updated_at = now()',
          'updated_by = $1::uuid',
          'version = r.version + 1',
        ],
        [ctx.actor.userId],
      );
      // After the version check (records.md §6.11): a live record that points at this one through
      // a field with `onDelete: 'block'` refuses the delete, whoever may see it (design D9); the
      // refusal rolls the write back. Then the record's own links, its search row and index
      // entries are released and the history row written.
      if (await blockedBy(tx, ctx.schema, type, id)) throw new ReferencedError();
      const row = step.row(raw);
      await afterRemove(tx, type, id, {
        ...callerVersion(ctx, type, id, row.version, 'delete', {}),
        commandId: input.commandId ?? null,
      });
      return { row, changes: {} };
    },
    audit: (w) => ({ typeId: type.id, version: w.row.version, changes: {} }),
    events: (w) => [
      {
        topic: 'record.deleted',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  // A remove sent again is answered with the id the caller already holds.
  await withCommand(ctx, input, change, {
    object: { kind: 'record', id },
    ids: (w) => idsOf(type, w),
    done: () => undefined,
    again: async () => undefined,
  });
}
