// What the meetings read in a quiet minute (KU17.1), and when they read more: a change without and
// with the feed, a hidden tab. Only the coming meetings are polled.
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFeedPolling } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import {
  ALL_FEATURES,
  BOOKING_TYPE,
  changed,
  createStandIn,
  type MountedMeetings,
  mountMeetings,
  type StandIn,
  setVisible,
} from './stand-in.ts';

const WITH_FEED = [...ALL_FEATURES, 'changes.feed'];
const MINUTE = 60_000;

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T09:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

/** Everything a page of the meetings reads, with the drawer closed or open. */
async function page(s: StandIn, bookingId: string | null, open = false) {
  const m = await mountMeetings(s, (meetings) => ({
    upcoming: meetings.useUpcoming(),
    booking: meetings.useBooking(bookingId),
    free: meetings.useFreeTimes(open),
  }));
  mounted = m;
  return m;
}

function withBooking(features: readonly string[] = ALL_FEATURES) {
  const s = createStandIn({ features });
  const booking = s.add({ startsAt: '2027-01-05T10:00:00.000Z', title: 'Ada' });
  return { s, booking };
}

const feed = async <R,>(s: StandIn, m: MountedMeetings<R>, ...args: Parameters<typeof changed>) => {
  await act(async () => s.feed(m.client, { types: [changed(...args)] }));
  await flush();
};

describe('a quiet minute (KU17.1)', () => {
  it.each([
    ['without the feed', ALL_FEATURES, 2],
    ['with it', WITH_FEED, 1],
  ] as const)('%s: only the coming meetings are read again', async (_, features, reads) => {
    for (const open of [false, true]) {
      const { s, booking } = withBooking(features);
      const m = await page(s, booking.id, open);
      expect(s.counts()).toEqual({
        'schedule.bookings.upcoming': 1,
        'records.get': 1,
        // The zone, asked once, and with an open drawer the first free times.
        'schedule.slots': open ? 2 : 1,
      });
      expect(m.now().upcoming).toMatchObject({ status: 'success', timeZone: 'UTC' });
      expect(m.now().booking.row?.id).toBe(booking.id);
      s.forget();
      await tick(MINUTE);
      expect(s.counts()).toEqual({ 'schedule.bookings.upcoming': reads });
      await m.unmount();
      mounted = undefined;
    }
  });

  it('a hidden tab reads nothing, and the coming meetings once on return', async () => {
    const { s, booking } = withBooking();
    await page(s, booking.id, true);
    s.forget();
    await setVisible(false);
    await tick(5 * MINUTE);
    expect(s.counts()).toEqual({});
    await setVisible(true);
    await flush();
    expect(s.counts()).toEqual({ 'schedule.bookings.upcoming': 1 });
  });
});

describe('the zone', () => {
  it('is asked once for one day, and not again by another component of the page', async () => {
    const s = createStandIn({ timeZone: 'Europe/Paris' });
    const first = await page(s, null);
    expect(s.inputs('schedule.slots')).toEqual([{ days: 1 }]);
    expect(first.now().upcoming.timeZone).toBe('Europe/Paris');
    await first.unmount();
    const second = await mountMeetings(s, (meetings) => meetings.useUpcoming(), {
      client: first.client,
    });
    mounted = second;
    expect(second.now().timeZone).toBe('Europe/Paris');
    await tick(5 * MINUTE);
    expect(s.count('schedule.slots')).toBe(1);
  });

  it('is null when the call fails; the meetings are shown all the same', async () => {
    const { s } = withBooking();
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    const m = await page(s, null);
    expect(m.now().upcoming).toMatchObject({ status: 'success', timeZone: null });
    expect(m.now().upcoming.rows).toHaveLength(1);
    await tick(5 * MINUTE);
    expect(s.count('schedule.slots')).toBe(1);
  });

  it('is asked again when the page is opened again after a call that failed', async () => {
    const s = createStandIn({ timeZone: 'Europe/Paris' });
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    const first = await page(s, null);
    expect(first.now().upcoming.timeZone).toBeNull();
    await first.unmount();
    const second = await mountMeetings(s, (meetings) => meetings.useUpcoming(), {
      client: first.client,
    });
    mounted = second;
    await flush();
    expect(second.now()).toMatchObject({ status: 'success', timeZone: 'Europe/Paris' });
    expect(s.count('schedule.slots')).toBe(2);
  });

  it('is waited for: the meetings are pending until it has answered', async () => {
    const { s } = withBooking();
    const release = s.holdNext('schedule.slots');
    const m = await page(s, null);
    expect(m.now().upcoming).toMatchObject({ status: 'pending', rows: [], timeZone: null });
    release();
    await flush();
    await flush();
    expect(m.now().upcoming).toMatchObject({ status: 'success', timeZone: 'UTC' });
  });
});

describe('the coming meetings', () => {
  it('a full read says that there are more', async () => {
    const s = createStandIn();
    s.addMany(120);
    const m = await page(s, null);
    expect(m.now().upcoming.rows).toHaveLength(100);
    expect(m.now().upcoming.atLimit).toBe(true);
    expect(s.inputs('schedule.bookings.upcoming')).toEqual([{ limit: 100 }]);
  });

  it('fewer than a full read do not', async () => {
    const s = createStandIn();
    s.addMany(99);
    expect((await page(s, null)).now().upcoming.atLimit).toBe(false);
  });

  it('a failed repeat keeps the rows; a refusal that takes them away empties the list', async () => {
    const { s } = withBooking();
    const m = await page(s, null);
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    await tick(30_000);
    expect(m.now().upcoming.status).toBe('success');
    expect(m.now().upcoming.rows).toHaveLength(1);
    expect(m.now().upcoming.error?.refusal).toBe('INTERNAL_SERVER_ERROR');
    s.refuseNext('schedule.bookings.upcoming', 'FORBIDDEN');
    await tick(30_000);
    expect(m.now().upcoming).toMatchObject({ status: 'error', rows: [] });
    expect(m.now().upcoming.error?.refusal).toBe('FORBIDDEN');
  });

  it('what a refusal took away does not come back with a read that only fails', async () => {
    const { s, booking } = withBooking();
    const m = await page(s, booking.id);
    s.refuseNext('schedule.bookings.upcoming', 'FORBIDDEN');
    s.refuseNext('records.get', 'FORBIDDEN');
    await feed(s, m, BOOKING_TYPE, booking.id);
    expect(m.now().upcoming).toMatchObject({ status: 'error', rows: [] });
    expect(m.now().booking).toMatchObject({ status: 'error', row: null });
    s.refuseNext('schedule.bookings.upcoming', 'INTERNAL_SERVER_ERROR');
    s.refuseNext('records.get', 'INTERNAL_SERVER_ERROR');
    await feed(s, m, BOOKING_TYPE, booking.id);
    await tick(5_000);
    expect(m.now().upcoming.error?.refusal).toBe('INTERNAL_SERVER_ERROR');
    expect(m.now().upcoming).toMatchObject({ status: 'error', rows: [] });
    expect(m.now().booking).toMatchObject({ status: 'error', row: null });
  });

  it('not set up is said by its code', async () => {
    const s = createStandIn();
    s.unbind();
    const m = await page(s, null);
    expect(m.now().upcoming.status).toBe('error');
    expect(m.now().upcoming.error?.refusal).toBe('schedule_not_bound');
    s.unbind(false);
    await act(async () => m.now().upcoming.refetch());
    await flush();
    expect(m.now().upcoming.status).toBe('success');
  });
});

describe('the change feed', () => {
  it('a booking that changed reads the list and that booking, and the list once more', async () => {
    const { s, booking } = withBooking(WITH_FEED);
    const m = await page(s, booking.id);
    setFeedPolling(m.client, true);
    s.forget();
    await feed(s, m, BOOKING_TYPE, booking.id);
    expect(s.counts()).toEqual({ 'schedule.bookings.upcoming': 1, 'records.get': 1 });
    await tick(5_000);
    expect(s.counts()).toEqual({ 'schedule.bookings.upcoming': 2, 'records.get': 1 });
  });

  it('another booking reads the list only, another type nothing', async () => {
    const { s, booking } = withBooking(WITH_FEED);
    const m = await page(s, booking.id, true);
    s.forget();
    await feed(s, m, 'another-type', 'x');
    expect(s.counts()).toEqual({});
    await feed(s, m, BOOKING_TYPE, 'another-booking');
    expect(s.counts()).toEqual({ 'schedule.bookings.upcoming': 1 });
  });
});

describe('one booking', () => {
  it('no id reads nothing and has no row', async () => {
    const s = createStandIn();
    const m = await page(s, null);
    expect(m.now().booking).toMatchObject({ status: 'success', row: null, error: null });
    expect(s.count('records.get')).toBe(0);
  });

  it('one that is not there, or a type the member may not see, is no row', async () => {
    const { s, booking } = withBooking();
    expect((await page(s, 'nothing')).now().booking).toMatchObject({
      status: 'success',
      row: null,
    });
    await mounted?.unmount();
    s.forget();
    const hidden = await mountMeetings(s, (meetings) => meetings.useBooking(booking.id), {
      access: { schedule_booking: false },
    });
    mounted = hidden;
    expect(hidden.now()).toMatchObject({ status: 'success', row: null });
    expect(s.count('records.get')).toBe(0);
  });

  it('a failed read is an error that can be tried again', async () => {
    const { s, booking } = withBooking();
    s.refuseNext('records.get', 'INTERNAL_SERVER_ERROR');
    const m = await page(s, booking.id);
    expect(m.now().booking).toMatchObject({ status: 'error', row: null });
    await act(async () => m.now().booking.refetch());
    await flush();
    expect(m.now().booking.row?.id).toBe(booking.id);
  });
});
