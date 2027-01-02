// What the addresses of a booking on a website share (track TWS2): who asks, the rule of the door, and
// the answer, as JSON for the script of the page and as a page of the site for a person without one.
import { getTenantDb } from '@erp/db';
import { BOOKING_ANSWER, type BookingAnswer } from '@erp/site';
import type { BookingCaller, CallerBooking, Offered } from '../../schedule/booking-callers.ts';
import { readScheduleSettings } from '../../schedule/settings.ts';
import {
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  doorRefusal,
  type FormValues,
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
import { sentFrom } from '../entries/place.ts';
import { refusalPage } from '../entries/refusal-page.ts';
import { plainAnswer } from '../headers.ts';
import type { LiveSite } from '../serve.ts';
import { anyBooking, bookingPlace } from './place.ts';
import { siteToken } from './token.ts';

/** How many times one answer offers, and of how many days. */
export const OFFERED = { count: 12, days: 31 } as const;

export type FreeTimes = Pick<Offered, 'timeZone' | 'slots'>;
/** The booking a visitor has, and the zone its time is shown in. */
export type Has = { state: 'booked'; booking: CallerBooking; timeZone: string };

/** The time of the door's clock, which is the one of the times too. */
export const nowOf = (deps: DoorDeps): Date => new Date((deps.now ?? Date.now)());

export const ruleOf = (name: string): DoorRule => {
  const line = lineOf(name, {});
  if (line === undefined) throw new TypeError(`${name} has no line in DOOR_RULES`);
  return line;
};

/** The value of a field sent exactly once. */
export const only = (body: FormValues, name: string): string | undefined => {
  const values = Object.hasOwn(body, name) ? body[name] : undefined;
  return values?.length === 1 ? values[0] : undefined;
};

export const callerOf = (
  site: LiveSite,
  cookie: string,
): Extract<BookingCaller, { kind: 'website_visitor' }> => ({
  kind: 'website_visitor',
  db: getTenantDb(site.tenantId),
  features: [...site.features],
  visitorToken: siteToken(cookie, site.siteId),
});

export const timeZoneOf = async (site: LiveSite): Promise<string> =>
  (await readScheduleSettings(getTenantDb(site.tenantId))).rules.timeZone;

export const bookedAnswer = async (site: LiveSite, booking: CallerBooking): Promise<Has> => ({
  state: 'booked',
  booking,
  timeZone: await timeZoneOf(site),
});

export const json = (answer: object, cookie: string | null = null, status = 200): Response =>
  withCookie(Response.json(answer, { status, headers: { 'Cache-Control': 'no-store' } }), cookie);

/** `cookie`: the value of `Set-Cookie`, or null for none. */
export function withCookie(answer: Response, cookie: string | null): Response {
  if (cookie !== null) answer.headers.append('Set-Cookie', cookie);
  return answer;
}

/** What the door refused, as the form answers it (../entries/form.ts). */
export const refused = async (
  request: Request,
  site: LiveSite,
  sent: Exclude<DoorResult, { ok: true } | { code: 'confirm'; ticket: string }>,
): Promise<Response> => {
  if (!wantsPage(request)) return doorRefusal(sent);
  return sent.status === 429 ? refusalPage(request, site, 'too_many') : plainAnswer(sent.status);
};

// ---------- the pages ----------

/** A page that is ready but for what it answers. */
export type Draw = (answer: BookingAnswer, status?: number) => Response;

export const drawWith =
  (site: LiveSite, versionId: string, page: Omit<PartPage, 'data'>): Draw =>
  (answer, status = 200) =>
    pageAnswer(
      status,
      drawPart({ ...site, versionId }, { ...page, data: { [BOOKING_ANSWER]: answer } }),
    );

/** The page with the part at this place; null when none stands there. */
export async function pageAt(
  request: Request,
  site: LiveSite,
  place: TicketPlace,
): Promise<Draw | null> {
  const found = await bookingPlace(site, place);
  const words = found && wordsOf(request, found.doc, sentFrom(request, site));
  if (!found || !words) return null;
  const { doc, page, section } = found;
  return drawWith(site, place.versionId, { doc, page, section, language: words.language });
}

/** The page of the site an address of ours carries, or the one at `from`, with its part or ours. */
export async function livePage(
  request: Request,
  site: LiveSite,
  from: string | null,
): Promise<Draw | null> {
  const doc = await keptDoc(site, site.versionId);
  const words = doc && wordsOf(request, doc, from);
  return doc && words
    ? drawWith(site, site.versionId, { ...words, doc, section: anyBooking(words.page) })
    : null;
}
