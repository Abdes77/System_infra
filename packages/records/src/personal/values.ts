// The own values of one user (track TUP2; autobuild/SPEC.md Q47.203, docs/design/part-47.md
// section 4): what a person wrote in the fields they added for themselves. The rows hold no copy of
// a record, but which records have one would tell of a record; so the record store is always asked
// first which of the records the caller can read now, and a record out of reach, one that is gone
// and one that never was are answered in the same way.
//
// Whose rows: `who`, by `ownRows` and `ownColumns` in every statement; no input names a user. No
// error, log line, audit row or event names a record, a type, a field or a value.
import {
  type Actor,
  commitChange,
  markPersonal,
  ownColumns,
  ownRows,
  type PersonalUser,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import {
  type FieldValue,
  GET_MANY_IDS_MAX,
  NotFoundError,
  type RecordStore,
  type Values,
} from '../contract.ts';
import {
  isPersonalFieldType,
  normalizePersonalValue,
  type PersonalField,
  type PersonalOption,
  shownPersonalValue,
} from '../model/personal-field.ts';
import { lockOwnValues } from './lock.ts';

/** The members `values` of one `set` may have. */
const SET_VALUES_MAX = 100;

export interface PersonalValueLimits {
  /** Bytes of the JSON of one user's values on one record, in UTF-8. */
  valueBytes: number;
  /** Records on which one user has values. */
  valueRecords: number;
}

export interface PersonalValuesDeps {
  db: TenantDb;
  /** The store of the caller: what it answers is what `who` can read now. */
  store: Pick<RecordStore, 'getMany'>;
  /**
   * The store with the access of the caller loaded anew, for the second question of `set` alone:
   * `store` keeps the rights of when it was made, so a role taken away since would be missed.
   * `store` is asked again when absent. What it throws is thrown on, never taken for an answer.
   */
  storeNow?: () => Promise<Pick<RecordStore, 'getMany'>>;
  who: PersonalUser;
  actor: Actor;
  limits: PersonalValueLimits;
  /** Tests: the time a row gets; the clock of the database when absent. */
  now?: () => Date;
}

export interface PersonalValues {
  /** The shown values by record and field, of the records that have one and are in reach. */
  get(
    typeId: string,
    recordIds: readonly string[],
  ): Promise<Record<string, Record<string, FieldValue>>>;
  /** Writes the values given, `null` removes one; `NotFoundError` for a record out of reach. */
  set(typeId: string, recordId: string, values: Readonly<Record<string, unknown>>): Promise<void>;
}

// ---------- what fields.ts of @erp/server shares ----------

/** Thrown in an own change: it answers `answer`, and nothing at all is written. */
export class NothingWritten extends Error {
  constructor(readonly answer: unknown) {
    super('personal: answered without a change');
    this.name = 'NothingWritten';
  }
}

/**
 * One change of own fields or own values. Its first write is the mark, which takes the lock of the
 * user's row (`markPersonal`): behind it the changes of one user run one after another, and an
 * erasure of the user waits. The audit row and the event say that this user changed something of
 * their own, and not what.
 */
export async function changeOwnFields<T>(
  db: TenantDb,
  actor: Actor,
  who: PersonalUser,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  const { userId } = who;
  try {
    return await commitChange(db, {
      actor,
      action: 'personal.changed',
      object: { kind: 'personal', id: userId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await markPersonal(tx, who, 'fields', true);
        return apply(tx);
      },
      audit: () => ({}),
      events: () => [
        { topic: 'personal.changed', payload: { userId }, feed: { subject: 'personal', userId } },
      ],
    });
  } catch (error) {
    if (error instanceof NothingWritten) return error.answer as T;
    throw error;
  }
}

/**
 * Runs a statement that writes a row. When PostgreSQL refuses the data (SQLSTATE class 22 or 23)
 * its error carries the whole row, so only the code and the constraint's name go on; `known` gives
 * the error of a constraint that has one.
 */
export async function writeOwnRow<T>(
  write: () => Promise<T>,
  known: Readonly<Record<string, () => Error>> = {},
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const { code, constraint_name: name } = error as Record<string, unknown>;
    if (typeof code !== 'string' || !/^2[23][0-9A-Z]{3}$/.test(code)) throw error;
    const constraint = typeof name === 'string' ? name : '';
    if (Object.hasOwn(known, constraint)) throw (known[constraint] as () => Error)();
    throw new Error(`personal: the row was refused (${[code, constraint].join(' ').trim()})`);
  }
}

/** A row of the own fields, as `OWN_FIELD_COLUMNS` reads it. */
export type OwnFieldRow = {
  id: string;
  type_id: string;
  label: string;
  field_type: string;
  options: unknown;
  position: number;
};
export const OWN_FIELD_COLUMNS = 'id, type_id, label, field_type, options, position';

const isOption = (option: unknown): option is PersonalOption => {
  if (option === null || typeof option !== 'object') return false;
  const { id, label } = option as Partial<Record<keyof PersonalOption, unknown>>;
  return typeof id === 'string' && typeof label === 'string';
};

/**
 * The field of a row; null, and a line in the log without its content, for one whose type or
 * options have another form than this code knows.
 */
export function ownFieldOf(row: OwnFieldRow, tenantId: string): PersonalField | null {
  const { id, type_id: typeId, label, field_type: type, options, position } = row;
  if (!isPersonalFieldType(type) || !Array.isArray(options) || !options.every(isOption)) {
    console.error('personal.field_unreadable', { tenantId });
    return null;
  }
  return { id, typeId, label, type, options, position };
}

// ---------- the statements ----------

/** The caller's fields on the type that are in use, by id. */
async function liveFields(
  tx: TenantReadTx | TenantWriteTx,
  who: PersonalUser,
  typeId: string,
): Promise<Map<string, PersonalField>> {
  const own = ownRows('personal_fields', who);
  const rows = await tx.query<OwnFieldRow>(
    `select ${OWN_FIELD_COLUMNS} from tenant.personal_fields
      where ${own.text} and type_id = $3::uuid and removed_at is null`,
    [...own.params, typeId],
  );
  const fields = rows.map((row) => ownFieldOf(row, tx.tenantId)).filter((field) => field !== null);
  return new Map(fields.map((field) => [field.id, field]));
}

/** The statement of `get` that reads the values of `who` on the records named. */
export function personalValuesSql(
  who: PersonalUser,
  typeId: string,
  recordIds: readonly string[],
): { text: string; params: readonly unknown[] } {
  const own = ownRows('personal_values', who);
  return {
    text: `select record_id, data from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])`,
    params: [...own.params, typeId, recordIds],
  };
}

/** A row of values as it stands: `at` is `updated_at` with all its digits. */
type Kept = { data: Values; at: string };

/** The caller's row on the record, locked; null without one. */
async function lockRow(
  tx: TenantWriteTx,
  who: PersonalUser,
  typeId: string,
  recordId: string,
): Promise<Kept | null> {
  const own = ownRows('personal_values', who);
  const [row] = await tx.query<Kept>(
    `select data, updated_at::text as at from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and record_id = $4::uuid for update`,
    [...own.params, typeId, recordId],
  );
  return row ?? null;
}

/** Writes `data` as the caller's row on the record, in reach now; the row as it is then. */
async function putRow(
  tx: TenantWriteTx,
  who: PersonalUser,
  typeId: string,
  recordId: string,
  data: Values,
  at: Date | null,
): Promise<Kept> {
  const own = ownColumns('personal_values', who);
  const mine = ownRows('personal_values', who, 'mine');
  const [row] = await writeOwnRow(
    () =>
      tx.query<Kept>(
        `insert into tenant.personal_values as mine
           (${own.columns}, type_id, record_id, data, updated_at)
         values (${own.values}, $3::uuid, $4::uuid, $5::jsonb,
           coalesce($6::timestamptz, clock_timestamp()))
         on conflict (tenant_id, type_id, record_id, user_id) do update
           set data = excluded.data, lost_since = null, updated_at = excluded.updated_at
           where ${mine.text}
         returning data, updated_at::text as at`,
        [...own.params, typeId, recordId, JSON.stringify(data), at?.toISOString() ?? null],
      ),
    { personal_values_data_size: () => refused('values', 'too_large') },
  );
  if (row === undefined) throw new Error('personal: the row of values was not written');
  return row;
}

async function deleteRow(
  tx: TenantWriteTx,
  who: PersonalUser,
  typeId: string,
  recordId: string,
): Promise<void> {
  const own = ownRows('personal_values', who);
  await tx.query(
    `delete from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and record_id = $4::uuid`,
    [...own.params, typeId, recordId],
  );
}

/** Whether the caller has values on `limit` records or more. */
async function hasRecords(tx: TenantWriteTx, who: PersonalUser, limit: number): Promise<boolean> {
  const own = ownRows('personal_values', who);
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n
       from (select 1 from tenant.personal_values where ${own.text} limit $3::int) kept`,
    [...own.params, limit],
  );
  return Number(row?.n ?? 0) >= limit;
}

// ---------- the rules ----------

const refused = (path: string, code: string) => new ValidationError([{ path, code }]);

/**
 * The values given in their stored form, null for one that is removed. An id that is no field of
 * the caller on this type refuses the whole, once, without the id and without any other issue: a
 * colleague's id and one nobody has are answered letter for letter the same.
 */
function checkedValues(
  fields: ReadonlyMap<string, PersonalField>,
  values: readonly (readonly [string, unknown])[],
): Map<string, FieldValue | null> {
  if (values.some(([id]) => !fields.has(id))) throw refused('values', 'unknown_field');
  const checked = new Map<string, FieldValue | null>();
  const issues: ValidationIssue[] = [];
  for (const [id, value] of values) {
    const result = normalizePersonalValue(fields.get(id) as PersonalField, value);
    if (result.ok) checked.set(id, result.value);
    else issues.push({ path: `values.${id}`, code: result.code });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return checked;
}

const isSame = (a: Kept | null, b: Kept): boolean =>
  // Both as PostgreSQL gave them, whose order of the members is always the same.
  a !== null && a.at === b.at && JSON.stringify(a.data) === JSON.stringify(b.data);

export function createPersonalValues(deps: PersonalValuesDeps): PersonalValues {
  const { db, store, storeNow, who, actor, limits, now } = deps;

  /** The ids of the records the caller can read now; none for a type there is not. */
  async function reachable(
    typeId: string,
    recordIds: readonly string[],
    asked: Pick<RecordStore, 'getMany'> = store,
  ): Promise<string[]> {
    try {
      return (await asked.getMany(typeId, [...recordIds])).map((record) => record.id);
    } catch (error) {
      if (error instanceof NotFoundError) return [];
      throw error;
    }
  }
  const inReach = async (typeId: string, recordId: string, asked = store) =>
    (await reachable(typeId, [recordId], asked)).length > 0;

  /** The change of `set`: the row as it was, and as it is now. */
  async function write(
    tx: TenantWriteTx,
    typeId: string,
    recordId: string,
    values: readonly (readonly [string, unknown])[],
  ): Promise<{ before: Kept | null; left: Kept | null }> {
    await lockOwnValues(tx, typeId, recordId, 'shared');
    const checked = checkedValues(await liveFields(tx, who, typeId), values);
    const before = await lockRow(tx, who, typeId, recordId);
    // A value under a removed field stays: it is back when its field is.
    const data = { ...before?.data };
    for (const [id, value] of checked) {
      if (value === null) delete data[id];
      else data[id] = value;
    }
    if (Object.keys(data).length === 0) {
      if (before !== null) await deleteRow(tx, who, typeId, recordId);
      return { before, left: null };
    }
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > limits.valueBytes) {
      throw refused('values', 'too_large');
    }
    if (before === null && (await hasRecords(tx, who, limits.valueRecords))) {
      throw refused('records', 'too_many');
    }
    const left = await putRow(tx, who, typeId, recordId, data, now?.() ?? null);
    return { before, left };
  }

  /**
   * Takes back what a `set` wrote on a record that was out of reach right afterwards: the row from
   * before stands again, as in reach until now, or there is none. Only while the row is the one
   * that `set` left. It never throws: the caller gets the same answer either way, and the row is
   * hidden already; the sweep has what stays.
   *
   * A row that `set` itself took away, because every value in it was removed, is not put back: a
   * row that is gone does not say who took it, and an erasure of the record or of the user that
   * committed since must never be undone. What is lost then is what the caller asked to remove.
   */
  async function takeBack(
    typeId: string,
    recordId: string,
    { before, left }: { before: Kept | null; left: Kept | null },
  ): Promise<void> {
    if (left === null) return;
    try {
      await changeOwnFields(db, actor, who, async (tx) => {
        await lockOwnValues(tx, typeId, recordId, 'shared');
        const row = await lockRow(tx, who, typeId, recordId);
        if (!isSame(row, left)) throw new NothingWritten(undefined);
        if (before === null) await deleteRow(tx, who, typeId, recordId);
        else await putRow(tx, who, typeId, recordId, before.data, now?.() ?? null);
      });
    } catch (error) {
      console.error('personal.take_back_failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  return {
    async get(typeId, recordIds) {
      const wanted = [...new Set(recordIds)];
      if (wanted.length > GET_MANY_IDS_MAX) throw refused('recordIds', 'out_of_range');
      const readable = await reachable(typeId, wanted);
      if (readable.length === 0) return {};
      return db.read(async (tx) => {
        const { text, params } = personalValuesSql(who, typeId, readable);
        const rows = await tx.query<{ record_id: string; data: Values }>(text, params);
        const answer: Record<string, Record<string, FieldValue>> = {};
        if (rows.length === 0) return answer;
        const fields = await liveFields(tx, who, typeId);
        for (const { record_id: recordId, data } of rows) {
          const shown: Record<string, FieldValue> = {};
          for (const [id, stored] of Object.entries(data)) {
            const field = fields.get(id);
            const value = field ? shownPersonalValue(field, stored) : null;
            if (value !== null) shown[id] = value;
          }
          if (Object.keys(shown).length > 0) answer[recordId] = shown;
        }
        return answer;
      });
    },

    async set(typeId, recordId, values) {
      const given = Object.entries(values);
      if (given.length === 0 || given.length > SET_VALUES_MAX) {
        throw refused('values', 'out_of_range');
      }
      if (!(await inReach(typeId, recordId))) throw new NotFoundError();
      const written = await changeOwnFields(db, actor, who, (tx) =>
        write(tx, typeId, recordId, given),
      );
      // A role can be taken away between the first question and the write. An error of this second
      // one, also of loading the access for it, never means "out of reach": it is thrown on and the
      // value stays.
      if (await inReach(typeId, recordId, await storeNow?.())) return;
      await takeBack(typeId, recordId, written);
      throw new NotFoundError();
    },
  };
}
