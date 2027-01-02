// The two addresses of a booking on a website that write no booking (track TWS2, autobuild/SPEC.md
// Q45.202, Q45.203, Q45.207): `POST /_s/book/times` offers free times, `POST /_s/book/cancel` ends the
// booking a visitor has. The script of the page gets JSON with a `state`, a person without one the page
// of the site with the part `booking` and the same things in its data.
//
// - Who asks is the cookie and nothing else (./token.ts). What is sent beside it, a booking's id, only
//   chooses among what that visitor has: an id nobody has and another visitor's are one answer.
// - `usedBy: 'door'` (../door/index.ts, point 1): both do the same thing twice without harm. Who asks
//   for times again with the cookie of the first answer is offered the same ones, which are kept already;
//   a booking is cancelled once. `suspect` means nothing here: ./ceilings.ts caps what is written.
// - No error, log line or header names a cookie, a token or its hash.
import { getTenantDb } from '@erp/db';
import { startOfLocalDay } from '@erp/scheduling';
import { BOOKING_ANSWER, BOOKING_FIELDS, type BookingAnswer } from '@erp/site';
import {
  type BookingCaller,
  type CallerBooking,
  cancelBookings,
  liveBooking,
  type Offered,
  offerTimes,
} from '../../schedule/booking-callers.ts';
import { readScheduleSettings } from '../../schedule/settings.ts';
import {
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  doorRefusal,
  type FormValues,
  nextTicket,
  openDoor,
  type TicketPlace,
} from '../door/index.ts';
import { lineOf } from '../door/rules.ts';
import {
  drawPart,
  keptDoc,
  type PartPage,
  pageAnswer,
  wantsPage,
  wordsOf,
} from '../entries/answer-page.ts';
import { orNoAnswer } from '../entries/no-answer.ts';
import { sentFrom } from '../entries/place.ts';
import { refusalPage } from '../entries/refusal-page.ts';
import { notFound, plainAnswer } from '../headers.ts';
import { TICKET_LIMIT } from '../routes.ts';
import type { LiveSite, SiteRoute } from '../serve.ts';
import { mayOfferTimes } from './ceilings.ts';
import { takesBookings } from './open.ts';
import { anyBooking, bookingPlace } from './place.ts';
import { bookingCookie, newBookingCookie, readBookingCookie, siteToken } from './token.ts';

/** The feature without which a website takes no bookings. */
const BOOKING_FEATURE = 'sites.booking';

/** How many times one answer offers, and of how many days. */
const TIMES = 12;
const DAYS = 31;
const DAY_MS = 86_400_000;
/** The schedule searches no later day; what is asked from there on is no day to it. */
const LAST_DAY = '8999-12-31';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What is answered: to a script as it is, to a person as a page. */
type TimesAnswer =
  | ({ state: 'times' } & Pick<Offered, 'timeZone' | 'slots'>)
  | { state: 'booked'; booking: CallerBooking }
  | { state: 'none' | 'closed' | 'call_us' };
type CancelAnswer = { state: 'cancelled' | 'nothing' };

type Rule = 'booking-times' | 'booking-cancel';
const ruleOf = (name: Rule): DoorRule => {
  const line = lineOf(name, {});
  if (line === undefined) throw new TypeError(`${name} has no line in DOOR_RULES`);
  return line;
};

/** The value of a field sent exactly once. */
const only = (body: FormValues, name: string): string | undefined => {
  const values = Object.hasOwn(body, name) ? body[name] : undefined;
  return values?.length === 1 ? values[0] : undefined;
};

const callerOf = (site: LiveSite, cookie: string): BookingCaller => ({
  kind: 'website_visitor',
  db: getTenantDb(site.tenantId),
  features: [...site.features],
  visitorToken: siteToken(cookie, site.siteId),
});

const json = (answer: TimesAnswer | CancelAnswer, cookie: string | null = null): Response =>
  withCookie(Response.json(answer, { headers: { 'Cache-Control': 'no-store' } }), cookie);

function withCookie(answer: Response, cookie: string | null): Response {
  if (cookie !== null) answer.headers.append('Set-Cookie', cookie);
  return answer;
}

/** What the door refused, as the form answers it (../entries/form.ts). */
const refused = async (
  request: Request,
  site: LiveSite,
  sent: Exclude<DoorResult, { ok: true } | { code: 'confirm'; ticket: string }>,
): Promise<Response> => {
  if (!wantsPage(request)) return doorRefusal(sent);
  return sent.status === 429 ? refusalPage(request, site, 'too_many') : plainAnswer(sent.status);
};

// ---------- the pages ----------

/** A page that is ready but for what it answers. */
type Draw = (answer: BookingAnswer) => Response;

const drawWith =
  (site: LiveSite, versionId: string, page: Omit<PartPage, 'data'>): Draw =>
  (answer) =>
    pageAnswer(
      200,
      drawPart({ ...site, versionId }, { ...page, data: { [BOOKING_ANSWER]: answer } }),
    );

/** The page with the part at this place; null when none stands there. */
async function pageAt(request: Request, site: LiveSite, place: TicketPlace): Promise<Draw | null> {
  const found = await bookingPlace(site, place);
  const words = found && wordsOf(request, found.doc, sentFrom(request, site));
  if (!found || !words) return null;
  const { doc, page, section } = found;
  return drawWith(site, place.versionId, { doc, page, section, language: words.language });
}

/**
 * The same for a cancelling, which goes on whatever the page has become: without the part at its place,
 * the page it was sent from with the words of our catalog. Null only for a site without any page.
 */
async function anyPage(request: Request, site: LiveSite, place: TicketPlace): Promise<Draw | null> {
  const there = await pageAt(request, site, place);
  if (there !== null) return there;
  const doc = await keptDoc(site, site.versionId);
  const words = doc && wordsOf(request, doc, sentFrom(request, site));
  return doc && words
    ? drawWith(site, site.versionId, { ...words, doc, section: anyBooking(words.page) })
    : null;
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

const timeZoneOf = async (site: LiveSite): Promise<string> =>
  (await readScheduleSettings(getTenantDb(site.tenantId))).rules.timeZone;

/** The answer, and the value of the cookie that goes with offered times. */
async function timesFor(
  request: Request,
  site: LiveSite,
  body: FormValues,
  deps: DoorDeps,
): Promise<{ answer: TimesAnswer; cookie: string | null }> {
  const said = (answer: TimesAnswer) => ({ answer, cookie: null });
  if (!takesBookings(site)) return said({ state: 'closed' });
  const now = new Date((deps.now ?? Date.now)());
  const has = readBookingCookie(request);
  // The one place where a visitor gets a token.
  const cookie = has ?? newBookingCookie();
  const caller = callerOf(site, cookie);
  if (has !== null) {
    // Asked first: nothing is written for who has a booking, and nothing is counted.
    const live = await liveBooking(caller, now);
    if (live.status === 'refused') return said({ state: 'closed' });
    if (live.booking !== null) return said({ state: 'booked', booking: live.booking });
  }
  const from = await startOf(site, body, now);
  if (!(await mayOfferTimes(request, site, deps))) return said({ state: 'call_us' });
  const offered = await offerTimes(
    caller,
    { count: TIMES, days: DAYS, ...(from === undefined ? {} : { from }) },
    now,
  );
  if (offered.status === 'offered') {
    const { timeZone, slots } = offered;
    return { answer: { state: 'times', timeZone, slots }, cookie };
  }
  if (offered.booking !== undefined) return said({ state: 'booked', booking: offered.booking });
  return said({ state: offered.code === 'schedule_no_times' ? 'none' : 'closed' });
}

async function times(request: Request, site: LiveSite, deps: DoorDeps): Promise<Response> {
  const page = wantsPage(request);
  const sent = await openDoor(request, site, ruleOf('booking-times'), deps);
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
          timeZone: await timeZoneOf(site),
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
  const now = new Date((deps.now ?? Date.now)());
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

/** The two addresses; `door`, whose clock is also the one of the times, is for the tests. */
export const bookingRoutes = (deps: { door?: DoorDeps } = {}): readonly SiteRoute[] => {
  const route = (
    path: SiteRoute['path'],
    send: (request: Request, site: LiveSite, deps: DoorDeps) => Promise<Response>,
  ): SiteRoute => ({
    method: 'POST',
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
    // It only ends something, so it goes on where the site takes nothing new any more.
    { ...route('/_s/book/cancel', cancel), goesOn: true },
    route('/_s/book/times', times),
  ];
};
