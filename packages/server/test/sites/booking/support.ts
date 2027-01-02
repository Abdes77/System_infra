// What the tests of the bookings on a website (track TWS2) share: a company with a schedule and a
// website online whose contact page shows the part `booking`, a visitor's browser, and a booking made
// for the one who holds a cookie. Everybody here is made up, under `.example.test`.
import { getTenantDb, type TestTenant } from '@erp/db';
import { withTenantConn } from '@erp/db/testing';
import type { SiteDoc } from '@erp/site';
import { portalTokenHash } from '../../../src/portal/session.ts';
import {
  type BookingCaller,
  bookOffered,
  offerTimes,
} from '../../../src/schedule/booking-callers.ts';
import { readTenantValues, setTenantValue } from '../../../src/settings-module/store.ts';
import { siteToken } from '../../../src/sites/booking/token.ts';
import type { DoorDeps, TicketPlace } from '../../../src/sites/door/index.ts';
import {
  type ScheduleTenant,
  scheduleTenant,
  setRules,
  testRules,
} from '../../schedule/support.ts';
import { ticketOf } from '../door/support.ts';
import { ask, example, type Online, onlineSite } from '../serve-support.ts';
import { setFeatures } from '../support.ts';

export const COOKIE = '__Host-vs_b';
/** Where the booking of the example `craftsman` stands. */
export const BOOKING = { pageKey: 'contact', sectionId: 'contact-booking' };
export const FEATURES = { 'sites.core': true, 'sites.booking': true, 'schedule.core': true };

export interface BookingSite extends Online {
  company: ScheduleTenant;
}

/** A company with times on every working day, in New York, for the next 60 days. */
export async function bookingCompany(
  hours: Parameters<typeof testRules>[1] = { open: '09:00', close: '17:00' },
): Promise<ScheduleTenant> {
  const company = await scheduleTenant('sitebook');
  await setRules(company, testRules({ maxDaysAhead: 60 }, hours));
  await setFeatures(company.tenantId, FEATURES);
  return company;
}

/** A website of the company online; `change` edits its document first. */
export async function bookingSite(
  company: ScheduleTenant,
  { siteId, change }: { siteId?: string; change?: (doc: SiteDoc) => void } = {},
): Promise<BookingSite> {
  const doc = example('craftsman');
  change?.(doc);
  // Nothing here asks for its workspace address: a website has names of its own.
  const t = { tenantId: company.tenantId, target: 'tenant' } as TestTenant;
  const online = await onlineSite(doc, siteId === undefined ? { t } : { t, siteId });
  return { ...online, company };
}

export const placeOf = (at: Online, over: Partial<TicketPlace> = {}): TicketPlace => ({
  versionId: at.versionId,
  ...BOOKING,
  ...over,
});
export const placed = ({ versionId, pageKey, sectionId }: TicketPlace): Record<string, string> => ({
  _version: versionId,
  _page: pageKey,
  _section: sectionId,
  _more: '',
});
export const refOf = (at: Online) => ({
  tenantId: at.t.tenantId,
  siteId: at.siteId,
  host: at.host,
});
/** A ticket the page's script fetched a while ago. */
export const ticketFor = (
  at: Online,
  name: 'booking' | 'booking-times' | 'booking-cancel',
  deps: DoorDeps,
  place = placeOf(at),
): string => ticketOf(refOf(at), { name }, deps, 5_000, place);

export interface Sent {
  cookie?: string | null;
  ip?: string;
  accept?: string;
  query?: string;
  headers?: Record<string, string>;
}
/** Sends fields to an address of the site, as its page does. */
export const sendTo = (
  app: Parameters<typeof ask>[0],
  at: Pick<Online, 'host'>,
  path: string,
  fields: Record<string, string>,
  {
    cookie = null,
    ip = '203.0.113.9',
    accept = 'application/json',
    query = '',
    headers,
  }: Sent = {},
): Promise<Response> =>
  ask(app, `https://${at.host}${path}${query}`, {
    method: 'POST',
    headers: {
      accept,
      origin: `https://${at.host}`,
      referer: `https://${at.host}/kontakt`,
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': ip,
      ...(cookie === null ? {} : { cookie: `${COOKIE}=${cookie}` }),
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });

/** The cookie an answer sets, without its flags; null without one. */
export const cookieOf = (answer: Response): string | null =>
  /^__Host-vs_b=([^;]*)/.exec(answer.headers.get('set-cookie') ?? '')?.[1] ?? null;

/** Who holds `cookie`, as the schedule knows him at this site. */
export const visitorAt = (at: BookingSite, cookie: string): BookingCaller => ({
  kind: 'website_visitor',
  db: at.company.db,
  features: ['schedule.core'],
  visitorToken: siteToken(cookie, at.siteId),
});
/** What the schedule keeps of him. */
export const keyOf = (at: Online, cookie: string): string =>
  portalTokenHash(siteToken(cookie, at.siteId));

/** Books the first free time from `from` on for who holds `cookie`; the id of the booking. */
export async function bookFor(
  at: BookingSite,
  cookie: string,
  from: Date,
  now: Date,
): Promise<string> {
  const caller = visitorAt(at, cookie);
  const offered = await offerTimes(caller, { count: 1, from }, now);
  const slotId = offered.status === 'offered' ? offered.slots[0]?.id : undefined;
  if (slotId === undefined) throw new Error(`nothing offered: ${JSON.stringify(offered)}`);
  const customer = { name: 'Alva Exempel', email: 'alva@home.example.test' };
  const booked = await bookOffered(caller, { slotId, customer, title: 'Visit' }, now);
  if (booked.status !== 'booked') throw new Error(`not booked: ${booked.code}`);
  return booked.booking.bookingId;
}

/** Somebody nobody else in this process is. */
let people = 0;
export const somebody = (): { name: string; email: string; phone: string } => {
  people += 1;
  const phone = `+4670${3_000_000 + people}`;
  return { name: 'Alva Exempel', email: `alva-${people}@home.example.test`, phone };
};

/** Offers a visitor times from `from` on, as the website does, and gives the first `count`. */
export async function offeredTo(
  at: BookingSite,
  cookie: string,
  from: Date,
  now: Date,
  count = 1,
): Promise<string[]> {
  const offered = await offerTimes(visitorAt(at, cookie), { count, from }, now);
  if (offered.status !== 'offered') throw new Error(`nothing offered: ${offered.code}`);
  return offered.slots.map(({ id }) => id);
}

/** How many bookings a day the websites of this company take, as it sets it itself. */
export async function setPerDay(tenantId: string, value: number): Promise<void> {
  const db = getTenantDb(tenantId);
  const row = (await readTenantValues(db, 'sites')).find(({ key }) => key === 'booking.per_day');
  await setTenantValue(
    db,
    { userId: null, staffId: null, requestId: 'test-booking' },
    { module: 'sites', key: 'booking.per_day', value, expectedVersion: row?.version ?? null },
  );
}

/** One number the tenant's tables answer. */
export const countIn = (tenantId: string, text: string, params: unknown[] = []): Promise<number> =>
  withTenantConn('migrator', 'tenant', tenantId, async (c) => {
    const [row] = await c.query<{ n: number }>(text, params);
    return row?.n ?? 0;
  });
/**
 * How many visitors have times offered that can still be booked at `at`. Older ones are not counted: each
 * write of an offer deletes some of them, so their number says nothing.
 */
export const visitorsOffered = (tenantId: string, at = new Date()): Promise<number> =>
  countIn(
    tenantId,
    `select count(distinct caller_key)::int as n from tenant.schedule_offers
      where tenant_id = $1::uuid and caller_kind = 'website_visitor'
        and expires_at > $2::timestamptz`,
    [tenantId, at.toISOString()],
  );
export const bookingsIn = (tenantId: string, state: 'confirmed' | 'cancelled'): Promise<number> =>
  countIn(
    tenantId,
    `select count(*)::int as n from tenant.schedule_holds
      where tenant_id = $1::uuid and state = $2`,
    [tenantId, state],
  );
