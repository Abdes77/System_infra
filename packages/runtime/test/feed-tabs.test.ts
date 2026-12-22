// One poller for all tabs (docs/design/part-06.md 2.7; T06AS08): the tab that holds the Web Lock
// `erp.feed.<tenant id>.<user id>` polls and posts each answer on the `BroadcastChannel` of the
// same name; the other tabs apply what they hear. The tabs of one page are simulated: each has its
// own visibility (`focus`), query client and API client; the lock manager and the channels are
// fakes that behave like the browser's where it matters: one holder per name with queued
// requests and abortable waits, and messages delivered a task later to every other instance of
// the name (never back to the sender), as a structured clone.
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FEED_HANDOVER_MS,
  type FeedAnswer,
  type FeedApi,
  type FeedFocus,
  type FeedLocks,
  feedTabsName,
  readFeedAnswer,
  startFeed,
} from '../src/data/feed.ts';

const T = 't1';

// ---------------------------------------------------------------------------------------------
// The fakes.

type Grant = {
  name: string;
  callback: (lock: unknown) => Promise<void> | undefined;
  signal: AbortSignal | undefined;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  onAbort?: () => void;
};

/** `navigator.locks`: one holder per name, the others wait in order; a wait can be aborted. */
class FakeLocks implements FeedLocks {
  readonly holders = new Map<string, Grant>();
  readonly queues = new Map<string, Grant[]>();
  /** Every grant, in order: the name and the tab that held it. */
  readonly granted: { name: string; tab: string }[] = [];
  /** The tab whose request is being made (set by the test's tab around its calls). */
  current = '';

  request(
    name: string,
    options: { signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | undefined,
  ): Promise<unknown> {
    const tab = this.current;
    return new Promise((resolve, reject) => {
      const signal = options.signal;
      if (signal?.aborted) {
        reject(new DOMException('aborted', 'AbortError'));
        return;
      }
      const grant: Grant = {
        name,
        callback: (lock) => {
          this.granted.push({ name, tab });
          return callback(lock);
        },
        signal,
        resolve,
        reject,
      };
      if (signal) {
        grant.onAbort = () => {
          const queue = this.queues.get(name) ?? [];
          const at = queue.indexOf(grant);
          if (at < 0) return;
          queue.splice(at, 1);
          reject(new DOMException('aborted', 'AbortError'));
        };
        signal.addEventListener('abort', grant.onAbort);
      }
      const queue = this.queues.get(name) ?? [];
      queue.push(grant);
      this.queues.set(name, queue);
      this.next(name);
    });
  }

  holds(name: string): boolean {
    return this.holders.has(name);
  }

  private next(name: string): void {
    if (this.holders.has(name)) return;
    const grant = this.queues.get(name)?.shift();
    if (!grant) return;
    if (grant.onAbort) grant.signal?.removeEventListener('abort', grant.onAbort);
    this.holders.set(name, grant);
    // Granted in a later task, as the browser does.
    setTimeout(() => {
      void Promise.resolve()
        .then(() => grant.callback({ name }))
        .then(
          (value) => {
            this.holders.delete(name);
            grant.resolve(value);
            this.next(name);
          },
          (error: unknown) => {
            this.holders.delete(name);
            grant.reject(error);
            this.next(name);
          },
        );
    }, 0);
  }
}

/** `BroadcastChannel`: a message reaches every other open instance of the name a task later. */
class FakeChannel {
  static open = new Map<string, Set<FakeChannel>>();
  private readonly listeners = new Set<(event: MessageEvent) => void>();
  private closed = false;

  constructor(readonly name: string) {
    const set = FakeChannel.open.get(name) ?? new Set();
    set.add(this);
    FakeChannel.open.set(name, set);
  }

  postMessage(message: unknown): void {
    if (this.closed) throw new DOMException('closed', 'InvalidStateError');
    const data = structuredClone(message);
    for (const other of FakeChannel.open.get(this.name) ?? []) {
      if (other === this) continue;
      setTimeout(() => {
        if (other.closed) return;
        for (const listener of other.listeners) {
          listener(new MessageEvent('message', { data: structuredClone(data) }));
        }
      }, 0);
    }
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    if (type === 'message') this.listeners.add(listener);
  }

  close(): void {
    this.closed = true;
    FakeChannel.open.get(this.name)?.delete(this);
  }
}

/** A tab's visibility. */
function fakeFocus(visible: boolean): FeedFocus & { set(visible: boolean): void } {
  let now = visible;
  const listeners = new Set<(focused: boolean) => void>();
  return {
    isFocused: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(value) {
      if (value === now) return;
      now = value;
      for (const listener of [...listeners]) listener(value);
    },
  };
}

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

/** The server: every poll gets the next cursor (`<user>-1`, `<user>-2`, ...). */
function fakeServer() {
  const polls: { tab: string; cursor: string | null; at: number }[] = [];
  const counts = new Map<string, number>();
  let delayMs = 0;
  let typeId: string | null = null;
  const apiFor = (tab: string, user: string): FeedApi => {
    const since = vi.fn(async (input: { cursor: string | null }) => {
      polls.push({ tab, cursor: input.cursor, at: Date.now() });
      const n = (counts.get(user) ?? 0) + 1;
      counts.set(user, n);
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      const types = typeId ? [{ typeId, ids: [], partial: true }] : [];
      return answer({ cursor: `${user}-${n}`, types });
    });
    return { changes: { since } } as unknown as FeedApi;
  };
  return {
    polls,
    apiFor,
    /** Every later answer names `type` as changed. */
    names(type: string) {
      typeId = type;
    },
    slow(ms: number) {
      delayMs = ms;
    },
    of: (tab: string) => polls.filter((p) => p.tab === tab),
  };
}

let locks: FakeLocks;
let server: ReturnType<typeof fakeServer>;
let stops: (() => void)[] = [];
const original = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');

/** Opens a tab of `user` in tenant `tenant`; its calls to the lock manager are its own. */
function tab(
  id: string,
  over: { user?: string; tenant?: string; visible?: boolean; userId?: boolean } = {},
) {
  const user = over.user ?? 'u1';
  const focus = fakeFocus(over.visible ?? true);
  const onVersions = vi.fn();
  const client = new QueryClient();
  const wrapped: FeedFocus = {
    isFocused: () => focus.isFocused(),
    subscribe: (listener) =>
      focus.subscribe((value) => {
        locks.current = id;
        listener(value);
      }),
  };
  locks.current = id;
  const stop = startFeed({
    api: server.apiFor(id, user),
    client,
    tenantId: over.tenant ?? T,
    ...(over.userId === false ? {} : { userId: user }),
    onVersions,
    focus: wrapped,
  });
  const entry = {
    id,
    focus,
    onVersions,
    client,
    stop: () => {
      locks.current = id;
      stop();
    },
    /** How many answers this tab applied. */
    applied: () => onVersions.mock.calls.length,
  };
  stops.push(entry.stop);
  return entry;
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const flush = () => tick(5);

beforeEach(() => {
  vi.useFakeTimers();
  locks = new FakeLocks();
  server = fakeServer();
  FakeChannel.open.clear();
  Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true });
  vi.stubGlobal('BroadcastChannel', FakeChannel);
});
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  if (original) Object.defineProperty(globalThis.navigator, 'locks', original);
  else delete (globalThis.navigator as { locks?: unknown }).locks;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------

describe('one poller for the tabs of a profile, tenant and user', () => {
  it('two visible tabs make one poll per period and both apply each answer', async () => {
    const a = tab('a');
    const b = tab('b');
    await flush();
    expect(server.polls).toHaveLength(1);
    expect(locks.holds(feedTabsName(T, 'u1'))).toBe(true);
    await tick(300_000);
    // 0, 60, ..., 300 s: six polls, all by the tab that took the lock first.
    expect(server.polls.map((p) => p.tab)).toEqual(['a', 'a', 'a', 'a', 'a', 'a']);
    expect(server.polls.map((p) => p.cursor)).toEqual([
      null,
      'u1-1',
      'u1-2',
      'u1-3',
      'u1-4',
      'u1-5',
    ]);
    expect(a.applied()).toBe(6);
    expect(b.applied()).toBe(6);
  });

  it('the other tab re-reads what an answer names, exactly as the polling tab', async () => {
    const a = tab('a');
    const b = tab('b');
    const key = ['records', T, 'deal', 'list', {}];
    const reads = { a: 0, b: 0 };
    const watch = (client: QueryClient, which: 'a' | 'b') =>
      new QueryObserver(client, {
        queryKey: key,
        queryFn: async () => {
          reads[which] += 1;
          return [];
        },
      }).subscribe(() => {});
    const unwatch = [watch(a.client, 'a'), watch(b.client, 'b')];
    await flush();
    expect(reads).toEqual({ a: 1, b: 1 });
    server.names('deal');
    await tick(60_000);
    expect(server.polls.map((p) => p.tab)).toEqual(['a', 'a']);
    expect(reads).toEqual({ a: 2, b: 2 });
    for (const stop of unwatch) stop();
  });

  it('moves the lock to the other tab when the holder is hidden; it continues from the last cursor', async () => {
    const a = tab('a');
    const b = tab('b');
    await flush();
    await tick(60_000);
    expect(server.of('a')).toHaveLength(2);
    a.focus.set(false);
    await flush();
    // B takes the lock and polls at once, from the cursor of A's last answer.
    expect(server.of('b')).toEqual([expect.objectContaining({ cursor: 'u1-2' })]);
    await tick(60_000);
    expect(server.of('a')).toHaveLength(2);
    expect(server.of('b').map((p) => p.cursor)).toEqual(['u1-2', 'u1-3']);
    // The hidden tab still hears and applies every answer.
    expect(a.applied()).toBe(4);
    expect(b.applied()).toBe(4);
  });

  it('a holder hidden during a poll posts that answer before giving the lock back', async () => {
    const a = tab('a');
    const b = tab('b');
    await flush();
    server.slow(2_000);
    await tick(60_000);
    // A's second poll is in flight.
    expect(server.of('a')).toHaveLength(2);
    a.focus.set(false);
    await flush();
    expect(server.of('b')).toHaveLength(0);
    await tick(2_100);
    // Its answer (`u1-2`) reached B before B took the lock: no poll from an older cursor.
    expect(server.of('b')[0]?.cursor).toBe('u1-2');
    expect(b.applied()).toBe(2);
  });

  it('a holder hidden during a poll that hangs gives the lock back after FEED_HANDOVER_MS', async () => {
    const a = tab('a');
    const b = tab('b');
    await flush();
    server.slow(600_000);
    await tick(60_000);
    // A's second poll hangs.
    expect(server.of('a')).toHaveLength(2);
    a.focus.set(false);
    server.slow(0);
    await tick(FEED_HANDOVER_MS - 100);
    expect(server.of('b')).toHaveLength(0);
    await tick(200);
    // B took the lock and asks from the last cursor any tab saw (A's hanging poll's own).
    expect(locks.granted.map((g) => g.tab)).toEqual(['a', 'b']);
    expect(server.of('b')).toEqual([expect.objectContaining({ cursor: 'u1-1' })]);
    // The hanging answer (`u1-2`), when it comes, is neither applied nor posted.
    await tick(600_000);
    expect(server.of('a')).toHaveLength(2);
    expect(server.of('b')[1]?.cursor).toBe('u1-3');
    // Each tab applied A's first answer and B's answers only.
    expect(a.applied()).toBe(1 + server.of('b').length);
    expect(b.applied()).toBe(1 + server.of('b').length);
  });

  it('a new tab that polls from no cursor makes the tabs that saw one read everything again', async () => {
    const a = tab('a');
    let reads = 0;
    const unwatch = new QueryObserver(a.client, {
      queryKey: ['records', T, 'deal', 'list', {}],
      queryFn: async () => {
        reads += 1;
        return [];
      },
    }).subscribe(() => {});
    await flush();
    expect(reads).toBe(1);
    // A new tab opens in front before any answer reached it: it takes the lock from no cursor.
    const c = tab('c');
    a.focus.set(false);
    await flush();
    expect(server.of('c')).toEqual([expect.objectContaining({ cursor: null })]);
    expect(c.applied()).toBe(1);
    // A cannot know what changed between `u1-1` and C's cursor: back in front, it reads again.
    a.focus.set(true);
    await flush();
    expect(a.applied()).toBe(2);
    expect(reads).toBe(2);
    // From then on the cursors join up and an answer that names nothing re-reads nothing.
    c.focus.set(false);
    await flush();
    expect(server.of('a').map((p) => p.cursor)).toEqual([null, 'u1-2']);
    await tick(60_000);
    expect(reads).toBe(2);
    unwatch();
  });

  it('a hidden tab never holds the lock; a tab that becomes visible takes it', async () => {
    const a = tab('a', { visible: false });
    const b = tab('b');
    await flush();
    await tick(120_000);
    b.focus.set(false);
    await tick(300_000);
    // Nobody visible: nobody holds the lock and nobody polls.
    expect(locks.holds(feedTabsName(T, 'u1'))).toBe(false);
    expect(server.polls).toHaveLength(3);
    a.focus.set(true);
    await flush();
    expect(server.of('a')).toEqual([expect.objectContaining({ cursor: 'u1-3' })]);
    expect(locks.granted.map((g) => g.tab)).toEqual(['b', 'a']);
    expect(a.applied()).toBe(4);
  });

  it('a hidden tab whose request waits in the queue gives it up', async () => {
    tab('a');
    const b = tab('b');
    await flush();
    b.focus.set(false);
    await flush();
    expect(locks.queues.get(feedTabsName(T, 'u1')) ?? []).toHaveLength(0);
    b.focus.set(true);
    await flush();
    expect(locks.queues.get(feedTabsName(T, 'u1'))).toHaveLength(1);
    expect(locks.granted.map((g) => g.tab)).toEqual(['a']);
  });

  it('stop() gives the lock back at once and the other tab polls from the last cursor', async () => {
    const a = tab('a');
    const b = tab('b');
    await flush();
    a.stop();
    await flush();
    expect(server.of('b')).toEqual([expect.objectContaining({ cursor: 'u1-1' })]);
    expect(locks.granted.map((g) => g.tab)).toEqual(['a', 'b']);
    b.stop();
    await flush();
    expect(locks.holds(feedTabsName(T, 'u1'))).toBe(false);
    await tick(300_000);
    expect(server.polls).toHaveLength(2);
  });

  it('a tab of another user of the same tenant holds its own lock and polls for itself', async () => {
    const a = tab('a');
    const c = tab('c', { user: 'u2' });
    await flush();
    expect(locks.holds(feedTabsName(T, 'u1'))).toBe(true);
    expect(locks.holds(feedTabsName(T, 'u2'))).toBe(true);
    await tick(60_000);
    expect(server.of('a').map((p) => p.cursor)).toEqual([null, 'u1-1']);
    expect(server.of('c').map((p) => p.cursor)).toEqual([null, 'u2-1']);
    // Each applies its own answers only.
    expect(a.applied()).toBe(2);
    expect(c.applied()).toBe(2);
  });

  it('a malformed message, or one of another user or tenant, changes nothing', async () => {
    const a = tab('a');
    const b = tab('b');
    await flush();
    expect(b.applied()).toBe(1);
    const name = feedTabsName(T, 'u1');
    const intruder = new FakeChannel(name);
    const good = answer({ cursor: 'evil', permissionsVersion: 9 });
    for (const message of [
      null,
      'text',
      42,
      { tenantId: T, userId: 'u1' },
      { tenantId: T, userId: 'u1', since: 'u1-1', answer: { ...good, cursor: 7 } },
      {
        tenantId: T,
        userId: 'u1',
        since: 'u1-1',
        answer: { ...good, types: [{ typeId: 'x', ids: [1] }] },
      },
      { tenantId: T, userId: 'u1', since: 'u1-1', answer: { ...good, subjects: 'inbox' } },
      { tenantId: T, userId: 'u1', since: 'u1-1', answer: { ...good, pollSeconds: Number.NaN } },
      { tenantId: T, userId: 'u1', since: 7, answer: good },
      { tenantId: T, userId: 'u1', answer: good },
      { tenantId: T, userId: 'u2', since: 'u1-1', answer: good },
      { tenantId: 't2', userId: 'u1', since: 'u1-1', answer: good },
      { since: 'u1-1', answer: good },
    ]) {
      intruder.postMessage(message);
    }
    await flush();
    expect(a.applied()).toBe(1);
    expect(b.applied()).toBe(1);
    // The cursor stays the last good one: B takes over from `u1-1`, never from `evil`.
    a.stop();
    await flush();
    expect(server.of('b')[0]?.cursor).toBe('u1-1');
    intruder.close();
  });

  it('posts only the fields of the answer', async () => {
    const name = feedTabsName(T, 'u1');
    const listener = new FakeChannel(name);
    const heard: unknown[] = [];
    listener.addEventListener('message', (event) => heard.push(event.data));
    tab('a');
    await flush();
    expect(heard).toEqual([
      { tenantId: T, userId: 'u1', since: null, answer: answer({ cursor: 'u1-1' }) },
    ]);
    expect(readFeedAnswer({ ...answer(), extra: 'value' })).toEqual(answer());
    listener.close();
  });
});

describe('without the browser features each tab polls alone', () => {
  it('without navigator.locks', async () => {
    delete (globalThis.navigator as { locks?: unknown }).locks;
    tab('a');
    tab('b');
    await flush();
    expect(server.polls.map((p) => p.tab)).toEqual(['a', 'b']);
    await tick(60_000);
    expect(server.polls).toHaveLength(4);
  });

  it('without BroadcastChannel', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const a = tab('a');
    const b = tab('b');
    await flush();
    expect(server.polls.map((p) => p.tab)).toEqual(['a', 'b']);
    expect(locks.granted).toHaveLength(0);
    expect(a.applied()).toBe(1);
    expect(b.applied()).toBe(1);
  });

  it('without the user id', async () => {
    tab('a', { userId: false });
    tab('b', { userId: false });
    await flush();
    expect(server.polls.map((p) => p.tab)).toEqual(['a', 'b']);
    expect(locks.granted).toHaveLength(0);
  });
});
