// @vitest-environment node
// What honest pages cost and what they do to each other (TUI18S23): many tabs, a day asleep, a
// flapping network, two conversations of one browser, a file that changes. The fake server counts
// as the real one does: 20 session calls a minute and 10 new sessions an hour for an address.
import { describe, expect, it } from 'vitest';
import type { Handle } from '../src/testing/index.ts';
import { SESSION_PATH_CALLS_PER_MINUTE } from '../src/wire.ts';
import {
  createWorld,
  HOUR,
  memoryStorage,
  type Page,
  rejection,
  SECOND,
  type World,
} from './client-world.ts';

const ADDRESS = '203.0.113.9';
const MINUTE = 60 * SECOND;

/** A visitor of before: a session with a message, and no page that is open. */
async function visited(w: World) {
  const storage = memoryStorage();
  const first = w.page({ storage, address: ADDRESS, nameRequired: true });
  await first.open({ name: 'Ada' });
  const id = await first.say('hello');
  await w.advance(3 * SECOND);
  first.client.stop();
  return { storage, id };
}

/** Pages of the same visitor, none of which knows the name; the panel is closed in each. */
async function tabsOf(
  w: World,
  storage: ReturnType<typeof memoryStorage>,
  count: number,
  through: (handle: Handle) => Handle = (handle) => handle,
) {
  const tabs: Page[] = [];
  for (let i = 0; i < count; i++) {
    const tab = w.page({ storage, address: ADDRESS, nameRequired: true, through });
    await tab.open();
    tab.client.setVisible(false);
    // No call is answered before the others of the same moment went out.
    tab.wire.via = async (_kind, go) => {
      await new Promise<void>((resolve) => w.clock.setTimeout(resolve, 400));
      return go();
    };
    tabs.push(tab);
    // Below the calls an address has.
    if (i % 8 === 7) await w.advance(MINUTE);
  }
  return tabs;
}

describe('many tabs of one visitor', () => {
  it('asleep for a day: closed chats spend no new session, and the one that is opened starts at once', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const tabs = await tabsOf(w, storage, 24);
    expect(new Set(tabs.map((tab) => tab.status()))).toEqual(new Set(['live']));
    w.sleep(25 * HOUR);
    const before = tabs.map((tab) => tab.calls.length);
    await w.advance(10 * MINUTE);
    expect(tabs.map((tab, i) => tab.calls.length - (before[i] ?? 0))).toEqual(tabs.map(() => 0));
    expect(await w.server.sessions()).toBe(1);

    const [one, other] = tabs as [Page, Page];
    one.client.setVisible(true);
    await w.advance(SECOND);
    expect(one.status()).toBe('profile');
    const started = one.client.start({ name: 'Ada' });
    await w.advance(SECOND);
    expect(await started).toMatchObject({ resumed: false, profileTaken: true });
    expect(await w.server.sessions()).toBe(3);
    // The others go on with it, each with a call of its own and no further session.
    await w.advance(5 * MINUTE);
    expect(other.status()).toBe('live');
    expect(await w.server.sessions()).toBe(3);
    const said = one.say('hello again');
    await w.advance(5 * SECOND);
    await w.server.reply(await said, 'Good morning', 'member', 'sent');
    await w.advance(5 * MINUTE);
    expect(other.texts()).toEqual(['hello again', 'Good morning']);
    for (const tab of tabs) tab.client.stop();
  });

  it('without a network for longer than a day: closed chats spend no new session, and the one that is opened is asked for the name at once', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    let down = false;
    const through =
      (handle: Handle): Handle =>
      async (request) => {
        if (down) throw new TypeError('Failed to fetch');
        return handle(request);
      };
    const tabs = await tabsOf(w, storage, 12, through);
    down = true;
    await w.advance(5 * MINUTE);
    expect(new Set(tabs.map((tab) => tab.status()))).toEqual(new Set(['reconnecting']));
    // The night is slept through, so the waits of before are due at the same moment.
    w.sleep(25 * HOUR);
    down = false;
    await w.advance(20 * MINUTE);
    expect(await w.server.sessions()).toBe(1);

    const [one, other] = tabs as [Page, Page];
    one.client.setVisible(true);
    await w.advance(SECOND);
    expect(one.status()).toBe('profile');
    const started = one.client.start({ name: 'Ada' });
    await w.advance(SECOND);
    expect(await started).toMatchObject({ resumed: false, profileTaken: true });
    await w.advance(5 * MINUTE);
    expect(other.status()).toBe('live');
    expect(await w.server.sessions()).toBe(3);
    for (const tab of tabs) tab.client.stop();
  });

  it('a closed chat whose visitor gave the name in it is not asleep: a day later it goes on with a new session', async () => {
    const w = createWorld();
    const tab = w.page({ address: ADDRESS, nameRequired: true });
    await tab.open({ name: 'Ada' });
    tab.client.setVisible(false);
    w.sleep(25 * HOUR);
    await w.advance(MINUTE);
    expect(tab.status()).toBe('live');
    expect(await w.server.sessions()).toBe(2);
    tab.client.stop();
  });

  it('told to wait before it slept: once that wait is over, opening the chat asks at once', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const [tab] = (await tabsOf(w, storage, 1)) as [Page];
    let limited = 0;
    tab.wire.via = async (kind, go) => {
      if (kind !== 'session') return go();
      limited++;
      return { status: 429, headers: { get: () => '600' }, json: async () => null };
    };
    // The session is renewed after half a day.
    await w.advance(12 * HOUR + MINUTE);
    expect(limited).toBe(1);
    expect(tab.status()).toBe('reconnecting');
    w.sleep(25 * HOUR);
    await w.advance(10 * MINUTE);
    expect(limited).toBe(1);
    tab.wire.via = (_kind, go) => go();
    tab.client.setVisible(true);
    await w.advance(SECOND);
    expect(tab.status()).toBe('profile');
    tab.client.stop();
  });

  it('a closed chat beside one that is in use is not asleep: after more than a day it still hears of an answer', async () => {
    const w = createWorld();
    const { storage, id } = await visited(w);
    const [used, closed] = (await tabsOf(w, storage, 2)) as [Page, Page];
    used.client.setVisible(true);
    await w.advance(26 * HOUR);
    expect(await w.server.sessions()).toBe(1);
    await w.server.reply(id, 'Good morning', 'member', 'sent');
    await w.advance(5 * MINUTE);
    expect(closed.status()).toBe('live');
    expect(closed.texts()).toEqual(['hello', 'Good morning']);
    for (const tab of [used, closed]) tab.client.stop();
  }, 60_000);

  it('a clock that was only set forward costs a closed chat nothing: opened, its conversation goes on', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const [tab] = (await tabsOf(w, storage, 1)) as [Page];
    w.jump(25 * HOUR);
    await w.advance(5 * MINUTE);
    tab.client.setVisible(true);
    await w.advance(2 * SECOND);
    expect(tab.status()).toBe('live');
    expect(tab.texts()).toEqual(['hello']);
    expect(await w.server.sessions()).toBe(1);
    tab.client.stop();
  });
});

describe('a network that comes and goes for an hour', () => {
  it.each([
    [2, 1],
    [5, 2],
    [7, 2],
  ])(
    'every %i s, with %i tabs: the session calls stay within what an address has',
    async (period, count) => {
      const w = createWorld();
      const storage = memoryStorage();
      const perMinute = new Map<number, number>();
      let down = false;
      const statuses = new Set<number>();
      const through =
        (handle: Handle): Handle =>
        async (request) => {
          if (down) throw new TypeError('Failed to fetch');
          if (request.url.includes('/session')) {
            const minute = Math.floor(w.seconds() / 60);
            perMinute.set(minute, (perMinute.get(minute) ?? 0) + 1);
          }
          const answer = await handle(request);
          statuses.add(answer.status);
          return answer;
        };
      const tabs = Array.from({ length: count }, () =>
        w.page({ storage, address: ADDRESS, nameRequired: true, through }),
      );
      for (const tab of tabs) await tab.open({ name: 'Ada' });
      for (let at = 0; at < 3600; at += period) {
        down = !down;
        // The page's `online` event, also a wrong one.
        for (const tab of tabs) tab.client.setVisible(true);
        await w.advance(period * SECOND);
      }
      expect(perMinute.size).toBeGreaterThan(0);
      expect(Math.max(...perMinute.values())).toBeLessThan(SESSION_PATH_CALLS_PER_MINUTE);
      expect(statuses.has(429)).toBe(false);
      expect(await w.server.sessions()).toBe(1);
      for (const tab of tabs) tab.client.stop();
    },
  );
});

describe('two conversations of one browser', () => {
  it('a storage cleared under way and a second tab that begins anew: the first hides nothing of the second', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const one = w.page({ storage });
    await one.open({ name: 'Ada' });
    const first = await one.say('one');
    await w.advance(3 * SECOND);
    storage.entries.clear();
    const two = w.page({ storage });
    await two.open({ name: 'Ada' });
    const second = await two.say('two');
    await w.advance(3 * SECOND);
    two.client.stop();
    const { seen } = JSON.parse([...storage.entries.values()][0] as string);

    await w.server.reply(second, 'answer to the second', 'member', 'sent');
    await w.server.reply(first, 'answer to the first', 'member', 'sent');
    await w.advance(10 * SECOND);
    expect(one.texts()).toEqual(['one', 'answer to the first']);
    expect(JSON.parse([...storage.entries.values()][0] as string).seen).toBe(seen);
    one.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual({ alive: true, unread: true });
  });
});

describe('a file that changes', () => {
  it('to other bytes of the same length before a retry: they are not taken for the first, and go with a hash of their own', async () => {
    const w = createWorld();
    const page = w.page();
    await page.open({ name: 'Ada' });
    let content = 'the first bytes';
    const file = {
      name: 'note.txt',
      type: 'text/plain',
      size: content.length,
      bytes: async () => new TextEncoder().encode(content),
    };
    page.wire.put = () => Promise.reject(new TypeError('Failed to fetch'));
    const { localId } = await rejection(page.client.sendFile(file));
    page.wire.put = (go) => go();
    content = 'the other bytes';
    // The signed address is one for the first bytes: the store takes no others.
    await rejection(page.client.retry(localId as string));
    expect(w.server.messages()).toEqual([]);
    expect(w.server.uploads()).toMatchObject([{ stored: false }]);
    // Once it has ended, "Try again" announces what the file is now.
    await w.advance(11 * MINUTE);
    await page.client.retry(localId as string);
    expect(w.server.uploads().at(-1)).toMatchObject({ state: 'sent', stored: true });
    expect(page.steps.filter((step) => step === 'hash')).toHaveLength(2);
    page.client.stop();
  });
});
