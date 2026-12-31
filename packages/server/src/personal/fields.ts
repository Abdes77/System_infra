// The own fields of one user (track TUP2; autobuild/SPEC.md Q47.204 to Q47.206, docs/design/part-47.md
// section 4): every statement on them beside the one that reads the live fields of a type for the
// own values (`packages/records/src/personal/values.ts`), and the forgetting of both tables.
//
// Whose rows: `who`, by `ownRows` and `ownColumns` in every statement; no input names a user, and a
// colleague's field is answered like one that nobody has. Every change goes through
// `changeOwnFields`, whose first write takes the lock of the user's row, so what is counted and
// looked for behind it cannot change; rows are locked in the order of their ids before more than
// one is changed. No error, log line, audit row or event names a type, a field or a label.
//
// The mark of the user's row stays on here: a removed field keeps its row, so no change of this
// file ends with a user who has no row left. The sweep, which deletes them, puts it off.
import { PERSONAL_LIMITS } from '@erp/config';
import {
  type Actor,
  ownColumns,
  ownRows,
  type PersonalUser,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  changeOwnFields,
  NotFoundError,
  NothingWritten,
  OWN_FIELD_COLUMNS,
  type OwnFieldRow,
  ownFieldOf,
  type RecordStore,
  writeOwnRow,
} from '@erp/records';
import {
  isPersonalFieldType,
  PERSONAL_OPTIONS_MAX,
  type PersonalField,
  type PersonalFieldType,
  type PersonalOption,
  personalLabel,
} from '@erp/records/model';
import { ORPCError } from '@orpc/server';
import type { RequestContext } from '../middleware/context.ts';
import { personalCaller } from './makers.ts';

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A field with since when it is taken away; null for one in use. */
export type OwnField = PersonalField & { removedAt: Date | null };

/** An option as it is sent: with the id of one the field has, or without one for a new option. */
export interface OwnOptionInput {
  id?: string | undefined;
  label: string;
}
export interface CreateFieldInput {
  typeId: string;
  label: string;
  type: string;
  options?: readonly OwnOptionInput[] | undefined;
  commandId: string;
}
export interface UpdateFieldInput {
  id: string;
  label?: string | undefined;
  options?: readonly OwnOptionInput[] | undefined;
  /** The place among the fields of the type: 0 is the first, past the end is the last. */
  position?: number | undefined;
}

type Row = OwnFieldRow & { removed_at: Date | null };
const COLUMNS = `${OWN_FIELD_COLUMNS}, removed_at`;

function fieldOf(row: Row, tenantId: string): OwnField | null {
  const field = ownFieldOf(row, tenantId);
  if (field === null) return null;
  return { ...field, removedAt: row.removed_at === null ? null : new Date(row.removed_at) };
}

/** The field of a row that must be there and readable, else it is like one nobody has. */
function fieldOrNotFound(row: Row | undefined, tenantId: string): OwnField {
  const field = row === undefined ? null : fieldOf(row, tenantId);
  if (field === null) throw new NotFoundError();
  return field;
}

// ---------- reading ----------

/** Whether a field can still be had: in use, or taken away less than `lostDays` days before `now`. */
const isKept = (removedAt: Date | null, now: Date): boolean =>
  removedAt === null || now.getTime() - removedAt.getTime() < PERSONAL_LIMITS.lostDays * DAY_MS;

/**
 * The fields of `who` in use, of one type or of all; with `removed`, those taken away instead that
 * `restoreField` still takes back at `now`: an older one waits for the sweep and is not told of.
 */
export async function ownFields(
  tx: TenantReadTx | TenantWriteTx,
  who: PersonalUser,
  {
    typeId,
    removed = false,
    now = new Date(),
  }: { typeId?: string | undefined; removed?: boolean | undefined; now?: Date } = {},
): Promise<OwnField[]> {
  if (typeId !== undefined && !UUID.test(typeId)) return [];
  const own = ownRows('personal_fields', who);
  const rows = await tx.query<Row>(
    `select ${COLUMNS} from tenant.personal_fields
      where ${own.text} and ($3::uuid is null or type_id = $3::uuid)
        and (removed_at is not null) = $4::boolean
      order by type_id, position, id`,
    [...own.params, typeId ?? null, removed],
  );
  return rows
    .map((row) => fieldOf(row, tx.tenantId))
    .filter((field) => field !== null)
    .filter((field) => isKept(field.removedAt, now));
}

/**
 * The types among those of `things` whose records the caller can read now. A type there is not is
 * left out like one they cannot read. It asks what `store` holds in memory, never the database.
 */
export async function readableTypes(
  store: Pick<RecordStore, 'allows'>,
  things: readonly { typeId: string }[],
): Promise<Set<string>> {
  const readable = new Set<string>();
  for (const typeId of new Set(things.map((thing) => thing.typeId))) {
    try {
      if (await store.allows(typeId, 'read')) readable.add(typeId);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return readable;
}

/**
 * Whether `fieldId` is a field in use of the person who makes this request. False, without a
 * reason, for every other id and for whoever may not use own fields; what cannot be read is thrown.
 */
export async function isPersonalField(ctx: RequestContext, fieldId: string): Promise<boolean> {
  let who: PersonalUser;
  try {
    who = await personalCaller(ctx, 'read', 'fields');
  } catch (error) {
    const closed =
      error instanceof ORPCError && (error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND');
    if (closed) return false;
    throw error;
  }
  if (!UUID.test(fieldId)) return false;
  const own = ownRows('personal_fields', who);
  // `personalCaller` answers for nobody without a database.
  const found = await (ctx.db as TenantDb).read((tx) =>
    tx.query(
      `select 1 from tenant.personal_fields
        where ${own.text} and id = $3::uuid and removed_at is null`,
      [...own.params, fieldId],
    ),
  );
  return found.length === 1;
}

// ---------- the rules ----------

const isChoice = (type: PersonalFieldType) => type === 'choice' || type === 'multiChoice';

/**
 * The options as they are kept: a known id stays, a new option gets one of ours. `known` are the
 * ids the field has. What is wrong goes into `issues`.
 */
function checkedOptions(
  type: PersonalFieldType,
  given: readonly OwnOptionInput[] | undefined,
  known: readonly PersonalOption[],
  issues: ValidationIssue[],
): PersonalOption[] {
  const refuse = (path: string, code: string) => issues.push({ path, code });
  if (!isChoice(type)) {
    if (given !== undefined) refuse('options', 'not_allowed');
    return [];
  }
  if (given === undefined || given.length === 0) {
    refuse('options', 'required');
    return [];
  }
  if (given.length > PERSONAL_OPTIONS_MAX) {
    refuse('options', 'too_many');
    return [];
  }
  const left = new Set(known.map((option) => option.id));
  return given.map((option, n) => {
    const label = personalLabel(option.label);
    if (!label.ok) refuse(`options.${n}.label`, label.code);
    // Each id once: a second entry with it would be two options that are one.
    if (option.id !== undefined && !left.delete(option.id)) {
      refuse(`options.${n}.id`, 'unknown_option');
    }
    return { id: option.id ?? newId(), label: label.ok ? label.value : '' };
  });
}

function checkedLabel(input: unknown, issues: ValidationIssue[]): string {
  const label = personalLabel(input);
  if (label.ok) return label.value;
  issues.push({ path: 'label', code: label.code });
  return '';
}

/**
 * The place behind the last field of the type. Refuses a further field in use when the type or the
 * user has as many as may be; with `adds`, a row more when the removed ones fill what is kept.
 */
async function roomFor(
  tx: TenantWriteTx,
  who: PersonalUser,
  typeId: string,
  adds: boolean,
): Promise<number> {
  const own = ownRows('personal_fields', who);
  const [row] = await tx.query<{ on_type: number; live: number; kept: number; next: number }>(
    `select count(*) filter (where removed_at is null and type_id = $3::uuid)::int as on_type,
            count(*) filter (where removed_at is null)::int as live,
            count(*)::int as kept,
            (coalesce(max(position) filter (where removed_at is null and type_id = $3::uuid), -1)
              + 1)::int as next
       from tenant.personal_fields where ${own.text}`,
    [...own.params, typeId],
  );
  if (row === undefined) throw new Error('personal: the fields of a user could not be counted');
  if (
    row.on_type >= PERSONAL_LIMITS.fieldsPerType ||
    row.live >= PERSONAL_LIMITS.fields ||
    (adds && row.kept >= PERSONAL_LIMITS.fieldsKept)
  ) {
    throw new ValidationError([{ path: 'fields', code: 'too_many' }]);
  }
  return row.next;
}

// ---------- changes ----------

/**
 * Adds a field, the last of its type. The same command of the same user again answers the field it
 * made, also one taken away since, and writes nothing, whatever else is sent. `readable`: whether
 * the user can read the type now; one they cannot and one there is not are refused the same.
 */
export async function createField(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  input: CreateFieldInput,
  readable: boolean,
): Promise<OwnField> {
  return changeOwnFields(db, actor, who, async (tx) => {
    const mine = ownRows('personal_fields', who);
    const [first] = await tx.query<Row>(
      `select ${COLUMNS} from tenant.personal_fields where ${mine.text} and command_id = $3::uuid`,
      [...mine.params, input.commandId],
    );
    if (first !== undefined) throw new NothingWritten(fieldOrNotFound(first, tx.tenantId));

    const issues: ValidationIssue[] = [];
    const { typeId, type } = input;
    if (!readable) issues.push({ path: 'typeId', code: 'unknown_type' });
    const label = checkedLabel(input.label, issues);
    // What is wrong with the options can be said only for a type there is.
    if (!isPersonalFieldType(type)) {
      throw new ValidationError([...issues, { path: 'type', code: 'invalid_type' }]);
    }
    const options = checkedOptions(type, input.options, [], issues);
    if (issues.length > 0) throw new ValidationError(issues);

    const position = await roomFor(tx, who, typeId, true);
    const field = { id: newId(), typeId, label, type, options, position };
    const own = ownColumns('personal_fields', who);
    await writeOwnRow(() =>
      tx.query(
        `insert into tenant.personal_fields
           (${own.columns}, id, type_id, label, field_type, options, position, command_id)
         values (${own.values}, $3::uuid, $4::uuid, $5, $6, $7::jsonb, $8::int, $9::uuid)`,
        [
          ...own.params,
          field.id,
          typeId,
          label,
          type,
          JSON.stringify(options),
          position,
          input.commandId,
        ],
      ),
    );
    return { ...field, removedAt: null };
  });
}

/**
 * The fields in use on the type of the field `id`, which must be one of them, locked in the order
 * of their ids in one statement: locking the one first and the others after it could wait on a
 * batch of an erasure that goes by the same order.
 */
async function lockOnType(tx: TenantWriteTx, who: PersonalUser, id: string): Promise<Row[]> {
  if (!UUID.test(id)) throw new NotFoundError();
  const own = ownRows('personal_fields', who);
  const [found] = await tx.query<{ type_id: string }>(
    `select type_id from tenant.personal_fields
      where ${own.text} and id = $3::uuid and removed_at is null`,
    [...own.params, id],
  );
  if (found === undefined) throw new NotFoundError();
  return tx.query<Row>(
    `select ${COLUMNS} from tenant.personal_fields
      where ${own.text} and type_id = $3::uuid and removed_at is null
      order by id for update`,
    [...own.params, found.type_id],
  );
}

/** Puts the field `id` at `position` among the locked `rows` of its type; the place it got. */
async function moveField(
  tx: TenantWriteTx,
  who: PersonalUser,
  rows: readonly Row[],
  id: string,
  position: number,
): Promise<number> {
  const ids = rows
    .filter((row) => row.id !== id)
    .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))
    .map((row) => row.id);
  const at = Math.min(position, ids.length);
  ids.splice(at, 0, id);
  const own = ownRows('personal_fields', who, 'f');
  await tx.query(
    `update tenant.personal_fields f set position = n.at - 1
       from unnest($3::uuid[]) with ordinality as n(id, at)
      where ${own.text} and f.id = n.id`,
    [...own.params, ids],
  );
  return at;
}

/**
 * Changes the label, the options or the place of a field in use; its type never changes. An option
 * that is left out is taken away, and the values that name it are no longer shown.
 */
export async function updateField(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  input: UpdateFieldInput,
): Promise<OwnField> {
  const { position } = input;
  if (input.label === undefined && input.options === undefined && position === undefined) {
    throw new ValidationError([{ path: 'label', code: 'required' }]);
  }
  return changeOwnFields(db, actor, who, async (tx) => {
    const rows = await lockOnType(tx, who, input.id);
    const id = input.id.toLowerCase();
    const live = fieldOrNotFound(
      rows.find((row) => row.id === id),
      tx.tenantId,
    );
    const issues: ValidationIssue[] = [];
    const label = input.label === undefined ? live.label : checkedLabel(input.label, issues);
    const options =
      input.options === undefined
        ? live.options
        : checkedOptions(live.type, input.options, live.options, issues);
    if (position !== undefined && !(Number.isSafeInteger(position) && position >= 0)) {
      issues.push({ path: 'position', code: 'out_of_range' });
    }
    if (issues.length > 0) throw new ValidationError(issues);

    const own = ownRows('personal_fields', who);
    await writeOwnRow(() =>
      tx.query(
        `update tenant.personal_fields set label = $4, options = $5::jsonb
          where ${own.text} and id = $3::uuid`,
        [...own.params, id, label, JSON.stringify(options)],
      ),
    );
    const at =
      position === undefined ? live.position : await moveField(tx, who, rows, id, position);
    return { ...live, label, options, position: at };
  });
}

/** A field of `who`, in use or taken away no longer than it can be taken back, locked. */
async function lockKept(
  tx: TenantWriteTx,
  who: PersonalUser,
  id: string,
  now: Date,
): Promise<OwnField> {
  if (!UUID.test(id)) throw new NotFoundError();
  const own = ownRows('personal_fields', who);
  const [row] = await tx.query<Row>(
    `select ${COLUMNS} from tenant.personal_fields
      where ${own.text} and id = $3::uuid for update`,
    [...own.params, id],
  );
  const field = fieldOrNotFound(row, tx.tenantId);
  if (!isKept(field.removedAt, now)) throw new NotFoundError();
  return field;
}

/**
 * Takes a field away; its row and its values stay `lostDays` days, unshown. A field that is taken
 * away already is answered as it stands, and nothing is written.
 */
export async function removeField(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  { id }: { id: string },
  now: Date = new Date(),
): Promise<OwnField> {
  return changeOwnFields(db, actor, who, async (tx) => {
    const field = await lockKept(tx, who, id, now);
    if (field.removedAt !== null) throw new NothingWritten(field);
    const own = ownRows('personal_fields', who);
    await tx.query(
      `update tenant.personal_fields set removed_at = $4::timestamptz
        where ${own.text} and id = $3::uuid`,
      [...own.params, field.id, now.toISOString()],
    );
    return { ...field, removedAt: now };
  });
}

/**
 * Takes a field back that was taken away less than `lostDays` days ago, as the last of its type,
 * when there is room for one more in use. A field in use is answered as it stands, and nothing is
 * written.
 */
export async function restoreField(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  { id }: { id: string },
  now: Date = new Date(),
): Promise<OwnField> {
  return changeOwnFields(db, actor, who, async (tx) => {
    const field = await lockKept(tx, who, id, now);
    if (field.removedAt === null) throw new NothingWritten(field);
    const position = await roomFor(tx, who, field.typeId, false);
    const own = ownRows('personal_fields', who);
    await tx.query(
      `update tenant.personal_fields set removed_at = null, position = $4::int
        where ${own.text} and id = $3::uuid`,
      [...own.params, field.id, position],
    );
    return { ...field, position, removedAt: null };
  });
}

// ---------- forgetting ----------

/**
 * Deletes one batch of what `who` has here, for `forget` of the part: values, and when none is left
 * the fields. The keys are read `for update` in the one order of locks and exactly those are
 * deleted. It marks nothing: forget.ts deletes the row of the user behind it.
 */
export async function forgetFields(
  tx: TenantWriteTx,
  who: PersonalUser,
): Promise<{ read: number; deleted: number }> {
  const values = ownRows('personal_values', who);
  const kept = await tx.query<{ type_id: string; record_id: string }>(
    `select type_id, record_id from tenant.personal_values
      where ${values.text} order by type_id, record_id, user_id limit $3::int for update`,
    [...values.params, PERSONAL_LIMITS.batchRows],
  );
  if (kept.length > 0) {
    const mine = ownRows('personal_values', who, 'v');
    const gone = await tx.query(
      `delete from tenant.personal_values v using unnest($3::uuid[], $4::uuid[]) as k(type_id, record_id)
        where ${mine.text} and v.type_id = k.type_id and v.record_id = k.record_id
        returning 1 as deleted`,
      [...mine.params, kept.map((row) => row.type_id), kept.map((row) => row.record_id)],
    );
    return { read: kept.length, deleted: gone.length };
  }
  const own = ownRows('personal_fields', who);
  const fields = await tx.query<{ id: string }>(
    `select id from tenant.personal_fields where ${own.text} order by id limit $3::int for update`,
    [...own.params, PERSONAL_LIMITS.batchRows],
  );
  if (fields.length === 0) return { read: 0, deleted: 0 };
  const gone = await tx.query(
    `delete from tenant.personal_fields
      where ${own.text} and id = any($3::uuid[]) returning 1 as deleted`,
    [...own.params, fields.map((row) => row.id)],
  );
  return { read: fields.length, deleted: gone.length };
}
