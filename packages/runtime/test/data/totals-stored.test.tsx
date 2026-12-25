// TS9BS10 (docs/design/part-32.md 2.4 and 2.12, track TS9B): a total the server answered from
// stored totals reaches the block hook with `computedAt` and `advice`, and while the change feed
// runs it is still asked every `POLL_MS`. The feed announces a save before the upkeep added it to
// the stored totals and announces nothing when it did, so the re-read can answer the old number.
import { useRecords, useTotals } from '@erp/blocks';
import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedAnswer } from '../../src/data/feed.ts';
import {
  createRuntimeQueryClient,
  feedPolling,
  POLL_MS,
  type RuntimeApi,
  RuntimeDataProvider,
} from '../../src/index.ts';
import { fakeApi, flush, meOf, seen, TotalsProbe, tick } from './helpers.tsx';

const answer = (over: Partial<FeedAnswer> = {}): FeedAnswer => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects: [],
  permissionsVersion: 1,
  configVersion: 1,
  pollSeconds: 15,
  ...over,
});

interface Served {
  groups: { key: null; values: number[] }[];
  truncated: boolean;
  computedAt?: string;
  advice?: { reason: 'group' };
}

const served = (count: number, computedAt?: string): Served => ({
  groups: [{ key: null, values: [count] }],
  truncated: false,
  ...(computedAt ? { computedAt } : {}),
});

const OLD = '2026-12-01T10:00:00.000Z';
const NEW = '2026-12-01T10:00:40.000Z';

/** A tenant with the change feed: `server.now` is what `records.totals` answers at the moment. */
function feedApi(first: Served) {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'changes.feed'] }));
  const server = { now: first };
  fake.totals.mockImplementation(async () => server.now);
  const queue: FeedAnswer[] = [];
  const since = vi.fn(async (_input: { cursor: string | null }) => queue.shift() ?? answer());
  return { ...fake, api: { ...fake.api, changes: { since } } as RuntimeApi, server, queue, since };
}

let mounted: { client: QueryClient; unmount(): Promise<void> } | undefined;

async function mount(api: RuntimeApi, node: ReactNode) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = createRuntimeQueryClient();
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={client} fallback={<p>loading me</p>}>
        {node}
      </RuntimeDataProvider>,
    );
  });
  await flush();
  mounted = {
    client,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
  return mounted;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

/** The number on the screen. */
function Total() {
  const state = useTotals({ typeId: 'task', measures: [{ fn: 'count' }] });
  return <output>{String(state.groups[0]?.values[0] ?? '')}</output>;
}
const onScreen = () => document.querySelector('output')?.textContent;

function List() {
  const state = useRecords({ typeId: 'task' });
  return <p>{state.rows.length}</p>;
}

/** The feed asks at once when the tab becomes visible again. */
const pollNow = async () => {
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await flush();
};

describe('a total from stored totals while the change feed runs', () => {
  it('stale-total-followed: a re-read that answers the old number is followed by another after POLL_MS', async () => {
    const fake = feedApi(served(2, OLD));
    const { client } = await mount(fake.api, <Total />);
    expect(feedPolling(client)).toBe(true);
    expect(fake.totals).toHaveBeenCalledTimes(1);
    expect(onScreen()).toBe('2');

    // A save is announced; the upkeep has not run, so the re-read answers as before.
    fake.queue.push(answer({ types: [{ typeId: 'task', ids: ['c'], partial: false }] }));
    await tick(5_000);
    await pollNow();
    expect(fake.totals).toHaveBeenCalledTimes(2);
    expect(onScreen()).toBe('2');

    // The upkeep runs. No further change is announced, and only the interval asks again.
    fake.server.now = served(3, NEW);
    await tick(POLL_MS - 1_000);
    expect(fake.totals).toHaveBeenCalledTimes(2);
    await tick(1_500);
    expect(fake.totals).toHaveBeenCalledTimes(3);
    expect(onScreen()).toBe('3');
    expect(fake.queue).toHaveLength(0);

    // A hidden tab asks nothing.
    await act(async () => focusManager.setFocused(false));
    await tick(5 * POLL_MS);
    expect(fake.totals).toHaveBeenCalledTimes(3);
  });

  it('live-total-unpolled: a total without computedAt and a list are not asked again', async () => {
    const fake = feedApi(served(2));
    const { client } = await mount(
      fake.api,
      <>
        <Total />
        <List />
      </>,
    );
    expect(feedPolling(client)).toBe(true);
    await tick(10 * POLL_MS);
    expect(fake.totals).toHaveBeenCalledTimes(1);
    expect(fake.list).toHaveBeenCalledTimes(1);
  });

  it('live-total-unpolled: the first answer without computedAt ends the interval', async () => {
    const fake = feedApi(served(2, OLD));
    await mount(
      fake.api,
      <>
        <Total />
        <List />
      </>,
    );
    fake.server.now = served(3);
    await tick(POLL_MS + 500);
    expect(fake.totals).toHaveBeenCalledTimes(2);
    expect(onScreen()).toBe('3');
    await tick(10 * POLL_MS);
    expect(fake.totals).toHaveBeenCalledTimes(2);
    expect(fake.list).toHaveBeenCalledTimes(1);
  });
});

describe('useTotals', () => {
  it('hook: gives computedAt and advice when the server sent them', async () => {
    const fake = fakeApi();
    fake.totals.mockImplementation(async () => ({
      ...served(2, OLD),
      advice: { reason: 'group' },
    }));
    await mount(fake.api, <TotalsProbe />);
    expect(seen.totals?.status).toBe('success');
    expect(seen.totals?.computedAt).toBe(OLD);
    expect(seen.totals?.advice).toEqual({ reason: 'group' });
  });

  it('hook: has neither key when the server sent neither', async () => {
    const fake = fakeApi();
    await mount(fake.api, <TotalsProbe />);
    expect(seen.totals?.status).toBe('success');
    expect(seen.totals).not.toHaveProperty('computedAt');
    expect(seen.totals).not.toHaveProperty('advice');
  });
});
