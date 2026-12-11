import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fakeApi,
  flush,
  type Mounted,
  mountRuntime,
  Probe,
  row,
  seen,
  TotalsProbe,
  titles,
} from './helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

describe('the data hooks', () => {
  it('shows a fallback until me.get has answered, then reads records through the API', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(fake.me).toHaveBeenCalledTimes(1);
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual(['A', 'B']);
    expect(seen.records?.status).toBe('success');
    expect(seen.records?.hasMore).toBe(false);
  });

  it('keys every query by tenant, type and query', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(
      fake.api,
      <>
        <Probe recordId="a" sort={[{ field: 'title', dir: 'asc' }]} />
        <TotalsProbe />
      </>,
    );
    const keys = mounted.client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey)
      .filter((k) => k[0] === 'records');
    expect(keys.length).toBeGreaterThanOrEqual(4);
    for (const key of keys) {
      expect(key[1]).toBe('t1');
      expect(key[2]).toBe('task');
    }
    const list = keys.find((k) => k[3] === 'list');
    expect(list?.[4]).toMatchObject({ sort: [{ field: 'title', dir: 'asc' }] });
    expect(keys.map((k) => k[3]).sort()).toEqual(['labels', 'list', 'record', 'totals']);
    expect(seen.record?.row?.id).toBe('a');
    expect(seen.totals?.groups[0]?.values).toEqual([2]);
  });

  it('passes capped through from the totals result', async () => {
    const fake = fakeApi();
    fake.totals.mockImplementation(async () => ({
      groups: [{ key: null, values: [10000] }],
      truncated: false,
      capped: true,
    }));
    mounted = await mountRuntime(fake.api, <TotalsProbe />);
    expect(seen.totals?.capped).toBe(true);
  });

  it('leaves capped out when the totals result has none', async () => {
    mounted = await mountRuntime(fakeApi().api, <TotalsProbe />);
    expect(seen.totals && 'capped' in seen.totals).toBe(false);
  });

  it('loads the next page with the keyset cursor', async () => {
    const fake = fakeApi();
    fake.list.mockImplementation(async (input: { cursor?: string }) =>
      input.cursor
        ? { rows: [row('c', { title: 'C' })], nextCursor: null }
        : { rows: [row('a', { title: 'A' })], nextCursor: 'k1' },
    );
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(seen.records?.hasMore).toBe(true);
    seen.records?.loadMore();
    await flush();
    expect(fake.list).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'k1' }));
    expect(titles()).toEqual(['A', 'C']);
    expect(seen.records?.hasMore).toBe(false);
  });

  it('reads nothing for a null record id and reports an API error with its code', async () => {
    const fake = fakeApi();
    fake.list.mockRejectedValue(Object.assign(new Error('Not allowed'), { code: 'FORBIDDEN' }));
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(fake.get).not.toHaveBeenCalled();
    expect(seen.record).toMatchObject({ status: 'success', row: null });
    expect(seen.records?.status).toBe('error');
    expect(seen.records?.error).toMatchObject({ code: 'FORBIDDEN', message: 'Not allowed' });
  });
});
