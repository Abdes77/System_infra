// The rest between the two factors of a sign-in (TUI01S14): what the page reads by itself waits,
// loses nothing of what is on screen, and is read once afterwards.
import { type AskRunner, useAsk } from '@erp/blocks';
import { focusManager, QueryClient, skipToken } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FeedAnswer, startFeed } from '../../src/data/feed.ts';
import {
  isResting,
  readsByItself,
  restedSince,
  restMark,
  restReads,
  whenAwake,
} from '../../src/data/live/rest.ts';
import { beginRest, endRest, onRest } from '../../src/data/live/resting.ts';
import {
  FakeApiError,
  fakeApi,
  type Mounted,
  meOf,
  mountRuntime,
  Probe,
  seen,
  tick,
} from '../data/helpers.tsx';

const NOBODY = () => new FakeApiError('UNAUTHENTICATED');
let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await endRest(async () => true);
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

describe('a read the page makes by itself', () => {
  it('waits for the end, and goes out once it is known that somebody is signed in', async () => {
    const read = vi.fn(async () => 'rows');
    beginRest();
    const waits = whenAwake(read);
    await tick(600_000);
    expect(read).not.toHaveBeenCalled();
    let answer: (stays: boolean) => void = () => {};
    const over = endRest(() => new Promise((resolve) => (answer = resolve)));
    await tick(1);
    // Only the question who is signed in goes before.
    expect(read).not.toHaveBeenCalled();
    expect(isResting()).toBe(true);
    await expect(whenAwake(async () => 'me', true)).resolves.toBe('me');
    answer(true);
    await over;
    await expect(waits).resolves.toBe('rows');
    expect(read).toHaveBeenCalledTimes(1);
    expect(isResting()).toBe(false);
  });

  it('ends as that of an ended session when nobody is signed in, without being sent', async () => {
    const read = vi.fn(async () => 'rows');
    beginRest();
    const waits = whenAwake(read);
    const refused = expect(waits).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await endRest(async () => false);
    await refused;
    expect(read).not.toHaveBeenCalled();
  });

  it('under way when the rest begins is made again; any other failure is its own', async () => {
    let fail: (error: Error) => void = () => {};
    const read = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      .mockResolvedValue('rows');
    const waits = whenAwake(read);
    beginRest();
    fail(NOBODY());
    await tick(1);
    expect(read).toHaveBeenCalledTimes(1);
    await endRest(async () => true);
    await expect(waits).resolves.toBe('rows');
    // Awake again: a refusal is a refusal.
    await expect(whenAwake(async () => Promise.reject(NOBODY()))).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    const other = whenAwake(async () => Promise.reject(new FakeApiError('FORBIDDEN')));
    beginRest();
    await expect(other).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('keeps waiting when another rest begins before it is known who is signed in', async () => {
    const read = vi.fn(async () => 'rows');
    const heard: boolean[] = [];
    const stop = onRest((rests) => heard.push(rests));
    beginRest();
    const waits = whenAwake(read);
    let answer: (stays: boolean) => void = () => {};
    const over = endRest(() => new Promise((resolve) => (answer = resolve)));
    beginRest();
    answer(false);
    await over;
    await tick(1);
    expect(read).not.toHaveBeenCalled();
    expect(heard).toEqual([true, true]);
    await endRest(async () => Promise.reject(new TypeError('no answer')));
    await expect(waits).resolves.toBe('rows');
    expect(heard).toEqual([true, true, false]);
    stop();
  });

  it('is known as such only while it is started', async () => {
    const inside: boolean[] = [];
    await whenAwake(async () => {
      inside.push(readsByItself());
      await Promise.resolve();
      inside.push(readsByItself());
    });
    expect(inside).toEqual([true, false]);
  });

  it('a refusal counts for the rest it was asked in, also when it comes after it', async () => {
    const before = restMark();
    expect(restedSince(before)).toBe(false);
    beginRest();
    const during = restMark();
    await endRest(async () => {
      // The question itself is about the session of now.
      expect(restedSince(restMark())).toBe(false);
      return true;
    });
    expect([restedSince(before), restedSince(during), restedSince(restMark())]).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe('the queries of a client', () => {
  it('wait, whoever asks them, and a query without a function stays without', async () => {
    const client = new QueryClient();
    restReads(client);
    const queryFn = vi.fn(async () => 'rows');
    expect(client.defaultQueryOptions({ queryKey: ['x'], queryFn: skipToken }).queryFn).toBe(
      skipToken,
    );
    // The same function for the same one: an observer sees no other options at each render.
    const [one, two] = [1, 2].map(() => client.defaultQueryOptions({ queryKey: ['x'], queryFn }));
    expect(one?.queryFn).toBe(two?.queryFn);
    beginRest();
    const read = client.fetchQuery({ queryKey: ['x'], queryFn });
    const pages = client.fetchInfiniteQuery({
      queryKey: ['y'],
      queryFn,
      initialPageParam: 0,
      getNextPageParam: () => null,
    });
    await tick(1);
    expect(queryFn).not.toHaveBeenCalled();
    await endRest(async () => true);
    await expect(read).resolves.toBe('rows');
    await expect(pages).resolves.toMatchObject({ pages: ['rows'] });
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('what left the client meanwhile is not sent for the next person', async () => {
    const client = new QueryClient();
    restReads(client);
    const queryFn = vi.fn(async () => 'rows');
    beginRest();
    client.fetchQuery({ queryKey: ['x'], queryFn }).catch(() => undefined);
    await tick(1);
    client.removeQueries({ queryKey: ['x'] });
    await endRest(async () => true);
    await tick(1);
    expect(queryFn).not.toHaveBeenCalled();
  });
});

describe('the page while the code is asked for', () => {
  const texts = () => document.querySelector('ul')?.textContent;

  it('polls and the focus leave it as it is; everything is read once afterwards', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(texts()).toBe('AB');
    fake.list.mockClear();
    fake.me.mockClear();
    // The server would refuse everything now.
    fake.me.mockRejectedValue(NOBODY());
    fake.list.mockRejectedValue(NOBODY());
    beginRest();
    await tick(95_000);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await tick(1_000);
    expect(fake.list).not.toHaveBeenCalled();
    expect(fake.me).not.toHaveBeenCalled();
    expect(texts()).toBe('AB');
    expect(seen.records?.error).toBeFalsy();

    fake.me.mockResolvedValue(meOf());
    fake.list.mockResolvedValue({ rows: [], nextCursor: null });
    await act(async () => endRest(async () => true));
    await tick(1);
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(fake.me).toHaveBeenCalledTimes(1);
    expect(texts()).toBe('');
  });

  it('a poll under way when the first factor goes out takes no rows away', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    let refuse: (error: Error) => void = () => {};
    fake.list.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    await tick(30_000);
    beginRest();
    await act(async () => refuse(NOBODY()));
    await tick(1_000);
    expect(texts()).toBe('AB');
    expect(seen.records?.error).toBeFalsy();
    await act(async () => endRest(async () => true));
    await tick(1);
    expect(texts()).toBe('AB');
  });

  it('an answer of the feed marks what is old and reads it afterwards; the feed goes on', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    fake.list.mockClear();
    const answer = (cursor: string): FeedAnswer => ({
      cursor,
      reset: false,
      all: false,
      types: [{ typeId: 'task', ids: [], partial: true }],
      subjects: [],
      permissionsVersion: 1,
      configVersion: 1,
      pollSeconds: 15,
    });
    let give: (answer: FeedAnswer) => void = () => {};
    const since = vi
      .fn<() => Promise<FeedAnswer>>()
      .mockImplementationOnce(() => new Promise((resolve) => (give = resolve)))
      .mockResolvedValue(answer('c2'));
    const onRefused = vi.fn();
    const stop = startFeed({
      api: { changes: { since: since as never } },
      client: mounted.client,
      tenantId: 't1',
      onVersions: () => undefined,
      onRefused,
    });
    beginRest();
    await act(async () => give(answer('c1')));
    await tick(130_000);
    expect(texts()).toBe('AB');
    expect(fake.list).not.toHaveBeenCalled();
    expect(since).toHaveBeenCalledTimes(1);
    expect(onRefused).not.toHaveBeenCalled();
    await act(async () => endRest(async () => true));
    await tick(1);
    expect(since).toHaveBeenCalledTimes(2);
    expect(since).toHaveBeenLastCalledWith({ cursor: 'c1' });
    expect(fake.list.mock.calls.length).toBeGreaterThan(0);
    expect(onRefused).not.toHaveBeenCalled();
    stop();
  });
});

describe('the kept conversations of the chat, which are read without a query', () => {
  it.each([
    ['list', 'conversationList'],
    ['get', 'conversationGet'],
  ] as const)(
    'the runner\'s "%s" waits for the end; a question goes out at once',
    async (member, name) => {
      const fake = fakeApi([]);
      fake.me.mockImplementation(async () => ({
        ...meOf(),
        features: ['core', 'ai.chat', 'ai.history'],
      }));
      const ai = {
        ask: vi.fn(),
        converse: vi.fn(async () => {
          throw NOBODY();
        }),
        conversationList: vi.fn(async () => ({ items: [], nextCursor: null })),
        conversationGet: vi.fn(async () => ({ id: 'c1', title: 'T', closed: false, messages: [] })),
        conversationRemove: vi.fn(),
      };
      Object.assign(fake.api, { ai });
      let runner: AskRunner | null = null;
      function Chat() {
        runner = useAsk();
        return null;
      }
      mounted = await mountRuntime(fake.api, <Chat />);
      await tick(1);
      const { list, get, converse } = runner as unknown as Required<AskRunner>;

      beginRest();
      const waits = member === 'list' ? list() : get('c1');
      await tick(600_000);
      expect(ai[name]).not.toHaveBeenCalled();
      await expect(
        converse({ conversationId: null, messageId: 'm1', text: 'Hello?' }),
      ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
      expect(ai.converse).toHaveBeenCalledTimes(1);
      await endRest(async () => true);
      await waits;
      expect(ai[name]).toHaveBeenCalledTimes(1);

      // Somebody else signed in meanwhile: nothing is asked in their name.
      beginRest();
      const theirs = member === 'list' ? list() : get('c1');
      const refused = expect(theirs).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
      await tick(1);
      await endRest(async () => {
        await act(async () => {
          mounted?.client.setQueryData(['me'], { ...meOf({ user: 'u2' }), features: ['core'] });
        });
        return true;
      });
      await refused;
      expect(ai[name]).toHaveBeenCalledTimes(1);
    },
  );
});
