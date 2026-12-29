// The free times: 31 local days of the business's zone at a time, each following span from local
// midnight, so no morning is lost whatever the time of day, the change of the clocks, or where the
// member is.
import { focusManager, onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { createStandIn, mountMeetings, type StandIn } from './stand-in.ts';

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  // 15:00 in UTC.
  vi.useFakeTimers({ now: Date.parse('2027-01-04T15:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function open(s: StandIn) {
  const state = { open: true };
  const m = await mountMeetings(s, (meetings) => ({
    meetings,
    free: meetings.useFreeTimes(state.open),
  }));
  mounted = m;
  return {
    ...m,
    free: () => m.now().free,
    ids: () => m.now().free.slots.map((x) => x.id),
    days: () => [...new Set(m.now().free.slots.map((x) => x.startsAt.slice(0, 10)))],
    setOpen: async (next: boolean) => {
      state.open = next;
      await m.redraw();
    },
  };
}
type Drawer = Awaited<ReturnType<typeof open>>;

async function show(m: Drawer, isoDay: string) {
  await act(async () => m.free().showMonth(isoDay));
  for (let i = 0; i < 12; i += 1) await flush();
}
async function next(m: Drawer) {
  let found: Awaited<ReturnType<ReturnType<Drawer['free']>['findNext']>> | undefined;
  await act(async () => {
    void m
      .free()
      .findNext()
      .then((slot) => {
        found = slot;
      });
  });
  for (let i = 0; i < 20 && found === undefined; i += 1) await flush();
  if (found === undefined) throw new Error('findNext has not answered');
  // The component is drawn with what was read.
  await flush();
  return found;
}
const from = (s: StandIn) => s.inputs<{ from?: string }>('schedule.slots').map((i) => i.from);

describe('the spans', () => {
  it('the first starts now; only 31 days are asked for', async () => {
    const s = createStandIn({ times: ['09:00', '16:00'] });
    const m = await open(s);
    expect(s.inputs('schedule.slots')).toEqual([{ days: 31 }]);
    expect(m.free()).toMatchObject({
      status: 'success',
      timeZone: 'UTC',
      spanEnd: '2027-02-03',
      ended: false,
      loading: false,
      error: null,
    });
    // 09:00 of today is past, 16:00 is not.
    expect(m.ids()[0]).toBe('slot-2027-01-04T16:00:00.000Z');
    expect(m.days()).toHaveLength(31);
  });

  it('a free time at 09:00 on day 32 when opened at 15:00', async () => {
    const s = createStandIn({ times: ['09:00'] });
    const m = await open(s);
    await show(m, '2027-02-01');
    expect(from(s)).toEqual([undefined, '2027-02-04T00:00:00.000Z']);
    // Day 1 is today, day 32 is 4 February.
    expect(m.ids()).toContain('slot-2027-02-04T09:00:00.000Z');
    expect(m.days()).toContain('2027-02-03');
    expect(m.free().spanEnd).toBe('2027-03-06');
  });

  it.each([
    // The clocks go forward on 28 March 2027, between the first day and day 32.
    ['2027-03-10T14:00:00.000Z', '2027-04-09T22:00:00.000Z', '2027-04-10T07:00:00.000Z'],
    // And back on 25 October 2026.
    ['2026-10-10T13:00:00.000Z', '2026-11-09T23:00:00.000Z', '2026-11-10T08:00:00.000Z'],
  ])('across a change of the clocks in the business’s zone (%s)', async (now, start, nine) => {
    vi.setSystemTime(Date.parse(now));
    const s = createStandIn({ times: ['09:00'], timeZone: 'Europe/Paris' });
    const m = await open(s);
    const firstSpanEnd = m.free().spanEnd as string;
    await act(async () => void m.free().findNext());
    await show(m, nine.slice(0, 10));
    expect(from(s)[1]).toBe(start);
    expect(m.ids()).toContain(`slot-${nine}`);
    expect((m.free().spanEnd as string) > firstSpanEnd).toBe(true);
    // Every day of the spans has its time, once.
    expect(m.ids()).toHaveLength(new Set(m.ids()).size);
  });

  it.each([
    ['Pacific/Kiritimati', 'Europe/Paris', '2027-02-03T23:00:00.000Z'],
    ['Pacific/Pago_Pago', 'Europe/Paris', '2027-02-03T23:00:00.000Z'],
    ['Europe/Paris', 'Pacific/Kiritimati', '2027-02-04T10:00:00.000Z'],
    ['Europe/Paris', 'Pacific/Pago_Pago', '2027-02-04T11:00:00.000Z'],
  ])('a member in %s of a business in %s', async (member, business, start) => {
    vi.stubEnv('TZ', member);
    const s = createStandIn({ times: ['00:00', '23:30'], timeZone: business });
    const m = await open(s);
    await show(m, '2027-02-20');
    expect(from(s)[1]).toBe(start);
    // Both ends of every day of both spans: 62 days from the business's today, none lost.
    const all = m.ids();
    expect(all).toHaveLength(new Set(all).size);
    const starts = m.free().slots.map((x) => Date.parse(x.startsAt));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(Math.max(...starts.slice(1).map((t, i) => t - (starts[i] as number)))).toBeLessThan(
      86_400_000,
    );
    expect(all.length).toBeGreaterThanOrEqual(123);
  });

  it.each([
    // The day the clocks go forward at midnight has no 00:00: 5 September 2027.
    ['America/Santiago', '2027-08-05T15:00:00.000Z', '2027-09-05T04:00:00.000Z'],
    // And back at midnight, which then comes twice: 1 November 2026 in Havana.
    ['America/Havana', '2026-10-01T15:00:00.000Z', '2026-11-01T04:00:00.000Z'],
  ])('a span that starts on a midnight the clocks change (%s)', async (timeZone, now, start) => {
    vi.setSystemTime(Date.parse(now));
    const s = createStandIn({ times: ['01:30', '23:30'], timeZone });
    const m = await open(s);
    await show(m, start.slice(0, 10));
    expect(from(s)[1]).toBe(start);
    const nights = m.free().slots.filter((x) => new Date(x.startsAt).getUTCHours() < 12);
    const days = nights.map((x) =>
      new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(x.startsAt)),
    );
    // 01:30 and 23:30 of each of the 62 days, none twice: today's 01:30 is past.
    expect(new Set(days).size).toBe(62);
    expect(m.ids()).toHaveLength(123);
  });

  it('midnight passes while the drawer is open: no day is lost and no time comes twice', async () => {
    vi.setSystemTime(Date.parse('2027-01-04T23:59:00.000Z'));
    const s = createStandIn({ times: ['00:00', '23:30'] });
    const m = await open(s);
    await tick(2 * 60_000);
    await show(m, '2027-02-20');
    expect(from(s)[1]).toBe('2027-02-04T00:00:00.000Z');
    expect(m.ids()).toHaveLength(new Set(m.ids()).size);
    // 5 January to 6 March.
    expect(m.days()).toHaveLength(61);
  });

  it('a month further ahead loads every span up to its end, and a loaded one nothing', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.forget();
    await show(m, '2027-01-15');
    expect(s.count()).toBe(0);
    await show(m, '2027-04-01');
    // 4 January and 31 days each: to 3 February, 6 March, 6 April, 7 May.
    expect(s.count('schedule.slots')).toBe(3);
    expect(m.free().spanEnd).toBe('2027-05-07');
    expect(new Set(m.ids()).size).toBe(m.ids().length);
  });

  it('a month asked for while the first span is on its way waits for it', async () => {
    const s = createStandIn();
    const release = s.holdNext('schedule.slots');
    const m = await open(s);
    expect(m.free()).toMatchObject({ status: 'pending', loading: true, slots: [] });
    await act(async () => {
      m.free().showMonth('2027-02-01');
      m.free().showMonth('2027-02-01');
    });
    release();
    for (let i = 0; i < 12; i += 1) await flush();
    expect(s.count('schedule.slots')).toBe(2);
    expect(m.free().spanEnd).toBe('2027-03-06');
  });
});

describe('the next free time', () => {
  it('is the first one loaded, without a read', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.forget();
    expect((await next(m))?.startsAt).toBe('2027-01-04T15:00:00.000Z');
    expect(s.count()).toBe(0);
  });

  it('is found after two empty spans', async () => {
    const s = createStandIn({ times: ['09:00'] });
    // Days 1 to 62.
    s.closeDays('2027-01-04', '2027-03-06');
    const m = await open(s);
    expect(m.free().slots).toEqual([]);
    expect((await next(m))?.startsAt).toBe('2027-03-07T09:00:00.000Z');
    expect(s.count('schedule.slots')).toBe(3);
    expect(m.free().ended).toBe(false);
    expect(m.ids()[0]).toBe('slot-2027-03-07T09:00:00.000Z');
  });

  it('there is none after 180 days without one, and nothing further is asked', async () => {
    const s = createStandIn({ maxDaysAhead: -1 });
    const m = await open(s);
    expect(await next(m)).toBeNull();
    await flush();
    // Six spans of 31 days.
    expect(s.count('schedule.slots')).toBe(6);
    expect(m.free()).toMatchObject({ ended: true, slots: [], loading: false, error: null });
    s.forget();
    expect(await next(m)).toBeNull();
    await show(m, '2028-12-01');
    expect(s.count()).toBe(0);
  });

  it('the end is counted from the last free time', async () => {
    const s = createStandIn({ maxDaysAhead: 10 });
    const m = await open(s);
    await show(m, '2028-12-01');
    expect(s.count('schedule.slots')).toBe(7);
    expect(m.free().ended).toBe(true);
    expect(m.days()).toHaveLength(11);
  });

  it('is null when a read fails, and the error is said', async () => {
    const s = createStandIn({ times: ['09:00'] });
    s.closeDays('2027-01-04', '2027-02-03');
    const m = await open(s);
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    expect(await next(m)).toBeNull();
    await flush();
    expect(m.free()).toMatchObject({ status: 'success', ended: false });
    expect(m.free().error?.refusal).toBe('INTERNAL_SERVER_ERROR');
    // Tried again.
    expect((await next(m))?.startsAt).toBe('2027-02-04T09:00:00.000Z');
    expect(m.free().error).toBeNull();
  });
});

describe('closed, taken, read again', () => {
  it('a closed drawer reads nothing, not even when asked for a month', async () => {
    const s = createStandIn();
    const m = await open(s);
    await m.setOpen(false);
    s.forget();
    await show(m, '2027-06-01');
    await tick(5 * 60_000);
    expect(s.count()).toBe(0);
    await m.setOpen(true);
    await flush();
    expect(s.count('schedule.slots')).toBe(1);
  });

  it('a time somebody else took is gone after a read, with every loaded span kept', async () => {
    const s = createStandIn({ times: ['09:00'] });
    const m = await open(s);
    await show(m, '2027-02-20');
    const taken = 'slot-2027-02-10T09:00:00.000Z';
    s.takeSlot(taken);
    s.forget();
    await m.setOpen(false);
    await m.setOpen(true);
    for (let i = 0; i < 6; i += 1) await flush();
    expect(s.count('schedule.slots')).toBe(2);
    expect(m.ids()).not.toContain(taken);
    expect(m.free().spanEnd).toBe('2027-03-06');
  });

  it('a span added while all are read anew is not lost', async () => {
    const s = createStandIn();
    const m = await open(s);
    // The first span of a read of all is held back, a further span is added meanwhile.
    const release = s.holdNext('schedule.slots');
    await act(async () => void m.client.invalidateQueries({ queryKey: ['meetings'] }));
    await show(m, '2027-02-20');
    expect(m.free().spanEnd).toBe('2027-03-06');
    s.forget();
    release();
    for (let i = 0; i < 6; i += 1) await flush();
    expect(s.count('schedule.slots')).toBe(1);
    expect(m.free().spanEnd).toBe('2027-03-06');
  });

  it('reread drops every span and reads from the first', async () => {
    const s = createStandIn();
    const m = await open(s);
    await show(m, '2027-04-01');
    s.forget();
    await act(() => m.free().reread());
    await flush();
    expect(s.inputs('schedule.slots')).toEqual([{ days: 31 }]);
    expect(m.free().spanEnd).toBe('2027-02-03');
  });

  it('a first read that fails is an error until it is read again', async () => {
    const s = createStandIn();
    s.unbind();
    const m = await open(s);
    expect(m.free()).toMatchObject({ status: 'error', slots: [], spanEnd: null, timeZone: null });
    expect(m.free().error?.refusal).toBe('schedule_not_bound');
    expect(await next(m)).toBeNull();
    s.unbind(false);
    await act(() => m.free().reread());
    await flush();
    expect(m.free()).toMatchObject({ status: 'success', error: null });
  });

  it('a refusal that takes them away empties the times', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.refuseNext('schedule.slots', 'FORBIDDEN');
    await show(m, '2027-04-01');
    expect(m.free()).toMatchObject({ status: 'error', slots: [], spanEnd: null });
    expect(m.free().error?.refusal).toBe('FORBIDDEN');
    // Nor does the search give one of them, or a read that only fails.
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    expect(await next(m)).toBeNull();
    await flush();
    expect(m.free()).toMatchObject({ status: 'error', slots: [], spanEnd: null });
    // The right is back.
    expect(await next(m)).not.toBeNull();
    expect(m.free()).toMatchObject({ status: 'success', error: null });
  });

  it('the error of a further span is over when all were read again', async () => {
    const s = createStandIn();
    const m = await open(s);
    s.refuseNext('schedule.slots', 'INTERNAL_SERVER_ERROR');
    await show(m, '2027-04-01');
    expect(m.free().error?.refusal).toBe('INTERNAL_SERVER_ERROR');
    await m.setOpen(false);
    await tick(1_000);
    await m.setOpen(true);
    await flush();
    expect(m.free()).toMatchObject({ status: 'success', error: null });
  });

  it('the search ends without a connection, and says why', async () => {
    const s = createStandIn({ times: ['09:00'] });
    s.closeDays('2027-01-04', '2027-02-03');
    const m = await open(s);
    onlineManager.setOnline(false);
    s.loseNext('schedule.slots');
    expect(await next(m)).toBeNull();
    expect(m.free()).toMatchObject({ status: 'success', ended: false, loading: false });
    expect(m.free().error).not.toBeNull();
    onlineManager.setOnline(true);
    expect((await next(m))?.startsAt).toBe('2027-02-04T09:00:00.000Z');
  });
});
