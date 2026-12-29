import {
  focusManager,
  InfiniteQueryObserver,
  onlineManager,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backoffMs,
  createFeedAnswers,
  type FeedAnswer,
  type FeedApi,
  onFeed,
  startFeed,
  useFeedSubject,
} from '../src/data/feed.ts';
import { recordKey } from '../src/data/keys.ts';
import { listOptions, recordOptions, totalsOptions } from '../src/data/queries.ts';
import { FakeApiError, fakeApi } from './data/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T = 't1';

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

/** A fake `changes.since`: answers from `queue` (an Error is thrown), else a plain answer. */
function fakeFeed() {
  const queue: (FeedAnswer | Error)[] = [];
  const times: number[] = [];
  const since = vi.fn(async (_input: { cursor: string | null }) => {
    times.push(Date.now());
    const next = queue.shift() ?? answer();
    if (next instanceof Error) throw next;
    return next;
  });
  const api = { changes: { since } } as unknown as FeedApi;
  /** Gaps between polls, in seconds. */
  const gaps = () => times.slice(1).map((t, i) => (t - (times[i] as number)) / 1000);
  return { api, since, queue, times, gaps };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const flush = () => tick(1);
const input = (type = 'keydown') => window.dispatchEvent(new Event(type));

let stops: (() => void)[] = [];
const keep = (stop: () => void) => {
  stops.push(stop);
  return stop;
};
const stopAll = () => {
  for (const stop of stops) stop();
  stops = [];
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  stopAll();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function start(
  feed: ReturnType<typeof fakeFeed>,
  over: Partial<Parameters<typeof startFeed>[0]> = {},
) {
  const onVersions = vi.fn();
  const onRefused = vi.fn();
  const client = new QueryClient();
  keep(startFeed({ api: feed.api, client, tenantId: T, onVersions, onRefused, ...over }));
  return { onVersions, onRefused, client };
}

describe('the poller: timing', () => {
  it('polls every 60 seconds without input and every 15 within 2 minutes of input', async () => {
    const feed = fakeFeed();
    start(feed);
    await flush();
    expect(feed.since).toHaveBeenCalledTimes(1);
    await tick(58_000);
    expect(feed.since).toHaveBeenCalledTimes(1);
    await tick(2_000);
    expect(feed.since).toHaveBeenCalledTimes(2);
    // Input 5 s after that poll: the waiting idle poll comes forward to 15 s after it.
    await tick(5_000);
    input('pointerdown');
    await tick(10_000);
    expect(feed.since).toHaveBeenCalledTimes(3);
    await tick(15_000);
    expect(feed.since).toHaveBeenCalledTimes(4);
    // Kept short while the input (at 65 s) is under 2 minutes old: the poll at 180 s is the
    // last to choose 15; the one at 195 s chooses 60.
    await tick(240_000);
    const t0 = feed.times[0] as number;
    expect(feed.times.map((t) => (t - t0) / 1000)).toEqual([
      0, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 255, 315,
    ]);
  });

  it('takes key, touch and scroll as input too', async () => {
    for (const type of ['keydown', 'touchstart', 'scroll']) {
      const feed = fakeFeed();
      start(feed);
      await flush();
      input(type);
      await tick(15_000);
      expect(feed.since, type).toHaveBeenCalledTimes(2);
      stopAll();
    }
  });

  it('starts with no cursor and sends each answer cursor with the next poll', async () => {
    const feed = fakeFeed();
    feed.queue.push(answer({ cursor: 'c1' }), new FakeApiError('INTERNAL_SERVER_ERROR'));
    feed.queue.push(answer({ cursor: 'c2' }));
    start(feed);
    await flush();
    await tick(60_000);
    await tick(40_000);
    await tick(60_000);
    expect(feed.since.mock.calls.map((c) => c[0].cursor)).toEqual([null, 'c1', 'c1', 'c2']);
  });

  it('does not poll while hidden and polls at once when the tab becomes visible', async () => {
    const feed = fakeFeed();
    focusManager.setFocused(false);
    start(feed);
    await tick(300_000);
    expect(feed.since).not.toHaveBeenCalled();
    focusManager.setFocused(true);
    await flush();
    expect(feed.since).toHaveBeenCalledTimes(1);
    // Hidden again mid-period: nothing until visible, then at once.
    await tick(10_000);
    focusManager.setFocused(false);
    await tick(600_000);
    expect(feed.since).toHaveBeenCalledTimes(1);
    focusManager.setFocused(true);
    await flush();
    expect(feed.since).toHaveBeenCalledTimes(2);
    await tick(59_000);
    expect(feed.since).toHaveBeenCalledTimes(2);
    await tick(1_000);
    expect(feed.since).toHaveBeenCalledTimes(3);
  });

  it('polls at once when the network returns', async () => {
    const feed = fakeFeed();
    start(feed);
    await flush();
    await tick(20_000);
    onlineManager.setOnline(false);
    await flush();
    expect(feed.since).toHaveBeenCalledTimes(1);
    onlineManager.setOnline(true);
    await flush();
    expect(feed.since).toHaveBeenCalledTimes(2);
  });

  /**
   * Four errors in a row, then an answer. The jitter moves the fifth poll by 66 s (297 to 363 s
   * after the first), more than the normal period that follows it, so the time goes on up to each
   * poll, not by a fixed sum: after 363 s a sixth poll may have come too.
   */
  async function backsOffThenGoesBack() {
    const feed = fakeFeed();
    for (let i = 0; i < 4; i++) feed.queue.push(new FakeApiError('INTERNAL_SERVER_ERROR'));
    start(feed);
    await flush();
    for (let polls = 2; polls <= 5; polls++) {
      for (let s = 0; s <= 132 && feed.since.mock.calls.length < polls; s++) await tick(1_000);
      expect(feed.since).toHaveBeenCalledTimes(polls);
    }
    const [a, b, c, d] = feed.gaps() as [number, number, number, number];
    expect(a).toBeGreaterThanOrEqual(27);
    expect(a).toBeLessThanOrEqual(33);
    expect(b).toBeGreaterThanOrEqual(54);
    expect(b).toBeLessThanOrEqual(66);
    expect(c).toBeGreaterThanOrEqual(108);
    expect(c).toBeLessThanOrEqual(132);
    expect(d).toBeGreaterThanOrEqual(108);
    expect(d).toBeLessThanOrEqual(132);
    // The fifth poll answered: the normal period again.
    const before = feed.since.mock.calls.length;
    await tick(60_000);
    expect(feed.since.mock.calls.length).toBe(before + 1);
    expect(feed.gaps().at(-1)).toBe(60);
  }

  it('backs off 30, 60, 120 and 120 seconds within ±10 % after errors, then goes back', () =>
    backsOffThenGoesBack());

  it.each([0, 1])(
    'backs off and goes back the same with the shortest and longest waits (random %i)',
    async (random) => {
      vi.spyOn(Math, 'random').mockReturnValue(random);
      await backsOffThenGoesBack();
    },
  );

  it('spreads a back-off wait by exactly ±10 % at the random extremes', async () => {
    expect(backoffMs(1, () => 0)).toBe(27_000);
    expect(backoffMs(1, () => 1)).toBe(33_000);
    expect(backoffMs(2, () => 0.5)).toBe(60_000);
    expect(backoffMs(3, () => 0)).toBe(108_000);
    expect(backoffMs(9, () => 1)).toBe(132_000);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const feed = fakeFeed();
    feed.queue.push(new FakeApiError('INTERNAL_SERVER_ERROR'));
    start(feed);
    await flush();
    await tick(26_998);
    expect(feed.since).toHaveBeenCalledTimes(1);
    await tick(2);
    expect(feed.since).toHaveBeenCalledTimes(2);
  });

  it('calls onRefused at once for NOT_FOUND, FORBIDDEN and UNAUTHENTICATED, and backs off', async () => {
    for (const code of ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED']) {
      const feed = fakeFeed();
      feed.queue.push(new FakeApiError(code));
      const { onRefused } = start(feed);
      await flush();
      expect(onRefused).toHaveBeenCalledWith(code);
      await tick(26_000);
      expect(feed.since).toHaveBeenCalledTimes(1);
      await tick(8_000);
      expect(feed.since).toHaveBeenCalledTimes(2);
      stopAll();
    }
    const feed = fakeFeed();
    feed.queue.push(new FakeApiError('INTERNAL_SERVER_ERROR'));
    const { onRefused } = start(feed);
    await flush();
    expect(feed.since).toHaveBeenCalledTimes(1);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('lengthens the period to pollSeconds 40 but does not shorten it for pollSeconds 5', async () => {
    const long = fakeFeed();
    for (let i = 0; i < 5; i++) long.queue.push(answer({ pollSeconds: 40 }));
    start(long);
    await flush();
    input();
    await tick(100_000);
    expect(long.gaps()).toEqual([40, 40]);
    stopAll();

    const short = fakeFeed();
    for (let i = 0; i < 9; i++) short.queue.push(answer({ pollSeconds: 5 }));
    start(short);
    await flush();
    input();
    await tick(45_500);
    expect(short.gaps()).toEqual([15, 15, 15]);
  });

  it('stops polling and listening after stop()', async () => {
    const feed = fakeFeed();
    const { onVersions } = start(feed);
    await flush();
    stopAll();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await tick(600_000);
    expect(feed.since).toHaveBeenCalledTimes(1);
    expect(onVersions).toHaveBeenCalledTimes(1);
  });
});

describe('what an answer re-reads', () => {
  /** A client with queries on screen (observed) and one off screen. */
  async function screen(dependentsOf?: (typeId: string) => readonly string[]) {
    const fake = fakeApi();
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      },
    });
    const observe = (o: { subscribe(l: () => void): () => void }) => keep(o.subscribe(() => {}));
    observe(new InfiniteQueryObserver(client, listOptions(fake.api, T, { typeId: 'task' })));
    observe(new InfiniteQueryObserver(client, listOptions(fake.api, T, { typeId: 'project' })));
    observe(
      new QueryObserver(
        client,
        totalsOptions(fake.api, T, { typeId: 'task', measures: [{ fn: 'count' }] }),
      ),
    );
    observe(
      new QueryObserver(
        client,
        totalsOptions(fake.api, T, { typeId: 'project', measures: [{ fn: 'count' }] }),
      ),
    );
    for (const id of ['a', 'b']) {
      observe(new QueryObserver(client, recordOptions(fake.api, T, 'task', id)));
    }
    observe(new QueryObserver(client, recordOptions(fake.api, T, 'project', 'p1')));
    // Off screen: fetched once, no observer.
    await client.prefetchQuery(recordOptions(fake.api, T, 'task', 'off'));
    await flush();
    fake.list.mockClear();
    fake.get.mockClear();
    fake.totals.mockClear();
    const onVersions = vi.fn();
    const answers = createFeedAnswers({
      client,
      tenantId: T,
      onVersions,
      ...(dependentsOf ? { dependentsOf } : {}),
    });
    keep(() => answers.stop());
    const reads = () => ({
      list: fake.list.mock.calls.map((c) => c[0].typeId).sort(),
      totals: (fake.totals.mock.calls as unknown as [{ typeId: string }][])
        .map((c) => c[0].typeId)
        .sort(),
      get: (fake.get.mock.calls as unknown as [{ typeId: string; id: string }][])
        .map((c) => `${c[0].typeId}:${c[0].id}`)
        .sort(),
    });
    const offIsOld = () =>
      client.getQueryCache().find({ queryKey: recordKey(T, 'task', 'off'), exact: true })?.state
        .isInvalidated;
    const clear = () => {
      fake.list.mockClear();
      fake.get.mockClear();
      fake.totals.mockClear();
    };
    return { client, answers, onVersions, reads, offIsOld, clear };
  }

  it('re-reads the named type lists, totals and the records whose id is named', async () => {
    const s = await screen();
    s.answers.handle(answer({ types: [{ typeId: 'task', ids: ['a', 'off'], partial: false }] }));
    await flush();
    expect(s.reads()).toEqual({ list: ['task'], totals: ['task'], get: ['task:a'] });
    // Not on screen: only marked old.
    expect(s.offIsOld()).toBe(true);
    expect(s.onVersions).toHaveBeenCalledWith(1, 1);
  });

  it('re-reads every record of the type on screen when the ids are partial', async () => {
    const s = await screen();
    s.answers.handle(answer({ types: [{ typeId: 'task', ids: [], partial: true }] }));
    await flush();
    expect(s.reads()).toEqual({ list: ['task'], totals: ['task'], get: ['task:a', 'task:b'] });
    expect(s.offIsOld()).toBe(true);
  });

  it('leaves other types alone, and re-reads the types dependentsOf names', async () => {
    const plain = await screen();
    plain.answers.handle(answer({ types: [{ typeId: 'task', ids: ['b'], partial: false }] }));
    await flush();
    expect(plain.reads()).toEqual({ list: ['task'], totals: ['task'], get: ['task:b'] });
    stopAll();

    const dependentsOf = vi.fn((typeId: string) => (typeId === 'task' ? ['project'] : []));
    const s = await screen(dependentsOf);
    s.answers.handle(answer({ types: [{ typeId: 'task', ids: ['b'], partial: false }] }));
    await flush();
    expect(dependentsOf).toHaveBeenCalledWith('task');
    expect(s.reads()).toEqual({
      list: ['project', 'task'],
      totals: ['project', 'task'],
      get: ['project:p1', 'task:b'],
    });
  });

  it('re-reads a total at most once per 60 seconds, postponing a later re-read to the mark', async () => {
    const s = await screen();
    const named = answer({ types: [{ typeId: 'task', ids: [], partial: false }] });
    s.answers.handle(named);
    await flush();
    expect(s.reads().totals).toEqual(['task']);
    s.clear();
    await tick(20_000);
    s.answers.handle(named);
    await tick(10_000);
    s.answers.handle(named);
    await flush();
    // The lists are re-read each time, the total waits for its mark at 60 s.
    expect(s.reads().list).toEqual(['task', 'task']);
    expect(s.reads().totals).toEqual([]);
    await tick(29_990);
    expect(s.reads().totals).toEqual([]);
    await tick(20);
    expect(s.reads().totals).toEqual(['task']);
    // Once only, for both postponed answers.
    await tick(120_000);
    expect(s.reads().totals).toEqual(['task']);
    // A minute after its last re-read a total is re-read at once again.
    s.clear();
    s.answers.handle(named);
    await flush();
    expect(s.reads().totals).toEqual(['task']);
  });

  it('re-reads everything on screen on all and on reset, and marks the rest old', async () => {
    for (const over of [{ all: true }, { reset: true, cursor: 'c9' }]) {
      const s = await screen();
      s.answers.handle(answer(over));
      await flush();
      expect(s.reads()).toEqual({
        list: ['project', 'task'],
        totals: ['project', 'task'],
        get: ['project:p1', 'task:a', 'task:b'],
      });
      expect(s.offIsOld()).toBe(true);
      stopAll();
    }
  });

  it('takes the cursor of a reset answer for the next poll', async () => {
    const feed = fakeFeed();
    feed.queue.push(answer({ cursor: 'c1' }), answer({ reset: true, cursor: 'c9' }));
    start(feed);
    await flush();
    await tick(60_000);
    await tick(60_000);
    expect(feed.since.mock.calls.map((c) => c[0].cursor)).toEqual([null, 'c1', 'c9']);
  });

  it('in a hidden tab marks old only, and re-reads when the tab becomes visible', async () => {
    const s = await screen();
    focusManager.setFocused(false);
    s.answers.handle(answer({ types: [{ typeId: 'task', ids: ['a'], partial: false }] }));
    await tick(120_000);
    expect(s.reads()).toEqual({ list: [], totals: [], get: [] });
    const old = s.client
      .getQueryCache()
      .findAll({ queryKey: ['records', T, 'task'] })
      .filter((q) => q.state.isInvalidated)
      .map((q) => q.queryKey[3]);
    expect(old.sort()).toEqual(['list', 'record', 'totals']);
    focusManager.setFocused(true);
    await flush();
    expect(s.reads()).toEqual({ list: ['task'], totals: ['task'], get: ['task:a'] });
  });

  it('calls onVersions with every answer of the feed', async () => {
    const feed = fakeFeed();
    feed.queue.push(
      answer({ permissionsVersion: 1, configVersion: 4 }),
      answer({ permissionsVersion: 2, configVersion: 4 }),
      answer({ permissionsVersion: 2, configVersion: 5, all: true }),
    );
    const { onVersions } = start(feed);
    await flush();
    await tick(120_000);
    expect(onVersions.mock.calls).toEqual([
      [1, 4],
      [2, 4],
      [2, 5],
    ]);
  });
});

describe('listeners', () => {
  it('onFeed hears every answer with its tenant until removed', async () => {
    const heard = vi.fn();
    const remove = onFeed(heard);
    const feed = fakeFeed();
    feed.queue.push(answer({ cursor: 'x1' }), answer({ cursor: 'x2' }));
    start(feed);
    await flush();
    await tick(60_000);
    expect(heard.mock.calls.map(([a, t]) => [a.cursor, t])).toEqual([
      ['x1', T],
      ['x2', T],
    ]);
    remove();
    await tick(60_000);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('a throwing listener does not stop the feed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const remove = onFeed(() => {
      throw new Error('boom');
    });
    const feed = fakeFeed();
    start(feed);
    await flush();
    await tick(60_000);
    expect(feed.since).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);
    remove();
  });

  it('useFeedSubject calls onChange when an answer lists the subject, until unmounted', async () => {
    const client = new QueryClient();
    const answers = createFeedAnswers({ client, tenantId: T, onVersions: () => {} });
    keep(() => answers.stop());
    const onChange = vi.fn();
    function Probe() {
      useFeedSubject('inbox', onChange);
      return null;
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(Probe)));
    answers.handle(answer({ subjects: ['other'] }));
    expect(onChange).not.toHaveBeenCalled();
    const listed = answer({ subjects: ['inbox', 'other'] });
    answers.handle(listed);
    expect(onChange).toHaveBeenCalledWith(listed, T);
    answers.handle(answer({ all: true }));
    expect(onChange).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
    host.remove();
    answers.handle(listed);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
