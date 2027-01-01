// The own values about a person who is a record (track TUP2; autobuild/SPEC.md Q47.210,
// docs/design/part-47.md section 4): when a customer is erased every member's own values on that
// record go, and when one asks what is stored about them staff can give those values. These are the
// only statements on `personal_values` and `personal_fields` that go by a record and not by a user:
// - the erasure (`eraseBatch`): what members wrote about a person goes with the person, whoever wrote
//   it and whatever they can read now;
// - the reading (`personalOnRecord`): the answer to the person asked about, on the staff side alone.
// Nothing here asks the record store: closed is not silent. So who may import each of the three
// functions is a list in `tools/checks/personal-tables.mjs`, and a new importer is reviewed.
//
// No error, log line, audit row or event names a record, a type, a user or a value, or says how
// many there were.
import {
  commitChange,
  getTenantDb,
  type Json,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { lockOwnValues } from './lock.ts';

// ---------- the erasure ----------

const ERASE_ROWS = 500;
/** More batches than there can be members; only writes without an end could need as many. */
const MAX_BATCHES = 1000;

/**
 * Deletes at most 500 rows of the record, whoever's they are; how many. The lock of the record comes
 * first, in a statement of its own: what was committed until it was given is seen by the next one,
 * and a `set` that has written and not committed is waited for (lock.ts).
 */
async function eraseBatch(tx: TenantWriteTx, typeId: string, recordId: string): Promise<number> {
  await lockOwnValues(tx, typeId, recordId, 'exclusive');
  const rows = await tx.query<{ user_id: string }>(
    `select user_id from tenant.personal_values
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      order by user_id limit $4::int for update`,
    [tx.tenantId, typeId, recordId, ERASE_ROWS],
  );
  if (rows.length === 0) return 0;
  const gone = await tx.query(
    `delete from tenant.personal_values
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        and user_id = any($4::uuid[])
      returning 1 as deleted`,
    [tx.tenantId, typeId, recordId, rows.map((row) => row.user_id)],
  );
  if (gone.length !== rows.length) {
    throw new Error('personal: an erasure did not delete exactly the rows it read');
  }
  return rows.length;
}

/**
 * Deletes every user's own values on the record, now, in changes of its own; a caller with a
 * transaction open uses `erasePersonalOnRecordIn`. It asks nobody's access and not whether the record
 * exists, and answers nothing, so that no caller can pass on whether there was anything. Only a row
 * whose `set` got the lock of the record after the erasure had committed can stand afterwards: a new
 * note on a record that stays. Safe to run again, also after a run that was killed.
 *
 * It leaves the marks of `personal_users` alone: it holds no user's row, and wanting one behind the
 * lock of a record would turn the order of `set` round. The sweep puts a stale mark right.
 */
export async function erasePersonalOnRecord(
  tenantId: string,
  typeId: string,
  recordId: string,
): Promise<void> {
  const db = getTenantDb(tenantId);
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    // The form of `personalBatch('forget', …, { id: 'erasure' })` of `@erp/server`, which this
    // package cannot import; `person.test.ts` compares the two.
    const erased = await commitChange(db, {
      actor: { userId: null, staffId: null, requestId: 'personal' },
      action: 'personal.changed',
      object: { kind: 'personal', id: 'erasure' },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => eraseBatch(tx, typeId, recordId),
      audit: () => ({ did: 'forget' }),
      events: () => [{ topic: 'personal.swept', payload: {} }],
    });
    if (erased === 0) return;
  }
  throw new Error('personal: erasing the own values on a record did not come to an end');
}

/**
 * The same inside the caller's transaction, all or nothing, without an audit row or an event of its
 * own: for the erasures repeated while a restore swaps a tenant's rows. The lock of the record is
 * held to the end of that transaction, which must be read committed, as every one of `@erp/db` is.
 *
 * A caller that erases several things in one transaction does it in this order: first every
 * `forgetPersonalIn`, by user id, then every `erasePersonalOnRecordIn`, by type and record id. A
 * user's row is then never wanted behind the lock of a record, which is the order of `set`, and two
 * such callers meet the records in the same order.
 */
export async function erasePersonalOnRecordIn(
  tx: TenantWriteTx,
  { typeId, recordId }: { typeId: string; recordId: string },
): Promise<void> {
  while ((await eraseBatch(tx, typeId, recordId)) > 0);
}

// ---------- pages ----------

/** The most rows of one table on a page. */
export const PERSONAL_PAGE_ROWS = 500;
/** The most bytes of JSON in the answer of a page, unless its one row is larger. */
export const PERSONAL_PAGE_BYTES = 1_000_000;
/** What of a page is kept for the members of the answer around the rows, its `next` among them. */
export const PERSONAL_PAGE_FRAME = 1_000;

/** A place that is none this code gives: `VALIDATION` `{ path: 'cursor', code: 'invalid' }`. */
export const invalidPersonalCursor = (): ValidationError =>
  new ValidationError([{ path: 'cursor', code: 'invalid' }]);

/** The bytes of `value` as JSON, with the comma behind it. */
export const personalJsonBytes = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value), 'utf8') + 1;

/**
 * The first of `rows` that fit into `bytes`, in order; with `first` at least one, however large it
 * is, so that every page gets on.
 */
export function personalRowsThatFit<T>(
  rows: readonly T[],
  sizeOf: (row: T) => number,
  bytes: number,
  first: boolean,
): T[] {
  let used = 0;
  let count = 0;
  for (const row of rows) {
    used += sizeOf(row);
    if (used > bytes && !(first && count === 0)) break;
    count += 1;
  }
  return rows.slice(0, count);
}

// ---------- the reading ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One own value as it is stored, with what its field is called now. */
export interface PersonalOnRecordValue {
  userId: string;
  fieldId: string;
  /** Null, as `type` is, for a value whose field has no row any more. */
  label: string | null;
  type: string | null;
  /** The choices of now: a value may name one that was taken away. */
  options: Json[];
  value: Json;
  /** The field was taken away by its owner, or has no row any more. */
  removed: boolean;
}

/** More than the members of one value take in the answer beside its label, options and content. */
const ENTRY_BYTES = 200;

/**
 * The users after `after` with a row on the record, each with at least the bytes of their values in
 * the answer: `jsonb` as text is never shorter than `JSON.stringify` of the same.
 */
const usersOnRecord = (
  tx: TenantReadTx,
  typeId: string,
  recordId: string,
  after: string | null,
): Promise<{ user_id: string; size: number }[]> =>
  tx.query(
    `select v.user_id,
            (octet_length(v.data::text) + (
              select sum($5::int + coalesce(
                       octet_length(to_json(f.label)::text) + octet_length(f.options::text), 0))
                from jsonb_object_keys(v.data) as k(id)
                left join tenant.personal_fields f
                  on f.tenant_id = v.tenant_id and f.user_id = v.user_id and f.id::text = k.id
            ))::int as size
       from tenant.personal_values v
      where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
        and ($4::uuid is null or v.user_id > $4::uuid)
      order by v.user_id
      limit $6::int`,
    [tx.tenantId, typeId, recordId, after, ENTRY_BYTES, PERSONAL_PAGE_ROWS + 1],
  );

type ValueRow = {
  user_id: string;
  field_id: string;
  value: Json;
  label: string | null;
  field_type: string | null;
  options: Json[];
  removed: boolean;
};

/** The values of those users on the record, by user, then position. */
const valuesOnRecord = (
  tx: TenantReadTx,
  typeId: string,
  recordId: string,
  userIds: readonly string[],
): Promise<ValueRow[]> =>
  tx.query<ValueRow>(
    `select v.user_id, k.id as field_id, k.value, f.label, f.field_type,
            coalesce(f.options, '[]'::jsonb) as options,
            (f.id is null or f.removed_at is not null) as removed
       from tenant.personal_values v
      cross join lateral jsonb_each(v.data) as k(id, value)
       left join tenant.personal_fields f
         on f.tenant_id = v.tenant_id and f.user_id = v.user_id and f.id::text = k.id
      where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
        and v.user_id = any($4::uuid[])
      order by v.user_id, f.position nulls last, k.id`,
    [tx.tenantId, typeId, recordId, userIds],
  );

/**
 * What every member wrote on the record in their own fields, a page at a time, by user, then the
 * field's position; `next` is null at the end. As stored: also under fields that were taken away. A
 * record that does not exist and one without own values are one answer.
 *
 * For the staff side alone: `db` is what `staffTenantDb` opened, which has told the workspace's log
 * by then. The place is the last user's id; the record comes from the caller each time.
 */
export async function personalOnRecord(
  db: TenantDb,
  typeId: string,
  recordId: string,
  { cursor }: { cursor: string | null },
): Promise<{ values: PersonalOnRecordValue[]; next: string | null }> {
  if (cursor !== null && !UUID.test(cursor)) throw invalidPersonalCursor();
  const bytes = PERSONAL_PAGE_BYTES - PERSONAL_PAGE_FRAME;
  return db.read(async (tx) => {
    const found = await usersOnRecord(tx, typeId, recordId, cursor);
    const chosen = personalRowsThatFit(
      found.slice(0, PERSONAL_PAGE_ROWS),
      (row) => row.size,
      bytes,
      true,
    );
    const last = chosen.at(-1)?.user_id;
    if (last === undefined) return { values: [], next: null };
    const byUser = new Map<string, PersonalOnRecordValue[]>();
    for (const row of await valuesOnRecord(
      tx,
      typeId,
      recordId,
      chosen.map((user) => user.user_id),
    )) {
      const mine = byUser.get(row.user_id) ?? [];
      byUser.set(row.user_id, mine);
      mine.push({
        userId: row.user_id,
        fieldId: row.field_id,
        label: row.label,
        type: row.field_type,
        options: row.options,
        value: row.value,
        removed: row.removed,
      });
    }
    // Measured once more: a row can have grown between the two statements.
    const read = [...byUser];
    const kept = personalRowsThatFit(read, ([, values]) => personalJsonBytes(values), bytes, true);
    const more = found.length > chosen.length ? last : null;
    return {
      values: kept.flatMap(([, values]) => values),
      next: kept.length < read.length ? (kept.at(-1)?.[0] ?? null) : more,
    };
  });
}
