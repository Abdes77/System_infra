import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache } from '../../src/index.ts';
import {
  deferred,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  Probe,
  row,
  seen,
  tick,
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

const recordQueries = (m: Mounted) =>
  m.client
    .getQueryCache()
    .getAll()
    .filter((q) => q.queryKey[0] === 'records' && q.state.data !== undefined);

describe('emptying the cache', () => {
  it('clearRuntimeCache() drops the data at once and a visible block loads it again', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(recordQueries(mounted).length).toBeGreaterThan(0);
    const calls = fake.list.mock.calls.length;
    const answer = deferred<{ rows: RecordRow[]; nextCursor: null }>();
    fake.list.mockImplementation(() => answer.promise);
    await act(async () => {
      clearRuntimeCache();
    });
    expect(recordQueries(mounted)).toHaveLength(0);
    await tick(0);
    expect(seen.records?.rows).toEqual([]);
    expect(seen.records?.status).toBe('pending');
    await act(async () => {
      answer.resolve({ rows: [row('z', { title: 'Other user' })], nextCursor: null });
    });
    await flush();
    expect(fake.list.mock.calls.length).toBe(calls + 1);
    expect(titles()).toEqual(['Other user']);
  });

  it('removes the data of a query nobody watches', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    mounted.client.setQueryData(['records', 't1', 'invoice', 'list', {}], { pages: [] });
    await act(async () => {
      clearRuntimeCache();
    });
    expect(mounted.client.getQueryData(['records', 't1', 'invoice', 'list', {}])).toBeUndefined();
  });

  it('clears when me.get returns a new permissionsVersion, and only then', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    mounted.client.setQueryData(['records', 't1', 'invoice', 'list', {}], { pages: [] });
    await tick(30_500);
    // Same version: the data of an unwatched query is still there.
    expect(mounted.client.getQueryData(['records', 't1', 'invoice', 'list', {}])).toBeDefined();
    fake.me.mockImplementation(async () => meOf({ version: 2 }));
    await tick(30_000);
    expect(mounted.client.getQueryData(['records', 't1', 'invoice', 'list', {}])).toBeUndefined();
    // The visible block was reset and fetched again.
    expect(titles()).toEqual(['A', 'B']);
  });

  it('clears on a tenant switch and keys the new data by the new tenant', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    mounted.client.setQueryData(['records', 't1', 'invoice', 'list', {}], { pages: [] });
    fake.me.mockImplementation(async () => meOf({ tenant: 't2' }));
    await tick(30_500);
    expect(mounted.client.getQueryData(['records', 't1', 'invoice', 'list', {}])).toBeUndefined();
    const tenants = mounted.client
      .getQueryCache()
      .getAll()
      .filter((q) => q.queryKey[0] === 'records' && q.state.data !== undefined)
      .map((q) => q.queryKey[1]);
    expect(tenants.length).toBeGreaterThan(0);
    expect(new Set(tenants)).toEqual(new Set(['t2']));
  });
});
