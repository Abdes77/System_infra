// What is typed into the booking form stays while the drawer is closed or the page is left: in
// memory, by form, never in the browser's storage.
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import { createStandIn, mountMeetings, type StandIn } from './stand-in.ts';

const EMPTY = {
  day: null,
  slotId: null,
  title: '',
  name: '',
  email: '',
  phone: '',
  location: '',
  notes: '',
};

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-04T08:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  localStorage.clear();
  sessionStorage.clear();
  vi.useRealTimers();
});

async function forms(s: StandIn, client?: Parameters<typeof mountMeetings>[2]) {
  const m = await mountMeetings(
    s,
    (meetings) => ({ page: meetings.useForm('page'), lead: meetings.useForm('lead-1') }),
    client,
  );
  mounted = m;
  return m;
}

describe('the form', () => {
  it('starts empty, takes patches and keeps each form apart', async () => {
    const m = await forms(createStandIn());
    expect(m.now().page[0]).toEqual(EMPTY);
    await act(async () => m.now().page[1]({ name: 'Ada' }));
    await act(async () => m.now().page[1]({ day: '2027-01-05', title: 'Call' }));
    expect(m.now().page[0]).toEqual({ ...EMPTY, name: 'Ada', day: '2027-01-05', title: 'Call' });
    expect(m.now().lead[0]).toEqual(EMPTY);
  });

  it('two patches in one press both stay, and the two functions keep their identity', async () => {
    const m = await forms(createStandIn());
    const [, patch, clear] = m.now().page;
    await act(async () => {
      patch({ name: 'Ada' });
      patch({ phone: '1' });
    });
    expect(m.now().page[0]).toMatchObject({ name: 'Ada', phone: '1' });
    expect(m.now().page[1]).toBe(patch);
    expect(m.now().page[2]).toBe(clear);
  });

  it('is there again after the page was left, and after new rights', async () => {
    const s = createStandIn();
    const first = await forms(s);
    await act(async () => first.now().lead[1]({ notes: 'typed' }));
    await first.unmount();
    const second = await forms(s, { client: first.client });
    expect(second.now().lead[0].notes).toBe('typed');
    s.newRights();
    await act(async () => void (await second.client.refetchQueries({ queryKey: ['me'] })));
    await flush();
    expect(second.now().lead[0].notes).toBe('typed');
  });

  it('clear empties that form only', async () => {
    const m = await forms(createStandIn());
    await act(async () => {
      m.now().page[1]({ name: 'Ada' });
      m.now().lead[1]({ name: 'Grace' });
    });
    await act(async () => m.now().page[2]());
    expect(m.now().page[0]).toEqual(EMPTY);
    expect(m.now().lead[0].name).toBe('Grace');
  });

  it('is gone at sign-out, and was never in the storage of the browser', async () => {
    const m = await forms(createStandIn());
    await act(async () => m.now().page[1]({ name: 'Ada Lovelace', email: 'ada@example.test' }));
    await tick(60_000);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('Ada');
    await act(async () => clearRuntimeCache());
    await flush();
    expect(m.now().page[0]).toEqual(EMPTY);
  });

  it('is not in the query cache under the records, which the device keeps', async () => {
    const s = createStandIn();
    s.add({ startsAt: '2027-01-05T10:00:00.000Z' });
    const m = await mountMeetings(s, (meetings) => ({
      upcoming: meetings.useUpcoming(),
      free: meetings.useFreeTimes(true),
    }));
    mounted = m;
    const keys = m.client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey.slice(0, 2));
    expect(keys.filter((k) => k[0] === 'records')).toEqual([]);
    expect(keys).toContainEqual(['meetings', 't1']);
  });
});
