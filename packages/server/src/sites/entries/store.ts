// The one writer of `tenant.site_entries` (track TWS8, migration 4510; autobuild/SPEC.md Q45.803): what a
// stranger sends is stored before anything is done with it, once for each command. Everything runs in
// the caller's change, whose audit row and events are the caller's and hold ids alone: what a
// stranger wrote stands in `answers` and `landing` and nowhere else, not in an error either.
//
// The command is `ticket.command`, never `ticket.id`, which is new for each ticket. Whether OTHER words
// came with a command seen before is not looked at here: the caller asks that first, with
// `claimCommand` and `ticket.digest` (../door/index.ts, point 1). No lead is looked for here.
//
// The order of locks, for every writer of this table:
//   1. the person's keys (advisory locks; only the step of the job that looks for a lead takes them);
//   2. the visitor's row (`visitorNow`; a withdrawal takes it for update);
//   3. the lead's record;
//   4. the entry, several in the order of their ids;
//   5. the outcome, several in the order of their ids.
// A withdrawal goes visitor, entries, outcomes (the keys of `onConsentBack` in their order); an
// erasure goes record, entries, outcomes. Whoever has only an entry's id reads the entry without a
// lock, takes the locks in this order, and looks again whether the entry still says the same.
import { type Row, type TenantReadTx, type TenantWriteTx, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Ticket } from '../door/index.ts';
import type { SiteRef } from '../host.ts';
import { changeSiteOutcome, SiteOutcomeError } from '../outcomes.ts';
import { cutLanding, visitorNow } from '../visitor.ts';
import {
  answersText,
  type EntryAnswer,
  EntryError,
  type EntryPerson,
  must,
  textOf,
} from './answers.ts';
import { personKeys } from './keys.ts';

export interface EntryInput {
  site: SiteRef;
  /** The one the sending came with, from `openDoor`. */
  ticket: Pick<Ticket, 'command' | 'versionId' | 'pageKey' | 'sectionId'>;
  kind: 'form' | 'booking' | 'order';
  /** What the caller calls it by, at most 100 characters: never words of the sender. */
  reference: string | null;
  /** True: it waits for `releaseEntry` or `closeEntry`. */
  hold: boolean;
  person: EntryPerson;
  answers: EntryAnswer[];
  suspect: boolean;
  visitorId: string | null;
  landingUrl: string | null;
  consent: 'granted' | 'denied' | 'unknown';
}

/** An id, in any case; also for the jobs, which read theirs out of an event. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z][a-z0-9_]{0,39}$/;
const KINDS: readonly unknown[] = ['form', 'booking', 'order'];
const CONSENTS: readonly unknown[] = ['granted', 'denied', 'unknown'];

/** An id in lower case. */
export function uuid(value: unknown, field: string): string {
  must(typeof value === 'string' && UUID.test(value), field);
  return value.toLowerCase();
}

/**
 * The error to throw in place of `error`, which may be one of the driver: that quotes the row
 * (`Failing row contains …`) and carries the parameters. An answer of the database becomes its code and
 * the name of what refused it. The words are taken off the given error too: of a connection that is
 * lost the driver fails the whole change with it, not with the one of here.
 */
export function withoutWords(error: unknown): unknown {
  const failure = Object(error) as Record<string, unknown>;
  for (const words of ['parameters', 'args', 'detail']) Reflect.deleteProperty(failure, words);
  const { code, severity, constraint_name } = failure;
  if (severity === undefined) return error; // not an answer of the database
  const named = typeof constraint_name === 'string' ? ` (${constraint_name})` : '';
  return Object.assign(new Error(`site entry: the database refused, ${code}${named}`), { code });
}

/** A statement whose failure holds nothing a stranger wrote (`withoutWords`). */
export async function ask<R extends Row = Row>(
  tx: TenantReadTx,
  text: string,
  params: readonly unknown[],
): Promise<R[]> {
  try {
    return await tx.query<R>(text, params);
  } catch (error) {
    throw withoutWords(error);
  }
}

const INSERT = `insert into tenant.site_entries
    (tenant_id, id, site_id, version_id, page_key, section_id, kind, reference, command_id,
     answers, state, suspect, person_keys, visitor_id, landing, consent)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9::uuid,
     $10::jsonb, $11, $12::boolean, $13::text[], $14::uuid, $15, $16)
  on conflict (tenant_id, command_id) do nothing
  returning id::text as id`;
const BY_COMMAND = `select id::text as id, site_id::text as site_id from tenant.site_entries
  where tenant_id = $1::uuid and command_id = $2::uuid`;

/**
 * Stores what was sent, with what `visitorNow` lets stand of visitor, landing address and consent.
 * The same command again (also at the same moment) gives the first entry with `repeated: true` and
 * changes nothing. Event: `site.entry.stored { id }`.
 */
export async function storeEntry(
  tx: TenantWriteTx,
  input: EntryInput,
): Promise<{ entryId: string; repeated: boolean }> {
  const { site, ticket, kind, reference, hold, suspect, consent, landingUrl } = input;
  must(uuid(site.tenantId, 'site.tenantId') === tx.tenantId.toLowerCase(), 'site.tenantId');
  const siteId = uuid(site.siteId, 'site.siteId');
  const command = uuid(ticket.command, 'ticket.command');
  const versionId = uuid(ticket.versionId, 'ticket.versionId');
  const pageKey = textOf(ticket.pageKey, 'ticket.pageKey', 1, 100);
  const sectionId = textOf(ticket.sectionId, 'ticket.sectionId', 1, 100);
  must(KINDS.includes(kind), 'kind');
  if (reference !== null) textOf(reference, 'reference', 1, 100);
  must(typeof hold === 'boolean', 'hold');
  must(typeof suspect === 'boolean', 'suspect');
  must(CONSENTS.includes(consent), 'consent');
  must(landingUrl === null || typeof landingUrl === 'string', 'landingUrl');
  const visitorId = input.visitorId === null ? null : uuid(input.visitorId, 'visitorId');
  const answers = answersText(input.person, input.answers);
  const keys = personKeys(tx.tenantId, input.person);

  const trace = await visitorNow(tx, siteId, { visitorId, landingUrl, consent });
  const state = hold ? 'held' : 'received';
  const [made] = await ask<{ id: string }>(tx, INSERT, [
    tx.tenantId,
    newId(),
    siteId,
    versionId,
    pageKey,
    sectionId,
    kind,
    reference,
    command,
    answers,
    state,
    suspect,
    keys,
    trace.visitorId,
    trace.landingUrl,
    trace.consent,
  ]);
  if (!made) {
    // The insert waited for the other change to end, so its row is seen by this statement.
    const [first] = await ask<{ id: string; site_id: string }>(tx, BY_COMMAND, [
      tx.tenantId,
      command,
    ]);
    if (!first) throw new Error('site entry: the first entry of this command is gone');
    // A ticket opens one site alone: another site's entry is not told.
    must(first.site_id === siteId, 'ticket.command');
    return { entryId: first.id, repeated: true };
  }
  await afterStored(tx, { id: made.id, kind, state, suspect, released: false });
  return { entryId: made.id, repeated: false };
}

/** The job that finds or makes the lead of an entry (`job.ts`); its payload is `{ entryId }`. */
export const SITES_ENTRY_JOB = 'sites.entry';

/** The job that tells people what came in and what waits (`tell.ts`); it finds both by itself. */
export const SITES_TELL_JOB = 'sites.entries.tell';

/**
 * Has `sites.entries.tell` look at what waits, after this change: every change that lets an entry
 * wait, or ends its waiting, queues it, so that the figures for staff are those of the last one.
 */
export async function lookAtWaiting(tx: TenantWriteTx): Promise<void> {
  await writeEvent(tx, { topic: `job.${SITES_TELL_JOB}`, payload: {} });
}

/**
 * What follows in the change that stores an entry, and again in the one that releases it. The one
 * place where the work on a `received` entry starts: a form that is not suspect at once, a booking
 * or an order when it is released. The event is the one `enqueueJob` of `@erp/jobs` writes; that
 * package loads the queue's library, which the process that answers the websites has no use for.
 */
async function afterStored(
  tx: TenantWriteTx,
  entry: {
    id: string;
    kind: EntryInput['kind'];
    state: 'held' | 'received';
    suspect: boolean;
    released: boolean;
  },
): Promise<void> {
  if (!entry.released) {
    await writeEvent(tx, { topic: 'site.entry.stored', payload: { id: entry.id } });
  }
  if (entry.state !== 'received') return;
  // Nothing works on a doubtful one until a person accepts it, so a person is told.
  if (entry.suspect) {
    await lookAtWaiting(tx);
    return;
  }
  if (!entry.released && entry.kind !== 'form') return;
  await writeEvent(tx, { topic: `job.${SITES_ENTRY_JOB}`, payload: { entryId: entry.id } });
}

type Locked = {
  site_id: string;
  kind: EntryInput['kind'];
  state: 'held' | 'received' | 'done' | 'failed';
  outcome_id: string | null;
  error_code: string | null;
};

async function lockEntry(tx: TenantWriteTx, entryId: string): Promise<Locked> {
  const [row] = await ask<Locked>(
    tx,
    `select site_id::text as site_id, kind, state, outcome_id::text as outcome_id, error_code
       from tenant.site_entries where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, entryId],
  );
  if (!row) throw new EntryError('no_entry', 'site entry: there is none of this id');
  return row;
}

const wrongState = (): EntryError =>
  new EntryError('wrong_state', 'site entry: its state does not allow that');

/** Takes the visit off an outcome, for a person who was erased; everything else of it stays. */
export async function clearVisit(tx: TenantWriteTx, outcomeId: string): Promise<void> {
  try {
    await changeSiteOutcome(tx, outcomeId, {
      visitorId: null,
      landingUrl: null,
      consent: 'denied',
    });
  } catch (error) {
    // The outcome is gone, and with it the visit. Thrown before anything is written.
    if (!(error instanceof SiteOutcomeError) || error.code !== 'no_outcome') throw error;
  }
}

/**
 * Releases a held entry once its booking or order stands: `received`, no longer suspect, with the
 * outcome the caller recorded, whose lead the entry's job fills in. The same call again does
 * nothing. An entry whose person was erased meanwhile stays as it is and the booking goes on, but the
 * visit the caller wrote on its outcome is emptied: the erasure took it off the entry.
 */
export async function releaseEntry(
  tx: TenantWriteTx,
  entryId: string,
  outcomeId: string,
): Promise<void> {
  const id = uuid(entryId, 'entryId');
  const outcome = uuid(outcomeId, 'outcomeId');
  const row = await lockEntry(tx, id);
  if (row.outcome_id === outcome) return;
  if (row.state === 'failed' && row.error_code === 'person_erased') return clearVisit(tx, outcome);
  if (row.state !== 'held') throw wrongState();
  // Read, not locked: it is of the caller's own change, and never one of another site.
  const own = await ask(
    tx,
    `select 1 from tenant.site_outcomes
      where tenant_id = $1::uuid and id = $2::uuid and site_id = $3::uuid`,
    [tx.tenantId, outcome, row.site_id],
  );
  must(own.length === 1, 'outcomeId');
  await ask(
    tx,
    `update tenant.site_entries set state = 'received', suspect = false, outcome_id = $3::uuid
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id, outcome],
  );
  await afterStored(tx, { id, kind: row.kind, state: 'received', suspect: false, released: true });
}

/**
 * Ends a held entry whose booking or order did not come about, with the code of why. An entry that
 * has already ended without a lead stays as it is.
 */
export async function closeEntry(tx: TenantWriteTx, entryId: string, code: string): Promise<void> {
  const id = uuid(entryId, 'entryId');
  const row = await lockEntry(tx, id);
  if (row.state === 'failed') return;
  if (row.state !== 'held') throw wrongState();
  await endWithoutLead(tx, { id }, code);
}

/** What empties an entry of everything a person sent, and of its lead's ids. */
export const EMPTIED = `answers = null, person_keys = '{}', visitor_id = null, landing = null,
  consent = 'denied', type_id = null, record_id = null, lead_command_id = null`;

/**
 * The one way an entry ends without a lead: `failed` with its code, consent `denied`, visitor and
 * landing address emptied, in one statement, for the table takes no `failed` row with a trace of a
 * visit. `all` empties the answers, the person's keys and the lead's ids too. The caller holds the
 * entry, or all of the given ones; when one has ended before it is `wrong_state`.
 */
export async function endWithoutLead(
  tx: TenantWriteTx,
  entry: { id: string } | readonly { id: string }[],
  code: string,
  { all = false }: { all?: boolean } = {},
): Promise<void> {
  must(typeof code === 'string' && CODE.test(code), 'code');
  const ids = [entry].flat().map(({ id }) => uuid(id, 'entryId'));
  const ended = await ask(
    tx,
    `update tenant.site_entries
        set state = 'failed', error_code = $3,
            ${all ? EMPTIED : "consent = 'denied', visitor_id = null, landing = null"}
      where tenant_id = $1::uuid and id = any($2::uuid[]) and state in ('held', 'received')
      returning id`,
    [tx.tenantId, ids, code],
  );
  if (ended.length !== ids.length) throw wrongState();
}

/**
 * The entries' line of `onConsentBack`: every entry of this visitor of this site, whatever its
 * state, is `denied`, its landing address cut; with `all` landing and visitor are emptied. The rows
 * are locked in the order of their ids.
 */
export async function clearEntryVisitor(
  tx: TenantWriteTx,
  who: { siteId: string; visitorId: string; all: boolean },
): Promise<void> {
  const of = [tx.tenantId, uuid(who.siteId, 'siteId'), uuid(who.visitorId, 'visitorId')];
  const mine = 'e.tenant_id = $1::uuid and e.site_id = $2::uuid and e.visitor_id = $3::uuid';
  const rows = await ask<{ id: string; landing: string | null }>(
    tx,
    `select e.id::text as id, e.landing from tenant.site_entries e
      where ${mine} order by e.id for update`,
    of,
  );
  if (rows.length === 0) return;
  if (who.all) {
    await ask(
      tx,
      `update tenant.site_entries e set consent = 'denied', landing = null, visitor_id = null
        where ${mine}`,
      of,
    );
    return;
  }
  const cut = rows.map(({ id, landing }) => ({ id, landing: cutLanding(landing) }));
  await ask(
    tx,
    `update tenant.site_entries e set consent = 'denied', landing = c.landing
       from jsonb_to_recordset($4::jsonb) as c(id uuid, landing text)
      where ${mine} and e.id = c.id`,
    [...of, JSON.stringify(cut)],
  );
}
