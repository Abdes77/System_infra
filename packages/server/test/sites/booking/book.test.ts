// A booking on a website (track TWS2, step S02; packages/server/src/sites/booking/book.ts), over the real
// app of `createSiteApp`: what may never be first. Two visitors with one time, a booking made twice or
// after it was cancelled, a booking without an entry, a time taken for somebody else. A process that dies
// is one that makes no further statement: the change after which it dies never comes back (`db.dieAt`).
// The door counts in memory on a clock the test moves; its tables are the business of ../door/ (the driver
// `booking`). The numbers of a day are in per-day.test.ts. Companies of this file only.
import { AUDIT_LOG_SOURCE, ForbiddenError, ValidationError } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../site/locales/en.json' with { type: 'json' };
import sv from '../../../../site/locales/sv.json' with { type: 'json' };
import { setRecordRoomLimits } from '../../../src/limits/record-room.ts';
import { createSiteApp } from '../../../src/sites/app.ts';
import { forgetBookingDays } from '../../../src/sites/booking/ceilings.ts';
import { bookingRoutes } from '../../../src/sites/booking/routes.ts';
import { newBookingCookie, siteToken } from '../../../src/sites/booking/token.ts';
import type { DoorDeps } from '../../../src/sites/door/index.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { asMigrator, BOOKING as BOOKING_TYPE } from '../../schedule/support.ts';
import { env, fakeCounts } from '../door/support.ts';
import { read, siteEntriesOf } from '../entries/form-support.ts';
import { outcomesOf, tracesOf } from '../seams-support.ts';
import { ask, headersOf } from '../serve-support.ts';
import { removeSiteNames, setFeatures } from '../support.ts';
import {
  type BookingSite,
  bookingCompany,
  bookingSite,
  cookieOf,
  keyOf,
  offeredTo,
  placed,
  placeOf,
  type Sent,
  sendTo,
  setPerDay,
  somebody,
  ticketFor,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What becomes of a change by the name of its action, once: then everything is as before. */
const db = vi.hoisted(() => ({
  /** The process ends before or after this change: nobody hears of it again. */
  dieAt: null as { action: string; when: 'before' | 'after' } | null,
  died: () => {},
  /** The change is refused with this error. */
  refuse: null as { action: string; error: Error } | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  const dead = async () => {
    db.dieAt = null;
    db.died();
    await new Promise(() => {});
  };
  return {
    ...original,
    commitChange: async (...args: Parameters<typeof original.commitChange>) => {
      const { action } = args[1];
      if (db.refuse?.action === action) {
        const { error } = db.refuse;
        db.refuse = null;
        throw error;
      }
      if (db.dieAt?.action === action && db.dieAt.when === 'before') await dead();
      const done = await original.commitChange(...args);
      if (db.dieAt?.action === action) await dead();
      return done;
    },
  };
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PAGE = 'text/html,application/xhtml+xml';
// Monday 3 March 2031, 07:00 in New York. The clock only goes forward: the door remembers by it.
const clock = { at: Date.parse('2031-03-03T12:00:00Z') };
const now = () => clock.at;
const table = { ...fakeCounts(now), onCount: (_key: string) => {} };
const door: DoorDeps = {
  env,
  now,
  count: async (key, rule) => {
    table.onCount(key);
    return table.count(key, rule);
  },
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
  forgetBookingDays();
  const company = await bookingCompany();
  const stranger = await bookingCompany();
  for (const { tenantId } of [company, stranger]) {
    tenants.push(tenantId);
    await setFeatures(tenantId, { 'sites.forms': true });
    await setPerDay(tenantId, 500);
  }
  here = await bookingSite(company);
  second = await bookingSite(company);
  other = await bookingSite(stranger, { siteId: here.siteId });
  app = newApp();
}, 60_000);
// Each case has an hour of its own at the door, whose numbers are not what is asked here.
beforeEach(() => {
  clock.at += 61 * MINUTE;
});
afterEach(() => {
  Object.assign(db, { dieAt: null, refuse: null });
  table.onCount = () => {};
});
afterAll(async () => {
  await removeSiteNames();
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

let addresses = 0;
/** An address nobody had before, so that no case counts for another. */
const newAddress = (): string => {
  addresses += 1;
  return `10.78.${addresses >> 8}.${addresses & 255}`;
};

type Fields = Record<string, string>;
let hours = 0;
/** A visitor who was offered a time nobody else of this file has, and what he sends to book it. */
async function visitor(at: BookingSite, over: Fields = {}) {
  hours += 1;
  const cookie = newBookingCookie();
  const from = new Date(clock.at + 2 * DAY + hours * HOUR);
  const [slot = ''] = await offeredTo(at, cookie, from, new Date(clock.at));
  const fields: Fields = { ...sending(at), ...somebody(), note: '', slot, ...over };
  return { cookie, slot, fields };
}
/** The fields of the door, with a ticket of its own. */
const sending = (at: BookingSite): Fields => ({
  ...placed(placeOf(at)),
  _ticket: ticketFor(at, 'booking', door),
});
const book = (at: BookingSite, fields: Fields, sent: Sent = {}) =>
  sendTo(app, at, '/_s/book', fields, { ip: newAddress(), ...sent });
const cancel = (at: BookingSite, cookie: string, booking: string) =>
  sendTo(
    app,
    at,
    '/_s/book/cancel',
    { ...placed(placeOf(at)), _ticket: ticketFor(at, 'booking-cancel', door), booking },
    { ip: newAddress(), cookie },
  );

interface Answer {
  state: string;
  timeZone?: string;
  booking?: { bookingId: string; startsAt: string; endsAt: string; label: string };
  slots?: { id: string; startsAt: string }[];
  errors?: { field: string; code: string }[];
}
const json = async (answer: Promise<Response>): Promise<Answer> =>
  (await (await answer).json()) as Answer;

interface Hold {
  booking_id: string;
  state: string;
  command_id: string;
  starts_at: Date;
}
const holdsFor = (at: BookingSite, cookie: string): Promise<Hold[]> =>
  asMigrator<Hold>(
    at.t.tenantId,
    `select booking_id, state, command_id, starts_at from tenant.schedule_holds
      where tenant_id = $1::uuid and caller_key = $2 order by created_at`,
    [at.t.tenantId, keyOf(at, cookie)],
  );
const entriesWith = async (at: BookingSite, email = '') =>
  (await siteEntriesOf(at)).filter(({ answers }) => answers?.person.email === email);
const outcomesFor = async (at: BookingSite, bookingId: string) =>
  (await outcomesOf(at.t)).filter(({ source_id }) => source_id === bookingId);
const nothingNew = async (at: BookingSite) => ({
  entries: (await siteEntriesOf(at)).length,
  holds: (await asMigrator(at.t.tenantId, 'select 1 from tenant.schedule_holds')).length,
  outcomes: (await outcomesOf(at.t)).length,
});

/** One entry, released, one booking that lives and one outcome, all of them of each other. */
async function expectOne(at: BookingSite, who: { cookie: string; fields: Fields; slot: string }) {
  const [entry, ...entries] = await entriesWith(at, who.fields.email);
  const [hold, ...holds] = await holdsFor(at, who.cookie);
  expect([entries, holds]).toEqual([[], []]);
  expect(hold).toMatchObject({ state: 'confirmed', command_id: entry?.id });
  const [outcome, ...outcomes] = await outcomesFor(at, hold?.booking_id ?? '');
  expect(outcomes).toEqual([]);
  expect(outcome).toMatchObject({
    site_id: at.siteId,
    version_id: at.versionId,
    page_key: 'contact',
    section_id: 'contact-booking',
    via: 'booking',
    kind: 'booking',
    type_id: BOOKING_TYPE,
    record_id: hold?.booking_id,
    state: 'counted',
  });
  expect(entry).toMatchObject({
    kind: 'booking',
    state: 'received',
    suspect: false,
    outcome_id: outcome?.id,
    reference: `${who.slot} ${keyOf(at, who.cookie)}`,
  });
  return { entry, hold, outcome };
}

/** The whole row of a booking's record. */
const recordOf = async (bookingId = ''): Promise<string> => {
  const [row] = await asMigrator<{ row: string }>(
    here.t.tenantId,
    'select to_jsonb(r)::text as row from tenant.records_v2 r where r.id = $1::uuid',
    [bookingId],
  );
  return row?.row ?? '';
};

describe('one time', () => {
  it('is booked by one of ten visitors; the nine others get new times and nothing of the one', async () => {
    const ten = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const cookie = newBookingCookie();
        const from = new Date(clock.at + 20 * DAY);
        const [slot = ''] = await offeredTo(here, cookie, from, new Date(clock.at));
        return { cookie, slot, fields: { ...sending(here), ...somebody(), slot } };
      }),
    );
    const [{ slot }] = ten as [(typeof ten)[number]];
    expect(new Set(ten.map((one) => one.slot))).toEqual(new Set([slot]));
    const answers = await Promise.all(
      ten.map(({ fields, cookie }) => book(here, fields, { cookie })),
    );
    const said = await Promise.all(answers.map(async (one) => (await one.json()) as Answer));
    const states = said.map(({ state }) => state);
    expect(states.toSorted()).toEqual(['booked', ...Array.from({ length: 9 }, () => 'taken')]);
    for (const [i, answer] of said.entries()) {
      const one = ten[i] as (typeof ten)[number];
      if (answer.state === 'booked') {
        await expectOne(here, one);
        continue;
      }
      expect(Object.keys(answer).toSorted()).toEqual(['slots', 'state', 'timeZone']);
      expect(answer.slots).toHaveLength(12);
      expect(answer.slots?.map(({ id }) => id)).not.toContain(slot);
      expect(cookieOf(answers[i] as Response)).toBe(one.cookie);
      const [entry] = await entriesWith(here, one.fields.email);
      expect(entry?.state).toBe('failed');
      expect(['schedule_slot_taken', 'schedule_slot_unavailable']).toContain(entry?.error_code);
      expect(await holdsFor(here, one.cookie)).toEqual([]);
    }
    // One of the nine takes one of the times he was given.
    const lost = states.indexOf('taken');
    const { cookie } = ten[lost] as (typeof ten)[number];
    const again = { ...sending(here), ...somebody(), slot: said[lost]?.slots?.[3]?.id ?? '' };
    expect((await json(book(here, again, { cookie }))).state).toBe('booked');
  }, 30_000);

  it('is answered with the booking, its zone and a cookie that lives until it is over', async () => {
    const one = await visitor(here, { note: 'The gate is open.\r\nRing twice.' });
    const answer = await book(here, one.fields, { cookie: one.cookie });
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    const { entry, hold } = await expectOne(here, one);
    const said = (await answer.clone().json()) as Answer;
    const startsAt = `${one.slot.slice(0, -1)}:00.000Z`;
    const endsAt = new Date(Date.parse(startsAt) + 30 * MINUTE).toISOString();
    expect(said).toEqual({
      state: 'booked',
      timeZone: 'America/New_York',
      booking: { bookingId: hold?.booking_id, startsAt, endsAt, label: expect.any(String) },
    });
    // No id but the booking's own, and no person.
    const text = await answer.text();
    for (const not of [entry?.id, one.fields.email, one.fields.name, keyOf(here, one.cookie)]) {
      expect(text).not.toContain(not);
    }
    expect(cookieOf(answer)).toBe(one.cookie);
    const seconds = /Max-Age=(\d+)/.exec(answer.headers.get('set-cookie') ?? '')?.[1];
    expect(Number(seconds)).toBe((Date.parse(endsAt) - clock.at) / 1000);

    const record = await recordOf(hold?.booking_id);
    for (const value of ['Hembesök med måttagning', 'The gate is open.\nRing twice.']) {
      expect(record).toContain(JSON.stringify(value));
    }
    expect(record).toContain(one.fields.email);
  });

  it('has the name the section gives it in the language of the page', async () => {
    const title = async (referer: string) => {
      const one = await visitor(here);
      const headers = { referer: `https://${here.host}${referer}` };
      await book(here, one.fields, { cookie: one.cookie, headers });
      const [hold] = await holdsFor(here, one.cookie);
      return recordOf(hold?.booking_id);
    };
    expect(await title('/en/kontakt')).toContain('Visit to take measurements');
    expect(await title('/kontakt')).toContain('Hembesök med måttagning');
  });
});

describe('the same sending', () => {
  it('twice, and 20 at once from as many addresses, is one entry, one booking and one answer', async () => {
    const one = await visitor(here);
    const first = await json(book(here, one.fields, { cookie: one.cookie }));
    expect(first.state).toBe('booked');
    const before = table.writes.filter((key) => key.startsWith('booking-made:')).length;
    expect(await json(book(here, one.fields, { cookie: one.cookie }))).toEqual(first);
    await expectOne(here, one);

    const two = await visitor(here);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => json(book(here, two.fields, { cookie: two.cookie }))),
    );
    expect(answers[0]?.state).toBe('booked');
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    await expectOne(here, two);
    // Counted once: the hour and the day of the address, the mailbox, the number, the site.
    const counted = table.writes.filter((key) => key.startsWith('booking-made:')).length;
    expect(counted - before).toBe(5);
  }, 30_000);

  it('books nothing again once the booking was cancelled, also with a newer cookie or none', async () => {
    const one = await visitor(here);
    const made = await json(book(here, one.fields, { cookie: one.cookie }));
    const bookingId = made.booking?.bookingId ?? '';
    expect(await json(cancel(here, one.cookie, bookingId))).toEqual({ state: 'cancelled' });
    const before = await nothingNew(here);
    const again = (cookie: string | null) => json(book(here, one.fields, { cookie }));
    expect(await again(one.cookie)).toEqual({ state: 'nothing' });
    const newer = newBookingCookie();
    await offeredTo(here, newer, new Date(Date.parse(one.slot)), new Date(clock.at));
    expect(await again(newer)).toEqual({ state: 'again' });
    expect(await again(null)).toEqual({ state: 'again' });
    expect(await nothingNew(here)).toEqual(before);
    expect((await holdsFor(here, one.cookie)).map(({ state }) => state)).toEqual(['cancelled']);

    // What he has now is what he is told, whatever he booked first.
    const [slot = ''] = await offeredTo(
      here,
      one.cookie,
      new Date(clock.at + 9 * DAY),
      new Date(clock.at),
    );
    const next = { ...sending(here), ...somebody(), slot };
    const newest = await json(book(here, next, { cookie: one.cookie }));
    expect(newest.state).toBe('booked');
    expect(await again(one.cookie)).toEqual(newest);
  });

  it('with other words is asked about once more, and nothing is stored or booked for them', async () => {
    const one = await visitor(here);
    await book(here, one.fields, { cookie: one.cookie });
    const before = await nothingNew(here);
    const asked = await book(here, { ...one.fields, note: 'Another word' }, { cookie: one.cookie });
    expect(asked.headers.get('x-door')).toBe('confirm');
    expect(await asked.json()).toMatchObject({ code: 'confirm', repeat: false });
    expect(await nothingNew(here)).toEqual(before);
    const page = await book(
      here,
      { ...one.fields, note: 'zq-other' },
      { cookie: one.cookie, accept: PAGE },
    );
    expect(page.status).toBe(200);
    const { form, text } = read(await page.text());
    expect(text).toContain(sv['form.confirm']);
    expect(form?.fields).toMatchObject({
      slot: one.slot,
      name: one.fields.name,
      email: one.fields.email,
      note: 'zq-other',
    });
    expect(form?.fields._ticket).not.toBe(one.fields._ticket);
    expect(await nothingNew(here)).toEqual(before);
  });

  it('of a visitor with two tickets for one time is one booking; the second entry is `repeated`', async () => {
    const one = await visitor(here);
    const first = await json(book(here, one.fields, { cookie: one.cookie }));
    const more = { ...one.fields, ...sending(here), email: 'second@home.example.test' };
    for (let i = 0; i < 2; i += 1) {
      expect(await json(book(here, more, { cookie: one.cookie }))).toEqual(first);
    }
    await expectOne(here, one);
    const [entry] = await entriesWith(here, more.email);
    expect(entry).toMatchObject({ state: 'failed', error_code: 'repeated', outcome_id: null });
  });
});

describe('a process that dies', () => {
  const DEATHS = [
    ['after the entry', { action: 'site.booking.sent', when: 'after' }],
    ['after the time is held', { action: 'schedule.book', when: 'after' }],
    ['after the record is written', { action: 'schedule.confirm', when: 'before' }],
    ['after the booking', { action: 'schedule.confirm', when: 'after' }],
    ['before the last change', { action: 'site.booking.finished', when: 'before' }],
    ['after the last change', { action: 'site.booking.finished', when: 'after' }],
  ] as const;
  const dieAt = async (at: BookingSite, fields: Fields, cookie: string, death: typeof db.dieAt) => {
    const died = new Promise<void>((done) => {
      db.died = done;
    });
    db.dieAt = death;
    void book(at, fields, { cookie });
    await died;
  };

  it.each(DEATHS)('%s: the same sending again makes it one booking', async (_, death) => {
    const one = await visitor(here);
    await dieAt(here, one.fields, one.cookie, death);
    const answer = await json(book(here, one.fields, { cookie: one.cookie }));
    const { hold } = await expectOne(here, one);
    expect(answer).toMatchObject({
      state: 'booked',
      booking: { bookingId: hold?.booking_id, startsAt: `${one.slot.slice(0, -1)}:00.000Z` },
    });
  });

  it('after the booking: it is found a day later, when the offer has run out', async () => {
    const one = await visitor(here);
    await dieAt(here, one.fields, one.cookie, { action: 'site.booking.finished', when: 'before' });
    clock.at += 25 * HOUR;
    // So has the ticket: the door gives another for the same command.
    const asked = await json(book(here, one.fields, { cookie: one.cookie }));
    clock.at += 3_000;
    const fields = { ...one.fields, _ticket: (asked as { ticket?: string }).ticket ?? '' };
    expect((await json(book(here, fields, { cookie: one.cookie }))).state).toBe('booked');
    await expectOne(here, one);
  });

  it('after the booking, which is then cancelled: it is not made again, and the wish is kept', async () => {
    const one = await visitor(here);
    await dieAt(here, one.fields, one.cookie, { action: 'site.booking.finished', when: 'before' });
    const [hold] = await holdsFor(here, one.cookie);
    const bookingId = hold?.booking_id ?? '';
    expect(await json(cancel(here, one.cookie, bookingId))).toEqual({ state: 'cancelled' });
    expect(await json(book(here, one.fields, { cookie: one.cookie }))).toEqual({
      state: 'nothing',
    });
    expect((await holdsFor(here, one.cookie)).map(({ state }) => state)).toEqual(['cancelled']);
    const [entry] = await entriesWith(here, one.fields.email);
    const [outcome] = await outcomesFor(here, bookingId);
    // The job that takes outcomes of cancelled bookings back finds it, and the enquiry becomes a lead.
    expect(entry).toMatchObject({ state: 'received', outcome_id: outcome?.id });
  });

  it('after the entry, and somebody else takes the time: the entry ends, with new times', async () => {
    const one = await visitor(here);
    await dieAt(here, one.fields, one.cookie, { action: 'site.booking.sent', when: 'after' });
    const quick = newBookingCookie();
    const [slot = ''] = await offeredTo(
      here,
      quick,
      new Date(Date.parse(one.slot)),
      new Date(clock.at),
    );
    expect(slot).toBe(one.slot);
    const fields = { ...sending(here), ...somebody(), slot };
    expect((await json(book(here, fields, { cookie: quick }))).state).toBe('booked');
    const late = await json(book(here, one.fields, { cookie: one.cookie }));
    expect(late.state).toBe('taken');
    expect(late.slots).toHaveLength(12);
    // And once more: it is over, and the times are to be asked for anew.
    expect(await json(book(here, one.fields, { cookie: one.cookie }))).toEqual({ state: 'again' });
    expect(await holdsFor(here, one.cookie)).toEqual([]);
  });
});

describe('a time that is not his', () => {
  it("another visitor's, one never offered and no time at all are one answer, and book nothing", async () => {
    const owner = await visitor(here);
    const holds = async () => (await nothingNew(here)).holds + (await nothingNew(other)).holds;
    const before = await holds();
    const answers: [string, Answer][] = [];
    const wrong = [
      ['of another', owner.slot],
      ['never offered', '2031-03-29T03:07Z'],
      ['with seconds', `${owner.slot.slice(0, -1)}:00Z`],
      ['with a prefix', `slot-${owner.slot}`],
      ['no time', 'x'],
      ['long', 'x'.repeat(5_000)],
    ] as const;
    for (const [what, slot] of wrong) {
      const cookie = newBookingCookie();
      const fields = { ...sending(here), ...somebody(), slot };
      answers.push([what, await json(book(here, fields, { cookie }))]);
      const [entry] = await entriesWith(here, fields.email);
      expect(entry, what).toMatchObject({
        state: 'failed',
        error_code: 'schedule_slot_not_offered',
      });
      // What a stranger wrote in the place of a time stands nowhere.
      if (what !== 'of another' && what !== 'never offered') {
        expect(entry?.reference).toBe(`1970-01-01T00:00Z ${keyOf(here, cookie)}`);
      }
    }
    for (const [what, answer] of answers) expect(answer, what).toEqual(answers[0]?.[1]);
    expect(answers[0]?.[1].state).toBe('taken');

    // His own cookie at another website, and the derived token as a cookie, are somebody else.
    for (const [at, cookie] of [
      [second, owner.cookie],
      [other, owner.cookie],
      [here, siteToken(owner.cookie, here.siteId)],
    ] as const) {
      const fields = { ...sending(at), ...somebody(), slot: owner.slot };
      expect((await json(book(at, fields, { cookie }))).state).toBe('taken');
    }
    expect(await holds()).toBe(before);
    // The control.
    expect((await json(book(here, owner.fields, { cookie: owner.cookie }))).state).toBe('booked');
  }, 30_000);

  it('without a cookie the times are to be asked for anew, and nothing is stored', async () => {
    const one = await visitor(here);
    const before = await nothingNew(here);
    const answer = await book(here, one.fields);
    expect([answer.status, await answer.text()]).toEqual([200, '{"state":"again"}']);
    expect(cookieOf(answer)).toBeNull();
    const page = read(await (await book(here, one.fields, { accept: PAGE })).text());
    expect(page.text).toContain(sv['booking.anew']);
    expect(page.form?.action).toMatch(/^\/_s\/book\/times\?/);
    expect(page.form?.fields._ticket).toBeTruthy();
    expect(await nothingNew(here)).toEqual(before);
  });

  it('who has a booking is shown it, and gets no second one', async () => {
    const one = await visitor(here);
    const first = await json(book(here, one.fields, { cookie: one.cookie }));
    // Offered before he had it: the schedule offers him nothing more now.
    const slot = new Date(Date.parse(one.slot) + 30 * MINUTE).toISOString().slice(0, 16);
    await asMigrator(
      here.t.tenantId,
      `insert into tenant.schedule_offers (tenant_id, caller_kind, caller_key, slot_id, expires_at)
       values ($1::uuid, 'website_visitor', $2, $3, $4::timestamptz)`,
      [here.t.tenantId, keyOf(here, one.cookie), `${slot}Z`, new Date(clock.at + DAY)],
    );
    const more = { ...sending(here), ...somebody(), slot: `${slot}Z` };
    expect(await json(book(here, more, { cookie: one.cookie }))).toEqual(first);
    const [entry] = await entriesWith(here, more.email);
    expect(entry).toMatchObject({ state: 'failed', error_code: 'schedule_caller_booked' });
    await expectOne(here, one);
  });
});

describe('what was typed', () => {
  it('is judged as in every form, beside its field, and nothing is stored', async () => {
    const one = await visitor(here);
    const before = await nothingNew(here);
    const errors = async (over: Fields) => {
      const answer = await book(here, { ...one.fields, ...over }, { cookie: one.cookie });
      expect(answer.status, JSON.stringify(over)).toBe(422);
      const said = (await answer.json()) as Answer;
      expect(said.state).toBe('errors');
      return said.errors;
    };
    expect(await errors({ slot: ' ', name: '', email: '', phone: '' })).toEqual([
      { field: 'slot', code: 'required' },
      { field: 'name', code: 'required' },
      { field: 'email', code: 'one_of_two' },
    ]);
    expect(await errors({ email: 'alva@', phone: 'twelve', note: 'x'.repeat(2_001) })).toEqual([
      { field: 'email', code: 'bad_email' },
      { field: 'phone', code: 'bad_phone' },
      { field: 'note', code: 'too_long' },
    ]);
    expect(await errors({ note: 'x'.repeat(5_001) })).toEqual([
      { field: 'note', code: 'too_long' },
    ]);
    expect(await errors({ note: 'a\u0007b' })).toEqual([{ field: 'note', code: 'bad_text' }]);
    expect(await errors({ name: 'n'.repeat(121) })).toEqual([{ field: 'name', code: 'too_long' }]);
    expect(await nothingNew(here)).toEqual(before);
    // At the number; either of the two ways is enough.
    const fields = { ...one.fields, email: '', note: 'x'.repeat(2_000) };
    expect((await json(book(here, fields, { cookie: one.cookie }))).state).toBe('booked');
  });

  it('a person without script gets his words back with the errors, and can send them again', async () => {
    const one = await visitor(here);
    const typed = { ...one.fields, email: 'alva@"><b>zq', note: 'The gate' };
    const way = { cookie: one.cookie, accept: PAGE };
    const headers = { referer: `https://${here.host}/en/kontakt` };
    const answer = await book(here, typed, { ...way, headers });
    expect(answer.status).toBe(422);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    const { form, text, wrong } = read(await answer.text());
    expect(text).toContain(en['form.error.email']);
    expect(Object.keys(wrong)).toEqual(['email']);
    expect(form?.fields).toMatchObject({ slot: one.slot, email: typed.email, note: 'The gate' });
    expect(form?.fields.from).toBe(headers.referer);
    clock.at += 3_000;
    const path = new URL(form?.action ?? '', `https://${here.host}`);
    const done = await sendTo(
      app,
      here,
      path.pathname,
      { ...form?.fields, email: one.fields.email ?? '' },
      {
        ...way,
        ip: newAddress(),
        query: path.search,
        headers: { referer: `https://${here.host}/_s/book${path.search}` },
      },
    );
    expect(done.status).toBe(303);
    const { entry } = await expectOne(here, one);
    // The page he was on first, and no address of ours.
    expect(entry?.landing).toBe('/en/kontakt');
  });

  it('without a time he is shown those of now to choose from', async () => {
    const one = await visitor(here);
    const answer = await book(
      here,
      { ...one.fields, slot: '' },
      { cookie: one.cookie, accept: PAGE },
    );
    expect(answer.status).toBe(422);
    const html = await answer.text();
    expect(html.match(/type="radio"/g)).toHaveLength(12);
    expect(html).toContain(sv['booking.choose']);
  });
});

describe('a person without script', () => {
  it('is led to a page with his booking, which says nothing to anybody else', async () => {
    const one = await visitor(here);
    const way = { cookie: one.cookie, accept: PAGE };
    const headers = { referer: `https://${here.host}/en/kontakt` };
    const answer = await book(here, one.fields, { ...way, headers });
    expect([answer.status, await answer.text()]).toEqual([303, '']);
    expect(answer.headers.get('location')).toBe('/_s/book/done?p=contact&l=en');
    expect(cookieOf(answer)).toBe(one.cookie);
    const { hold } = await expectOne(here, one);

    const done = (cookie: string | null, at = here) =>
      ask(app, `https://${at.host}/_s/book/done?p=contact&l=en`, {
        headers: cookie === null ? {} : { cookie: `__Host-vs_b=${cookie}` },
      });
    const shown = await done(one.cookie);
    expect(shown.headers.get('cache-control')).toBe('no-store');
    const page = read(await shown.text());
    expect(page.text).toContain(en['booking.have']);
    expect(page.text).toContain('America/New_York');
    expect(page.html).not.toContain(one.fields.email);
    expect(page.form?.action).toMatch(/^\/_s\/book\/cancel/);
    expect(page.form?.fields.booking).toBe(hold?.booking_id);

    const none = await (await done(null)).text();
    expect(read(none).text).toContain(en['booking.nothing']);
    for (const cookie of [newBookingCookie(), siteToken(one.cookie, here.siteId), 'x']) {
      expect(await (await done(cookie)).text()).toBe(none);
    }
    for (const at of [second, other]) {
      expect(read(await (await done(one.cookie, at)).text()).text).toContain(en['booking.nothing']);
    }
    // The same sending again leads there too.
    expect((await book(here, one.fields, way)).status).toBe(303);
  });

  it('is shown the new times when his is taken, with what he typed', async () => {
    const owner = await visitor(here);
    const fields = { ...sending(here), ...somebody(), slot: owner.slot, note: 'The gate' };
    const answer = await book(here, fields, { cookie: newBookingCookie(), accept: PAGE });
    const html = await answer.text();
    expect(answer.status).toBe(200);
    expect(html.match(/type="radio"/g)).toHaveLength(12);
    expect(html).toContain(sv['booking.taken']);
    expect(read(html).form?.fields).toMatchObject({ name: fields.name, note: 'The gate' });
  });

  it('is asked once more where his ticket is missing, and only where bookings are taken', async () => {
    const one = await visitor(here);
    const asked = await book(
      here,
      { ...one.fields, _ticket: '' },
      { cookie: one.cookie, accept: PAGE },
    );
    const { form, text } = read(await asked.text());
    expect(text).toContain(sv['form.confirm']);
    expect(form?.fields).toMatchObject({ slot: one.slot, name: one.fields.name });
    expect(await entriesWith(here, one.fields.email)).toEqual([]);
  });
});

describe('what refuses a booking', () => {
  it('the record store: the entry ends with a code, and the visitor is told that it is closed', async () => {
    for (const [error, code] of [
      [new ValidationError([{ path: 'x', code: 'zq' }]), 'booking_not_valid'],
      [new ForbiddenError(), 'booking_not_allowed'],
      [new NotFoundError(), 'booking_not_allowed'],
    ] as const) {
      const one = await visitor(here);
      db.refuse = { action: 'schedule.book', error };
      const answer = await book(here, one.fields, { cookie: one.cookie });
      expect([answer.status, await answer.text()]).toEqual([200, '{"state":"closed"}']);
      const [entry] = await entriesWith(here, one.fields.email);
      expect(entry).toMatchObject({ state: 'failed', error_code: code });
      // Again: it is over.
      expect(await json(book(here, one.fields, { cookie: one.cookie }))).toEqual({
        state: 'again',
      });
    }
  });

  it("the company's own limit of records: closed, and the time is free again", async () => {
    const one = await visitor(here);
    setRecordRoomLimits({
      get: async () => ({ limits: { 'records.count': 0, 'limits.enforce_quotas': 1 } }) as never,
    });
    try {
      expect(await json(book(here, one.fields, { cookie: one.cookie }))).toEqual({
        state: 'closed',
      });
    } finally {
      setRecordRoomLimits(null);
    }
    expect((await entriesWith(here, one.fields.email))[0]).toMatchObject({
      state: 'failed',
      error_code: 'schedule_unavailable',
    });
    expect((await holdsFor(here, one.cookie)).filter(({ state }) => state !== 'cancelled')).toEqual(
      [],
    );
  });

  it('no schedule: closed before anything is stored', async () => {
    const one = await visitor(other);
    const before = await nothingNew(other);
    await setFeatures(other.t.tenantId, { 'schedule.core': false });
    try {
      app = newApp();
      expect(await json(book(other, one.fields, { cookie: one.cookie }))).toEqual({
        state: 'closed',
      });
      const asked = book(other, { ...one.fields, _ticket: '' }, { accept: PAGE });
      const page = read(await (await asked).text());
      expect(page.text).toContain(sv['booking.closed']);
      expect(page.form).toBeNull();
    } finally {
      await setFeatures(other.t.tenantId, { 'schedule.core': true });
      app = newApp();
    }
    expect(await nothingNew(other)).toEqual(before);
  });

  it('a place where the website shows no such part is a 404, and another origin is refused', async () => {
    const one = await visitor(here);
    const before = await nothingNew(here);
    const place = placeOf(here, { sectionId: 'contact-form' });
    const wrong = { ...placed(place), _ticket: ticketFor(here, 'booking', door, place) };
    for (const accept of ['application/json', PAGE]) {
      const answer = await book(here, { ...one.fields, ...wrong }, { cookie: one.cookie, accept });
      expect([answer.status, await answer.text()]).toEqual([404, '404']);
    }
    const headers = { origin: 'https://evil.example.test' };
    expect((await book(here, one.fields, { cookie: one.cookie, headers })).status).toBe(403);
    expect(await nothingNew(here)).toEqual(before);
  });

  it('a database that gives no answer leaves the entry waiting, and is never said to be booked', async () => {
    const lost = Object.assign(new Error('lost'), { code: 'CONNECTION_CLOSED' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const action of ['schedule.book', 'site.booking.finished']) {
        for (const accept of ['application/json', PAGE]) {
          const one = await visitor(here);
          db.refuse = { action, error: lost };
          const answer = await book(here, one.fields, { cookie: one.cookie, accept });
          expect(answer.status).toBeGreaterThanOrEqual(500);
          expect(answer.headers.has('x-door')).toBe(false);
          expect(cookieOf(answer)).toBeNull();
          expect((await entriesWith(here, one.fields.email))[0]?.state).toBe('held');
          // Pressed again he has it.
          expect((await json(book(here, one.fields, { cookie: one.cookie }))).state).toBe('booked');
          await expectOne(here, one);
        }
      }
    } finally {
      log.mockRestore();
    }
  });

  it('a request that is 20 seconds old takes no time any more; the same once more does', async () => {
    for (const [late, state] of [
      [20_001, 'held'],
      [20_000, 'received'],
    ] as const) {
      const one = await visitor(here);
      table.onCount = (key) => {
        if (key.startsWith('booking-made:hour')) clock.at += late;
      };
      const answer = await book(here, one.fields, { cookie: one.cookie });
      table.onCount = () => {};
      expect(answer.status).toBe(state === 'held' ? 503 : 200);
      expect((await entriesWith(here, one.fields.email))[0]?.state).toBe(state);
      expect(await holdsFor(here, one.cookie)).toHaveLength(state === 'held' ? 0 : 1);
      expect((await json(book(here, one.fields, { cookie: one.cookie }))).state).toBe('booked');
      await expectOne(here, one);
    }
  });
});

describe('what stands where', () => {
  /** A word of its own for each field, as it can be found in a row. */
  const MARKS = {
    name: 'zqvname',
    email: 'zqvmail',
    phone: '46709988775',
    note: 'zqvnote',
    landing: 'zqvlanding',
    campaign: 'zqvcampaign',
  } as const;
  const SECRETS = { cookie: '', token: '', hash: '' };
  type Mark = keyof typeof MARKS | keyof typeof SECRETS;

  /** The tables of the workspace's database in which a mark stands. */
  async function tablesWith(tenantId: string): Promise<Record<Mark, string[]>> {
    const marks = Object.entries({ ...MARKS, ...SECRETS }) as [Mark, string][];
    const found = Object.fromEntries(marks.map(([mark]) => [mark, [] as string[]])) as Record<
      Mark,
      string[]
    >;
    const tables = await asMigrator<{ name: string }>(
      tenantId,
      `select format('%I.%I', n.nspname, r.relname) as name
         from pg_class r join pg_namespace n on n.oid = r.relnamespace
        where r.relkind in ('r', 'p') and not r.relispartition
          and n.nspname in ('tenant', 'platform', 'jobs', 'feed')
          and has_table_privilege(r.oid, 'select') order by 1`,
    );
    expect(tables.length).toBeGreaterThan(200);
    for (const { name } of tables) {
      const rows = await asMigrator<{ row: string }>(
        tenantId,
        `select t::text as row from ${name} t where t::text ~* $1`,
        [marks.map(([, word]) => word.replace(/[+]/g, '\\+')).join('|')],
      );
      for (const { row } of rows) {
        for (const [mark, word] of marks) {
          const place = name.replace(/_v2$/, '');
          if (row.toLowerCase().includes(word.toLowerCase()) && !found[mark].includes(place)) {
            found[mark].push(place);
          }
        }
      }
    }
    for (const places of Object.values(found)) places.sort();
    return found;
  }

  it('what a visitor typed stands in the entry and in the places of the record store alone', async () => {
    const company = await bookingCompany();
    tenants.push(company.tenantId);
    await setFeatures(company.tenantId, { 'sites.forms': true });
    const at = await bookingSite(company);
    const lines: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((a) => (a instanceof Error ? a.stack : JSON.stringify(a))).join());
      }),
    );
    const seen: string[] = [];
    const typed = {
      name: 'Zqvname Example',
      email: 'zqvmail@home.example.test',
      phone: '+46709988775',
      note: 'zqvnote',
    };
    const referer = `https://${at.host}/en/zqvlanding?utm_campaign=zqvcampaign&gclid=zqvclick`;
    const one = await visitor(at, typed);
    Object.assign(SECRETS, {
      cookie: one.cookie,
      token: siteToken(one.cookie, at.siteId),
      hash: keyOf(at, one.cookie),
    });
    const way = { cookie: one.cookie, headers: { referer } };
    const keep = async (answer: Response) => {
      const { 'set-cookie': _, ...headers } = headersOf(answer);
      seen.push(JSON.stringify(headers), await answer.text());
    };
    try {
      // One that is refused, one that is lost on the way, the booking, and the page after it.
      await keep(await book(at, { ...one.fields, ...sending(at), slot: 'x' }, way));
      db.refuse = {
        action: 'schedule.book',
        error: Object.assign(new Error('lost'), { code: 'CONNECTION_CLOSED' }),
      };
      await keep(await book(at, one.fields, way));
      await keep(await book(at, one.fields, way));
      await keep(await book(at, one.fields, { ...way, accept: PAGE }));
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const places = await tablesWith(company.tenantId);
    const store = ['tenant.audit_log', 'tenant.record_versions', 'tenant.records'];
    for (const mark of ['name', 'email', 'phone', 'note'] as const) {
      const of = places[mark].filter((name) => name !== 'tenant.search_index');
      expect(of, mark).toEqual([...store, 'tenant.site_entries']);
    }
    expect(places.landing).toEqual(['tenant.site_entries', 'tenant.site_outcomes']);
    expect(places.campaign).toEqual(['tenant.site_entries', 'tenant.site_outcomes']);
    expect([places.cookie, places.token]).toEqual([[], []]);
    expect(places.hash).toEqual([
      'tenant.schedule_holds',
      'tenant.schedule_offers',
      'tenant.site_entries',
    ]);

    // The audit rows with a word of his are the record store's own, of the booking.
    const rows = await asMigrator<{ action: string }>(
      company.tenantId,
      `select a.action from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid and a.detail::text ~* 'zqv'`,
      [company.tenantId],
    );
    expect(new Set(rows.map(({ action }) => action))).toEqual(new Set(['record.create']));
    const told = [...lines, ...reported, ...seen].join('\n');
    for (const word of [...Object.values(MARKS), ...Object.values(SECRETS)]) {
      expect(told.includes(word), word).toBe(false);
    }
    const events = await tracesOf(at.t);
    for (const word of Object.values(SECRETS)) expect(events.includes(word)).toBe(false);
  }, 60_000);
});
