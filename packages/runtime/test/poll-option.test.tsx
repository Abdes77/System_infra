// `createRuntimeQueryClient({ poll: false })`: a client that asks on no clock, neither by its defaults
// nor by the reads that bring a period of their own (`me`, the computed values). Without the option
// everything is asked as before.
import { useComputed, useRecord, useRecords, useTotals } from '@erp/blocks';
import { focusManager, type Query } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pollEvery, serveOffline } from '../src/data/cache.ts';
import {
  createRuntimeQueryClient,
  FEED_ME_POLL_MS,
  POLL_MS,
  type RuntimeApi,
  RuntimeDataProvider,
  type RuntimeQueryClientOptions,
  setFeedPolling,
} from '../src/data/index.ts';
import type { OfflineRuntime } from '../src/offline-app/runtime.ts';
import { type FakeApi, FakeApiError, fakeApi, flush, tick } from './data/helpers.tsx';

const FIVE_MINUTES = 300_000;

/** A page with a list, a record, a total and a calculated field. */
function Page() {
  useRecords({ typeId: 'task' });
  useRecord('task', 'a');
  useTotals({ typeId: 'task', measures: [{ fn: 'count' }] });
  useComputed('task', ['a']);
  return null;
}

let unmount: (() => Promise<void>) | undefined;

async function mount(api: RuntimeApi, options?: RuntimeQueryClientOptions) {
  const client = createRuntimeQueryClient(options);
  const root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={client}>
        <Page />
      </RuntimeDataProvider>,
    );
  });
  unmount = () => act(async () => root.unmount());
  await flush();
  return client;
}

/** The fake with formulas; `stale`: the server is still working the value out. */
function withComputed(stale = false) {
  const fake = fakeApi();
  const computed = vi.fn(async () => ({ a: { total: { value: 5, partial: false, stale } } }));
  const plans = vi.fn(async () => ({ types: {} }));
  const api = {
    ...fake.api,
    records: { ...fake.api.records, computed },
    formulas: { plans },
  } as unknown as RuntimeApi;
  const calls = () =>
    [fake.me, fake.list, fake.get, fake.totals, computed].map((fn) => fn.mock.calls.length);
  return { ...fake, api, computed, plans, calls };
}

beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('a client that asks on no clock', () => {
  it('asks nothing in five quiet minutes, on a page with a calculated field', async () => {
    const fake = withComputed();
    await mount(fake.api, { poll: false });
    expect(fake.calls()).toEqual([1, 1, 1, 1, 1]);
    await tick(FIVE_MINUTES);
    expect(fake.calls()).toEqual([1, 1, 1, 1, 1]);
  });

  it('nor for a value the server is still working out, nor for one that was refused', async () => {
    const stale = withComputed(true);
    await mount(stale.api, { poll: false });
    await tick(FIVE_MINUTES);
    expect(stale.computed).toHaveBeenCalledTimes(1);
    await unmount?.();
    const refused = withComputed();
    (refused.plans as FakeApi['me']).mockRejectedValue(new FakeApiError('INTERNAL'));
    refused.computed.mockRejectedValue(new FakeApiError('INTERNAL'));
    await mount(refused.api, { poll: false });
    const before = refused.calls();
    await tick(FIVE_MINUTES);
    expect(refused.calls()).toEqual(before);
  });

  it('asks again when the window comes back', async () => {
    const fake = withComputed();
    await mount(fake.api, { poll: false });
    await act(async () => focusManager.setFocused(false));
    await act(async () => focusManager.setFocused(true));
    await flush();
    expect(fake.calls()).toEqual([2, 2, 2, 2, 2]);
  });

  it('has no period from the start, and none while a change feed runs', () => {
    const client = createRuntimeQueryClient({ poll: false });
    expect(pollEvery(client, POLL_MS)).toBe(false);
    client.setQueryData(['records', 't1', 'task', 'totals'], {
      computedAt: '2030-01-01T00:00:00.000Z',
    });
    const [total] = client.getQueryCache().getAll() as [Query];
    const interval = client.getDefaultOptions().queries?.refetchInterval;
    const ask = interval as Extract<typeof interval, (...asked: never[]) => unknown>;
    expect(ask(total)).toBe(false);
    setFeedPolling(client, true);
    expect(ask(total)).toBe(false);
  });
});

describe('without the option', () => {
  it('all of it is asked every 30 seconds', async () => {
    const fake = withComputed();
    const client = await mount(fake.api);
    expect(fake.calls()).toEqual([1, 1, 1, 1, 1]);
    for (let round = 2; round <= 11; round++) {
      await tick(POLL_MS);
      expect(fake.calls()).toEqual([round, round, round, round, round]);
    }
    expect(pollEvery(client, FEED_ME_POLL_MS)).toBe(FEED_ME_POLL_MS);
  });

  it('nothing while a client with offline use has no connection, and all of it once it has', () => {
    const client = createRuntimeQueryClient();
    client.setQueryData(['records', 't1', 'task', 'list'], []);
    const [list] = client.getQueryCache().getAll() as [Query];
    const period = () => {
      const interval = client.getDefaultOptions().queries?.refetchInterval;
      return typeof interval === 'function' ? interval(list) : interval;
    };
    let state = 'offline';
    const offline = { connection: { state: () => state } } as unknown as OfflineRuntime;
    serveOffline(client, offline);
    expect(period()).toBe(false);
    state = 'online';
    expect(period()).toBe(POLL_MS);
    state = 'offline';
    serveOffline(client, undefined);
    expect(period()).toBe(POLL_MS);
  });

  it('and nothing in a window nobody sees', async () => {
    const fake = withComputed();
    await mount(fake.api);
    await act(async () => focusManager.setFocused(false));
    await tick(FIVE_MINUTES);
    expect(fake.calls()).toEqual([1, 1, 1, 1, 1]);
  });
});
