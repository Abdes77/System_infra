// A sending that wants a time, stored before any time is taken (track TWS2, autobuild/SPEC.md Q45.204):
// one change that claims `ticket.command` for these very words, decides whether the sending may take a
// time at all, and writes the entry. Of the same sending at the same moment one comes through the claim
// and the others wait there, so the numbers of a day (./ceilings.ts) are counted for it once. They stand
// in the platform's database, whose few connections nobody holds who waits for this tenant's.
//
// What is stored of the visitor's token is the hash the schedule keeps, behind the time in `reference`.
// An attempt that may take no time has the time alone there: it is the company's to look at, and nobody's
// to go on with.
import {
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  type TenantReadTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { DoorDeps, Ticket } from '../door/index.ts';
import type { EntryAnswer, EntryPerson } from '../entries/answers.ts';
import { ask, storeEntry } from '../entries/store.ts';
import type { LiveSite } from '../serve.ts';
import type { visitorOf } from '../visitor.ts';
import { bookingsADay, countingOnce, mayBook, mayStoreAttempt, tellFull } from './ceilings.ts';

const ACTION = 'site.booking.sent';
/** The key behind which a company reads, accepts and discards what was sent to its websites. */
const ENTRIES_FEATURE = 'sites.forms';

export interface Attempt {
  request: Request;
  site: LiveSite;
  ticket: Ticket;
  suspect: boolean;
  /** A sum was solved for it. */
  proven: boolean;
  /** Whoever sent it can be asked for a sum: the script of the page. */
  canProve: boolean;
  slotId: string;
  /** What the schedule keeps of the visitor's token. */
  tokenHash: string;
  person: EntryPerson;
  answers: EntryAnswer[];
  visitor: Awaited<ReturnType<typeof visitorOf>>;
  landingUrl: string | null;
}

export type Stored =
  /** It waits for its booking. */
  | { was: 'held'; entryId: string }
  /** No time may be taken for it; the company may see it. */
  | { was: 'barred' }
  /** It takes a time with a solved sum only; nothing was stored, and its ticket is as good as before. */
  | { was: 'unproven' }
  /** These words came with this ticket before. */
  | { was: 'before' }
  /** Other words came with it; nothing was stored. */
  | { was: 'other' }
  /** The ticket stored an entry so long ago that nobody knows with which words. */
  | { was: 'forgotten' };

/** Thrown inside the change, which then rolls back. */
class NotStored extends Error {
  constructor(readonly was: 'barred' | 'unproven' | 'before' | 'forgotten') {
    super('site booking: nothing is stored');
  }
}

export type BookingEntry = {
  id: string;
  state: 'held' | 'received' | 'done' | 'failed';
  reference: string | null;
  error_code: string | null;
};

/** The entry of a ticket at this site; null without one. */
export async function entryOfTicket(
  tx: TenantReadTx,
  siteId: string,
  command: string,
): Promise<BookingEntry | null> {
  const [row] = await ask<BookingEntry>(
    tx,
    `select e.id::text as id, e.state, e.reference, e.error_code from tenant.site_entries e
      where e.tenant_id = $1::uuid and e.command_id = $2::uuid and e.site_id = $3::uuid
        and e.kind = 'booking'`,
    [tx.tenantId, command, siteId],
  );
  return row ?? null;
}

/** Stores the sending once, and says what became of it. Throws when a database gives no answer. */
export async function storeBooking(attempt: Attempt, given: DoorDeps): Promise<Stored> {
  const { request, site, ticket, suspect, slotId, tokenHash, person, answers, visitor } = attempt;
  const { tenantId, siteId, host } = site;
  const ref = { tenantId, siteId, host };
  const deps = countingOnce(given);
  // Before the change: a question of its own would wait for the connection the change holds.
  const perDay = suspect ? 0 : await bookingsADay(tenantId);
  const actor = { userId: null, staffId: null, requestId: newId() };
  let over = { any: false, first: false };
  const stored = async (): Promise<Stored> => {
    try {
      return await commitChange<Stored & { entryId: string }>(getTenantDb(tenantId), {
        actor,
        action: ACTION,
        object: { kind: 'site', id: siteId },
        authorize: async (tx) => {
          const claim = await claimCommand(tx, {
            commandId: ticket.command,
            actor,
            action: ACTION,
            object: { kind: 'site.sending', id: `${siteId}:${ticket.digest}` },
          });
          if (claim.replay) throw new NotStored('before');
          // The log of commands is swept after days, a ticket that ran out is carried on for ever.
          if (await entryOfTicket(tx, siteId, ticket.command)) throw new NotStored('forgotten');
        },
        validate: async () => {},
        apply: async (tx) => {
          let may = false;
          if (!suspect) {
            const { allowed, first, unproven } = await mayBook(
              { request, person, proven: attempt.proven, perDay },
              ref,
              deps,
            );
            if (unproven && attempt.canProve) throw new NotStored('unproven');
            may = allowed;
            over = { any: !allowed && !unproven, first };
          }
          if (!may) {
            // Who cannot open what was sent can neither call back nor discard it.
            const seen = site.features.has(ENTRIES_FEATURE);
            if (!seen || !(await mayStoreAttempt(ref, deps))) throw new NotStored('barred');
          }
          const { entryId } = await storeEntry(tx, {
            site: ref,
            ticket,
            kind: 'booking',
            reference: may ? `${slotId} ${tokenHash}` : slotId,
            hold: may,
            person,
            answers,
            suspect: !may,
            visitorId: visitor?.id ?? null,
            landingUrl: attempt.landingUrl,
            consent: visitor === null ? 'unknown' : visitor.marketing ? 'granted' : 'denied',
          });
          await completeCommand(tx, ticket.command, { typeId: siteId, id: entryId, version: 1 });
          return { was: may ? 'held' : 'barred', entryId };
        },
        audit: ({ entryId }) => ({ entryId }),
        events: ({ entryId }) => [{ topic: ACTION, payload: { siteId, entryId } }],
      });
    } catch (error) {
      if (error instanceof NotStored) return { was: error.was };
      if (error instanceof ValidationError && error.issues.some((i) => i.code === 'key_reused')) {
        return { was: 'other' };
      }
      throw error;
    }
  };
  const what = await stored();
  if (over.any) await tellFull(ref, over.first, deps);
  return what;
}
