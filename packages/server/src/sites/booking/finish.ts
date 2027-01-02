// The last change of a booking on a website (track TWS2, autobuild/SPEC.md Q45.204): the outcome of the
// visit and the release of the entry, both or neither. The route (./book.ts) and the job that looks
// after what was left half done use this one function; called twice, or by both at once, it does its work
// once. The locks are those of ../entries/store.ts: the visitor, the entry, the outcome.
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { cancelForSystem } from '../../schedule/booking-callers.ts';
import { holdOfBooking } from '../../schedule/holds.ts';
import { type EntryRow, readEntry } from '../entries/match.ts';
import { closeEntry, releaseEntry } from '../entries/store.ts';
import { outcomeOfSource, recordSiteOutcome } from '../outcomes.ts';
import { type VisitorTrace, visitorNow } from '../visitor.ts';

/** The code of an entry whose booking had its outcome, and so its lead, from another entry already. */
export const REPEATED = 'repeated';
/** The code of an entry whose person was erased while it waited (../entries/erase.ts). */
const ERASED = 'person_erased';

/** Nothing is to be written: thrown inside the change, which then rolls back. */
class Settled extends Error {
  constructor(readonly booking: 'stands' | 'left') {
    super('site booking: nothing to write');
  }
}

const traceOf = ({ visitor_id, landing, consent }: EntryRow): VisitorTrace => ({
  visitorId: visitor_id,
  landingUrl: landing,
  consent,
});

const systemActor = (): Actor => ({ userId: null, staffId: null, requestId: newId() });

/**
 * Writes the outcome of the booking that was made for this entry, with place and visit as the entry has
 * them now, and releases the entry, whose job then finds the lead for that outcome.
 *
 * `stands`: the booking has its outcome, from this call, an earlier one or another entry; an entry that
 * still waited while another one has the outcome is closed as `repeated`. An entry whose person was
 * erased meanwhile stays as it is, and the outcome says nothing of a visit.
 * `cancelled`: the entry had ended for another reason, so no lead would ever come of this booking: it is
 * cancelled, and who wanted it has to ask again.
 */
export async function finishBooking(
  db: TenantDb,
  entryId: string,
  { bookingId }: { bookingId: string },
): Promise<'stands' | 'cancelled'> {
  try {
    await commitChange<void>(db, {
      actor: systemActor(),
      action: 'site.booking.finished',
      object: { kind: 'site_entry', id: entryId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const hold = await holdOfBooking(tx, bookingId);
        if (!hold) throw new Error('site booking: there is no hold of this id');
        // Read once to know whose row to lock, and again under its own lock.
        const before = await readEntry(tx, entryId);
        if (before) await visitorNow(tx, before.site_id, traceOf(before));
        const entry = await readEntry(tx, entryId, { lock: true });
        const erased = entry?.state === 'failed' && entry.error_code === ERASED;
        if (!entry || (entry.state !== 'held' && !erased)) {
          const ended = !entry || entry.state === 'failed';
          // Of a booking that another entry made, that entry has the word; one that has an outcome has a
          // lead too, or had one.
          const left =
            ended &&
            hold.commandId === entryId &&
            (await outcomeOfSource(tx, 'booking', bookingId)) === null;
          throw new Settled(left ? 'left' : 'stands');
        }
        const outcome = await recordSiteOutcome(tx, {
          siteId: entry.site_id,
          versionId: entry.version_id,
          pageKey: entry.page_key,
          sectionId: entry.section_id,
          via: 'booking',
          sourceId: bookingId,
          kind: 'booking',
          at: new Date(entry.created_at).toISOString(),
          typeId: hold.typeId,
          recordId: bookingId,
          amount: null,
          ...traceOf(entry),
        });
        if (!outcome.repeated) return releaseEntry(tx, entryId, outcome.id);
        if (erased) throw new Settled('stands');
        // It was written in a change that released its entry, and this one still waits.
        await closeEntry(tx, entryId, REPEATED);
      },
      audit: () => ({ bookingId }),
      events: () => [{ topic: 'site.booking.finished', payload: { entryId, bookingId } }],
    });
    return 'stands';
  } catch (error) {
    if (!(error instanceof Settled)) throw error;
    if (error.booking === 'stands') return 'stands';
  }
  await cancelForSystem(db, bookingId);
  return 'cancelled';
}
