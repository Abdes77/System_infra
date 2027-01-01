// What a person sent to a website, erased (track TWS8, autobuild/SPEC.md Q45.809): the entries' line
// of `eraseSitePerson`.
//
// TO THE CALLER OF `eraseSitePerson` (track T12I), which erases the person of a record:
// * Hold the record for update, and call it BEFORE the record is emptied or deleted. The e-mail and
//   the phone of the record find what was never joined to it: a suspect form, an entry that waits. Of
//   a record that is empty already only its own entries tell whom to look for; the others stay.
//   It is also what keeps the job `sites.entry` free of deadlock: it holds an entry while it makes a
//   new lead, so an erasure must take the entries before it takes anything of the record store.
// * A failure with the code `entries_moved` changed nothing: run the whole change again.
// * What the same person sends while the change is open is not seen by it, and may be joined to the
//   record by then. Once it is committed call it again: a second call costs little and finds these.
//
// The locks are those of ./store.ts: record (the caller's), entries, outcomes, each in the order of
// their ids. Never a visitor's row: a withdrawal takes that first and the entries after it.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { publishedSchemaIn } from '../../packs/schema.ts';
import { changeSiteOutcome, SiteOutcomeError } from '../outcomes.ts';
import { readEntryBinding } from './binding.ts';
import { entryRecords, inside } from './records.ts';
import { ask, EMPTIED, endWithoutLead, uuid } from './store.ts';

/** An entry its change holds, as far as emptying it asks. */
export type HeldEntry = {
  id: string;
  state: 'held' | 'received' | 'done' | 'failed';
  suspect: boolean;
  outcome_id: string | null;
};
export const HELD_COLUMNS =
  'e.id::text as id, e.state, e.suspect, e.outcome_id::text as outcome_id';

/** Another change gave the person an entry in front of those that are locked: run the change again. */
export class EntriesMovedError extends Error {
  readonly code = 'entries_moved';
  constructor() {
    super('site entry: the entries of this person changed while they were locked');
    this.name = 'EntriesMovedError';
  }
}

/**
 * Empties entries the caller holds: no answers, keys, visitor, landing address or lead, consent
 * `denied`. One that is still open ends with `code`, so nothing tries it again; the others keep their
 * state. What stays is a date, a page, a kind and a state, for the numbers.
 */
export async function emptyEntries(
  tx: TenantWriteTx,
  entries: readonly HeldEntry[],
  code: 'person_erased' | 'lead_gone',
): Promise<void> {
  const open = entries.filter(({ state }) => state === 'held' || state === 'received');
  const ended = entries.filter((entry) => !open.includes(entry));
  if (open.length > 0) await endWithoutLead(tx, open, code, { all: true });
  if (ended.length > 0) {
    await ask(
      tx,
      `update tenant.site_entries set ${EMPTIED} where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, ended.map(({ id }) => id)],
    );
  }
}

/** The keys of the record itself, when it is of the type that is bound as the lead. */
async function keysOfRecord(tx: TenantReadTx, typeId: string, recordId: string): Promise<string[]> {
  const db = inside(tx);
  const schema = await publishedSchemaIn(tx);
  const binding = await readEntryBinding(db, schema);
  if (binding?.typeId !== typeId) return [];
  const actor = { userId: null, staffId: null, requestId: 'site-entry-erase' };
  const records = entryRecords({ db, actor, schema, binding, entryTypeId: null });
  return records.leadKeys(tx, recordId);
}

/**
 * The entries of the lead $2, $3, and every other one that is not `done` and has a key of the record
 * ($4) or of one of those entries. One that is done with another lead is that record's person.
 * It reads the entries of the tenant: no index serves the keys (./keys.ts).
 */
const OF_PERSON = `select ${HELD_COLUMNS} from tenant.site_entries e
  where e.tenant_id = $1::uuid and (
    (e.type_id = $2::uuid and e.record_id = $3::uuid)
    or (e.state <> 'done' and e.person_keys && ($4::text[] || array(
      select k.key from tenant.site_entries o, unnest(o.person_keys) as k(key)
       where o.tenant_id = $1::uuid and o.type_id = $2::uuid and o.record_id = $3::uuid))))
  order by e.id`;

/**
 * Locks the entries of a person and gives them as they are then. They are read without a lock, locked
 * in one statement in the order of their ids, and read again; one that came meanwhile is locked only
 * behind the last, never before it: whoever locks two of them goes the same way, so nobody waits in
 * a circle.
 */
async function lockPerson(tx: TenantWriteTx, of: readonly unknown[]): Promise<HeldEntry[]> {
  const held = new Set<string>();
  let last = '';
  for (;;) {
    const entries = await ask<HeldEntry>(tx, OF_PERSON, of);
    const more = entries.map(({ id }) => id).filter((id) => !held.has(id));
    const [first] = more;
    if (first === undefined) return entries;
    // Ids as text stand in the order of the database.
    if (first < last) throw new EntriesMovedError();
    await ask(
      tx,
      `select 1 from tenant.site_entries
        where tenant_id = $1::uuid and id = any($2::uuid[]) order by id for update`,
      [tx.tenantId, more],
    );
    for (const id of more) held.add(id);
    last = more.at(-1) as string;
  }
}

/**
 * A booking or an order that was released and waited for its lead has an outcome that names no lead
 * yet, so the outcomes' own line would not find it: its visit is emptied here. All the outcomes of
 * the person are locked at once, those of the record too, for that line comes next and would else
 * lock behind this one in another order.
 */
async function clearVisits(
  tx: TenantWriteTx,
  outcomeIds: readonly string[],
  typeId: string,
  recordId: string,
): Promise<void> {
  if (outcomeIds.length === 0) return;
  await ask(
    tx,
    `select 1 from tenant.site_outcomes
      where tenant_id = $1::uuid and (id = any($2::uuid[])
        or (type_id = $3::uuid and record_id = $4::uuid)
        or (lead_type_id = $3::uuid and lead_record_id = $4::uuid))
      order by id for update`,
    [tx.tenantId, outcomeIds, typeId, recordId],
  );
  for (const id of outcomeIds) {
    try {
      await changeSiteOutcome(tx, id, { visitorId: null, landingUrl: null, consent: 'denied' });
    } catch (error) {
      // The outcome is gone, and with it the visit. Thrown before anything is written.
      if (!(error instanceof SiteOutcomeError) || error.code !== 'no_outcome') throw error;
    }
  }
}

/**
 * The entries' line of `eraseSitePerson`, in the caller's change. Empties the entries of this lead and
 * every other one of the tenant with the same e-mail or phone that is not done with another lead; a
 * suspect form nobody accepted is deleted. An entry whose lead is only being made ends here too, and
 * the job makes none. See the head of this file for what the caller owes.
 */
export async function eraseEntryPerson(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<void> {
  const type = uuid(typeId, 'typeId');
  const record = uuid(recordId, 'recordId');
  const keys = await keysOfRecord(tx, type, record);
  const entries = await lockPerson(tx, [tx.tenantId, type, record, keys]);
  // One that is held is never deleted, suspect or not: its booking or order still releases it.
  const suspect = entries.filter((e) => e.suspect && e.state === 'received');
  const rest = entries.filter((e) => !suspect.includes(e));
  if (suspect.length > 0) {
    await ask(
      tx,
      'delete from tenant.site_entries where tenant_id = $1::uuid and id = any($2::uuid[])',
      [tx.tenantId, suspect.map(({ id }) => id)],
    );
  }
  await emptyEntries(tx, rest, 'person_erased');
  const waited = rest.filter((e) => e.state === 'received' && e.outcome_id !== null);
  await clearVisits(
    tx,
    waited.map((e) => e.outcome_id as string),
    type,
    record,
  );
}
