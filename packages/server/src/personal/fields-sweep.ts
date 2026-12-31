// The sweep of own fields and own values (track TUP2; autobuild/SPEC.md Q47.205, docs/design/
// part-47.md section 7), for one member: a value on a record out of their reach is noted
// (`lost_since`), comes back untouched when the record does, and is deleted 30 days after it was
// first found out of reach; a field removed 30 days ago goes with its values.
//
// - An error never counts as "out of reach": what the record store or the access throws is thrown on.
// - Each page is judged first, outside any write, and what it changes is written before the next is
//   read, so that a record found in reach is never left with its old date by what comes later.
// - Nothing is deleted on the access of the run, which may be older than a role given back: the
//   member's access is asked anew before the first deletion, and its store right before each batch.
// - Every batch is one change of at most `PERSONAL_LIMITS.batchRows` rows. Its first write is the
//   mark, which takes the lock of the user's row; then rows of values by (type, record), then the
//   field. What was read before is asked again there, so a value written meanwhile stays, and a
//   batch that finds nothing left to do is rolled back whole.
import { PERSONAL_LIMITS } from '@erp/config';
import {
  markPersonal,
  ownRows,
  type PersonalUser,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { GET_MANY_IDS_MAX, NotFoundError, NothingWritten } from '@erp/records';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';
import { type PersonalDid, personalBatch } from './batch.ts';
import type { PersonalSweepInput, PersonalSweepResult } from './parts.ts';

const LOST_MS = PERSONAL_LIMITS.lostDays * 86_400_000;
/** Before every id: where the walk of a type begins. */
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/** Who answers what the member can reach at this moment; null for nobody. */
export type AccessNow = (db: TenantDb, who: PersonalUser) => Promise<Recipient | null>;

/** The caches are of this question alone: the shared ones keep a role for up to 30 seconds. */
const askAccessNow: AccessNow = (db, who) =>
  recipientAccess(db, who.tenantId, who.userId, newId(), null, {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });

interface Sweep extends PersonalSweepInput {
  /** `now` less the days a lost value or a removed field is kept: what is as old goes. */
  limit: Date;
  wrote: boolean;
}

/** Whether nothing further may begin. A run that was cut off ends by a throw. */
function isOver({ signal, until }: Sweep): boolean {
  signal.throwIfAborted();
  return Date.now() >= until;
}

/** One batch, the mark first; `apply` answers how many rows it changed, and 0 undoes it all. */
async function batch(
  sweep: Sweep,
  did: PersonalDid,
  apply: (tx: TenantWriteTx) => Promise<number>,
): Promise<number> {
  const change = async (tx: TenantWriteTx) => {
    await markPersonal(tx, sweep.who, 'fields', true);
    const changed = await apply(tx);
    // Also the mark, which would make a new row for a user who was erased meanwhile.
    if (changed === 0) throw new NothingWritten(undefined);
    return changed;
  };
  try {
    const changed = await sweep.commit(personalBatch(did, change));
    sweep.wrote = true;
    return changed;
  } catch (error) {
    if (error instanceof NothingWritten) return 0;
    throw error;
  }
}

/** Behind a deletion, under the lock of the user's row: the mark goes off with the last row. */
async function markWhatIsLeft(tx: TenantWriteTx, who: PersonalUser): Promise<void> {
  const values = ownRows('personal_values', who);
  const kept = await tx.query(`select 1 from tenant.personal_values where ${values.text} limit 1`, [
    ...values.params,
  ]);
  if (kept.length > 0) return;
  const fields = ownRows('personal_fields', who);
  const left = await tx.query(`select 1 from tenant.personal_fields where ${fields.text} limit 1`, [
    ...fields.params,
  ]);
  if (left.length === 0) await markPersonal(tx, who, 'fields', false);
}

function mustMatch(changed: number, read: number): void {
  if (changed !== read) throw new Error('personal: the sweep did not change exactly what it read');
}

// ---------- values out of reach ----------

/** Which of the records `store` answers. A type that is not in the configuration has none. */
async function reached(
  store: Recipient['store'],
  typeId: string,
  ids: string[],
): Promise<Set<string>> {
  try {
    return new Set((await store.getMany(typeId, ids)).map((record) => record.id));
  } catch (error) {
    // The configuration itself was read, which the caller knows: so the type is gone from it.
    if (error instanceof NotFoundError) return new Set();
    throw error;
  }
}

/**
 * Notes the records `lost` of a type as out of reach since `now` and those of `back` as in reach;
 * how many. All are locked by one statement: two would leave the one order of locks.
 */
async function note(
  tx: TenantWriteTx,
  { who, now }: Sweep,
  typeId: string,
  { back, lost }: { back: readonly string[]; lost: readonly string[] },
): Promise<number> {
  const own = ownRows('personal_values', who);
  const locked = await tx.query<{ record_id: string }>(
    `select record_id from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])
        and (lost_since is null) = (record_id = any($5::uuid[]))
      order by type_id, record_id, user_id for update`,
    [...own.params, typeId, [...back, ...lost], lost],
  );
  const noted = await tx.query(
    `update tenant.personal_values
        set lost_since = case when record_id = any($5::uuid[]) then $6::timestamptz end
      where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])
      returning 1 as noted`,
    [...own.params, typeId, locked.map((row) => row.record_id), lost, now.toISOString()],
  );
  mustMatch(noted.length, locked.length);
  return noted.length;
}

/** The records of a type that are due for deletion by the access of the run. */
interface Due {
  typeId: string;
  recordIds: string[];
}

/**
 * Judges every value of the user by the access of the run and writes what changed, page by page.
 * What is due already goes into `due`. False when the time was over first.
 */
async function judge(sweep: Sweep, due: Due[]): Promise<boolean> {
  const { db, who, access, limit } = sweep;
  const own = ownRows('personal_values', who);
  if (isOver(sweep)) return false;
  const types = await db.read((tx) =>
    tx.query<{ type_id: string }>(
      `select distinct type_id from tenant.personal_values where ${own.text} order by type_id`,
      [...own.params],
    ),
  );
  for (const { type_id: typeId } of types) {
    const old: Due = { typeId, recordIds: [] };
    let after = FIRST_ID;
    for (let more = true; more; ) {
      if (isOver(sweep)) return false;
      const page = await valuesPage(sweep, typeId, after);
      if (page.length === 0) break;
      after = page.at(-1)?.recordId as string;
      more = page.length === GET_MANY_IDS_MAX;
      const ids = page.map((row) => row.recordId);
      const inReach = await reached(access.store, typeId, ids);
      const back: string[] = [];
      const lost: string[] = [];
      for (const { recordId, lostSince } of page) {
        if (inReach.has(recordId)) {
          if (lostSince !== null) back.push(recordId);
        } else if (lostSince === null) lost.push(recordId);
        else if (lostSince.getTime() <= limit.getTime()) old.recordIds.push(recordId);
      }
      if (back.length + lost.length === 0) continue;
      await batch(sweep, 'mark', (tx) => note(tx, sweep, typeId, { back, lost }));
    }
    if (old.recordIds.length > 0) due.push(old);
  }
  return true;
}

/** The next records of a type the user has values on, as many as one question may name. */
async function valuesPage(
  { db, who }: Sweep,
  typeId: string,
  after: string,
): Promise<{ recordId: string; lostSince: Date | null }[]> {
  const own = ownRows('personal_values', who);
  const rows = await db.read((tx) =>
    tx.query<{ record_id: string; lost_since: Date | null }>(
      `select record_id, lost_since from tenant.personal_values
        where ${own.text} and type_id = $3::uuid and record_id > $4::uuid
        order by record_id limit $5::int`,
      [...own.params, typeId, after, GET_MANY_IDS_MAX],
    ),
  );
  return rows.map((row) => ({
    recordId: row.record_id,
    lostSince: row.lost_since === null ? null : new Date(row.lost_since),
  }));
}

/** Deletes the values of exactly those of the records that are still noted as long out of reach. */
async function deleteLost(
  tx: TenantWriteTx,
  { who, limit }: Sweep,
  typeId: string,
  recordIds: readonly string[],
): Promise<number> {
  const own = ownRows('personal_values', who);
  const locked = await tx.query<{ record_id: string }>(
    `select record_id from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])
        and lost_since <= $5::timestamptz
      order by type_id, record_id, user_id for update`,
    [...own.params, typeId, recordIds, limit.toISOString()],
  );
  if (locked.length === 0) return 0;
  const gone = await tx.query(
    `delete from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])
      returning 1 as deleted`,
    [...own.params, typeId, locked.map((row) => row.record_id)],
  );
  mustMatch(gone.length, locked.length);
  await markWhatIsLeft(tx, who);
  return gone.length;
}

/** Deletes what is due and still out of reach by the access of this moment. False: no time left. */
async function deleteDue(sweep: Sweep, due: readonly Due[], accessNow: AccessNow) {
  const { db, who } = sweep;
  if (due.length === 0) return true;
  if (isOver(sweep)) return false;
  const fresh = await accessNow(db, who);
  // Who has no access, or no configuration to have one by, was not judged at all.
  if (fresh === null) throw new Error('personal: the member has no access when asked again');
  if (fresh.access.configVersion === 0) {
    throw new Error('personal: the workspace has no configuration when asked again');
  }
  for (const { typeId, recordIds } of due) {
    for (let at = 0; at < recordIds.length; at += GET_MANY_IDS_MAX) {
      if (isOver(sweep)) return false;
      const ids = recordIds.slice(at, at + GET_MANY_IDS_MAX);
      const inReach = await reached(fresh.store, typeId, ids);
      const back = ids.filter((id) => inReach.has(id));
      const lost = ids.filter((id) => !inReach.has(id));
      if (back.length > 0) {
        await batch(sweep, 'mark', (tx) => note(tx, sweep, typeId, { back, lost: [] }));
      }
      if (lost.length > 0) {
        await batch(sweep, 'delete', (tx) => deleteLost(tx, sweep, typeId, lost));
      }
    }
  }
  return true;
}

// ---------- removed fields ----------

/**
 * One batch of a field removed long ago: its values out of the rows that hold one, a row that has
 * no other away; behind the last of them, in the same change, the field. The user's lock keeps out
 * whoever would write a value or take the field back. How many rows it changed; 0 when the field is
 * gone or in use again.
 */
async function deleteFieldBatch(
  tx: TenantWriteTx,
  { who, limit }: Sweep,
  fieldId: string,
): Promise<number> {
  const mine = ownRows('personal_fields', who);
  const [field] = await tx.query<{ type_id: string }>(
    `select type_id from tenant.personal_fields
      where ${mine.text} and id = $3::uuid and removed_at <= $4::timestamptz`,
    [...mine.params, fieldId, limit.toISOString()],
  );
  if (field === undefined) return 0;
  const { type_id: typeId } = field;
  const own = ownRows('personal_values', who);
  const locked = await tx.query<{ record_id: string; alone: boolean }>(
    `select record_id, data - $4::text = '{}'::jsonb as alone from tenant.personal_values
      where ${own.text} and type_id = $3::uuid and data ? $4::text
      order by type_id, record_id, user_id limit $5::int for update`,
    [...own.params, typeId, fieldId, PERSONAL_LIMITS.batchRows],
  );
  const idsOf = (alone: boolean) =>
    locked.filter((row) => row.alone === alone).map((row) => row.record_id);
  if (locked.length > 0) {
    const gone = await tx.query(
      `delete from tenant.personal_values
        where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])
        returning 1 as deleted`,
      [...own.params, typeId, idsOf(true)],
    );
    const cut = await tx.query(
      `update tenant.personal_values set data = data - $5::text
        where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])
        returning 1 as cut`,
      [...own.params, typeId, idsOf(false), fieldId],
    );
    mustMatch(gone.length + cut.length, locked.length);
  }
  // A full batch may have left some; with the field it would be a row too many besides.
  if (locked.length === PERSONAL_LIMITS.batchRows) return locked.length;
  const deleted = await tx.query(
    `delete from tenant.personal_fields where ${mine.text} and id = $3::uuid returning 1 as deleted`,
    [...mine.params, fieldId],
  );
  mustMatch(deleted.length, 1);
  await markWhatIsLeft(tx, who);
  return locked.length + 1;
}

/** Deletes the fields removed long ago with their values. False when the time was over first. */
async function deleteRemoved(sweep: Sweep): Promise<boolean> {
  const { db, who, limit } = sweep;
  if (isOver(sweep)) return false;
  const own = ownRows('personal_fields', who);
  const fields = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id from tenant.personal_fields
        where ${own.text} and removed_at <= $3::timestamptz order by id`,
      [...own.params, limit.toISOString()],
    ),
  );
  for (const { id } of fields) {
    let changed: number;
    do {
      if (isOver(sweep)) return false;
      changed = await batch(sweep, 'delete', (tx) => deleteFieldBatch(tx, sweep, id));
    } while (changed === PERSONAL_LIMITS.batchRows);
  }
  return true;
}

/**
 * The sweep of the part `fields` for one member; see the head of this file. `accessNow`: tests
 * only. A run that is cut off anywhere is repeated without harm.
 */
export async function sweepFields(
  input: PersonalSweepInput,
  accessNow: AccessNow = askAccessNow,
): Promise<PersonalSweepResult> {
  const limit = new Date(input.now.getTime() - LOST_MS);
  const sweep: Sweep = { ...input, limit, wrote: false };
  const due: Due[] = [];
  const whole =
    (await judge(sweep, due)) &&
    (await deleteDue(sweep, due, accessNow)) &&
    (await deleteRemoved(sweep));
  if (whole) return;
  return sweep.wrote ? { again: true } : { time: true };
}
