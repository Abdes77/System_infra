// @vitest-environment node
// `hasStoredSession` and `peek`: a look at a stored conversation that never makes a session, and
// the cursor beside the token that says what this visitor was shown.
import { describe, expect, it, vi } from 'vitest';
import {
  createWorld,
  HOUR,
  memoryStorage,
  type Page,
  readable,
  rejection,
  SECOND,
  type World,
} from './client-world.ts';

const NOTHING = { alive: false, unread: false };
const READ = { alive: true, unread: false };
const UNREAD = { alive: true, unread: true };
const MINUTE = 60 * SECOND;
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const passOn: Page['wire']['via'] = (_kind, go) => go();

type Entries = ReturnType<typeof memoryStorage>;
const stored = (storage: Entries) =>
  JSON.parse([...storage.entries.values()][0] as string) as { token: string; seen?: string };
const kinds = (p: Page) => p.calls.map((c) => c.kind);

/** A visitor who wrote once and saw it listed; the page is closed, its storage stays. */
async function visited(w: World) {
  const storage = memoryStorage();
  const p = w.page({ storage });
  await p.open({ name: 'Ada' });
  const first = await p.say('hello');
  await w.advance(3 * SECOND);
  p.client.stop();
  return { storage, first };
}

async function replies(w: World, first: string, count: number) {
  for (let i = 0; i < count; i++) await w.server.reply(first, `reply ${i}`, 'member', 'sent');
}

describe('hasStoredSession', () => {
  it('says whether a token is stored, without a call', async () => {
    const w = createWorld();
    const fresh = w.page();
    expect(fresh.client.hasStoredSession()).toBe(false);
    const { storage } = await visited(w);
    const back = w.page({ storage });
    expect(back.client.hasStoredSession()).toBe(true);
    const [name] = [...storage.entries.keys()] as [string];
    storage.entries.set(name, '{"v":1,"token":"no token"}');
    expect(back.client.hasStoredSession()).toBe(false);
    expect([...fresh.calls, ...back.calls]).toEqual([]);
  });
});

describe('peek: the calls it makes', () => {
  it('without a token none', async () => {
    const w = createWorld();
    const p = w.page();
    expect(await p.client.peek()).toEqual(NOTHING);
    expect(p.calls).toEqual([]);
    expect(w.timers.size).toBe(0);
  });

  it('with one a single list with the stored token and cursor, and nothing else happens', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const before = new Map(storage.entries);
    const sessions = await w.server.sessions();
    const p = w.page({ storage });
    expect(await p.client.peek()).toEqual(READ);
    await w.server.reply(first, 'good day', 'ai', 'sent');
    expect(await p.client.peek()).toEqual(UNREAD);
    const { token, seen } = stored(storage);
    expect(seen).toBeDefined();
    expect(p.calls.map(({ kind, token: t, after }) => ({ kind, token: t, after }))).toEqual([
      { kind: 'list', token, after: seen },
      { kind: 'list', token, after: seen },
    ]);
    expect(p.told).toEqual([{ messages: [], status: 'idle' }]);
    expect(storage.entries).toEqual(before);
    expect(w.timers.size).toBe(0);
    await w.advance(HOUR);
    expect(p.calls).toHaveLength(2);
    expect(await w.server.sessions()).toBe(sessions);
  });

  it("the visitor's own words from another tab are not news", async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const other = w.page({ storage: memoryStorage(new Map(storage.entries)) });
    await other.open();
    await other.say('one more thing');
    other.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(READ);
  });

  it('two at once share one, the next one asks again', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const p = w.page({ storage });
    expect(await Promise.all([p.client.peek(), p.client.peek()])).toEqual([READ, READ]);
    expect(kinds(p)).toEqual(['list']);
    await p.client.peek();
    expect(kinds(p)).toEqual(['list', 'list']);
  });

  it('a built-in the page has broken: nothing is known, no error, and the next look asks', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const p = w.page({ storage });
    vi.stubGlobal('URLSearchParams', () => {
      throw new Error('not here');
    });
    try {
      expect(await p.client.peek()).toEqual(NOTHING);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(p.calls).toEqual([]);
    expect(await p.client.peek()).toEqual(READ);
  });

  it('during a conversation none: it answers from memory', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const p = w.page({ storage });
    await p.open();
    expect(await p.client.peek()).toEqual(READ);
    await w.server.reply(first, 'shown', 'member', 'sent');
    await w.advance(3 * SECOND);
    expect(await p.client.peek()).toEqual(READ);
    p.client.setVisible(false);
    await w.server.reply(first, 'not shown', 'member', 'sent');
    await w.advance(30 * SECOND);
    const calls = p.calls.length;
    expect(await p.client.peek()).toEqual(UNREAD);
    // Its own words do not hide it, and it stays until it is shown.
    await p.say('from the closed panel');
    await w.advance(30 * SECOND);
    expect(await p.client.peek()).toEqual(UNREAD);
    p.client.setVisible(true);
    expect(await p.client.peek()).toEqual(READ);
    expect(p.calls.slice(calls).filter((c) => c.kind === 'session')).toEqual([]);
    // Offline changes neither the answer nor the calls.
    p.wire.via = lost;
    await w.advance(10 * SECOND);
    expect(p.status()).toBe('reconnecting');
    const offline = p.calls.length;
    expect(await p.client.peek()).toEqual(READ);
    expect(p.calls).toHaveLength(offline);
    p.client.stop();
  });

  it('during one, own words from another tab are no news, and what is shown again is read', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const p = w.page({ storage });
    await p.open();
    p.client.setVisible(false);
    const other = w.page({ storage: memoryStorage(new Map(storage.entries)) });
    await other.open();
    await other.say('one more thing');
    other.client.stop();
    await w.advance(31 * SECOND);
    expect(p.texts()).toEqual(['hello', 'one more thing']);
    expect(await p.client.peek()).toEqual(READ);
    await w.server.reply(first, 'news', 'member', 'sent');
    await w.advance(31 * SECOND);
    expect(await p.client.peek()).toEqual(UNREAD);
    // Also when there is no entry any more to compare with.
    storage.entries.clear();
    p.wire.via = lost;
    p.client.setVisible(true);
    expect(await p.client.peek()).toEqual(READ);
    p.client.stop();
  });

  it('a conversation started hidden with everything shown before has nothing unread', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await replies(w, first, 3);
    const shows = w.page({ storage });
    await shows.open();
    shows.client.stop();
    const p = w.page({ storage });
    p.client.setVisible(false);
    await p.open();
    expect(p.messages()).toHaveLength(4);
    expect(await p.client.peek()).toEqual(READ);
    p.client.stop();
  });

  it('what was shown before stays read when only own words follow it', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await replies(w, first, 3);
    const shows = w.page({ storage });
    await shows.open();
    shows.client.stop();
    const p = w.page({ storage });
    p.client.setVisible(false);
    await p.open();
    // Another device of the visitor: the place stored here stays where it is.
    const other = w.page({ storage: memoryStorage(new Map(storage.entries)) });
    await other.open();
    await other.say('one more thing');
    other.client.stop();
    await w.advance(31 * SECOND);
    expect(p.texts().at(-1)).toBe('one more thing');
    expect(await p.client.peek()).toEqual(READ);
    await w.server.reply(first, 'news', 'member', 'sent');
    await w.advance(31 * SECOND);
    expect(await p.client.peek()).toEqual(UNREAD);
    p.client.stop();
  });

  it('a reply another tab showed is no news again when that tab goes further', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const [closed, open] = [w.page({ storage }), w.page({ storage })];
    await closed.open();
    closed.client.setVisible(false);
    await open.open();
    await w.server.reply(first, 'news', 'member', 'sent');
    await w.advance(31 * SECOND);
    expect(closed.texts()).toEqual(['hello', 'news']);
    await open.say('thanks');
    await w.advance(4 * SECOND);
    expect(open.texts()).toEqual(['hello', 'news', 'thanks']);
    expect(closed.texts()).toEqual(['hello', 'news']);
    expect(await closed.client.peek()).toEqual(READ);
    closed.client.stop();
    open.client.stop();
  });

  it('a reply behind a message still on its way is unread until it is shown', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const p = w.page({ storage });
    await p.open();
    // Not stored yet: the list's cursor stays before it.
    const { messageId } = await p.client.send('on its way');
    await w.advance(4 * SECOND);
    p.client.setVisible(false);
    const { seen } = stored(storage);
    await w.server.reply(first, 'news', 'member', 'sent');
    await w.advance(31 * SECOND);
    expect(p.texts()).toContain('news');
    expect(await p.client.peek()).toEqual(UNREAD);
    await w.server.store(messageId);
    await w.advance(31 * SECOND);
    expect(await p.client.peek()).toEqual(UNREAD);
    expect(stored(storage).seen).toBe(seen);
    p.client.setVisible(true);
    expect(await p.client.peek()).toEqual(READ);
    p.client.stop();
  });

  it('one that a conversation overtakes answers as the conversation does', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await w.server.reply(first, 'news', 'member', 'sent');
    const p = w.page({ storage });
    let answer: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let held = false;
    p.wire.via = async (kind, go) => {
      if (kind !== 'list' || held) return go();
      held = true;
      const response = await go();
      await gate;
      return response;
    };
    const peek = p.client.peek();
    await w.settle();
    await p.open();
    expect(p.texts()).toEqual(['hello', 'news']);
    answer();
    expect(await peek).toEqual(READ);
    p.client.stop();
  });

  it('stop ends it at once, and the next one asks anew', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const p = w.page({ storage });
    p.wire.via = () => new Promise(() => {});
    const peek = p.client.peek();
    await w.settle();
    expect(w.timers.size).toBe(1);
    p.client.stop();
    p.wire.via = passOn;
    const next = p.client.peek();
    expect(await peek).toEqual(NOTHING);
    expect(await next).toEqual(READ);
    expect(w.timers.size).toBe(0);
  });
});

describe('peek: what goes wrong', () => {
  it('a refusal, a lost connection, 429, 503, a broken body: nothing, and the entry stays', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const before = new Map(storage.entries);
    const answers =
      (status: number, body = '{}') =>
      async () => ({
        status,
        headers: { get: () => '7' },
        json: async () => JSON.parse(body),
      });
    const faults: Record<string, () => Promise<never> | ReturnType<ReturnType<typeof answers>>> = {
      refused: answers(401),
      lost,
      limited: answers(429),
      down: answers(503),
      'no JSON': answers(200, '<html>'),
      'no list': answers(200, '{"items":7,"cursor":"c"}'),
      null: answers(200, 'null'),
      'a fetch that throws': () => {
        throw new Error('blocked');
      },
    };
    const told: unknown[] = [];
    for (const [what, fault] of Object.entries(faults)) {
      const p = w.page({ storage });
      p.wire.via = fault;
      expect(await p.client.peek(), what).toEqual(NOTHING);
      expect(kinds(p), what).toEqual(['list']);
      expect(p.client.hasStoredSession(), what).toBe(true);
      expect(storage.entries, what).toEqual(before);
      expect(w.timers.size, what).toBe(0);
      told.push(...p.told);
      p.wire.via = passOn;
      expect(await p.client.peek(), what).toEqual(READ);
    }
    expect(told).toEqual(Object.keys(faults).map(() => ({ messages: [], status: 'idle' })));
  });

  it('no answer: it gives up after 15 s and leaves no timer', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const before = new Map(storage.entries);
    const p = w.page({ storage });
    p.wire.via = () => new Promise(() => {});
    let answer: unknown;
    const peek = p.client.peek().then((a) => {
      answer = a;
    });
    await w.advance(14 * SECOND);
    expect(answer).toBeUndefined();
    await w.advance(SECOND);
    await peek;
    expect(answer).toEqual(NOTHING);
    expect(kinds(p)).toEqual(['list']);
    expect(w.timers.size).toBe(0);
    expect(storage.entries).toEqual(before);
  });

  it('an ended session: on another site or readable, no new one is made and the token stays', async () => {
    for (const through of [undefined, readable]) {
      const w = createWorld();
      const { storage } = await visited(w);
      const { token } = stored(storage);
      w.server.advance(25 * HOUR);
      const sessions = await w.server.sessions();
      const p = w.page({ storage, ...(through ? { through } : {}) });
      expect(await p.client.peek()).toEqual(NOTHING);
      await w.advance(5 * MINUTE);
      expect(kinds(p)).toEqual(['list']);
      expect(await w.server.sessions()).toBe(sessions);
      expect(stored(storage).token).toBe(token);
    }
  });
});

describe('what was seen', () => {
  it('250 messages of which the last is new; shown, a reload says nothing is unread', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await replies(w, first, 248);
    const shows = w.page({ storage });
    await shows.open();
    expect(shows.messages()).toHaveLength(249);
    shows.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(READ);

    await w.server.reply(first, 'the last one', 'ai', 'sent');
    const p = w.page({ storage });
    expect(await p.client.peek()).toEqual(UNREAD);
    expect(p.calls).toHaveLength(1);
    await p.open();
    expect(p.messages()).toHaveLength(250);
    p.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(READ);
  });

  it('closed on the way through a long conversation, the stored cursor is the one from before', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await replies(w, first, 249);
    const { seen } = stored(storage);
    expect(seen).toBeDefined();
    for (const pages of [1, 2]) {
      const p = w.page({ storage });
      let left = pages;
      p.wire.via = (kind, go) => {
        if (kind !== 'list' || left-- > 0) return go();
        return new Promise(() => {});
      };
      await p.open();
      expect(p.messages()).toHaveLength(pages * 100);
      p.client.setVisible(false);
      p.client.setVisible(true);
      p.client.stop();
      expect(stored(storage).seen).toBe(seen);
      expect(await w.page({ storage }).client.peek()).toEqual(UNREAD);
    }
  });

  it('a page of fewer than 100 is the end, without waiting for an empty one', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await replies(w, first, 120);
    const p = w.page({ storage });
    let left = 2;
    p.wire.via = (kind, go) => (kind === 'list' && left-- <= 0 ? new Promise(() => {}) : go());
    await p.open();
    expect(p.messages()).toHaveLength(121);
    p.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(READ);
  });

  it('exactly 100 messages: written once the next page is empty', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await replies(w, first, 99);
    const p = w.page({ storage });
    await p.open();
    expect(p.messages()).toHaveLength(100);
    p.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(READ);
  });

  it('a full page that leaves the cursor where it is counts as the end', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: `m${i}`,
      author: 'member',
      body: 'x',
      at: '2026-12-22T10:00:00Z',
    }));
    const p = w.page({ storage });
    p.wire.via = async (kind, go) =>
      kind === 'list'
        ? {
            status: 200,
            headers: { get: () => null },
            json: async () => ({ items, cursor: 'held' }),
          }
        : go();
    await p.open();
    expect(p.of('list').map((c) => c.after)).toEqual([null, 'held']);
    p.client.stop();
    expect(stored(storage).seen).toBe('held');
  });

  it('hidden nothing is written; shown again it is, even when the next list fails', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const p = w.page({ storage });
    await p.open();
    const { seen } = stored(storage);
    p.client.setVisible(false);
    await w.server.reply(first, 'news', 'member', 'sent');
    await w.advance(31 * SECOND);
    expect(p.texts()).toEqual(['hello', 'news']);
    expect(stored(storage).seen).toBe(seen);
    expect(await w.page({ storage }).client.peek()).toEqual(UNREAD);
    p.wire.via = lost;
    p.client.setVisible(true);
    expect(stored(storage).seen).not.toBe(seen);
    p.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(READ);
  });

  it('shown in the middle of a walk, nothing is written before its end', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const p = w.page({ storage });
    await p.open();
    p.client.setVisible(false);
    const { seen } = stored(storage);
    await replies(w, first, 150);
    let left = 1;
    p.wire.via = (kind, go) => (kind === 'list' && left-- <= 0 ? new Promise(() => {}) : go());
    await w.advance(31 * SECOND);
    expect(p.messages()).toHaveLength(101);
    p.client.setVisible(true);
    expect(stored(storage).seen).toBe(seen);
    p.client.stop();
    expect(await w.page({ storage }).client.peek()).toEqual(UNREAD);
  });

  it('a second tab that shows it counts too, whichever of them has the newer token', async () => {
    for (const shows of [0, 1]) {
      const w = createWorld();
      const { storage, first } = await visited(w);
      const tabs = [w.page({ storage }), w.page({ storage })];
      for (const tab of tabs) {
        await tab.open();
        tab.client.setVisible(false);
      }
      const { token } = stored(storage);
      await w.server.reply(first, 'news', 'member', 'sent');
      await w.advance(31 * SECOND);
      expect(await tabs[1 - shows]?.client.peek()).toEqual(UNREAD);
      tabs[shows]?.client.setVisible(true);
      await w.settle();
      // The other tab knows without a call, and the token is not replaced.
      expect(await tabs[1 - shows]?.client.peek()).toEqual(READ);
      expect(stored(storage).token).toBe(token);
      for (const tab of tabs) tab.client.stop();
      expect(await w.page({ storage }).client.peek()).toEqual(READ);
    }
  });

  it('a tab that comes back with an older place does not write it over a newer one', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const [behind, ahead] = [w.page({ storage }), w.page({ storage })];
    await behind.open();
    behind.client.setVisible(false);
    await ahead.open();
    await w.server.reply(first, 'news', 'member', 'sent');
    await w.advance(4 * SECOND);
    const { seen } = stored(storage);
    expect(ahead.texts()).toEqual(['hello', 'news']);
    expect(behind.texts()).toEqual(['hello']);
    behind.wire.via = lost;
    behind.client.setVisible(true);
    expect(stored(storage).seen).toBe(seen);
    behind.client.stop();
    ahead.client.stop();
  });

  it('stays with a renewed token of the same session, and goes with a new session', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    const { token, seen } = stored(storage);
    const p = w.page({ storage });
    // Only the session call works: nothing is listed that could write it again.
    p.wire.via = (kind, go) => (kind === 'list' ? lost() : go());
    await p.open();
    expect(stored(storage)).toEqual({ v: 1, token: expect.any(String), seen });
    expect(stored(storage).token).not.toBe(token);
    p.client.stop();
    await w.server.reply(first, 'never read', 'member', 'sent');
    w.server.advance(25 * HOUR);
    const next = w.page({ storage });
    next.wire.via = p.wire.via;
    expect(await next.open()).toMatchObject({ resumed: false });
    expect(stored(storage)).toEqual({ v: 1, token: expect.any(String) });
    next.client.stop();
  });

  it('a storage emptied while the page runs is not filled again by what is shown', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const p = w.page({ storage });
    await p.open();
    storage.entries.clear();
    await p.say('hello');
    await w.advance(10 * SECOND);
    expect(p.texts()).toEqual(['hello']);
    expect(storage.entries.size).toBe(0);
    p.client.stop();
  });

  it('nothing changes, nothing is written', async () => {
    const w = createWorld();
    const { storage } = await visited(w);
    let writes = 0;
    const counting = {
      ...storage,
      setItem: (k: string, v: string) => {
        writes++;
        storage.setItem(k, v);
      },
    };
    const p = w.page({ storage: counting });
    await p.open();
    const after = writes;
    await w.advance(MINUTE);
    expect(p.of('list').length).toBeGreaterThan(10);
    expect(writes).toBe(after);
    p.client.stop();
  });

  it('an old entry without it is read, and asks from the beginning', async () => {
    const w = createWorld();
    const { storage, first } = await visited(w);
    await w.server.reply(first, 'news', 'member', 'sent');
    const [name] = [...storage.entries.keys()] as [string];
    storage.entries.set(name, JSON.stringify({ v: 1, token: stored(storage).token }));
    const p = w.page({ storage });
    expect(await p.client.peek()).toEqual(UNREAD);
    expect(p.calls[0]?.after).toBeNull();
  });

  it('a poisoned one is dropped with the token kept, and never sent', async () => {
    const poisoned: Record<string, unknown> = {
      number: 7,
      true: true,
      null: null,
      object: { c: 1 },
      list: ['c1'],
      markup: '<img src=x>',
      '201 characters': 'c'.repeat(201),
      address: 'https://evil.example/c1',
      empty: '',
      'a line break': 'c1\n',
      'another parameter': 'c1&x=1',
    };
    for (const [what, seen] of Object.entries(poisoned)) {
      const w = createWorld();
      const { storage, first } = await visited(w);
      await w.server.reply(first, 'news', 'member', 'sent');
      const [name] = [...storage.entries.keys()] as [string];
      const { token } = stored(storage);
      storage.entries.set(name, JSON.stringify({ v: 1, token, seen }));
      const p = w.page({ storage });
      expect(p.client.hasStoredSession(), what).toBe(true);
      expect(await p.client.peek(), what).toEqual(UNREAD);
      expect(p.requests[0]?.url, what).toBe(`${w.server.base}/api/inbox/widget/messages`);
      expect(p.calls[0]?.token, what).toBe(token);
      p.wire.via = (kind, go) => (kind === 'list' ? lost() : go());
      expect(await p.open(), what).toMatchObject({ resumed: true });
      expect(stored(storage), what).toEqual({ v: 1, token: expect.any(String) });
      p.client.stop();
    }
  });

  it('in a storage that throws it lives as long as the page', async () => {
    const w = createWorld();
    const no = () => {
      throw new Error('blocked');
    };
    const p = w.page({ storage: { getItem: no, setItem: no, removeItem: no } });
    expect(await p.client.peek()).toEqual(NOTHING);
    await p.open();
    const first = await p.say('hello');
    await w.advance(3 * SECOND);
    p.client.stop();
    expect(await p.client.peek()).toEqual(READ);
    await w.server.reply(first, 'news', 'member', 'sent');
    expect(await p.client.peek()).toEqual(UNREAD);
    expect(await rejection(p.client.send('x'))).toMatchObject({ code: 'not_started' });
  });
});
