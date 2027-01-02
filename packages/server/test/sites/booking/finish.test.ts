// The last change of a booking on a website (track TWS2, step S02; packages/server/src/sites/booking/
// finish.ts), called alone, as the job of S03 will: for every state the entry can have by then, twice,
// twice at once, and beside an erasure and a withdrawal of consent. A company of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookOffered } from '../../../src/schedule/booking-callers.ts';
import { finishBooking } from '../../../src/sites/booking/finish.ts';
import { newBookingCookie } from '../../../src/sites/booking/token.ts';
import { readEntry } from '../../../src/sites/entries/match.ts';
import { endWithoutLead } from '../../../src/sites/entries/store.ts';
import { closeEntry, storeEntry } from '../../../src/sites/index.ts';
import { fakeVisitors } from '../../../src/sites/testing.ts';
import { asMigrator } from '../../schedule/support.ts';
import { inChange, outcomesOf } from '../seams-support.ts';
import { removeSiteNames } from '../support.ts';
import {
  type BookingSite,
  bookingCompany,
  bookingSite,
  offeredTo,
  placeOf,
  refOf,
  somebody,
  visitorAt,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const NOW = new Date('2031-03-03T12:00:00Z');
const LANDING = 'https://www.example.test/offer?utm_source=paper&gclid=Click987';
let at: BookingSite;
let visitors: ReturnType<typeof fakeVisitors>;
beforeAll(async () => {
  visitors = fakeVisitors();
  at = await bookingSite(await bookingCompany());
}, 60_000);
afterAll(async () => {
  visitors?.restore();
  await removeSiteNames();
  if (at) await purgeTenant(at.t.tenantId);
});

let hours = 0;
/** An entry that waits, as the route stores it, of a visitor who said yes to everything. */
async function waiting(cookie = newBookingCookie(), slotId?: string) {
  hours += 1;
  const from = new Date(NOW.getTime() + 2 * 86_400_000 + hours * 3_600_000);
  const [offered = ''] = slotId === undefined ? await offeredTo(at, cookie, from, NOW) : [slotId];
  const visitorId = newId();
  await visitors.add(at.siteId, visitorId);
  const { entryId } = await inChange(at.t, (tx) =>
    storeEntry(tx, {
      site: refOf(at),
      ticket: { command: newId(), ...placeOf(at) },
      kind: 'booking',
      reference: `${offered} ${'a'.repeat(64)}`,
      hold: true,
      person: somebody(),
      answers: [],
      suspect: false,
      visitorId,
      landingUrl: LANDING,
      consent: 'granted',
    }),
  );
  return { cookie, slotId: offered, visitorId, entryId };
}
type Waiting = Awaited<ReturnType<typeof waiting>>;
/** The booking of the entry's own command. */
async function booked({ cookie, slotId, entryId }: Waiting): Promise<{ bookingId: string }> {
  const result = await bookOffered(
    { ...visitorAt(at, cookie), command: entryId } as Parameters<typeof bookOffered>[0],
    { slotId, customer: { name: 'Alva Exempel' }, title: 'Visit' },
    NOW,
  );
  if (result.status !== 'booked') throw new Error(result.code);
  return { bookingId: result.booking.bookingId };
}
const db = () => at.company.db;
const entryNow = (id: string) => db().read((tx) => readEntry(tx, id));
const outcomesNow = async (bookingId: string) =>
  (await outcomesOf(at.t)).filter(({ source_id }) => source_id === bookingId);
const holdState = async (bookingId: string) => {
  const [row] = await asMigrator<{ state: string }>(
    at.t.tenantId,
    'select state from tenant.schedule_holds where tenant_id = $1::uuid and booking_id = $2::uuid',
    [at.t.tenantId, bookingId],
  );
  return row?.state;
};
const logRows = async () =>
  (
    await asMigrator(
      at.t.tenantId,
      `select 1 from tenant.audit_log_v2 union all select 1 from tenant.audit_log`,
    )
  ).length;

describe('the last change of a booking', () => {
  it('writes the outcome with place and visit, and releases the entry; again it writes nothing', async () => {
    const one = await waiting();
    const booking = await booked(one);
    expect(await finishBooking(db(), one.entryId, booking)).toBe('stands');
    const [outcome, ...more] = await outcomesNow(booking.bookingId);
    expect(more).toEqual([]);
    expect(outcome).toMatchObject({
      ...{ via: 'booking', kind: 'booking', record_id: booking.bookingId, state: 'counted' },
      ...{ visitor_id: one.visitorId, landing: LANDING, consent: 'granted' },
      ...{ page_key: 'contact', section_id: 'contact-booking', version_id: at.versionId },
    });
    const entry = await entryNow(one.entryId);
    expect(entry).toMatchObject({ state: 'received', outcome_id: outcome?.id });
    expect(outcome?.at.toISOString()).toBe(new Date(entry?.created_at ?? 0).toISOString());
    const before = await logRows();
    expect(await finishBooking(db(), one.entryId, booking)).toBe('stands');
    expect(await logRows()).toBe(before);
    expect(await outcomesNow(booking.bookingId)).toEqual([outcome]);
  });

  it('called many times at once is done once', async () => {
    const one = await waiting();
    const booking = await booked(one);
    const all = Array.from({ length: 12 }, () => finishBooking(db(), one.entryId, booking));
    expect(new Set(await Promise.all(all))).toEqual(new Set(['stands']));
    expect(await outcomesNow(booking.bookingId)).toHaveLength(1);
    expect(await entryNow(one.entryId)).toMatchObject({ state: 'received' });
  });

  it('of two entries with one booking gives one outcome; the other entry is closed as repeated', async () => {
    const first = await waiting();
    const second = await waiting(first.cookie, first.slotId);
    const booking = await booked(first);
    expect(await booked(second)).toEqual(booking);
    // Both at once, and each once more.
    for (let i = 0; i < 2; i += 1) {
      const both = [first, second].map(({ entryId }) => finishBooking(db(), entryId, booking));
      expect(await Promise.all(both)).toEqual(['stands', 'stands']);
    }
    expect(await outcomesNow(booking.bookingId)).toHaveLength(1);
    const entries = await Promise.all([first, second].map(({ entryId }) => entryNow(entryId)));
    expect(entries.map((entry) => entry?.state).toSorted()).toEqual(['failed', 'received']);
    const closed = entries.find((entry) => entry?.state === 'failed');
    expect(closed).toMatchObject({ error_code: 'repeated', outcome_id: null });
    expect(await holdState(booking.bookingId)).toBe('confirmed');
  });

  it('of a person who was erased meanwhile leaves the booking, and its outcome knows no visit', async () => {
    const one = await waiting();
    const booking = await booked(one);
    await inChange(at.t, (tx) =>
      endWithoutLead(tx, { id: one.entryId }, 'person_erased', { all: true }),
    );
    for (let i = 0; i < 2; i += 1) {
      expect(await finishBooking(db(), one.entryId, booking)).toBe('stands');
      expect(await outcomesNow(booking.bookingId)).toMatchObject([
        { visitor_id: null, landing: null, consent: 'denied', state: 'counted' },
      ]);
    }
    expect(await entryNow(one.entryId)).toMatchObject({
      ...{ state: 'failed', error_code: 'person_erased', outcome_id: null, answers: null },
    });
    expect(await holdState(booking.bookingId)).toBe('confirmed');
  });

  it('of an entry that has ended for another reason cancels the booking: no lead would come of it', async () => {
    const one = await waiting();
    const booking = await booked(one);
    await inChange(at.t, (tx) => closeEntry(tx, one.entryId, 'not_booked'));
    for (let i = 0; i < 2; i += 1) {
      expect(await finishBooking(db(), one.entryId, booking)).toBe('cancelled');
      expect(await holdState(booking.bookingId)).toBe('cancelled');
    }
    expect(await outcomesNow(booking.bookingId)).toEqual([]);
    expect(await entryNow(one.entryId)).toMatchObject({
      state: 'failed',
      error_code: 'not_booked',
    });
  });

  it('never cancels a booking that is another entry’s, or that has its outcome', async () => {
    const first = await waiting();
    const second = await waiting(first.cookie, first.slotId);
    const booking = await booked(first);
    await inChange(at.t, (tx) => closeEntry(tx, second.entryId, 'not_booked'));
    expect(await finishBooking(db(), second.entryId, booking)).toBe('stands');
    expect(await holdState(booking.bookingId)).toBe('confirmed');
    expect(await outcomesNow(booking.bookingId)).toEqual([]);

    // The other way round: the entry that made it has ended, and the second one finished it.
    const third = await waiting();
    const fourth = await waiting(third.cookie, third.slotId);
    const next = await booked(third);
    await inChange(at.t, (tx) => closeEntry(tx, third.entryId, 'not_booked'));
    expect(await finishBooking(db(), fourth.entryId, next)).toBe('stands');
    expect(await finishBooking(db(), third.entryId, next)).toBe('stands');
    expect(await holdState(next.bookingId)).toBe('confirmed');
    expect(await entryNow(fourth.entryId)).toMatchObject({ state: 'received' });
  });

  it('after a withdrawal of consent writes nothing that says yes', async () => {
    for (const all of [false, true]) {
      const one = await waiting();
      const booking = await booked(one);
      await Promise.all([
        visitors.takeBack(db(), { siteId: at.siteId, visitorId: one.visitorId, all }),
        finishBooking(db(), one.entryId, booking),
      ]);
      expect(await outcomesNow(booking.bookingId)).toMatchObject([
        all
          ? { consent: 'denied', visitor_id: null, landing: null }
          : { consent: 'denied', visitor_id: one.visitorId, landing: '/offer?utm_source=paper' },
      ]);
    }
  });

  it('of a booking nobody knows throws, and the entry waits on', async () => {
    const one = await waiting();
    await expect(finishBooking(db(), one.entryId, { bookingId: newId() })).rejects.toThrow(
      'no hold',
    );
    expect(await entryNow(one.entryId)).toMatchObject({ state: 'held' });
  });
});
