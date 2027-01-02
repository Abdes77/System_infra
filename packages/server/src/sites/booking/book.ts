// `POST /_s/book` books an offered time for a visitor (track TWS2, autobuild/SPEC.md Q45.204), and `GET
// /_s/book/done` shows a person without script the booking he has. In this order: the door, the place,
// whether bookings are taken, the fields, the token, the entry with the numbers of the day (./stored.ts),
// the booking, the last change (./finish.ts).
//
// - What was typed is stored before a time is taken, so whatever is lost on the way can be finished: the
//   entry waits (`held`) with the time and the hash of the visitor's token. Its id is the command of the
//   booking: whoever comes later finds what was made, and nothing is made twice.
// - `usedBy: 'caller'` (../door/index.ts, point 1). The same sending again reads the entry first. It goes
//   on with an entry that still waits, for this very time and token, and books in no other case: what was
//   finished is answered with the booking there is now, so a cancelled one is never made again.
// - `suspect`, or a number of the day that is reached: no time is taken and no outcome written. The
//   company gets the attempt as it gets a doubtful form, and the visitor is told to call, in the same
//   words for every reason.
// - Once a time is taken only the truth is told: a database that gives no answer leaves the entry waiting
//   and is "try again", never "booked" and never "not booked".
// - What a stranger typed goes into the entry, the booking's record and the page that answers him, never
//   into a header, an address, a log line or an error.
import { commitChange, ForbiddenError, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { ConflictError, NotFoundError } from '@erp/records';
import { type BookingFieldError, meetingOf } from '@erp/site';
import {
  type Booked,
  type BookingRefusal,
  bookOffered,
  liveBooking,
  offerTimes,
  type Refused,
} from '../../schedule/booking-callers.ts';
import { ScheduleTypeNotBoundError } from '../../schedule/records.ts';
import {
  askAgain,
  askProof,
  type Confirm,
  type DoorDeps,
  doorRefusal,
  nextTicket,
  type Opened,
  openDoor,
} from '../door/index.ts';
import { kindOf } from '../door/table.ts';
import { wantsPage, wordsOf, wordsQuery } from '../entries/answer-page.ts';
import { EntryError } from '../entries/answers.ts';
import { sentFrom } from '../entries/place.ts';
import { refusalPage } from '../entries/refusal-page.ts';
import { closeEntry } from '../entries/store.ts';
import { notFound, plainAnswer } from '../headers.ts';
import type { LiveSite } from '../serve.ts';
import { visitorOf } from '../visitor.ts';
import { mayOfferTimes, ruleNow } from './ceilings.ts';
import { readBooking, typedBooking } from './fields.ts';
import { finishBooking, REPEATED } from './finish.ts';
import { takesBookings } from './open.ts';
import { type BookingPlace, bookingPlace } from './place.ts';
import {
  bookedAnswer,
  callerOf,
  drawWith,
  type FreeTimes,
  type Has,
  json,
  livePage,
  nowOf,
  OFFERED,
  pageAt,
  refused,
  ruleOf,
  timeZoneOf,
  withCookie,
} from './shared.ts';
import { entryOfTicket, storeBooking } from './stored.ts';
import { bookingCookie, readBookingCookie, siteTokenHash } from './token.ts';

/** The page after a booking. */
export const DONE_PATH = '/_s/book/done';

/**
 * No time is taken for a request that came in longer ago: the job that ends what was left waiting looks
 * at an entry after two minutes, and a booking begun then could come after the entry has ended.
 */
const BEGIN_WITHIN_MS = 20_000;

type Answer =
  | Has
  /** Somebody else has the time; the free ones of now, none when they could not be had. */
  | ({ state: 'taken' } & Partial<Pick<FreeTimes, 'timeZone'>> & Pick<FreeTimes, 'slots'>)
  | { state: 'errors'; errors: BookingFieldError[] }
  /** `again`: the times are to be asked for anew. `nothing`: no booking is there, and none was made. */
  | { state: 'again' | 'closed' | 'call_us' | 'nothing' };
/**
 * `other_words`: the door's question. `unproven`: the door's sum, for a script. `no_answer`: nobody
 * knows; the same once more goes on.
 */
type Outcome = Answer | 'other_words' | 'unproven' | 'no_answer';

/** One sending the door let through, with everything that is decided before anything is stored. */
interface Sending {
  request: Request;
  site: LiveSite;
  deps: DoorDeps;
  sent: Opened;
  place: BookingPlace;
  /** When the request came in, by the door's clock. */
  since: number;
  language: string;
  from: string | null;
}
/** The same, of a visitor who asks with a cookie for a time. */
interface Wanted extends Sending {
  cookie: string;
  slotId: string;
  /** What `reference` of its entry says. */
  reference: string;
  booking: { slotId: string; customer: Customer; title: string; notes?: string };
}
type Customer = { name: string; email?: string; phone?: string };

// ---------- what is answered when the schedule refuses ----------

const TAKEN: readonly BookingRefusal[] = [
  'schedule_slot_taken',
  'schedule_slot_unavailable',
  'schedule_day_full',
  'schedule_slot_not_offered',
];

/** The code of an entry whose booking the record store, or the company's own rules, did not take. */
function codeOfThrown(error: unknown): string | null {
  if (error instanceof ValidationError) return 'booking_not_valid';
  const refuses = [ForbiddenError, NotFoundError, ConflictError, ScheduleTypeNotBoundError];
  return refuses.some((kind) => error instanceof kind) ? 'booking_not_allowed' : null;
}

type Taken = Extract<Answer, { state: 'taken' }>;
/** The free times of now, kept for this visitor; whatever goes wrong here changes no answer. */
async function newTimes(
  { request, site, deps }: Pick<Sending, 'request' | 'site' | 'deps'>,
  cookie: string,
): Promise<Taken> {
  try {
    if (await mayOfferTimes(request, site, deps)) {
      const offered = await offerTimes(callerOf(site, cookie), OFFERED, nowOf(deps));
      if (offered.status === 'offered') {
        return { state: 'taken', timeZone: offered.timeZone, slots: offered.slots };
      }
    }
  } catch (error) {
    const { tenantId, siteId } = site;
    console.error('sites.booking.times', { tenantId, siteId, kind: kindOf(error) });
  }
  return { state: 'taken', slots: [] };
}

/** Ends the entry of a booking that was not made; false when it is finished since. */
async function endEntry(site: LiveSite, entryId: string, code: string): Promise<boolean> {
  try {
    await commitChange<void>(getTenantDb(site.tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: 'site.booking.refused',
      object: { kind: 'site_entry', id: entryId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => closeEntry(tx, entryId, code),
      audit: () => ({ code }),
      events: () => [{ topic: 'site.booking.refused', payload: { entryId } }],
    });
    return true;
  } catch (error) {
    if (error instanceof EntryError && error.code === 'wrong_state') return false;
    throw error;
  }
}

// ---------- the booking ----------

/** Takes the time for an entry that waits, and finishes it. No transaction is open here. */
async function bookFor(wanted: Wanted, entryId: string): Promise<Outcome> {
  const { site, deps, since, cookie, booking } = wanted;
  const now = nowOf(deps);
  if (now.getTime() - since > BEGIN_WITHIN_MS) return 'no_answer';
  const db = getTenantDb(site.tenantId);
  let result: Booked | Refused;
  try {
    result = await bookOffered({ ...callerOf(site, cookie), command: entryId }, booking, now);
  } catch (error) {
    const code = codeOfThrown(error);
    if (code === null) throw error;
    return (await endEntry(site, entryId, code)) ? { state: 'closed' } : asItStands(wanted);
  }
  if (result.status === 'booked') {
    const became = await finishBooking(db, entryId, result.booking);
    return became === 'stands' ? bookedAnswer(site, result.booking) : { state: 'again' };
  }
  const { code, booking: other, cancelledId } = result;
  if (cancelledId !== undefined) {
    // Made and cancelled before the entry was finished: the person asked all the same.
    await finishBooking(db, entryId, { bookingId: cancelledId });
    return { state: 'nothing' };
  }
  if (!(await endEntry(site, entryId, code))) return asItStands(wanted);
  if (TAKEN.includes(code)) return newTimes(wanted, cookie);
  return other === undefined ? { state: 'closed' } : bookedAnswer(site, other);
}

/** The booking this visitor has now. */
async function liveOf(site: LiveSite, cookie: string, deps: DoorDeps): Promise<Answer> {
  const live = await liveBooking(callerOf(site, cookie), nowOf(deps));
  const booking = live.status === 'live' ? live.booking : null;
  return booking === null ? { state: 'nothing' } : bookedAnswer(site, booking);
}

/** The answer to a sending whose entry is there already. */
async function asItStands(wanted: Wanted): Promise<Outcome> {
  const { site, deps, sent, cookie, slotId, reference } = wanted;
  const entry = await getTenantDb(site.tenantId).read((tx) =>
    entryOfTicket(tx, site.siteId, sent.ticket.command),
  );
  // An attempt without a token: it took no time then and takes none now.
  if (entry?.reference === slotId) return { state: 'call_us' };
  if (entry?.reference !== reference) return { state: 'again' };
  if (entry.state === 'held') return bookFor(wanted, entry.id);
  // One that is `repeated` was answered with the booking its other entry has.
  const ended = entry.state === 'failed' && entry.error_code !== REPEATED;
  return ended ? { state: 'again' } : liveOf(site, cookie, deps);
}

async function outcomeOf(sending: Sending): Promise<Outcome> {
  const { request, site, deps, sent, from } = sending;
  if (!takesBookings(site)) return { state: 'closed' };
  const { ticket, body, suspect, proven } = sent;
  const fields = readBooking(typedBooking(body));
  if (!fields.ok) return { state: 'errors', errors: fields.errors };
  const cookie = readBookingCookie(request);
  // Nothing was ever offered to him.
  if (cookie === null) return { state: 'again' };

  const { slotId, person, answers, note } = fields;
  const tokenHash = siteTokenHash(cookie, site.siteId);
  const { name, email, phone } = person;
  const wanted: Wanted = {
    ...sending,
    cookie,
    slotId,
    reference: `${slotId} ${tokenHash}`,
    booking: {
      slotId,
      customer: {
        name,
        ...(email === null ? {} : { email }),
        ...(phone === null ? {} : { phone }),
      },
      title: meetingOf(
        sending.place.content,
        sending.language,
        sending.place.doc.languages[0] ?? '',
      ),
      ...(note === null ? {} : { notes: note }),
    },
  };
  const visitor = await visitorOf(request, site);
  const stored = await storeBooking(
    {
      request,
      site,
      ticket,
      suspect,
      proven,
      canProve: !wantsPage(request),
      slotId,
      tokenHash,
      person,
      answers,
      visitor,
      landingUrl: from,
    },
    deps,
  );
  switch (stored.was) {
    case 'held':
      return bookFor(wanted, stored.entryId);
    case 'barred':
      return { state: 'call_us' };
    case 'unproven':
      return 'unproven';
    case 'before':
      return asItStands(wanted);
    case 'other':
      return 'other_words';
    case 'forgotten':
      return { state: 'again' };
  }
}

// ---------- the answers ----------

/** The cookie that goes with an answer: until the booked end, or as long as new times are offered. */
function cookieFor(request: Request, answer: Answer, now: Date): string | null {
  const cookie = readBookingCookie(request);
  if (cookie === null) return null;
  if (answer.state === 'booked') {
    const { endsAt } = answer.booking;
    if (endsAt === null) return bookingCookie(request, cookie);
    return bookingCookie(request, cookie, (Date.parse(endsAt) - now.getTime()) / 1_000);
  }
  return answer.state === 'taken' && answer.slots.length > 0
    ? bookingCookie(request, cookie)
    : null;
}

/** The door's question, or that of other words with a used ticket: the same once more. */
async function question(
  request: Request,
  site: LiveSite,
  asked: Confirm,
  from: string | null,
): Promise<Response> {
  if (!wantsPage(request)) return doorRefusal(asked);
  const draw = await pageAt(request, site, asked.place);
  if (draw === null) return notFound(false);
  // Nobody is asked to press once more for what is not to be had.
  if (!takesBookings(site)) return draw({ state: 'closed' });
  const { ticket, place, body } = asked;
  return draw({ state: 'confirm', ask: 'book', values: typedBooking(body), ticket, place, from });
}

/** The page for a person without script. */
async function pageOf(sending: Sending, answer: Answer): Promise<Response> {
  const { request, site, deps, sent, place, language, from } = sending;
  const { doc, page, section } = place;
  if (answer.state === 'booked') {
    return new Response(null, {
      status: 303,
      headers: {
        'Cache-Control': 'no-store',
        Location: `${DONE_PATH}?${wordsQuery({ page, language })}`,
      },
    });
  }
  const draw = drawWith(site, sent.ticket.versionId, { doc, page, section, language });
  let slots: FreeTimes['slots'] | undefined;
  if (answer.state === 'errors' && answer.errors.some(({ field }) => field === 'slot')) {
    // No time was chosen, and this page has no other way to choose one.
    const cookie = readBookingCookie(request);
    slots = cookie === null ? [] : (await newTimes(sending, cookie)).slots;
  }
  if (answer.state === 'again' || slots?.length === 0) {
    const { versionId, pageKey, sectionId } = sent.ticket;
    const ticket = nextTicket(site, sent, 'booking-times', deps);
    return draw({ state: 'again', ticket, place: { versionId, pageKey, sectionId } });
  }
  if (answer.state !== 'errors' && answer.state !== 'taken') return draw(answer);
  // The ticket that came is used, or says nothing of the words that come next.
  const { ticket, place: at, body } = askAgain(site, sent, deps);
  const again = { values: typedBooking(body), ticket, place: at, from };
  return answer.state === 'taken'
    ? draw({ ...answer, ...again })
    : draw({ ...answer, ...again, slots, timeZone: await timeZoneOf(site) }, 422);
}

export async function book(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  const since = nowOf(deps).getTime();
  const page = wantsPage(request);
  // Once half of the site's day is taken, a sending without a solved sum is `suspect` and takes no time; a
  // script is asked for the sum, solves it and books.
  const rule = ruleNow('bookings', ruleOf('booking'), site, deps);
  const sent = await openDoor(request, site, rule, deps);
  if (!sent.ok) {
    return 'ticket' in sent
      ? question(request, site, sent, sentFrom(request, site, sent.body))
      : refused(request, site, sent);
  }
  const place = await bookingPlace(site, sent.ticket);
  const from = sentFrom(request, site, sent.body);
  const language = place && wordsOf(request, place.doc, from)?.language;
  if (!place || !language) return notFound(false);

  const sending: Sending = { request, site, deps, sent, place, since, language, from };
  const answer = await outcomeOf(sending);
  if (answer === 'other_words') {
    return question(request, site, askAgain(site, sent, deps), from);
  }
  if (answer === 'unproven') return refused(request, site, await askProof(site, sent, deps));
  if (answer === 'no_answer') {
    return page ? refusalPage(request, site, 'no_answer') : plainAnswer(503);
  }
  const cookie = cookieFor(request, answer, nowOf(deps));
  if (page) return withCookie(await pageOf(sending, answer), cookie);
  return json(answer, cookie, answer.state === 'errors' ? 422 : 200);
}

/** The booking of who asks, by his cookie; without one it says that there is none. */
export async function done(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  const draw = await livePage(request, site, null);
  if (draw === null) return notFound(false);
  const cookie = readBookingCookie(request);
  const answer =
    cookie === null ? ({ state: 'nothing' } as const) : await liveOf(site, cookie, deps);
  return draw(answer as Has | { state: 'nothing' });
}
