// The one polled query of a layer (spec QU17.3): its period without and with the feed, the read
// after 5 s, a hidden tab and the return, and what its neighbour `useFeedChange` hears.
import {
  focusManager,
  type QueryClient,
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFeedAnswers, type FeedAnswer } from '../../src/data/feed.ts';
import {
  FOLLOW_UP_MS,
  feedNames,
  NEWEST_FEED_MS,
  UNDER_WAY_MAX_MS,
  UNDER_WAY_MS,
  useFeedChange,
  useNewestPage,
} from '../../src/data/live/newest-page.ts';
import { createRuntimeQueryClient, POLL_MS, setFeedPolling } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';

type Row = { id: string; moving?: boolean };

const answer = (over: Partial<FeedAnswer>): FeedAnswer => ({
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
const names = (typeId: string, ...ids: string[]) =>
  answer({ types: [{ typeId, ids, partial: false }] });

let unmount: (() => Promise<void>) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

async function mount(options: { feed?: boolean; rows?: Row[] } = {}) {
  const client = createRuntimeQueryClient(options.feed ? { feed: true } : {});
  let rows = options.rows ?? [{ id: 'a' }];
  const read = vi.fn(async (_signal: AbortSignal) => rows);
  const heard = vi.fn();
  let known: QueryClient | undefined;
  function Probe() {
    known = useQueryClient();
    useNewestPage<Row[]>({
      tenantId: 't1',
      queryKey: ['booking', 't1', 'newest'],
      read,
      typeIds: ['booking', undefined],
      underWay: (data) => data.filter((r) => r.moving).map((r) => r.id),
    });
    useFeedChange('t1', (a) => feedNames(a, 'booking', ['b1']), heard);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  );
  await flush();
  const answers = createFeedAnswers({ client, tenantId: 't1', onVersions() {} });
  unmount = async () => {
    answers.stop();
    await act(async () => root.unmount());
  };
  expect(known).toBe(client);
  expect(read).toHaveBeenCalledTimes(1);
  read.mockClear();
  return {
    client,
    read,
    heard,
    setRows: (next: Row[]) => {
      rows = next;
    },
    feed: async (a: FeedAnswer) => {
      await act(async () => answers.handle(a));
      await flush();
    },
  };
}
const visible = async (on: boolean) => {
  await act(async () => focusManager.setFocused(on));
  await flush();
};

describe('useNewestPage', () => {
  it('reads every 30 s without the feed and every 60 s with it, and follows the switch', async () => {
    const { client, read } = await mount();
    await tick(POLL_MS * 2);
    expect(read).toHaveBeenCalledTimes(2);
    let back = () => {};
    await act(async () => {
      back = setFeedPolling(client, true);
    });
    read.mockClear();
    await tick(NEWEST_FEED_MS - 1_000);
    expect(read).toHaveBeenCalledTimes(0);
    await tick(1_100);
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => back());
    read.mockClear();
    await tick(POLL_MS + 100);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads at once when the feed names its type, and once more after 5 s', async () => {
    const { read, feed } = await mount({ feed: true });
    await feed(names('booking', 'b9'));
    expect(read).toHaveBeenCalledTimes(1);
    await tick(FOLLOW_UP_MS - 100);
    expect(read).toHaveBeenCalledTimes(1);
    await tick(200);
    expect(read).toHaveBeenCalledTimes(2);
    await tick(NEWEST_FEED_MS - 1_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('changes meanwhile fall into that one read; the next one starts anew', async () => {
    const { read, feed } = await mount({ feed: true });
    for (let k = 0; k < 4; k += 1) {
      await feed(names('booking', `b${k}`));
      await tick(1_000);
    }
    expect(read).toHaveBeenCalledTimes(1);
    await tick(1_100);
    expect(read).toHaveBeenCalledTimes(2);
    await feed(names('booking', 'b5'));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('does not read for another type or an empty answer', async () => {
    const { read, feed } = await mount({ feed: true });
    await feed(names('task', 'x'));
    await feed(answer({ subjects: ['workflow.lead'] }));
    await tick(FOLLOW_UP_MS + 100);
    expect(read).toHaveBeenCalledTimes(0);
  });

  it('reads once for `all` and `reset`, which the feed itself reads for, and after 5 s', async () => {
    for (const over of [{ all: true }, { reset: true }]) {
      const { read, feed } = await mount({ feed: true });
      await feed(answer(over));
      expect(read).toHaveBeenCalledTimes(1);
      await tick(FOLLOW_UP_MS);
      expect(read).toHaveBeenCalledTimes(2);
      await unmount?.();
    }
  });

  it('hears only its own tenant', async () => {
    const { client, read } = await mount({ feed: true });
    const other = createFeedAnswers({ client, tenantId: 't2', onVersions() {} });
    await act(async () => other.handle(names('booking', 'b1')));
    await tick(FOLLOW_UP_MS + 100);
    other.stop();
    expect(read).toHaveBeenCalledTimes(0);
  });

  it('a hidden tab reads nothing, also on an answer of the feed; its return reads once', async () => {
    for (const feed of [false, true]) {
      const m = await mount({ feed });
      await visible(false);
      await m.feed(names('booking', 'b1'));
      await m.feed(answer({ all: true }));
      await tick(300_000);
      expect(m.read).toHaveBeenCalledTimes(0);
      await visible(true);
      await tick(FOLLOW_UP_MS + 1_000);
      expect(m.read).toHaveBeenCalledTimes(1);
      await unmount?.();
    }
  });

  it('hidden within the 5 s, the second read waits for the return', async () => {
    const { read, feed } = await mount({ feed: true });
    await feed(names('booking', 'b1'));
    await visible(false);
    await tick(FOLLOW_UP_MS * 2);
    expect(read).toHaveBeenCalledTimes(1);
    await visible(true);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads every 3 s while something is under way, for at most a minute', async () => {
    const { read, setRows } = await mount({ rows: [{ id: 'a', moving: true }] });
    await tick(UNDER_WAY_MS * 4);
    expect(read).toHaveBeenCalledTimes(4);
    // A failed read does not end it.
    read.mockRejectedValueOnce(new Error('lost'));
    await tick(UNDER_WAY_MS * 2);
    expect(read).toHaveBeenCalledTimes(6);
    await tick(UNDER_WAY_MAX_MS);
    read.mockClear();
    await tick(POLL_MS + 100);
    expect(read).toHaveBeenCalledTimes(1);
    // The same one again is not a new minute; another one is.
    setRows([
      { id: 'a', moving: true },
      { id: 'b', moving: true },
    ]);
    await tick(POLL_MS + 100);
    read.mockClear();
    await tick(UNDER_WAY_MS * 3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('is aborted and stays silent once nothing shows it', async () => {
    const { read, feed } = await mount({ feed: true });
    await feed(names('booking', 'b1'));
    read.mockImplementationOnce(() => new Promise(() => {}));
    await tick(FOLLOW_UP_MS);
    const signal = read.mock.calls.at(-1)?.[0];
    expect(signal?.aborted).toBe(false);
    await unmount?.();
    unmount = undefined;
    expect(signal?.aborted).toBe(true);
    read.mockClear();
    await tick(300_000);
    expect(read).toHaveBeenCalledTimes(0);
  });
});

describe('useFeedChange', () => {
  it('is called for the rows it asks for, and for a partial answer', async () => {
    const { heard, feed } = await mount({ feed: true });
    await feed(names('booking', 'b2'));
    expect(heard).toHaveBeenCalledTimes(0);
    await feed(names('booking', 'b2', 'b1'));
    expect(heard).toHaveBeenCalledTimes(1);
    await feed(answer({ types: [{ typeId: 'booking', ids: [], partial: true }] }));
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('in a hidden tab is called once, on its return', async () => {
    const { heard, feed } = await mount({ feed: true });
    await visible(false);
    for (let k = 0; k < 3; k += 1) await feed(names('booking', 'b1'));
    expect(heard).toHaveBeenCalledTimes(0);
    await visible(true);
    expect(heard).toHaveBeenCalledTimes(1);
    await visible(false);
    await visible(true);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
