// The addresses of a booking on a website (track TWS2, autobuild/SPEC.md Q45.202, Q45.203, Q45.207).
// `POST /_s/book` and the page that answers it are in ./book.ts; here are the two that write no
// booking: `POST /_s/book/times` offers free times, `POST /_s/book/cancel` ends the booking a visitor
// has. The script of the page gets JSON with a `state`, a person without one the page of the site with
// the part `booking` and the same things in its data.
//
// - Who asks is the cookie and nothing else (./token.ts). What is sent beside it, a booking's id, only
//   chooses among what that visitor has: an id nobody has and another visitor's are one answer.
// - `usedBy: 'door'` (../door/index.ts, point 1): both do the same thing twice without harm. Who asks
//   for times again with the cookie of the first answer is offered the same ones, which are kept already;
//   a booking is cancelled once. `suspect` means nothing here: ./ceilings.ts caps what is written.
// - No error, log line or header names a cookie, a token or its hash.
import { startOfLocalDay } from '@erp/scheduling';
import { BOOKING_FIELDS } from '@erp/site';
import { cancelBookings, liveBooking, offerTimes } from '../../schedule/booking-callers.ts';
import {
  type DoorDeps,
  doorRefusal,
  type FormValues,
  nextTicket,
  openDoor,
  type TicketPlace,
} from '../door/index.ts';
import { wantsPage } from '../entries/answer-page.ts';
import { orNoAnswer } from '../entries/no-answer.ts';
import { sentFrom } from '../entries/place.ts';
import { notFound } from '../headers.ts';
import { TICKET_LIMIT } from '../routes.ts';
import type { LiveSite, SiteRoute } from '../serve.ts';
import { book, DONE_PATH, done } from './book.ts';
import { mayOfferTimes, ruleNow } from './ceilings.ts';
import { takesBookings } from './open.ts';
import { bookingPlace } from './place.ts';
import {
  bookedAnswer,
  callerOf,
  type Draw,
  type FreeTimes,
  type Has,
  json,
  livePage,
  nowOf,
  OFFERED,
  only,
  pageAt,
  refused,
  ruleOf,
  timeZoneOf,
  withCookie,
} from './shared.ts';
import { bookingCookie, newBookingCookie, readBookingCookie } from './token.ts';

/** The feature without which a website takes no bookings. */
const BOOKING_FEATURE = 'sites.booking';

const DAY_MS = 86_400_000;
/** The schedule searches no later day; what is asked from there on is no day to it. */
const LAST_DAY = '8999-12-31';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What is answered: to a script as it is, to a person as a page. */
type TimesAnswer =
  | ({ state: 'times' } & FreeTimes)
  | Has
  | { state: 'none' | 'closed' | 'call_us' };
type CancelAnswer = { state: 'cancelled' | 'nothing' };

/**
 * `pageAt` for a cancelling, which goes on whatever the page has become: without the part at its place,
 * the page it was sent from with the words of our catalog. Null only for a site without any page.
 */
async function anyPage(request: Request, site: LiveSite, place: TicketPlace): Promise<Draw | null> {
  return (await pageAt(request, site, place)) ?? livePage(request, site, sentFrom(request, site));
}

// ---------- free times ----------

/** The start of the day `from` names in the business's time zone; undefined for what is no day to come. */
async function startOf(site: LiveSite, body: FormValues, now: Date): Promise<Date | undefined> {
  const day = only(body, BOOKING_FIELDS.from);
  if (day === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > LAST_DAY) return undefined;
  const read = new Date(`${day}T00:00:00Z`);
  // `2031-02-30` is no day, though it can be read as one.
  if (Number.isNaN(read.getTime()) || read.toISOString().slice(0, 10) !== day) return undefined;
  // Over in every time zone (none begins a day 24 hours after UTC), and no question to the clock of a
  // zone, which knows nothing of the year 0.
  if (read.getTime() <= now.getTime() - DAY_MS) return undefined;
  const start = startOfLocalDay(day, await timeZoneOf(site));
  return start > now ? start : undefined;
}

/** The answer, and the value of the cookie that goes with offered times. */
async function timesFor(
  request: Request,
  site: LiveSite,
  body: FormValues,
  deps: DoorDeps,
): Promise<{ answer: TimesAnswer; cookie: string | null }> {
  const said = (answer: TimesAnswer) => ({ answer, cookie: null });
  if (!takesBookings(site)) return said({ state: 'closed' });
  const now = nowOf(deps);
  const has = readBookingCookie(request);
  // The one place where a visitor gets a token.
  const cookie = has ?? newBookingCookie();
  const caller = callerOf(site, cookie);
  if (has !== null) {
    // Asked first: nothing is written for who has a booking, and nothing is counted.
    const live = await liveBooking(caller, now);
    if (live.status === 'refused') return said({ state: 'closed' });
    if (live.booking !== null) return said(await bookedAnswer(site, live.booking));
  }
  const from = await startOf(site, body, now);
  if (!(await mayOfferTimes(request, site, deps))) return said({ state: 'call_us' });
  const offered = await offerTimes(
    caller,
    { ...OFFERED, ...(from === undefined ? {} : { from }) },
    now,
  );
  if (offered.status === 'offered') {
    const { timeZone, slots } = offered;
    return { answer: { state: 'times', timeZone, slots }, cookie };
  }
  if (offered.booking !== undefined) return said(await bookedAnswer(site, offered.booking));
  return said({ state: offered.code === 'schedule_no_times' ? 'none' : 'closed' });
}

async function times(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  const page = wantsPage(request);
  // Once a quarter of the site's day is taken a script solves a sum for each ask; who has none is
  // served as before.
  const rule = ruleNow('times', ruleOf('booking-times'), site, deps);
  const sent = await openDoor(request, site, rule, deps);
  if (!sent.ok) {
    if (!('ticket' in sent)) return refused(request, site, sent);
    if (!page) return doorRefusal(sent);
    const draw = await pageAt(request, site, sent.place);
    if (draw === null) return notFound(false);
    // Nobody is asked to press once more for what is not to be had.
    if (!takesBookings(site)) return draw({ state: 'closed' });
    const { ticket, place } = sent;
    return draw({ state: 'confirm', ask: 'times', ticket, place });
  }
  const { ticket, body } = sent;
  // Also for the script: times are offered only where the site shows the part.
  const draw = page ? await pageAt(request, site, ticket) : null;
  if (page ? draw === null : (await bookingPlace(site, ticket)) === null) return notFound(false);

  const { answer, cookie } = await timesFor(request, site, body, deps);
  const header = cookie === null ? null : bookingCookie(request, cookie);
  if (draw === null) return json(answer, header);
  const { versionId, pageKey, sectionId } = ticket;
  const more =
    answer.state === 'booked'
      ? {
          // Its button cancels, and need not be pressed twice.
          ticket: nextTicket(site, sent, 'booking-cancel', deps),
          place: { versionId, pageKey, sectionId },
        }
      : {};
  return withCookie(draw({ ...answer, ...more }), header);
}

// ---------- cancelling ----------

/** Ends the booking `bookingId` of whoever holds the cookie; `nothing` says no more than that. */
async function cancelled(
  request: Request,
  site: LiveSite,
  bookingId: string | undefined,
  deps: DoorDeps,
): Promise<CancelAnswer> {
  const cookie = readBookingCookie(request);
  // Without an id it is not asked which booking is meant: a late repeat of an old cancelling would
  // otherwise end a newer one.
  if (cookie === null || bookingId === undefined) return { state: 'nothing' };
  const now = nowOf(deps);
  const { status } = await cancelBookings(callerOf(site, cookie), { bookingId }, now);
  return { state: status === 'cancelled' ? 'cancelled' : 'nothing' };
}

async function cancel(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  const page = wantsPage(request);
  const sent = await openDoor(request, site, ruleOf('booking-cancel'), deps);
  if (!sent.ok && !('ticket' in sent)) return refused(request, site, sent);
  const asked = only(sent.body, BOOKING_FIELDS.booking);
  const bookingId = asked !== undefined && UUID.test(asked) ? asked : undefined;
  if (!sent.ok) {
    if (!page) return doorRefusal(sent);
    const { ticket, place } = sent;
    const draw = await anyPage(request, site, place);
    return draw
      ? draw({ state: 'confirm', ask: 'cancel', bookingId, ticket, place })
      : notFound(false);
  }
  // Before the booking ends: nothing after that may turn it into an error.
  const draw = page ? await anyPage(request, site, sent.ticket) : null;
  const answer = await cancelled(request, site, bookingId, deps);
  return draw ? draw(answer) : json(answer);
}

/** The four addresses; `door`, whose clock is also the one of the times, is for the tests. */
export const bookingRoutes = (deps: { door?: DoorDeps } = {}): readonly SiteRoute[] => {
  const route = (
    path: SiteRoute['path'],
    send: (request: Request, site: LiveSite, deps: DoorDeps) => Promise<Response>,
    method: SiteRoute['method'] = 'POST',
  ): SiteRoute => ({
    method,
    path,
    needs: 'live',
    feature: BOOKING_FEATURE,
    // The ticket route's: one address sends to one host no more often than it asks for tickets.
    limit: TICKET_LIMIT,
    handle: (request, site) =>
      orNoAnswer(request, site as LiveSite, 'sites.booking.no_answer', () =>
        send(request, site as LiveSite, deps.door ?? {}),
      ),
  });
  return [
    route('/_s/book', book),
    // It only ends something, so it goes on where the site takes nothing new any more.
    { ...route('/_s/book/cancel', cancel), goesOn: true },
    route(DONE_PATH, done, 'GET'),
    route('/_s/book/times', times),
  ];
};
