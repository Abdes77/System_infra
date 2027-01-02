// Free times and the end of a booking, asked of a website by strangers (track TWS2, step S01;
// packages/server/src/sites/booking/): over the real app of `createSiteApp`, as the page's script and as
// a browser without one. First what may never be: that one visitor reads or ends what another has, that
// a cookie, a token or its hash stands where it is kept or told, that one sender uses up the day of a
// site. The door counts in memory here, on a clock the test moves; its tables are the business of
// ../door/ (the drivers of these two addresses in drivers.ts). Companies of this file only.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import en from '../../../../site/locales/en.json' with { type: 'json' };
import sv from '../../../../site/locales/sv.json' with { type: 'json' };
import { bookOffered } from '../../../src/schedule/booking-callers.ts';
import { createSiteApp } from '../../../src/sites/app.ts';
import { TIMES_A_DAY } from '../../../src/sites/booking/ceilings.ts';
import { bookingRoutes } from '../../../src/sites/booking/routes.ts';
import { newBookingCookie, siteToken } from '../../../src/sites/booking/token.ts';
import { type DoorDeps, DoorUnavailable } from '../../../src/sites/door/index.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { scheduleTenant } from '../../schedule/support.ts';
import { env, fakeCounts } from '../door/support.ts';
import { read } from '../entries/form-support.ts';
import { tracesOf } from '../seams-support.ts';
import { ask, headersOf, type Online } from '../serve-support.ts';
import {
  chooseUnpaid,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
} from '../support.ts';
import {
  type BookingSite,
  bookFor,
  bookingCompany,
  bookingSite,
  bookingsIn,
  cookieOf,
  countIn,
  FEATURES,
  keyOf,
  placed,
  placeOf,
  type Sent,
  sendTo,
  ticketFor,
  visitorAt,
  visitorsOffered as visitorsOfferedAt,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PAGE = 'text/html,application/xhtml+xml';
// Monday 3 March 2031, 07:00 in New York. The clock only goes forward: the door remembers by it.
const clock = { at: Date.parse('2031-03-03T12:00:00Z') };
const now = () => clock.at;
const table = { ...fakeCounts(now), down: false, dayDown: false };
/** What was counted for whom, by the key. */
const counted = (piece: string) => table.writes.filter((key) => key.includes(piece));
const door: DoorDeps = {
  env,
  now,
  count: (key, rule) =>
    table.down || (table.dayDown && key.startsWith('booking-day:'))
      ? Promise.reject(new DoorUnavailable('a test'))
      : table.count(key, rule),
};
const reported: string[] = [];
const newApp = () =>
  createSiteApp({
    routes: bookingRoutes({ door }),
    now,
    reportError: (error) => void reported.push(`${error} ${(error as Error).stack}`),
  });
let app: ReturnType<typeof newApp>;

/** One company with two websites, and another company whose website has the id of the first. */
let here: BookingSite;
let second: BookingSite;
let other: BookingSite;
const tenants: string[] = [];
beforeAll(async () => {
  registerSites();
  const company = await bookingCompany();
  const stranger = await bookingCompany();
  tenants.push(company.tenantId, stranger.tenantId);
  here = await bookingSite(company);
  second = await bookingSite(company);
  other = await bookingSite(stranger, { siteId: here.siteId });
  app = newApp();
}, 60_000);
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

let addresses = 0;
/** An address nobody had before, so that no case counts for another. */
const newAddress = (): string => {
  addresses += 1;
  return `10.77.${addresses >> 8}.${addresses & 255}`;
};
const times = (at: Online, sent: Sent = {}, more: Record<string, string> = {}) =>
  sendTo(
    app,
    at,
    '/_s/book/times',
    { ...placed(placeOf(at)), _ticket: ticketFor(at, 'booking-times', door), ...more },
    { ip: newAddress(), ...sent },
  );
const cancel = (at: Online, sent: Sent = {}, more: Record<string, string> = {}) =>
  sendTo(
    app,
    at,
    '/_s/book/cancel',
    { ...placed(placeOf(at)), _ticket: ticketFor(at, 'booking-cancel', door), ...more },
    { ip: newAddress(), ...sent },
  );

interface Times {
  state: string;
  timeZone: string;
  slots: { id: string; label: string; startsAt: string; endsAt: string }[];
  booking?: { bookingId: string; startsAt: string };
}
const json = async (answer: Promise<Response>): Promise<Times> =>
  (await (await answer).json()) as Times;
/** All of an answer that a stranger sees: two of them are the same only to the byte. */
const whole = async (answer: Response) => ({
  status: answer.status,
  headers: headersOf(answer),
  body: await answer.text(),
});
/** A visitor with a booking, at a time nobody else of this file has. */
let hours = 0;
async function visitorWithBooking(at: BookingSite) {
  hours += 1;
  const cookie = newBookingCookie();
  const from = new Date(clock.at + 7 * DAY + hours * 60 * MINUTE);
  return { cookie, bookingId: await bookFor(at, cookie, from, new Date(clock.at)) };
}
const isLive = async (at: BookingSite, bookingId: string) =>
  (await countIn(
    at.t.tenantId,
    `select count(*)::int as n from tenant.schedule_holds
      where tenant_id = $1::uuid and booking_id = $2::uuid and state = 'confirmed'`,
    [at.t.tenantId, bookingId],
  )) === 1;
const visitorsOffered = (tenantId: string) => visitorsOfferedAt(tenantId, new Date(clock.at));
const offerRows = (at: BookingSite, cookie: string) =>
  countIn(
    at.t.tenantId,
    `select count(*)::int as n from tenant.schedule_offers
      where tenant_id = $1::uuid and caller_key = $2`,
    [at.t.tenantId, keyOf(at, cookie)],
  );

describe('what one visitor has', () => {
  it('no other reads: each other cookie gets what a cookie nobody has gets, to the byte', async () => {
    const b = await visitorWithBooking(here);
    expect((await json(times(here, { cookie: b.cookie }))).booking?.bookingId).toBe(b.bookingId);

    const a = await visitorWithBooking(here);
    const own = await json(times(here, { cookie: a.cookie }));
    expect(own).toMatchObject({ state: 'booked', booking: { bookingId: a.bookingId } });
    // The derived token and the hash are what the schedule works with: none of them is a cookie.
    const derived = siteToken(b.cookie, here.siteId);
    for (const at of [here, second, other]) {
      const unknown = await json(times(at, { cookie: newBookingCookie() }));
      expect(unknown.state).toBe('times');
      const cookies = at === here ? [derived] : [b.cookie, derived];
      for (const cookie of cookies) {
        expect(await json(times(at, { cookie }, { booking: b.bookingId }))).toEqual(unknown);
      }
    }
  });

  it('no other ends, by its id, its cookie at another website or its token', async () => {
    const b = await visitorWithBooking(here);
    const a = await visitorWithBooking(here);
    const before = await bookingsIn(here.t.tenantId, 'cancelled');
    const nobody = newBookingCookie();
    for (const at of [here, second, other]) {
      const unknown = await whole(await cancel(at, { cookie: nobody }, { booking: newId() }));
      expect(unknown).toMatchObject({ status: 200, body: '{"state":"nothing"}' });
      const cookies: (string | null)[] = [null, nobody, a.cookie, siteToken(b.cookie, here.siteId)];
      if (at !== here) cookies.push(b.cookie);
      for (const cookie of cookies) {
        const answer = await whole(await cancel(at, { cookie }, { booking: b.bookingId }));
        expect(answer, `${at.host} ${cookie}`).toEqual(unknown);
      }
    }
    expect(await isLive(here, b.bookingId)).toBe(true);
    expect(await isLive(here, a.bookingId)).toBe(true);
    expect(await bookingsIn(here.t.tenantId, 'cancelled')).toBe(before);
    // The control: the same request with the right cookie.
    const mine = cancel(here, { cookie: b.cookie }, { booking: b.bookingId });
    expect(await (await mine).json()).toEqual({ state: 'cancelled' });
    expect(await isLive(here, b.bookingId)).toBe(false);
    expect(await isLive(here, a.bookingId)).toBe(true);
  });

  it('no other books: a time offered to one is offered to nobody else, at no other website', async () => {
    const answer = await times(here);
    const cookie = cookieOf(answer) ?? '';
    const slotId = ((await answer.json()) as Times).slots[5]?.id ?? '';
    const book = (who: ReturnType<typeof visitorAt>) =>
      bookOffered(
        who,
        { slotId, customer: { name: 'Alva Exempel' }, title: 'Visit' },
        new Date(clock.at),
      );
    const not = { status: 'refused', code: 'schedule_slot_not_offered' };
    expect(await book(visitorAt(here, newBookingCookie()))).toEqual(not);
    expect(await book(visitorAt(second, cookie))).toEqual(not);
    expect(await book(visitorAt(other, cookie))).toEqual(not);
    expect(await book({ ...visitorAt(here, cookie), visitorToken: cookie } as never)).toEqual(not);
    expect(await book(visitorAt(here, cookie))).toMatchObject({ status: 'booked' });
  });
});

it('no cookie, token or hash stands in an audit row, an event, the log, an error or another header', async () => {
  const lines: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join(),
      );
    }),
  );
  const seen: string[] = [];
  const see = async (answer: Response, accept = '') => {
    const { 'set-cookie': _, ...headers } = headersOf(answer);
    seen.push(accept, JSON.stringify(headers), await answer.clone().text());
    return answer;
  };
  const cookies: string[] = [];
  try {
    for (const accept of ['application/json', PAGE]) {
      const first = await see(await times(here, { accept }));
      const made = cookieOf(first) ?? '';
      expect(made).toHaveLength(43);
      const held = await visitorWithBooking(here);
      cookies.push(made, held.cookie);
      await see(await times(here, { accept, cookie: made }));
      await see(await times(here, { accept, cookie: held.cookie }));
      table.down = true;
      await times(here, { accept, cookie: held.cookie }).then(see, () => {});
      await cancel(here, { accept, cookie: held.cookie }, { booking: held.bookingId }).then(see);
      table.down = false;
      await see(await cancel(here, { accept, cookie: made }, { booking: held.bookingId }));
      await see(await cancel(here, { accept, cookie: held.cookie }, { booking: held.bookingId }));
    }
  } finally {
    table.down = false;
    for (const spy of spies) spy.mockRestore();
  }
  // The log did get a line: the database that gave no answer.
  expect(lines.join()).toContain('sites.booking.no_answer');
  const told = [await tracesOf(here.t), ...lines, ...reported, ...seen].join('\n');
  expect(told).toContain('schedule.cancel');
  const sha = (text: string, as: 'hex' | 'base64url') =>
    createHash('sha256').update(text).digest(as);
  for (const cookie of cookies) {
    for (const secret of [cookie, siteToken(cookie, here.siteId)]) {
      for (const form of [secret, sha(secret, 'hex'), sha(secret, 'base64url')]) {
        expect(told.includes(form)).toBe(false);
      }
    }
  }
});

describe('the day of a website', () => {
  it('20 asks at once by one address are 20 visitors with one answer each; the next is refused', async () => {
    const at = await bookingSite(here.company);
    const before = await visitorsOffered(at.t.tenantId);
    const ip = newAddress();
    const answers = await Promise.all(Array.from({ length: 20 }, () => times(at, { ip })));
    const cookies = answers.map(cookieOf);
    expect(new Set(cookies).size).toBe(20);
    for (const answer of answers) expect(((await answer.json()) as Times).slots).toHaveLength(12);
    for (const cookie of cookies) expect(await offerRows(at, cookie ?? '')).toBe(12);
    for (const late of await Promise.all(Array.from({ length: 5 }, () => times(at, { ip })))) {
      expect(late.status).toBe(429);
      expect(late.headers.get('x-door')).toBe('too_many');
      expect(cookieOf(late)).toBeNull();
    }
    expect(await visitorsOffered(at.t.tenantId)).toBe(before + 20);
  });

  /** Asks `times` times from each address in turn, slowly enough for the minute of the door. */
  async function asks(at: Online, ips: readonly string[], sent: Sent = {}): Promise<string[]> {
    const states: string[] = [];
    for (const [i, ip] of ips.entries()) {
      if (i % 15 === 14) clock.at += 61_000;
      states.push((await json(times(at, { ...sent, ip }))).state);
    }
    return states;
  }
  const many = (n: number, ip: string) => Array.from({ length: n }, () => ip);

  it('one address gets 60 answers and no more, and everybody else still gets theirs', async () => {
    const at = await bookingSite(here.company);
    const ip = newAddress();
    expect(new Set(await asks(at, many(TIMES_A_DAY.address, ip)))).toEqual(new Set(['times']));
    const before = await visitorsOffered(at.t.tenantId);
    const site = counted('booking-day:site:').length;
    clock.at += 61_000;
    const late = await times(at, { ip });
    expect([late.status, await late.text()]).toEqual([200, '{"state":"call_us"}']);
    expect(cookieOf(late)).toBeNull();
    // Nothing was written, and the number of the site is not touched by who has had his own.
    expect(await visitorsOffered(at.t.tenantId)).toBe(before);
    expect(counted('booking-day:site:')).toHaveLength(site);
    expect((await json(times(at))).state).toBe('times');
    // At another website the address has its own number.
    expect((await json(times(second, { ip }))).state).toBe('times');
    // And the next day, as every address.
    clock.at += DAY;
    expect((await json(times(at, { ip }))).state).toBe('times');
  }, 30_000);

  it('the numbers of IPv6 networks come after that of the address and before that of the site', async () => {
    const at = await bookingSite(here.company);
    const from = table.writes.length;
    expect((await json(times(at, { ip: '2001:db8:7:100::1' }))).state).toBe('times');
    const keys = table.writes.slice(from).filter((key) => key.startsWith('booking-day:'));
    expect(keys.map((key) => key.split(':')[1])).toEqual(['address', 'line', 'block', 'site']);
    // No key holds the address or a network as text.
    for (const key of keys.slice(0, 3)) expect(key).toMatch(/^booking-day:[a-z]+:[0-9a-f]{32}$/);
    expect(new Set(keys.map((key) => key.split(':')[2])).size).toBe(4);
    // Two companies may have a site of the same id: each has a number of its own.
    expect(keys[3]).toContain(`${at.t.tenantId}:${at.siteId}`);

    /** Uses up what is left of a number without asking the website so often. */
    const fill = async (key: string, max: number) => {
      for (let i = 0; i < max; i += 1) await table.count(key, { window: 86_400, max });
    };
    const ceilings = [
      // The same /56, another /64; then the same /48, another /56; then somebody else.
      [keys[1], TIMES_A_DAY.line, '2001:db8:7:101::1', '2001:db8:7:200::1'],
      [keys[2], TIMES_A_DAY.block, '2001:db8:7:300::1', '2001:db8:8::1'],
      [keys[3], TIMES_A_DAY.site, newAddress(), null],
    ] as const;
    for (const [key, max, full, free] of ceilings) {
      await fill(key as string, max);
      expect(await json(times(at, { ip: full })), key).toEqual({ state: 'call_us' });
      if (free !== null) expect((await json(times(at, { ip: free }))).state, key).toBe('times');
    }
    expect(TIMES_A_DAY).toEqual({ address: 60, line: 120, block: 300, site: 2_000 });
  });

  it('a visitor who has a booking is not counted, and sees it when the day is over for him', async () => {
    const at = await bookingSite(here.company);
    const { cookie, bookingId } = await visitorWithBooking(at);
    const from = table.writes.length;
    const ip = newAddress();
    expect(await json(times(at, { cookie, ip }))).toMatchObject({ state: 'booked' });
    expect(table.writes.slice(from).filter((key) => key.startsWith('booking-day:'))).toEqual([]);
    const states = await asks(at, many(TIMES_A_DAY.address + 1, ip), {
      cookie: newBookingCookie(),
    });
    expect(states.at(-1)).toBe('call_us');
    const booked = await json(times(at, { cookie, ip: newAddress() }));
    expect(booked.booking?.bookingId).toBe(bookingId);
  }, 30_000);
});

describe('free times', () => {
  it('are 12 of the next 31 days, kept for a visitor who gets his cookie with them', async () => {
    const before = await visitorsOffered(here.t.tenantId);
    const answer = await times(here);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    const cookie = cookieOf(answer) ?? '';
    expect(answer.headers.get('set-cookie')?.split('; ').slice(1).sort()).toEqual([
      ...['HttpOnly', 'Max-Age=86400', 'Path=/', 'SameSite=Lax', 'Secure'],
    ]);
    const { state, timeZone, slots, ...rest } = (await answer.json()) as Times;
    expect({ state, timeZone, rest }).toEqual({
      ...{ state: 'times', timeZone: 'America/New_York', rest: {} },
    });
    expect(slots).toHaveLength(12);
    for (const { startsAt } of slots) {
      expect(Date.parse(startsAt)).toBeGreaterThan(clock.at);
      expect(Date.parse(startsAt)).toBeLessThan(clock.at + 31 * DAY);
    }
    expect(await offerRows(here, cookie)).toBe(12);
    expect(await visitorsOffered(here.t.tenantId)).toBe(before + 1);

    // Asked again he is the same visitor; his cookie lasts as long as what was offered last.
    const again = await times(here, { cookie });
    expect(cookieOf(again)).toBe(cookie);
    expect(((await again.json()) as Times).slots).toEqual(slots);
    expect(await visitorsOffered(here.t.tenantId)).toBe(before + 1);
    // One we did not make is none.
    const odd = cookieOf(await times(here, { cookie: 'x'.repeat(42) }));
    expect(odd).toHaveLength(43);
  });

  it('begin on the day that is asked for; anything that is no day to come is not read', async () => {
    const plain = await json(times(here));
    const first = async (from: string) =>
      (await json(times(here, {}, { from }))).slots?.[0]?.startsAt;
    const day = (ahead: number) => new Date(clock.at + ahead * DAY).toISOString().slice(0, 10);
    const later = (await first(day(20))) ?? '';
    // Midnight in New York, not in UTC.
    expect(Date.parse(later)).toBeGreaterThanOrEqual(Date.parse(`${day(20)}T04:00:00Z`));
    expect(Date.parse(later)).toBeLessThan(Date.parse(`${day(24)}T00:00:00Z`));
    for (const from of [
      ...[day(-1), day(0), '2020-01-01', '0000-00-00', '2031-02-30', '2031-13-01'],
      ...['0000-01-01', '0001-01-01'],
      ...['', 'tomorrow', '20310401', `${day(20)}T09:00`, ` ${day(20)}`, '9999-12-31', '-1'],
    ]) {
      expect(await first(from), from).toBe(plain.slots[0]?.startsAt);
    }
    const twice = new URLSearchParams([
      ...Object.entries({
        ...placed(placeOf(here)),
        _ticket: ticketFor(here, 'booking-times', door),
      }),
      ...[
        ['from', day(20)],
        ['from', day(21)],
      ],
    ]);
    const answer = await ask(app, `https://${here.host}/_s/book/times`, {
      method: 'POST',
      headers: {
        ...{ origin: `https://${here.host}`, accept: 'application/json' },
        ...{ 'x-forwarded-for': newAddress() },
      },
      body: twice,
    });
    expect(((await answer.json()) as Times).slots).toEqual(plain.slots);
    // A day after the last that can be booked has none, and says so without a cookie.
    const none = await times(here, {}, { from: day(300) });
    expect(cookieOf(none)).toBeNull();
    expect(await none.json()).toEqual({ state: 'none' });
    expect(await json(times(here, {}, { from: '8999-12-31' }))).toEqual({ state: 'none' });
  });

  it('are offered only from a place where the website shows the part', async () => {
    const draft = newId();
    const wrong = [
      placeOf(second),
      placeOf(other),
      placeOf(here, { versionId: draft }),
      placeOf(here, { pageKey: 'home' }),
      placeOf(here, { sectionId: 'contact-form' }),
      placeOf(here, { sectionId: 'nowhere' }),
    ];
    const before = await visitorsOffered(here.t.tenantId);
    for (const accept of ['application/json', PAGE]) {
      for (const place of wrong) {
        const ticket = ticketFor(here, 'booking-times', door, place);
        const answer = await times(here, { accept }, { ...placed(place), _ticket: ticket });
        expect([answer.status, await answer.text()], JSON.stringify(place)).toEqual([404, '404']);
        expect(cookieOf(answer)).toBeNull();
      }
    }
    expect(await visitorsOffered(here.t.tenantId)).toBe(before);
  });

  it('are not there without the schedule, and nothing is written', async () => {
    const t = { tenantId: here.t.tenantId };
    const before = await visitorsOffered(t.tenantId);
    await setFeatures(t.tenantId, { 'schedule.core': false });
    try {
      app = newApp();
      const answer = await times(here);
      expect(await answer.json()).toEqual({ state: 'closed' });
      expect(cookieOf(answer)).toBeNull();
      // The page shows the other ways in place of the button, and so does the one that answers.
      const shown = read(await (await ask(app, `https://${here.host}/kontakt`)).text());
      expect(shown.text).toContain(sv['booking.closed']);
      expect(shown.html).not.toContain('/_s/book/times');
      const first = await times(here, { accept: PAGE }, { _ticket: '' });
      const page = read(await first.text());
      expect(page.text).toContain(sv['booking.closed']);
      expect(page.form).toBeNull();
    } finally {
      await setFeatures(t.tenantId, { 'schedule.core': true });
      app = newApp();
    }
    // The feature is there, and nobody has set the schedule up.
    const bare = await scheduleTenant('sitebare', { bind: false });
    tenants.push(bare.tenantId);
    await setFeatures(bare.tenantId, FEATURES);
    const unset = await bookingSite(bare);
    expect(await json(times(unset))).toEqual({ state: 'closed' });
    expect(await json(times(unset, { cookie: newBookingCookie() }))).toEqual({ state: 'closed' });
    expect(await visitorsOffered(t.tenantId)).toBe(before);
  });

  it('are a 404 on a website without the feature', async () => {
    await setFeatures(other.t.tenantId, { 'sites.booking': false });
    try {
      app = newApp();
      expect((await times(other)).status).toBe(404);
      expect((await cancel(other)).status).toBe(404);
    } finally {
      await setFeatures(other.t.tenantId, { 'sites.booking': true });
      app = newApp();
    }
  });
});

describe('the end of a booking', () => {
  it('needs the id of that booking; without one, or with a wrong one, nothing ends', async () => {
    const { cookie, bookingId } = await visitorWithBooking(here);
    const unknown = await whole(await cancel(here, { cookie }, { booking: newId() }));
    expect(unknown.body).toBe('{"state":"nothing"}');
    expect(await whole(await cancel(here, { cookie }))).toEqual(unknown);
    for (const booking of ['', 'x', '*', `${bookingId} `, bookingId.slice(1), 'x'.repeat(5_000)]) {
      expect(await whole(await cancel(here, { cookie }, { booking })), booking).toEqual(unknown);
    }
    expect(await isLive(here, bookingId)).toBe(true);
  });

  it('sent twice ends it once, also at the same moment, and leaves a newer one alone', async () => {
    const { cookie, bookingId } = await visitorWithBooking(here);
    const before = await bookingsIn(here.t.tenantId, 'cancelled');
    const states = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const answer = await cancel(here, { cookie }, { booking: bookingId });
        expect(answer.status).toBe(200);
        return ((await answer.json()) as Times).state;
      }),
    );
    expect(states).toContain('cancelled');
    expect(states.filter((state) => state !== 'cancelled' && state !== 'nothing')).toEqual([]);
    expect(await bookingsIn(here.t.tenantId, 'cancelled')).toBe(before + 1);

    const newer = await bookFor(here, cookie, new Date(clock.at + 40 * DAY), new Date(clock.at));
    const late = cancel(here, { cookie }, { booking: bookingId });
    expect(await (await late).json()).toEqual({ state: 'nothing' });
    expect(await isLive(here, newer)).toBe(true);
    // And with the cookie of then there are times again once it is over.
    await cancel(here, { cookie }, { booking: newer });
    expect((await json(times(here, { cookie }))).state).toBe('times');
  });

  it('goes on when the page has become another', async () => {
    const at = await bookingSite(here.company, {
      change: (doc) => {
        for (const page of doc.pages) {
          page.sections = page.sections.filter(({ part }) => part !== 'booking');
        }
      },
    });
    for (const accept of ['application/json', PAGE]) {
      const { cookie, bookingId } = await visitorWithBooking(at);
      const answer = await cancel(at, { cookie, accept }, { booking: bookingId });
      expect(answer.status).toBe(200);
      expect(await answer.text()).toContain(
        accept === PAGE ? sv['booking.cancelled'] : 'cancelled',
      );
      expect(await isLive(at, bookingId)).toBe(false);
      expect((await times(at, { accept })).status).toBe(404);
    }
  });

  it('goes on while the company does not pay; new times are not given', async () => {
    const { tenantId } = other.t;
    const held = [];
    for (let i = 0; i < 4; i += 1) held.push(await visitorWithBooking(other));
    const before = await visitorsOffered(tenantId);
    const stages = [
      // `restricted`: the site is a presentation. `shut`, kept by staff: it is only looked at.
      { days: 15, choice: 'presentation', refused: { state: 'closed' }, status: 200 },
      { days: 31, choice: 'keep', refused: { code: 'site_presentation_only' }, status: 403 },
    ];
    try {
      for (const { days, choice, refused, status } of stages) {
        await chooseUnpaid(tenantId, choice);
        await setOverdue(tenantId, days);
        app = newApp();
        const one = held.pop() as (typeof held)[number];
        for (const cookie of [null, one.cookie]) {
          const answer = await times(other, { cookie });
          expect([answer.status, await answer.json()]).toEqual([status, refused]);
          expect(cookieOf(answer)).toBeNull();
        }
        const shown = read(await (await ask(app, `https://${other.host}/kontakt`)).text());
        expect(shown.text).toContain(sv['booking.closed']);
        expect(shown.html).not.toContain('/_s/book/times');
        const ended = await cancel(other, { cookie: one.cookie }, { booking: one.bookingId });
        expect(await ended.json()).toEqual({ state: 'cancelled' });
        const two = held.pop() as (typeof held)[number];
        const page = await cancel(
          other,
          { cookie: two.cookie, accept: PAGE },
          { booking: two.bookingId },
        );
        expect(read(await page.text()).text).toContain(sv['booking.cancelled']);
      }
    } finally {
      await setOverdue(tenantId, null);
      await chooseUnpaid(tenantId, undefined);
      app = newApp();
    }
    expect(await visitorsOffered(tenantId)).toBe(before);
    expect(await bookingsIn(tenantId, 'cancelled')).toBeGreaterThanOrEqual(4);
  });
});

describe('a person without script', () => {
  /** Presses the button of a page that answered, as its browser does. */
  const press = async (answer: Response, sent: Sent = {}) => {
    const { form, text } = read(await answer.text());
    if (!form) throw new Error(`nothing to press in: ${text}`);
    const { pathname, search } = new URL(form.action ?? '', `https://${here.host}`);
    const headers = { referer: `https://${here.host}${pathname}${search}` };
    const more = { query: search, accept: PAGE, ip: newAddress(), headers };
    return {
      path: pathname,
      answer: sendTo(app, here, pathname, form.fields, { ...more, ...sent }),
    };
  };

  it('asks for times from the page, presses once more, and reads them in the language of the page', async () => {
    const shown = read(await (await ask(app, `https://${here.host}/en/kontakt`)).text());
    const html = shown.html.slice(shown.html.indexOf('part-booking'));
    const { form } = read(html);
    expect(form?.action).toBe('/_s/book/times');
    expect(form?.fields).toEqual(placed(placeOf(here)));
    const referer = { referer: `https://${here.host}/en/kontakt` };
    const first = await sendTo(app, here, '/_s/book/times', form?.fields ?? {}, {
      ...{ accept: PAGE, ip: newAddress(), headers: referer },
    });
    expect([first.status, cookieOf(first)]).toEqual([200, null]);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(await first.clone().text()).toContain(en['booking.again']);
    clock.at += 3_000;
    const answer = await (await press(first)).answer;
    const cookie = cookieOf(answer) ?? '';
    expect(await offerRows(here, cookie)).toBe(12);
    const page = await answer.text();
    expect(page.match(/<time /g)).toHaveLength(12);
    expect(page).toContain('America/New_York');
    expect(page).toContain('Visit to take measurements');
    expect(answer.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  it('sees the booking he has, and ends it with one press', async () => {
    const { cookie, bookingId } = await visitorWithBooking(here);
    const has = await times(here, { cookie, accept: PAGE });
    expect(cookieOf(has)).toBeNull();
    clock.at += 3_000;
    const pressed = await press(has, { cookie });
    expect(pressed.path).toBe('/_s/book/cancel');
    expect(read(await (await pressed.answer).text()).text).toContain(sv['booking.cancelled']);
    expect(await isLive(here, bookingId)).toBe(false);
  });

  it('is asked once more where his ticket is too new, with the booking he named and no other word', async () => {
    const { cookie, bookingId } = await visitorWithBooking(here);
    const sent = { ...{ cookie, accept: PAGE }, headers: {} };
    const asked = await cancel(here, sent, { booking: bookingId, _ticket: '' });
    expect(await isLive(here, bookingId)).toBe(true);
    const { form } = read(await asked.clone().text());
    expect(form?.fields).toMatchObject({ booking: bookingId });
    clock.at += 3_000;
    await (await press(asked, { cookie })).answer;
    expect(await isLive(here, bookingId)).toBe(false);
    const odd = await cancel(here, sent, { booking: '"><b>zq7</b>', _ticket: '' });
    expect(await odd.text()).not.toContain('zq7');
  });
});

describe('a database that gives no answer', () => {
  it('is never an answer about a booking, and nothing is written', async () => {
    const { cookie, bookingId } = await visitorWithBooking(here);
    const before = await visitorsOffered(here.t.tenantId);
    table.down = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const send of [
        (sent: Sent) => times(here, sent),
        (sent: Sent) => cancel(here, { cookie, ...sent }, { booking: bookingId }),
      ]) {
        const answer = await send({});
        expect([answer.status, await answer.text()]).toEqual([503, '503']);
        // Without `x-door` the script keeps its ticket and asks to press again.
        expect(answer.headers.has('x-door')).toBe(false);
        expect(cookieOf(answer)).toBeNull();
        const page = await send({ accept: PAGE });
        expect(page.status).toBe(503);
        expect(await page.text()).toContain('Inget svar kom');
      }
    } finally {
      table.down = false;
      log.mockRestore();
    }
    expect(await isLive(here, bookingId)).toBe(true);
    expect(await visitorsOffered(here.t.tenantId)).toBe(before);
  });
});

it('times that cannot be counted for the day are not offered, though the door let the sending through', async () => {
  const before = await visitorsOffered(here.t.tenantId);
  table.dayDown = true;
  try {
    const answer = await times(here);
    expect([answer.status, await answer.text(), cookieOf(answer)]).toEqual([503, '503', null]);
  } finally {
    table.dayDown = false;
  }
  expect(await visitorsOffered(here.t.tenantId)).toBe(before);
});

it('the door stands before both: another origin, a full trap and no place are refused', async () => {
  const { cookie, bookingId } = await visitorWithBooking(here);
  for (const send of [times, cancel]) {
    const more = { booking: bookingId };
    const evil = { cookie, headers: { origin: 'https://evil.example.test' } };
    expect((await send(here, evil, more)).status).toBe(403);
    expect((await send(here, { cookie }, { ...more, _more: 'x' })).status).toBe(403);
    expect((await send(here, { cookie }, { ...more, _ticket: '', _page: '' })).status).toBe(403);
    // A ticket of the one address opens the other as little as none does.
    const name = send === times ? 'booking-cancel' : 'booking-times';
    const foreign = await send(here, { cookie }, { ...more, _ticket: ticketFor(here, name, door) });
    expect(await foreign.json()).toMatchObject({ code: 'confirm', repeat: false });
  }
  expect(await isLive(here, bookingId)).toBe(true);
});
