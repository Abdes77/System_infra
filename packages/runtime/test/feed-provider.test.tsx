// The change feed through the provider (T06AS07b, docs/design/part-06.md 2.7, 4.1 "Browser"):
// the polling switch, `me.get` on versions, every 300 s and on refusal, the own-write window and
// the dependents. Without the key the 30-second polling of `data/polling.test.tsx` holds.
import { useRecords } from '@erp/blocks';
import { focusManager, type QueryClient, QueryObserver } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dependentsFromTypes, type FeedAnswer } from '../src/data/feed.ts';
import {
  createRuntimeQueryClient,
  FEED_ME_POLL_MS,
  FRESH_MS,
  feedPolling,
  onFeed,
  POLL_MS,
  type RuntimeApi,
  RuntimeDataProvider,
  useFeedSubject,
} from '../src/index.ts';
import {
  actions,
  FakeApiError,
  fakeApi,
  flush,
  meOf,
  Probe,
  TotalsProbe,
  tick,
} from './data/helpers.tsx';

const FEED = 'changes.feed';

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

type Me = ReturnType<typeof meOf>;

/** The fake api of the helpers with `changes.since` and a `me.get` that answers `current`. */
function feedApi(options: { features?: string[]; changes?: boolean; meDelayMs?: number } = {}) {
  const fake = fakeApi();
  let current: Me = { ...meOf(), features: options.features ?? ['core', FEED] };
  const meTimes: number[] = [];
  fake.me.mockImplementation(async () => {
    meTimes.push(Date.now());
    const now = current;
    if (options.meDelayMs) await new Promise((r) => setTimeout(r, options.meDelayMs));
    return now;
  });
  const queue: (FeedAnswer | Error)[] = [];
  const since = vi.fn(async (_input: { cursor: string | null }) => {
    const next = queue.shift() ?? answer();
    if (next instanceof Error) throw next;
    return next;
  });
  const api = (
    options.changes === false ? fake.api : { ...fake.api, changes: { since } }
  ) as RuntimeApi;
  return {
    ...fake,
    api,
    since,
    queue,
    meTimes,
    setMe(over: Partial<Me>) {
      current = { ...current, ...over };
    },
  };
}

interface Mounted {
  client: QueryClient;
  unmount(): Promise<void>;
}
let mounted: Mounted | undefined;

async function mount(
  api: RuntimeApi,
  node: ReactNode,
  props: { dependentsOf?: (typeId: string) => readonly string[]; client?: QueryClient } = {},
): Promise<Mounted> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = props.client ?? createRuntimeQueryClient();
  await act(async () => {
    root.render(
      <RuntimeDataProvider
        api={api}
        queryClient={client}
        fallback={<p>loading me</p>}
        {...(props.dependentsOf ? { dependentsOf: props.dependentsOf } : {})}
      >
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
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const gapsOf = (times: number[]) => times.slice(1).map((t, i) => t - (times[i] as number));

describe('the polling switch', () => {
  it('makes no 30-second re-read over 10 minutes with the key, for queries mounted before me too', async () => {
    const fake = feedApi({ meDelayMs: 1_000 });
    const client = createRuntimeQueryClient();
    // A query mounted before `me` answered (as the shell's are): it polls until the feed runs.
    const outside = vi.fn(async () => 'x');
    const observer = new QueryObserver(client, { queryKey: ['outside'], queryFn: outside });
    const unsubscribe = observer.subscribe(() => {});
    await mount(fake.api, <Probe />, { client });
    expect(document.body.textContent).toContain('loading me');
    await tick(1_000);
    await flush();
    expect(feedPolling(client)).toBe(true);
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(fake.since).toHaveBeenCalledTimes(1);
    await tick(600_000);
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(outside).toHaveBeenCalledTimes(1);
    // `me` itself: read at the start, then every 300 s, never every 30.
    expect(fake.meTimes.length).toBe(2);
    expect(gapsOf(fake.meTimes).every((g) => g >= FEED_ME_POLL_MS)).toBe(true);
    // The feed polled meanwhile (every 60 s without input).
    expect(fake.since.mock.calls.length).toBeGreaterThanOrEqual(10);
    // No re-read on focus either; the feed asks at once instead.
    const polls = fake.since.mock.calls.length;
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await flush();
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(outside).toHaveBeenCalledTimes(1);
    expect(fake.since).toHaveBeenCalledTimes(polls + 1);
    unsubscribe();
  });

  it('starts without polling for a client made with feed: true', async () => {
    const fake = feedApi();
    const client = createRuntimeQueryClient({ feed: true });
    expect(feedPolling(client)).toBe(true);
    await mount(fake.api, <Probe />, { client });
    await tick(120_000);
    expect(fake.list).toHaveBeenCalledTimes(1);
  });

  it('keeps the 30-second polling without the key, and without changes in the client', async () => {
    for (const options of [{ features: ['core'] }, { changes: false }]) {
      const fake = feedApi(options);
      const { client } = await mount(fake.api, <Probe />);
      expect(feedPolling(client)).toBe(false);
      expect(fake.list).toHaveBeenCalledTimes(1);
      expect(fake.me).toHaveBeenCalledTimes(1);
      await tick(29_000);
      expect(fake.list).toHaveBeenCalledTimes(1);
      await tick(1_500);
      expect(fake.list).toHaveBeenCalledTimes(2);
      expect(fake.me).toHaveBeenCalledTimes(2);
      await tick(POLL_MS);
      expect(fake.list).toHaveBeenCalledTimes(3);
      expect(fake.me).toHaveBeenCalledTimes(3);
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await flush();
      expect(fake.list).toHaveBeenCalledTimes(4);
      expect(fake.since).not.toHaveBeenCalled();
      await mounted?.unmount();
      mounted = undefined;
    }
  });

  it('gives the polling back on unmount', async () => {
    const fake = feedApi();
    const client = createRuntimeQueryClient();
    await mount(fake.api, <Probe />, { client });
    expect(feedPolling(client)).toBe(true);
    await mounted?.unmount();
    mounted = undefined;
    expect(feedPolling(client)).toBe(false);
    const polls = fake.since.mock.calls.length;
    await tick(600_000);
    expect(fake.since).toHaveBeenCalledTimes(polls);
  });
});

describe('me.get with the feed', () => {
  it('is read again at once when an answer carries other versions', async () => {
    const fake = feedApi();
    const both = answer({ permissionsVersion: 2, configVersion: 2 });
    fake.queue.push(answer(), answer({ configVersion: 2 }), both, both, both);
    await mount(fake.api, <Probe />);
    expect(fake.me).toHaveBeenCalledTimes(1);
    // The second answer (at 60 s) names a new configuration version.
    fake.setMe({ configVersion: 2 });
    await tick(60_000);
    expect(fake.me).toHaveBeenCalledTimes(2);
    // The third a new permissions version: `me` again, and the cache is emptied (lists re-read).
    fake.setMe({ permissionsVersion: 2 });
    const lists = fake.list.mock.calls.length;
    await tick(60_000);
    await flush();
    expect(fake.me).toHaveBeenCalledTimes(3);
    expect(fake.list.mock.calls.length).toBeGreaterThan(lists);
    // Equal versions from then on: no further `me` until its 300 s.
    await tick(120_000);
    expect(fake.me).toHaveBeenCalledTimes(3);
  });

  it('is read every 300 seconds while the feed runs', async () => {
    const fake = feedApi();
    await mount(fake.api, <Probe />);
    await tick(FEED_ME_POLL_MS - 1_000);
    expect(fake.me).toHaveBeenCalledTimes(1);
    await tick(1_000);
    expect(fake.me).toHaveBeenCalledTimes(2);
    await tick(FEED_ME_POLL_MS);
    expect(fake.me).toHaveBeenCalledTimes(3);
  });

  it('is read at once after a refused poll, and the feed stops when the key is gone', async () => {
    for (const code of ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED']) {
      const fake = feedApi();
      fake.queue.push(answer(), new FakeApiError(code));
      const { client } = await mount(fake.api, <Probe />);
      expect(fake.since).toHaveBeenCalledTimes(1);
      fake.setMe({ features: ['core'] });
      await tick(60_000);
      expect(fake.since, code).toHaveBeenCalledTimes(2);
      expect(fake.me, code).toHaveBeenCalledTimes(2);
      await flush();
      expect(feedPolling(client)).toBe(false);
      // No poll after that one, and the 30-second polling is back.
      const lists = fake.list.mock.calls.length;
      await tick(600_000);
      expect(fake.since, code).toHaveBeenCalledTimes(2);
      expect(fake.list.mock.calls.length - lists).toBeGreaterThanOrEqual(19);
      await mounted?.unmount();
      mounted = undefined;
    }
  });

  it('does not read me again on an error that is not a refusal', async () => {
    const fake = feedApi();
    fake.queue.push(answer(), new FakeApiError('INTERNAL_SERVER_ERROR'));
    await mount(fake.api, <Probe />);
    await tick(60_000);
    expect(fake.since).toHaveBeenCalledTimes(2);
    expect(fake.me).toHaveBeenCalledTimes(1);
  });

  it('starts the feed again for another tenant, from no cursor', async () => {
    const fake = feedApi();
    fake.queue.push(answer({ cursor: 'c1' }));
    await mount(fake.api, <Probe />);
    fake.setMe({ tenant: { id: 't2', name: 'U', subdomain: 'u' } });
    await tick(FEED_ME_POLL_MS);
    await flush();
    expect(fake.since.mock.calls.map((c) => c[0].cursor)).toContain('c1');
    expect(fake.since.mock.calls.at(-1)?.[0].cursor).toBeNull();
    const heard = vi.fn();
    const remove = onFeed(heard);
    await tick(60_000);
    expect(heard.mock.calls.at(-1)?.[1]).toBe('t2');
    remove();
  });
});

describe('the own-write window', () => {
  it('sends fresh: true for 5 seconds after an own write settles, and not after', async () => {
    const fake = feedApi();
    const { client } = await mount(
      fake.api,
      <>
        <Probe />
        <TotalsProbe />
      </>,
    );
    const freshOf = () =>
      (fake.totals.mock.calls as unknown as [{ fresh?: boolean }][]).map((c) => c[0].fresh);
    expect(freshOf()).toEqual([undefined]);
    await act(async () => {
      await actions().createRecord('task', { title: 'C' });
    });
    await flush();
    // The settle re-read of the write.
    expect(freshOf()).toEqual([undefined, true]);
    await tick(FRESH_MS - 1_000);
    await act(async () => {
      await client.refetchQueries({ queryKey: ['records', 't1', 'task', 'totals'] });
    });
    expect(freshOf()).toEqual([undefined, true, true]);
    await tick(1_000);
    await act(async () => {
      await client.refetchQueries({ queryKey: ['records', 't1', 'task', 'totals'] });
    });
    expect(freshOf()).toEqual([undefined, true, true, undefined]);
    // A feed answer naming the type re-reads the total, not fresh.
    fake.queue.push(answer({ types: [{ typeId: 'task', ids: [], partial: true }] }));
    await tick(60_000);
    expect(freshOf().at(-1)).toBeUndefined();
  });
});

function ProjectProbe() {
  useRecords({ typeId: 'project' });
  return null;
}

describe('dependents', () => {
  const types = [
    { id: 'task', fields: [{ targetTypeId: 'project' }] },
    { id: 'project', fields: [{}, { targetTypeId: 'task' }, { targetTypeId: 'project' }] },
    { id: 'note', fields: [{ targetTypeId: 'task' }, { targetTypeId: 'task' }] },
  ];

  it('are the types whose reference fields name the type, never the type itself', () => {
    const of = dependentsFromTypes(types);
    expect(of('task')).toEqual(['project', 'note']);
    expect(of('project')).toEqual(['task']);
    expect(of('note')).toEqual([]);
    expect(of('unknown')).toEqual([]);
  });

  it('are re-read with the named type when given, and only the named type is without them', async () => {
    for (const dependentsOf of [dependentsFromTypes(types), undefined]) {
      const fake = feedApi();
      fake.queue.push(
        answer(),
        answer({ types: [{ typeId: 'task', ids: ['a'], partial: false }] }),
      );
      await mount(
        fake.api,
        <>
          <Probe />
          <ProjectProbe />
        </>,
        dependentsOf ? { dependentsOf } : {},
      );
      fake.list.mockClear();
      await tick(60_000);
      const read = fake.list.mock.calls.map((c) => c[0].typeId).sort();
      expect(read).toEqual(dependentsOf ? ['project', 'task'] : ['task']);
      await mounted?.unmount();
      mounted = undefined;
    }
  });
});

describe('exports', () => {
  it('useFeedSubject and onFeed come from @erp/runtime and hear the provider feed', async () => {
    const fake = feedApi();
    fake.queue.push(answer(), answer({ subjects: ['inbox'] }));
    const onChange = vi.fn();
    function Subject() {
      useFeedSubject('inbox', onChange);
      return null;
    }
    await mount(fake.api, <Subject />);
    expect(onChange).not.toHaveBeenCalled();
    await tick(60_000);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[1]).toBe('t1');
    expect(typeof onFeed).toBe('function');
  });
});
