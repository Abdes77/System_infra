// Cancelling a meeting: what is read again after it, and what a refusal does.
import type { MeetingRefusal } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordKey } from '../../src/data/keys.ts';
import { flush } from '../data/helpers.tsx';
import {
  BOOKING_TYPE,
  bookingField,
  createStandIn,
  mountMeetings,
  type StandIn,
  TENANT,
} from './stand-in.ts';

const START = '2027-01-05T09:00:00.000Z';

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-04T08:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

async function open(s: StandIn, bookingId: string) {
  const m = await mountMeetings(s, (meetings) => ({
    meetings,
    upcoming: meetings.useUpcoming(),
    booking: meetings.useBooking(bookingId),
    free: meetings.useFreeTimes(true),
  }));
  mounted = m;
  s.forget();
  return m;
}
type Mounted = Awaited<ReturnType<typeof open>>;

async function cancel(m: Mounted, bookingId: string) {
  let outcome: { row?: unknown; error?: MeetingRefusal } | undefined;
  await act(async () => {
    void m
      .now()
      .meetings.cancel(bookingId)
      .then(
        (row) => {
          outcome = { row };
        },
        (error: MeetingRefusal) => {
          outcome = { error };
        },
      );
  });
  for (let i = 0; i < 6; i += 1) await flush();
  if (!outcome) throw new Error('the cancel has not answered');
  return outcome;
}

describe('cancelling', () => {
  it('cancels, and reads the list, the booking, the free times and the records again', async () => {
    const s = createStandIn();
    const booking = s.add({ startsAt: START });
    const m = await open(s, booking.id);
    const calendar = recordKey(TENANT, BOOKING_TYPE, 'a');
    m.client.setQueryData(calendar, null);
    const { row } = await cancel(m, booking.id);
    expect(row).toMatchObject({ values: { [bookingField('status')]: 'cancelled' } });
    expect(s.counts()).toEqual({
      'schedule.cancel': 1,
      'schedule.bookings.upcoming': 1,
      'records.get': 1,
      'schedule.slots': 1,
    });
    expect(m.now().upcoming.rows).toEqual([]);
    expect(m.now().booking.row?.values[bookingField('status')]).toBe('cancelled');
    expect(m.now().free.slots.map((x) => x.startsAt)).toContain(START);
    expect(m.client.getQueryState(calendar)?.isInvalidated).toBe(true);
  });

  it('a booking that is gone: the list is read again, then it rejects', async () => {
    const s = createStandIn();
    const booking = s.add({ startsAt: START });
    const m = await open(s, booking.id);
    s.hide(booking.id);
    const release = s.holdNext('schedule.bookings.upcoming');
    let rejected = false;
    await act(async () => {
      void m
        .now()
        .meetings.cancel(booking.id)
        .catch(() => {
          rejected = true;
        });
    });
    await flush();
    expect(s.count('schedule.bookings.upcoming')).toBe(1);
    expect(rejected).toBe(false);
    release();
    await flush();
    await flush();
    expect(rejected).toBe(true);
    expect(m.now().upcoming.rows).toEqual([]);
    expect(m.now().booking.row).toBeNull();
  });

  it('a refusal carries its code and reads nothing', async () => {
    const s = createStandIn();
    const booking = s.add({ startsAt: START, owner: 'u2' });
    const m = await open(s, booking.id);
    s.rights.cancel = false;
    const { error } = await cancel(m, booking.id);
    expect(error).toMatchObject({ refusal: 'FORBIDDEN', code: 'FORBIDDEN', noAnswer: false });
    expect(s.counts()).toEqual({ 'schedule.cancel': 1 });
  });

  it('two presses at once are one call', async () => {
    const s = createStandIn();
    const booking = s.add({ startsAt: START });
    const m = await open(s, booking.id);
    const release = s.holdNext('schedule.cancel');
    const statuses: unknown[] = [];
    await act(async () => {
      for (let i = 0; i < 2; i += 1) {
        void m
          .now()
          .meetings.cancel(booking.id)
          .then((row) => statuses.push(row.values[bookingField('status')]));
      }
    });
    release();
    await flush();
    await flush();
    expect(statuses).toEqual(['cancelled', 'cancelled']);
    expect(s.count('schedule.cancel')).toBe(1);
  });

  it('one that somebody changed meanwhile is read again', async () => {
    const s = createStandIn();
    const booking = s.add({ startsAt: START });
    const m = await open(s, booking.id);
    s.refuseNext('schedule.cancel', 'CONFLICT');
    expect((await cancel(m, booking.id)).error).toMatchObject({ code: 'CONFLICT' });
    expect(s.counts()).toMatchObject({ 'schedule.bookings.upcoming': 1, 'records.get': 1 });
  });

  it('a lost answer is not repeated; the list shows what stands', async () => {
    const s = createStandIn();
    const booking = s.add({ startsAt: START });
    const m = await open(s, booking.id);
    s.loseNext('schedule.cancel');
    const { error } = await cancel(m, booking.id);
    expect(error).toMatchObject({ noAnswer: true });
    expect(s.count('schedule.cancel')).toBe(1);
    expect(s.count('schedule.bookings.upcoming')).toBe(1);
    expect(m.now().upcoming.rows).toEqual([]);
    // Its time may be free again.
    expect(m.now().free.slots.map((x) => x.startsAt)).toContain(START);
  });
});
