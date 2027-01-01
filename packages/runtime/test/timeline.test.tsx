// A record's timeline in the data layer (step T07CS05; docs/design/part-07.md 4.5): the runtime's
// `timeline` member exists with the feature `records.comments` and `comments` in the client;
// `useTimeline` pages `comments.list`, polls, and shows each write at once, taking it back on a
// refusal; the device copy never stores a timeline. Then `mergeTimeline`, the rule that merges
// the loaded pages of a timeline's feeds (the `- T07C plan:` lines of docs/DECISIONS.md).
import {
  type BlockRuntime,
  type FeedPage,
  mergeTimeline,
  type TimelineEntry,
  useBlockRuntime,
  useTimeline,
} from '@erp/blocks';
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordKey, timelineKey } from '../src/data/keys.ts';
import {
  type DeviceStore,
  importDeviceKey,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  type PersistRules,
  persistQueries,
  type RuntimeApi,
  wipeAllDeviceCopies,
} from '../src/index.ts';
import {
  type CommentEntry,
  comment,
  deferred,
  FakeApiError,
  fakeApi,
  fakeComments,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  tick,
} from './data/helpers.tsx';
import { rawKey } from './device/fake-idb.ts';

const TYPE = 'task';
const RECORD = 'rec-1';
const FEATURES = ['core', 'records.comments'];

let mounted: Mounted | undefined;
const seen: { runtime?: BlockRuntime; timeline?: ReturnType<typeof useTimeline> } = {};

function Probe({ recordId = RECORD, limit }: { recordId?: string | null; limit?: number }) {
  seen.runtime = useBlockRuntime();
  seen.timeline = useTimeline(TYPE, recordId, limit === undefined ? undefined : { limit });
  return null;
}

function tl(): ReturnType<typeof useTimeline> {
  if (!seen.timeline) throw new Error('the probe has not rendered');
  return seen.timeline;
}

const ids = () => tl().entries.map((e) => e.id);

/** `n` comments, newest first, one minute apart. */
function entries(n: number): TimelineEntry[] {
  const start = Date.parse('2026-12-01T12:00:00.000Z');
  return Array.from({ length: n }, (_, k) =>
    comment(`c${k}`, new Date(start - k * 60_000).toISOString()),
  );
}

/** A client with `comments`, and `me` with the features given. */
function withComments(list: TimelineEntry[] = entries(3), features: string[] = FEATURES) {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features }));
  const c = fakeComments(list);
  const api = { ...fake.api, comments: c.comments } as unknown as RuntimeApi;
  return { api, ...c };
}

/** Catches a write's outcome at once, so that a rejection is never left unhandled. */
function outcome<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
  return promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
}

// The writes are loaded when something first uses one (`data/timeline.ts`), which takes the machine's
// time and not the test's clock: they are here before the first test begins.
await import('../src/data/timeline/writes.ts');

describe('BlockRuntime.timeline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });

  it('exists with the feature records.comments and comments in the client', async () => {
    const { api, list } = withComments();
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(seen.runtime?.timeline).toBeDefined();
    expect(tl().available).toBe(true);
    expect(list).toHaveBeenCalled();
  });

  it('is absent without the feature: no entries, and writes refused with NOT_FOUND', async () => {
    const { api, list } = withComments(entries(3), ['core']);
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(seen.runtime?.timeline).toBeUndefined();
    expect(tl()).toMatchObject({
      available: false,
      status: 'success',
      entries: [],
      hasMore: false,
    });
    expect(list).not.toHaveBeenCalled();
    await expect(tl().post({ typeId: TYPE, recordId: RECORD, body: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(tl().edit('c0', 'x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(tl().remove('c0')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('is absent without comments in the client, even with the feature', async () => {
    const fake = fakeApi();
    fake.me.mockImplementation(async () => ({ ...meOf(), features: FEATURES }));
    mounted = await mountRuntime(fake.api, <Probe />);
    await flush();
    expect(seen.runtime?.timeline).toBeUndefined();
    expect(tl().available).toBe(false);
    expect(tl().entries).toEqual([]);
  });
});

describe('useTimeline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });

  it('reads the first page, then the next one with loadMore', async () => {
    const { api, list } = withComments(entries(30));
    mounted = await mountRuntime(api, <Probe limit={10} />);
    await flush();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenLastCalledWith({ typeId: TYPE, recordId: RECORD, limit: 10 });
    expect(tl().status).toBe('success');
    expect(ids()).toEqual(entries(10).map((e) => e.id));
    expect(tl().hasMore).toBe(true);

    await act(async () => tl().loadMore());
    await flush();
    expect(list).toHaveBeenLastCalledWith({
      typeId: TYPE,
      recordId: RECORD,
      limit: 10,
      cursor: '10',
    });
    expect(ids()).toEqual(entries(20).map((e) => e.id));
    await act(async () => tl().loadMore());
    await flush();
    expect(ids()).toHaveLength(30);
    expect(tl().hasMore).toBe(false);
  });

  it('sends the limit: 25 by default, the block page size, held within 5 to 50', async () => {
    for (const [limit, sent] of [
      [undefined, 25],
      [7, 7],
      [2, 5],
      [500, 50],
    ] as const) {
      const { api, list } = withComments(entries(3));
      mounted = await mountRuntime(api, <Probe {...(limit === undefined ? {} : { limit })} />);
      await flush();
      expect(list).toHaveBeenCalledWith({ typeId: TYPE, recordId: RECORD, limit: sent });
      await mounted.unmount();
      mounted = undefined;
    }
  });

  it('asks again with the 30-second poll', async () => {
    const { api, list } = withComments();
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    const calls = list.mock.calls.length;
    await tick(30_000);
    expect(list.mock.calls.length).toBeGreaterThan(calls);
  });

  it('keeps the loaded pages when a further read fails, and loadMore asks for it again', async () => {
    const { api, list } = withComments(entries(30));
    mounted = await mountRuntime(api, <Probe limit={10} />);
    await flush();
    list.mockRejectedValueOnce(new FakeApiError('INTERNAL'));
    await act(async () => tl().loadMore());
    await flush();
    expect(tl().error).toMatchObject({ code: 'INTERNAL' });
    expect(ids()).toEqual(entries(10).map((e) => e.id));
    expect(tl().hasMore).toBe(true);
    await act(async () => tl().loadMore());
    await flush();
    expect(tl().error).toBeNull();
    expect(ids()).toHaveLength(20);
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    'shows nothing of a record the user may not read any more (%s), and all of it when they may again',
    async (code) => {
      const { api, list } = withComments(entries(30));
      mounted = await mountRuntime(api, <Probe limit={10} />);
      await flush();
      expect(ids()).toHaveLength(10);

      // The refresh every 30 seconds is refused.
      list.mockRejectedValueOnce(new FakeApiError(code));
      await tick(30_000);
      expect(tl()).toMatchObject({ entries: [], hasMore: false, status: 'error' });
      expect(tl().error).toMatchObject({ code });
      const calls = list.mock.calls.length;
      await act(async () => tl().loadMore());
      expect(list).toHaveBeenCalledTimes(calls);

      await act(async () => tl().refetch());
      await flush();
      expect(tl().error).toBeNull();
      expect(ids()).toHaveLength(10);
    },
  );

  it('keeps a refused record hidden when the next reads fail otherwise', async () => {
    const { api, list } = withComments(entries(3));
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(ids()).toHaveLength(3);
    list.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    await tick(30_000);
    expect(ids()).toEqual([]);
    // The server is away for a moment: that does not say the record may be read again.
    list.mockRejectedValue(new FakeApiError('INTERNAL'));
    const calls = list.mock.calls.length;
    await tick(30_000);
    await act(async () => tl().refetch());
    await flush();
    expect(list.mock.calls.length).toBeGreaterThan(calls + 1);
    expect(tl()).toMatchObject({ entries: [], hasMore: false, status: 'error' });
    expect(tl().error).toMatchObject({ code: 'NOT_FOUND' });

    list.mockImplementation(async () => ({ entries: entries(2), nextCursor: null }));
    await act(async () => tl().refetch());
    await flush();
    expect(tl().error).toBeNull();
    expect(ids()).toHaveLength(2);
  });

  it('shows nothing when a further page is refused because the record cannot be read', async () => {
    const { api, list } = withComments(entries(30));
    mounted = await mountRuntime(api, <Probe limit={10} />);
    await flush();
    list.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    await act(async () => tl().loadMore());
    await flush();
    expect(tl()).toMatchObject({ entries: [], hasMore: false });
    expect(tl().error).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('asks nothing for a null recordId', async () => {
    const { api, list } = withComments();
    mounted = await mountRuntime(api, <Probe recordId={null} />);
    await flush();
    await tick(31_000);
    expect(list).not.toHaveBeenCalled();
    expect(tl()).toMatchObject({ status: 'success', entries: [], hasMore: false, available: true });
  });

  it('shows a post at once, pending, and replaces it with the answer', async () => {
    const stored = entries(3);
    const { api, create } = withComments(stored);
    const answer = deferred<{ entry: CommentEntry }>();
    create.mockImplementationOnce(async () => {
      const result = await answer.promise;
      stored.unshift(result.entry);
      return result;
    });
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    let done!: ReturnType<typeof outcome<TimelineEntry>>;
    await act(async () => {
      done = outcome(tl().post({ typeId: TYPE, recordId: RECORD, body: 'Hello', parentId: 'c1' }));
    });
    await flush();
    const first = tl().entries[0];
    expect(first).toMatchObject({
      k: 'comment',
      body: 'Hello',
      parentId: 'c1',
      mine: true,
      pending: true,
      author: { id: 'u1', name: 'A' },
    });
    expect(ids().slice(1)).toEqual(['c0', 'c1', 'c2']);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ typeId: TYPE, recordId: RECORD, body: 'Hello', parentId: 'c1' }),
    );

    const entry = comment('new-1', '2026-12-10T10:00:00.000000Z', { body: 'Hello', mine: true });
    await act(async () => answer.resolve({ entry }));
    await flush();
    expect((await done).value).toEqual(entry);
    expect(tl().entries[0]).toEqual(entry);
    expect(tl().entries.some((e) => e.k === 'comment' && e.pending)).toBe(false);
  });

  it('takes a refused post back and rejects with the reason of the refusal', async () => {
    const { api, create, list } = withComments();
    const answer = deferred<{ entry: CommentEntry }>();
    create.mockImplementationOnce(() => answer.promise);
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    let done!: ReturnType<typeof outcome<TimelineEntry>>;
    await act(async () => {
      done = outcome(tl().post({ typeId: TYPE, recordId: RECORD, body: 'Too many' }));
    });
    await flush();
    expect(ids()).toHaveLength(4);
    const reads = list.mock.calls.length;
    await act(async () =>
      answer.reject(
        new FakeApiError('VALIDATION', { issues: [{ path: 'body', code: 'too_many_mentions' }] }),
      ),
    );
    await flush();
    expect((await done).error).toMatchObject({ code: 'VALIDATION', reason: 'too_many_mentions' });
    expect(ids()).toEqual(['c0', 'c1', 'c2']);
    expect(create).toHaveBeenCalledTimes(1);
    // The write invalidated the timeline: it was read again.
    expect(list.mock.calls.length).toBeGreaterThan(reads);
  });

  it('repeats a post that got no answer with the same commandId, at most twice', async () => {
    const { api, create } = withComments();
    create.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    let done!: ReturnType<typeof outcome<TimelineEntry>>;
    await act(async () => {
      done = outcome(tl().post({ typeId: TYPE, recordId: RECORD, body: 'Again' }));
    });
    await flush();
    expect(create).toHaveBeenCalledTimes(1);
    await tick(600);
    expect(create).toHaveBeenCalledTimes(2);
    const [a, b] = create.mock.calls.map((call) => (call[0] as { commandId: string }).commandId);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(b).toBe(a);
    expect((await done).value).toMatchObject({ body: 'Again' });

    // Never answered: three calls with one commandId, then the post is taken back.
    create.mockClear();
    create.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await act(async () => {
      done = outcome(tl().post({ typeId: TYPE, recordId: RECORD, body: 'Lost' }));
    });
    await tick(2_000);
    expect(create).toHaveBeenCalledTimes(3);
    expect(
      new Set(create.mock.calls.map((c) => (c[0] as { commandId: string }).commandId)).size,
    ).toBe(1);
    expect((await done).error).toMatchObject({ code: 'UNKNOWN' });
    expect(tl().entries.some((e) => e.k === 'comment' && e.body === 'Lost')).toBe(false);

    // An API error is an answer: never repeated; a new post has a new commandId.
    create.mockClear();
    create.mockImplementation(async () => {
      throw new FakeApiError('NOT_FOUND');
    });
    await act(async () => {
      done = outcome(tl().post({ typeId: TYPE, recordId: RECORD, body: 'Gone' }));
    });
    await tick(2_000);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).not.toMatchObject({ commandId: a });
    expect((await done).error).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('does not bring a refused timeline back with a refused edit', async () => {
    const { api, edit, list } = withComments();
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    const answer = deferred<{ entry: CommentEntry }>();
    edit.mockImplementationOnce(() => answer.promise);
    let done!: ReturnType<typeof outcome<TimelineEntry>>;
    await act(async () => {
      done = outcome(tl().edit('c1', 'Changed'));
    });
    list.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    await act(async () => {
      await mounted?.client.refetchQueries({ queryKey: ['timeline'] });
    });
    await flush();
    expect(ids()).toEqual([]);
    list.mockRejectedValue(new FakeApiError('INTERNAL_SERVER_ERROR'));
    await act(async () => answer.reject(new FakeApiError('FORBIDDEN')));
    await flush();
    await done;
    expect(ids()).toEqual([]);
  });

  it('shows an edit at once and takes a refused one back', async () => {
    const stored = entries(3);
    const { api, edit } = withComments(stored);
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    const answer = deferred<{ entry: CommentEntry }>();
    edit.mockImplementationOnce(async () => {
      const result = await answer.promise;
      stored.splice(1, 1, result.entry);
      return result;
    });
    let done!: ReturnType<typeof outcome<TimelineEntry>>;
    await act(async () => {
      done = outcome(tl().edit('c1', 'Changed'));
    });
    await flush();
    expect(tl().entries[1]).toMatchObject({ id: 'c1', body: 'Changed', pending: true });
    const entry = comment('c1', entries(3)[1]?.at ?? '', {
      body: 'Changed',
      editedAt: '2026-12-10T11:00:00.000000Z',
    });
    await act(async () => answer.resolve({ entry }));
    await flush();
    expect((await done).value).toEqual(entry);
    expect(edit).toHaveBeenCalledWith({ id: 'c1', body: 'Changed' });

    edit.mockImplementationOnce(async () => {
      throw new FakeApiError('VALIDATION', { issues: [{ path: 'body', code: 'empty' }] });
    });
    const before = tl().entries[2];
    await act(async () => {
      done = outcome(tl().edit('c2', '   '));
    });
    await flush();
    expect((await done).error).toMatchObject({ code: 'VALIDATION', reason: 'empty' });
    expect(tl().entries[2]).toEqual(before);
  });

  it('takes a removed comment away at once, keeps one with a reply as deleted, and undoes a refusal', async () => {
    const list = [
      comment('r1', '2026-12-01T12:00:00.000Z', { parentId: 'c1' }),
      comment('c1', '2026-12-01T11:00:00.000Z'),
      comment('c2', '2026-12-01T10:00:00.000Z'),
    ];
    const { api, remove } = withComments(list);
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    const answer = deferred<{ ok: true }>();
    remove.mockImplementationOnce(async () => {
      const result = await answer.promise;
      list.splice(2, 1);
      return result;
    });
    let done!: ReturnType<typeof outcome<void>>;
    await act(async () => {
      done = outcome(tl().remove('c2'));
    });
    await flush();
    expect(ids()).toEqual(['r1', 'c1']);
    await act(async () => answer.resolve({ ok: true }));
    await flush();
    expect((await done).error).toBeUndefined();
    expect(remove).toHaveBeenCalledWith({ id: 'c2' });

    const held = deferred<{ ok: true }>();
    remove.mockImplementationOnce(() => held.promise);
    await act(async () => {
      done = outcome(tl().remove('c1'));
    });
    await flush();
    expect(tl().entries.find((e) => e.id === 'c1')).toMatchObject({
      deleted: true,
      body: '',
      mentions: [],
      pending: true,
    });
    await act(async () => held.reject(new FakeApiError('FORBIDDEN')));
    await flush();
    expect((await done).error).toMatchObject({ code: 'FORBIDDEN' });
    expect(tl().entries.find((e) => e.id === 'c1')).toMatchObject({
      deleted: false,
      body: 'Body c1',
    });
  });
});

describe('the device copy', () => {
  const TENANT = '0190f400-0000-7000-8000-00000000000a';
  let store: DeviceStore;
  let client: QueryClient;
  let stop: () => void = () => {};

  beforeEach(async () => {
    await wipeAllDeviceCopies();
    const key = await importDeviceKey(rawKey().raw);
    store = await openDeviceStore(`${TENANT}:0190f400-0000-7000-8000-00000000000b`, key);
    await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(async () => {
    stop();
    vi.useRealTimers();
    client.clear();
  });

  it('never stores the timeline key, while a record beside it is stored', async () => {
    const rules: PersistRules = {
      versions: () => ({ permissionsVersion: 1, configVersion: 1 }),
      type: () => ({ digest: 'd-task-0000000001', offDevice: [] }),
      preview: false,
      enabled: () => true,
    };
    stop = persistQueries(client, store, rules);
    await client.fetchQuery({
      queryKey: recordKey(TENANT, TYPE, RECORD),
      queryFn: async () => ({
        id: RECORD,
        typeId: TYPE,
        ownerId: 'u',
        createdAt: '2026-12-01T00:00:00.000Z',
        createdBy: 'u',
        updatedAt: '2026-12-01T00:00:00.000Z',
        updatedBy: 'u',
        version: 1,
        values: {},
      }),
    });
    await client.fetchInfiniteQuery({
      queryKey: timelineKey(TENANT, TYPE, RECORD, 25),
      initialPageParam: undefined as string | undefined,
      queryFn: async () => ({ entries: entries(3), nextCursor: null }),
      getNextPageParam: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    // The store seals on Node's thread pool: wait in real turns until it has written.
    const until = performance.now() + 10_000;
    let keys: string[] = [];
    while (performance.now() < until) {
      keys = (await store.load()).map((e) => JSON.stringify(e.queryKey));
      if (keys.length > 0) break;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(keys).toEqual([JSON.stringify(recordKey(TENANT, TYPE, RECORD))]);
    expect(keys.some((k) => k.includes('timeline'))).toBe(false);
  });
});

// ---------- mergeTimeline ----------

interface Item {
  id: string;
  at: string;
}

/** A small seeded generator (mulberry32), so a failing case can be run again. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const BASE = Date.parse('2026-12-01T00:00:00.000Z');
/** A time `s` seconds after the base, in the server's form (microseconds). */
const iso = (s: number) => `${new Date(BASE + s * 1000).toISOString().slice(0, -1)}000Z`;

/** A feed ordered by time as `comments.list` is: `(at, id)` newest first; few distinct times. */
function timeFeed(name: string, n: number, next: () => number): Item[] {
  const items = Array.from({ length: n }, (_, k) => ({
    id: `${name}-${String(k).padStart(4, '0')}`,
    at: iso(Math.floor(next() * 80)),
  }));
  return items.sort((x, y) => (x.at === y.at ? (x.id < y.id ? 1 : -1) : x.at < y.at ? 1 : -1));
}

/** A feed ordered by version, as history is: its times mostly fall but not always, and repeat. */
function versionFeed(name: string, n: number, next: () => number): Item[] {
  return Array.from({ length: n }, (_, k) => {
    const version = n - k;
    return {
      id: `${name}-v${version}`,
      at: iso(Math.floor((version * 80) / n) + Math.floor(next() * 7) - 3),
    };
  });
}

/** What the feeds show with `loaded[i]` entries of each loaded. */
const pagesOf = (feeds: { name: string; all: Item[] }[], loaded: number[]) =>
  feeds.map((f, i) => ({
    name: f.name,
    page: {
      entries: f.all.slice(0, loaded[i]),
      hasMore: (loaded[i] ?? 0) < f.all.length,
    } satisfies FeedPage<Item>,
  }));

const key = (m: { feed: string; entry: Item }) => `${m.feed}:${m.entry.id}`;

/**
 * The full merge written independently of `mergeTimeline`: each feed's heads, the newest by
 * `Date.parse(at)` taken first, the feed named earlier first on equal times.
 */
function referenceMerge(feeds: { name: string; all: Item[] }[]): string[] {
  const heads = feeds.map((f) => [...f.all]);
  const out: string[] = [];
  for (;;) {
    const candidates = heads
      .map((h, i) => ({ i, e: h[0] }))
      .filter((c): c is { i: number; e: Item } => c.e !== undefined);
    if (candidates.length === 0) return out;
    const newest = Math.max(...candidates.map((c) => Date.parse(c.e.at)));
    const pick = candidates.find((c) => Date.parse(c.e.at) === newest) as { i: number; e: Item };
    heads[pick.i]?.shift();
    out.push(`${feeds[pick.i]?.name}:${pick.e.id}`);
  }
}

/** Loads page by page as a block does, checking after each page that only the end grows. */
function checkPaging(feeds: { name: string; all: Item[] }[], size: number): void {
  const full = mergeTimeline(
    feeds.map((f) => ({ name: f.name, page: { entries: f.all, hasMore: false } })),
  );
  expect(full.next).toBeNull();
  expect(full.items).toHaveLength(feeds.reduce((n, f) => n + f.all.length, 0));
  const fullKeys = full.items.map(key);
  expect(fullKeys).toEqual(referenceMerge(feeds));

  // Each feed's first page, then the page of the feed `next` names.
  const loaded = feeds.map((f) => Math.min(size, f.all.length));
  let shown: string[] = [];
  let pages = 0;
  for (;;) {
    const merged = mergeTimeline(pagesOf(feeds, loaded));
    const now = merged.items.map(key);
    expect(now.length).toBeGreaterThanOrEqual(shown.length);
    expect(now.slice(0, shown.length)).toEqual(shown);
    expect(now).toEqual(fullKeys.slice(0, now.length));
    shown = now;
    if (merged.next === null) break;
    const i = feeds.findIndex((f) => f.name === merged.next);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(loaded[i]).toBeLessThan(feeds[i]?.all.length ?? 0);
    loaded[i] = Math.min((loaded[i] ?? 0) + size, feeds[i]?.all.length ?? 0);
    pages += 1;
    expect(pages).toBeLessThan(10_000);
  }
  expect(shown).toEqual(fullKeys);
}

/** Counts entries whose time equals another's, inside a feed and across feeds. */
function ties(feeds: { name: string; all: Item[] }[]) {
  const inside = feeds.map((f) => f.all.length - new Set(f.all.map((e) => e.at)).size);
  const sets = feeds.map((f) => new Set(f.all.map((e) => e.at)));
  const across = [...(sets[0] ?? [])].filter((at) => sets.slice(1).some((s) => s.has(at))).length;
  return { inside, across };
}

describe('mergeTimeline', () => {
  for (const seed of [1, 7, 42, 2026]) {
    for (const size of [5, 25]) {
      it(`merge: two feeds, seed ${seed}, pages of ${size}: only the end ever grows`, () => {
        const next = random(seed);
        const feeds = [
          { name: 'comments', all: timeFeed('c', 200 + Math.floor(next() * 50), next) },
          { name: 'history', all: versionFeed('h', 200 + Math.floor(next() * 50), next) },
        ];
        const t = ties(feeds);
        expect(Math.min(...t.inside)).toBeGreaterThan(50);
        expect(t.across).toBeGreaterThan(10);
        // The history feed is not ordered by time.
        const h = feeds[1]?.all ?? [];
        expect(h.some((e, k) => k > 0 && e.at > (h[k - 1]?.at ?? ''))).toBe(true);
        checkPaging(feeds, size);
      });

      it(`merge: three feeds, seed ${seed}, pages of ${size}: only the end ever grows`, () => {
        const next = random(seed * 31 + 5);
        const feeds = [
          { name: 'comments', all: timeFeed('c', 200 + Math.floor(next() * 50), next) },
          { name: 'history', all: versionFeed('h', 200 + Math.floor(next() * 50), next) },
          { name: 'related', all: timeFeed('r', 200 + Math.floor(next() * 50), next) },
        ];
        const t = ties(feeds);
        expect(Math.min(...t.inside)).toBeGreaterThan(50);
        expect(t.across).toBeGreaterThan(10);
        checkPaging(feeds, size);
      });
    }
  }

  it('merge: a tie at a page boundary', () => {
    const T = iso(100);
    const page1 = [
      { id: 'c1', at: iso(200) },
      { id: 'c2', at: T },
    ];
    const page2 = [
      { id: 'c3', at: T },
      { id: 'c4', at: iso(10) },
    ];
    const history = {
      entries: [
        { id: 'h1', at: T },
        { id: 'h0', at: iso(50) },
      ],
      hasMore: false,
    };
    const first = mergeTimeline([
      { name: 'comments', page: { entries: page1, hasMore: true } },
      { name: 'history', page: history },
    ]);
    // The change at the same time as the last loaded comment waits: the next comment page may
    // hold another comment of that time, which comes first.
    expect(first.items.map((m) => m.entry.id)).toEqual(['c1', 'c2']);
    expect(first.next).toBe('comments');
    const second = mergeTimeline([
      { name: 'comments', page: { entries: [...page1, ...page2], hasMore: false } },
      { name: 'history', page: history },
    ]);
    expect(second.items.map((m) => `${m.feed}:${m.entry.id}`)).toEqual([
      'comments:c1',
      'comments:c2',
      'comments:c3',
      'history:h1',
      'history:h0',
      'comments:c4',
    ]);
    expect(second.next).toBeNull();
  });

  it('merge: a feed with more and nothing loaded hides all', () => {
    const merged = mergeTimeline<Item>([
      { name: 'comments', page: { entries: [{ id: 'c1', at: iso(5) }], hasMore: false } },
      { name: 'history', page: { entries: [], hasMore: true } },
    ]);
    expect(merged).toEqual({ items: [], next: 'history' });
  });

  it('merge: a null feed is left out', () => {
    const merged = mergeTimeline<Item>([
      { name: 'history', page: null },
      {
        name: 'comments',
        page: {
          entries: [
            { id: 'c1', at: iso(5) },
            { id: 'c2', at: iso(1) },
          ],
          hasMore: false,
        },
      },
    ]);
    expect(merged.items.map((m) => key(m))).toEqual(['comments:c1', 'comments:c2']);
    expect(merged.next).toBeNull();
    expect(mergeTimeline<Item>([{ name: 'history', page: null }])).toEqual({
      items: [],
      next: null,
    });
  });

  it('merge: next names the exhausted feed', () => {
    const merged = mergeTimeline<Item>([
      {
        name: 'comments',
        page: {
          entries: [
            { id: 'c1', at: iso(30) },
            { id: 'c2', at: iso(10) },
          ],
          hasMore: true,
        },
      },
      {
        name: 'history',
        page: {
          entries: [
            { id: 'h2', at: iso(40) },
            { id: 'h1', at: iso(20) },
          ],
          hasMore: true,
        },
      },
    ]);
    expect(merged.items.map((m) => key(m))).toEqual(['history:h2', 'comments:c1', 'history:h1']);
    expect(merged.next).toBe('history');
  });
});
