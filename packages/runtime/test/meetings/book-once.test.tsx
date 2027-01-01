// One booking per press (spec fact 13): a `commandId` the server knows answers the first booking,
// so an id is repeated only with the unchanged input after no answer.
import type { MeetingBookResult, MeetingInput } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY, recordKey } from '../../src/data/keys.ts';
import { clearRuntimeCache } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import {
  BOOKING_TYPE,
  bookingField,
  createStandIn,
  mountMeetings,
  type StandIn,
  TENANT,
} from './stand-in.ts';

const NINE = 'slot-2027-01-04T09:00:00.000Z';
const TEN = 'slot-2027-01-04T10:00:00.000Z';
const BOOK = 'schedule.book';
const input = (slotId = NINE): MeetingInput => ({
  slotId,
  title: 'Ada Lovelace',
  customer: { name: 'Ada', email: 'ada@example.test' },
  location: 'Phone',
});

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

async function open(s: StandIn) {
  const m = await mountMeetings(s, (meetings) => ({
    meetings,
    upcoming: meetings.useUpcoming(),
    free: meetings.useFreeTimes(true),
  }));
  mounted = m;
  s.forget();
  return m;
}
type Mounted = Awaited<ReturnType<typeof open>>;

/** Books and lets the repeats pass. */
async function book(m: Mounted, meeting: MeetingInput): Promise<MeetingBookResult> {
  let result: MeetingBookResult | undefined;
  await act(async () => {
    void m
      .now()
      .meetings.book(meeting)
      .then((r) => {
        result = r;
      });
  });
  for (let i = 0; i < 10 && !result; i += 1) await tick(500);
  await flush();
  if (!result) throw new Error('the booking has not answered');
  return result;
}
const ids = (s: StandIn) =>
  s.inputs<{ commandId: string }>('schedule.book').map((i) => i.commandId);

describe('booking', () => {
  it('books, and reads what shows it: the list, the free times, the records of the type', async () => {
    const s = createStandIn();
    const m = await open(s);
    const calendar = recordKey(TENANT, BOOKING_TYPE, 'a');
    m.client.setQueryData(calendar, null);
    const result = await book(m, input());
    expect(result).toMatchObject({ result: 'booked', row: { typeId: BOOKING_TYPE } });
    expect(s.inputs('schedule.book')).toEqual([{ ...input(), commandId: expect.any(String) }]);
    expect(s.counts()).toEqual({
      'schedule.book': 1,
      'schedule.bookings.upcoming': 1,
      'schedule.slots': 1,
    });
    expect(m.now().upcoming.rows).toHaveLength(1);
    expect(m.now().free.slots.map((x) => x.id)).not.toContain(NINE);
    expect(m.client.getQueryState(calendar)?.isInvalidated).toBe(true);
  });

  it('refused, another time chosen, that time is booked', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.takeDuringNextBook();
    const refused = await book(m, input(NINE));
    expect(refused).toMatchObject({
      result: 'refused',
      error: { refusal: 'schedule_slot_taken', code: 'CONFLICT', noAnswer: false },
    });
    // The free times were read again before it answered.
    expect(s.count('schedule.slots')).toBe(1);
    expect(m.now().free.slots.map((x) => x.id)).not.toContain(NINE);
    expect(await book(m, input(TEN))).toMatchObject({ result: 'booked' });
    const [first, second] = ids(s);
    expect(second).not.toBe(first);
    expect(s.bookings().filter((b) => b.ownerId === 'u1')).toHaveLength(1);
  });

  it.each([
    ['schedule_slot_unavailable', 'slotId'],
    ['schedule_day_full', 'slotId'],
  ] as const)('%s reads the free times again before it answers', async (code, path) => {
    const s = createStandIn();
    const m = await open(s);
    s.invalidNext('schedule.book', path, code);
    const release = s.holdNext('schedule.slots');
    let answered = false;
    await act(async () => {
      void m
        .now()
        .meetings.book(input())
        .then(() => {
          answered = true;
        });
    });
    await flush();
    expect(s.count('schedule.slots')).toBe(1);
    expect(answered).toBe(false);
    release();
    await flush();
    await flush();
    expect(answered).toBe(true);
  });

  it('another refusal reads nothing, and the same input gets a new id', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.invalidNext('schedule.book', 'customer.email', 'invalid_format');
    expect(await book(m, input())).toMatchObject({
      result: 'refused',
      error: { refusal: 'invalid_format', issues: [{ path: 'customer.email' }] },
    });
    expect(s.counts()).toEqual({ 'schedule.book': 1 });
    await book(m, input());
    expect(new Set(ids(s)).size).toBe(2);
  });

  it.each(['loseNext', 'failNext'] as const)(
    '%s: an answer that does not come is asked again with the same id, and books once',
    async (lever) => {
      const s = createStandIn();
      const m = await open(s);
      s[lever]('schedule.book');
      const result = await book(m, input());
      expect(result).toMatchObject({ result: 'booked' });
      expect(ids(s)).toHaveLength(2);
      expect(new Set(ids(s)).size).toBe(1);
      expect(s.bookings()).toHaveLength(1);
    },
  );

  it('after two repeats without an answer it is unknown; pressed again it books once', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.loseNext('schedule.book');
    s.failNext('schedule.book');
    s.refuseNext('schedule.book', 'TENANT_BUSY');
    expect(await book(m, input())).toEqual({ result: 'unknown' });
    expect(ids(s)).toHaveLength(3);
    // The list is read again, so that the member sees whether it stands; the free times are not.
    expect(s.counts()).toEqual({ 'schedule.book': 3, 'schedule.bookings.upcoming': 1 });
    expect(await book(m, input())).toMatchObject({ result: 'booked' });
    expect(new Set(ids(s)).size).toBe(1);
    expect(s.bookings()).toHaveLength(1);
  });

  it('a changed input after a lost answer has a new id', async () => {
    const s = createStandIn();
    const m = await open(s);
    for (let i = 0; i < 3; i += 1) s.refuseNext('schedule.book', 'SERVICE_UNAVAILABLE');
    expect(await book(m, input())).toEqual({ result: 'unknown' });
    await book(m, { ...input(), title: 'Another title' });
    expect(ids(s)).toHaveLength(4);
    expect(ids(s)[3]).not.toBe(ids(s)[0]);
  });

  it('two presses at once are one call and book once', async () => {
    const s = createStandIn();
    const m = await open(s);
    const release = s.holdNext('schedule.book');
    const results: MeetingBookResult[] = [];
    await act(async () => {
      for (let i = 0; i < 2; i += 1) {
        void m
          .now()
          .meetings.book(input())
          .then((r) => results.push(r));
      }
    });
    release();
    await flush();
    await flush();
    expect(results.map((r) => r.result)).toEqual(['booked', 'booked']);
    expect(ids(s)).toHaveLength(1);
    expect(s.bookings()).toHaveLength(1);
  });

  // The server looks whether the schedule is set up, and who asks, before it looks for the id.
  it.each([
    ['schedule_not_bound', (s: StandIn) => s.invalidNext(BOOK, 'schedule', 'schedule_not_bound')],
    ['RATE_LIMITED', (s: StandIn) => s.refuseNext(BOOK, 'RATE_LIMITED')],
    ['UNAUTHENTICATED', (s: StandIn) => s.refuseNext(BOOK, 'UNAUTHENTICATED')],
    ['NOT_FOUND', (s: StandIn) => s.refuseNext(BOOK, 'NOT_FOUND')],
  ])('a repeat refused with %s says nothing of the call before', async (_, refuse) => {
    const s = createStandIn();
    const m = await open(s);
    s.loseNext(BOOK);
    refuse(s);
    expect(await book(m, input())).toEqual({ result: 'unknown' });
    // Nor does it in the next press.
    refuse(s);
    expect(await book(m, input())).toEqual({ result: 'unknown' });
    expect(await book(m, input())).toMatchObject({ result: 'booked' });
    expect(new Set(ids(s)).size).toBe(1);
    expect(s.bookings()).toHaveLength(1);
  });

  it('the same refusal of a first call is one', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.refuseNext(BOOK, 'RATE_LIMITED');
    expect(await book(m, input())).toMatchObject({
      result: 'refused',
      error: { refusal: 'RATE_LIMITED', noAnswer: false },
    });
    expect(ids(s)).toHaveLength(1);
  });

  it('a repeat that finds the time taken by its own booking is booked', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.loseNext(BOOK);
    // The first call was stored just after the repeat had looked for its id.
    s.invalidNext(BOOK, 'slotId', 'schedule_slot_unavailable');
    expect(await book(m, input())).toMatchObject({ result: 'booked' });
    expect(new Set(ids(s)).size).toBe(1);
    expect(s.bookings()).toHaveLength(1);
  });

  it('a repeat that finds the time taken by somebody else is refused', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.refuseNext(BOOK, 'SERVICE_UNAVAILABLE');
    s.takeSlot(NINE);
    expect(await book(m, input())).toMatchObject({
      result: 'refused',
      error: { refusal: 'schedule_slot_unavailable' },
    });
    expect(m.now().free.slots.map((x) => x.id)).not.toContain(NINE);
    expect(ids(s)).toHaveLength(3);
    // It was an answer: the next press is a new booking.
    await book(m, input());
    expect(ids(s)[3]).not.toBe(ids(s)[0]);
  });

  it('one without an answer keeps its id while something else is booked', async () => {
    const s = createStandIn();
    const m = await open(s);
    for (let i = 0; i < 3; i += 1) s.loseNext(BOOK);
    expect(await book(m, input(NINE))).toEqual({ result: 'unknown' });
    expect(await book(m, input(TEN))).toMatchObject({ result: 'booked' });
    // Its own booking holds the time: with a new id it would be told that it is taken.
    const again = await book(m, input(NINE));
    expect(again).toMatchObject({ result: 'booked' });
    const starts = s.bookings().map((b) => b.values[bookingField('starts_at')]);
    expect(starts).toEqual(['2027-01-04T09:00:00.000Z', '2027-01-04T10:00:00.000Z']);
  });

  it('one that was booked and cancelled since is booked anew by the next press', async () => {
    const s = createStandIn();
    const m = await open(s);
    for (let i = 0; i < 3; i += 1) s.loseNext(BOOK);
    expect(await book(m, input())).toEqual({ result: 'unknown' });
    const first = s.bookings()[0]?.id as string;
    await act(async () => void (await m.now().meetings.cancel(first)));
    const again = await book(m, input());
    expect(again).toMatchObject({
      result: 'booked',
      row: { values: { [bookingField('status')]: 'confirmed' } },
    });
    expect(s.bookings().map((b) => b.values[bookingField('status')])).toEqual([
      'cancelled',
      'confirmed',
    ]);
  });

  it('one that was cancelled since is not booked anew for the next member', async () => {
    const s = createStandIn();
    const m = await open(s);
    for (let i = 0; i < 3; i += 1) s.loseNext(BOOK);
    expect(await book(m, input())).toEqual({ result: 'unknown' });
    const first = s.bookings()[0]?.id as string;
    await act(async () => void (await m.now().meetings.cancel(first)));
    const calls = s.count(BOOK);
    const answer = s.holdNext(BOOK);
    let result: MeetingBookResult | undefined;
    await act(async () => {
      void m
        .now()
        .meetings.book(input())
        .then((r) => {
          result = r;
        });
    });
    s.signIn('u2');
    await act(async () => void (await m.client.refetchQueries({ queryKey: ME_KEY })));
    answer();
    await tick(2_000);
    expect(result).toEqual({ result: 'unknown' });
    expect(s.count(BOOK)).toBe(calls + 1);
    expect(s.bookings()).toHaveLength(1);
  });

  it('a late answer is not given to who pressed once the next member is there', async () => {
    const s = createStandIn();
    const m = await open(s);
    const ends: unknown[] = [];
    const end = (value: unknown) => void ends.push(value);
    const booked = s.holdNext(BOOK);
    await act(async () => void m.now().meetings.book(input()).then(end, end));
    s.signIn('u2');
    await act(async () => void (await m.client.refetchQueries({ queryKey: ME_KEY })));
    booked();
    await tick(2_000);
    expect(ends).toEqual([{ result: 'unknown' }]);
    expect(s.count(BOOK)).toBe(1);

    const id = s.bookings()[0]?.id as string;
    const cancelled = s.holdNext('schedule.cancel');
    await act(async () => void m.now().meetings.cancel(id).then(end, end));
    s.signIn('u3');
    await act(async () => void (await m.client.refetchQueries({ queryKey: ME_KEY })));
    cancelled();
    await tick(10);
    expect(ends[1]).toMatchObject({ code: 'UNAUTHENTICATED', refusal: 'UNAUTHENTICATED' });
  });

  it('is not repeated under the next member after a sign-out', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.refuseNext(BOOK, 'SERVICE_UNAVAILABLE');
    let result: MeetingBookResult | undefined;
    await act(async () => {
      void m
        .now()
        .meetings.book(input())
        .then((r) => {
          result = r;
        });
    });
    expect(s.count(BOOK)).toBe(1);
    await act(async () => clearRuntimeCache());
    await tick(5_000);
    expect(result).toEqual({ result: 'unknown' });
    expect(s.count(BOOK)).toBe(1);
    expect(s.bookings()).toEqual([]);
  });

  it('30 bookings in a row with a lost answer each: none twice', async () => {
    const s = createStandIn({ times: ['09:00'] });
    const m = await open(s);
    for (let day = 0; day < 30; day += 1) {
      const startsAt = new Date(Date.parse('2027-01-05T09:00:00.000Z') + day * 86_400_000);
      s.loseNext('schedule.book');
      await book(m, input(`slot-${startsAt.toISOString()}`));
    }
    expect(s.count('schedule.book')).toBe(60);
    expect(s.bookings()).toHaveLength(30);
  });
});
