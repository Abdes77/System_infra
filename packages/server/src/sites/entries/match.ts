// Whose lead an entry is (track TWS8, autobuild/SPEC.md Q45.805), decided and written down in one
// change: a lead that has the sender's e-mail, else one with the number, else a new one, whose id
// and command are fixed here before it is made. The number decides only where one of the two has no
// e-mail: with two different ones they are two people, and a new lead is made (Q45.804). The order
// of locks is that of `store.ts`; only this step takes the locks of the person's keys, and it takes no visitor's and no lead's row, so nobody
// who holds a later lock waits for it.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { normalizeEmailKey } from '../../inbox/leads-resolve.ts';
import type { EntryPerson, StoredAnswers } from './answers.ts';
import { type PhoneForms, personKeys, phoneForms } from './keys.ts';
import type { EntryRecords } from './records.ts';
import { ask, type EntryInput } from './store.ts';

/** An entry as the job reads it. */
export type EntryRow = {
  id: string;
  site_id: string;
  version_id: string;
  page_key: string;
  section_id: string;
  kind: EntryInput['kind'];
  state: 'held' | 'received' | 'done' | 'failed';
  suspect: boolean;
  answers: StoredAnswers | null;
  person_keys: string[];
  visitor_id: string | null;
  landing: string | null;
  consent: EntryInput['consent'];
  type_id: string | null;
  record_id: string | null;
  lead_command_id: string | null;
  outcome_id: string | null;
  error_code: string | null;
  created_at: Date | string;
};

/** One whose lead is still to be found or made. */
export type WaitingEntry = EntryRow & { answers: StoredAnswers };

/** One that says which lead is its own, there or still to be made. */
export type MatchedEntry = WaitingEntry & { type_id: string; record_id: string };

/** The entry, or its lead, is no longer what the step started from: the job reads it again. */
export class EntryMovedError extends Error {
  constructor() {
    super('site entry: it changed while its lead was looked for');
    this.name = 'EntryMovedError';
  }
}

/** The entry of this tenant; with `lock` for update, as the last change left it. */
export async function readEntry(
  tx: TenantReadTx,
  entryId: string,
  { lock = false }: { lock?: boolean } = {},
): Promise<EntryRow | null> {
  const [row] = await ask<EntryRow>(
    tx,
    `select e.id::text as id, e.site_id::text as site_id, e.version_id::text as version_id,
            e.page_key, e.section_id, e.kind, e.state, e.suspect, e.answers, e.person_keys,
            e.visitor_id::text as visitor_id, e.landing, e.consent, e.type_id::text as type_id,
            e.record_id::text as record_id, e.lead_command_id::text as lead_command_id,
            e.outcome_id::text as outcome_id, e.error_code, e.created_at
       from tenant.site_entries e
      where e.tenant_id = $1::uuid and e.id = $2::uuid${lock ? ' for update' : ''}`,
    [tx.tenantId, entryId],
  );
  return row ?? null;
}

/**
 * Whether there is work on it: `received`, not suspect, and with the sender's words. An erased person's
 * entry has none any more; `held` ones wait for their booking or order.
 */
export const isWaiting = (row: EntryRow | null): row is WaitingEntry =>
  row !== null && row.state === 'received' && !row.suspect && row.answers !== null;

/** Whether the entry names the same lead and would make it with the same command. */
export const sameLead = (
  a: Pick<EntryRow, 'type_id' | 'record_id' | 'lead_command_id'>,
  b: Pick<EntryRow, 'type_id' | 'record_id' | 'lead_command_id'>,
): boolean =>
  a.type_id === b.type_id && a.record_id === b.record_id && a.lead_command_id === b.lead_command_id;

/** The entry locked and still as `was`, or `EntryMovedError`. */
export async function lockWaiting(tx: TenantWriteTx, was: WaitingEntry): Promise<WaitingEntry> {
  const now = await readEntry(tx, was.id, { lock: true });
  if (!isWaiting(now) || !sameLead(now, was)) throw new EntryMovedError();
  return now;
}

/** The sender as a lead is looked for and made: what is no address or number is left out. */
export function contactOf({ email, phone }: EntryPerson): {
  email: string | null;
  phone: PhoneForms | null;
} {
  return {
    email: email === null ? null : normalizeEmailKey(email),
    phone: phone === null ? null : phoneForms(phone),
  };
}

/** The advisory lock of one person of a tenant, by one of their keys. */
export const personLock = (tenantId: string, key: string): string =>
  `site-entries.person:${tenantId.toLowerCase()}:${key}`;

const MAKERS = `select e.record_id::text as record_id, e.person_keys from tenant.site_entries e
  where e.tenant_id = $1::uuid and e.state = 'received' and e.lead_command_id is not null
    and e.type_id = $2::uuid and e.id <> $3::uuid and e.person_keys && $4::text[]
  order by e.created_at desc, e.id desc`;

/**
 * Looks whose lead the entry is and writes `type_id` and `record_id`, and for a new lead its command,
 * in the caller's change; the entry as it is then. By e-mail first: a lead that has it, else the lead another entry of this
 * person is making; then the same by phone, leaving out whoever has another e-mail. Throws `EntryMovedError` when the entry is no longer
 * waiting or has a lead already, and `LeadSearchError` when the search took too long.
 */
export async function matchLead(
  tx: TenantWriteTx,
  was: WaitingEntry,
  records: EntryRecords,
  typeId: string,
): Promise<MatchedEntry> {
  // In one order for everybody: two entries with each other's keys would else wait for each other.
  for (const key of [...was.person_keys].sort()) {
    await ask(tx, 'select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      personLock(tx.tenantId, key),
    ]);
  }
  const entry = await lockWaiting(tx, was);
  if (entry.record_id !== null) throw new EntryMovedError();
  const { person } = entry.answers;

  // Who is making one is asked BEFORE the leads are searched, for each statement sees what is
  // committed when it starts: an entry that makes its lead and is done between the two is found as a
  // maker here or as a lead below. The other way round it would be found by neither.
  const makers = await ask<{ record_id: string; person_keys: string[] }>(tx, MAKERS, [
    tx.tenantId,
    typeId,
    entry.id,
    entry.person_keys,
  ]);
  const keyOf = (who: Pick<EntryPerson, 'email' | 'phone'>): string | undefined =>
    personKeys(tx.tenantId, who)[0];
  const [email, phone] = [
    keyOf({ email: person.email, phone: null }),
    keyOf({ email: null, phone: person.phone }),
  ];
  /** The one that is making a lead for this key; `also`: every key it has must be one of these. */
  const makerOf = (key: string | undefined, also?: readonly string[]): string | undefined =>
    key === undefined
      ? undefined
      : makers.find(
          ({ person_keys }) =>
            person_keys.includes(key) &&
            (also === undefined || person_keys.every((one) => also.includes(one))),
        )?.record_id;
  const found = await records.findLeads(tx, contactOf(person));
  const recordId =
    found.byEmail ??
    makerOf(email) ??
    found.byPhone ??
    // Its e-mail, where it has one, is a key too: one that is not this sender's is another person's.
    makerOf(phone, email === undefined ? undefined : [email, phone as string]);

  const made = recordId === undefined;
  const lead = {
    type_id: typeId,
    record_id: recordId ?? newId(),
    lead_command_id: made ? newId() : null,
    error_code: null,
  };
  await ask(
    tx,
    `update tenant.site_entries
        set type_id = $3::uuid, record_id = $4::uuid, lead_command_id = $5::uuid, error_code = null
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, entry.id, lead.type_id, lead.record_id, lead.lead_command_id],
  );
  return { ...entry, ...lead };
}
