// @vitest-environment node
// The client's day-to-day work against the fake server through a browser's CORS handling:
// starting, sending and polling. What goes wrong for longer is in client-recovery.test.ts.
import { describe, expect, it } from 'vitest';
import { createWidgetClient } from '../src/index.ts';
import type { Handle } from '../src/testing/index.ts';
import { createWorld, memoryStorage, pathOf, readable, rejection, SECOND } from './client-world.ts';

const profile = { name: ' Ada  Lovelace ', email: 'Ada@Example.com', phone: '+31 6 1234' };
const cleanProfile = { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+31 6 1234' };

/** An answer of the list a page can read, whatever the server says. */
const listAnswers =
  (answer: (request: Request) => Response | null) =>
  (handle: Handle): Handle =>
  async (request) =>
    (pathOf(request) === 'list' && request.method === 'GET' ? answer(request) : null) ??
    handle(request);

const corsHeaders = (request: Request) => ({
  'access-control-allow-origin': request.headers.get('origin') ?? '',
  'access-control-expose-headers': 'retry-after',
});

describe('start', () => {
  it('start: a new visitor gets a session, a stored token and a first list at once', async () => {
    const w = createWorld();
    const p = w.page();
    expect(p.status()).toBe('idle');
    const answer = await p.open();
    expect(answer).toEqual({ greeting: 'greeting', resumed: false, profileTaken: false });
    expect(p.told.map((t) => t.status)).toEqual(['idle', 'starting', 'live']);
    expect(p.calls.map((c) => [c.kind, c.at])).toEqual([
      ['session', 0],
      ['list', 0],
    ]);
    expect(p.calls[0]?.body).toEqual({ key: w.server.key });
    expect(p.calls[1]?.token).toBe(p.token());
  });

  it('start: while live it answers from memory', async () => {
    const w = createWorld();
    const p = w.page();
    const first = await p.open(profile);
    expect(first.profileTaken).toBe(true);
    expect(await p.client.start()).toEqual(first);
    expect(await p.client.start(profile)).toEqual(first);
    expect((await p.client.start({ name: 'Bob' })).profileTaken).toBe(false);
    expect(p.of('session')).toHaveLength(1);
  });

  it('start: offline it rejects, is idle again and can be tried again', async () => {
    const w = createWorld();
    const p = w.page();
    w.server.setOffline(true);
    expect(await rejection(p.client.start())).toMatchObject({ code: 'unreachable' });
    expect(p.status()).toBe('idle');
    expect(await rejection(p.client.send('hello'))).toMatchObject({ code: 'not_started' });
    expect(w.timers.size).toBe(0);
    w.server.setOffline(false);
    await p.open();
    expect(p.status()).toBe('live');
  });

  it('start: each failure has its code and leaves the right status', async () => {
    const w = createWorld();
    const address = '192.0.2.7';
    for (let i = 0; i < 10; i++) await w.page({ address }).open();
    await w.advance(60 * SECOND);
    const crowded = w.page({ address });
    const limited = await rejection(crowded.client.start());
    expect(limited).toMatchObject({ code: 'limited', message: 'limited' });
    expect(limited.retryAfterMs).toBeGreaterThan(0);
    expect(crowded.status()).toBe('idle');

    const refused = w.page({ through: readable, key: `wpk_${'x'.repeat(24)}` });
    expect(await rejection(refused.client.start())).toMatchObject({ code: 'refused' });
    expect(refused.status()).toBe('refused');

    w.server.answerWith(503);
    const broken = w.page({ through: readable });
    expect(await rejection(broken.client.start())).toMatchObject({ code: 'server' });
    expect(broken.status()).toBe('idle');
  });

  it('start: a wrong address or key is a TypeError of the page', () => {
    const w = createWorld();
    const ports = { storage: memoryStorage(), fetch: async () => null as never, clock: w.clock };
    const make = (baseUrl: string, key: string) => () =>
      createWidgetClient({ baseUrl, key, ...ports });
    expect(make('api.example.com', w.server.key)).toThrow(TypeError);
    expect(make(w.server.base, 'wpk_short')).toThrow(TypeError);
  });

  it('start-shared: calls at the same moment share one request', async () => {
    const w = createWorld();
    const p = w.page();
    const [a, b, c] = await Promise.all([
      p.client.start(profile),
      p.client.start(),
      p.client.start({ name: 'Bob' }),
    ]);
    expect(p.of('session')).toHaveLength(1);
    expect(a).toEqual({ greeting: 'greeting', resumed: false, profileTaken: true });
    expect(b).toEqual(a);
    // These details came too late for the request under way.
    expect(c).toEqual({ ...a, profileTaken: false });
  });

  it('start-shared: a listener that starts again joins the same request', async () => {
    const w = createWorld();
    const p = w.page();
    const more: Promise<unknown>[] = [];
    p.client.onMessages((_messages, status) => {
      if (status === 'starting') more.push(p.client.start());
    });
    await p.open();
    expect(more).toHaveLength(1);
    await Promise.all(more);
    expect(p.of('session')).toHaveLength(1);
  });

  it('start-input: a fault in the start form is told by its field, without a call', async () => {
    const w = createWorld();
    const p = w.page();
    for (const [field, value] of Object.entries({ name: ' ', email: 'ada@', phone: 'call me' })) {
      const error = await rejection(p.client.start({ [field]: value }));
      expect(error).toMatchObject({ code: 'invalid_input', field });
    }
    expect(p.calls).toEqual([]);
    expect(p.status()).toBe('idle');
  });

  it('start-input: a start form that throws ends no conversation that is there or starting', async () => {
    const w = createWorld();
    const p = w.page();
    const broken = {
      get name(): string {
        throw new Error('not here');
      },
    };
    const first = p.client.start();
    expect(await rejection(p.client.start(broken))).toMatchObject({ code: 'unreachable' });
    expect(await first).toMatchObject({ resumed: false });
    await w.settle();
    expect(await rejection(p.client.start(broken))).toMatchObject({ code: 'unreachable' });
    expect(p.status()).toBe('live');
    await p.say('hello');
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual(['hello']);
    expect(p.of('session')).toHaveLength(1);
  });

  it('start-profile: taken with a new session, cleaned as the server wants it', async () => {
    const w = createWorld();
    const p = w.page();
    expect((await p.open(profile)).profileTaken).toBe(true);
    expect(p.calls[0]?.body).toEqual({ key: w.server.key, ...cleanProfile });
  });

  it('start-profile: not taken on a resume', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    await w.page({ storage }).open();
    const answer = await w.page({ storage }).open(profile);
    expect(answer).toEqual({ greeting: 'greeting', resumed: true, profileTaken: false });
  });

  it('start-profile: kept for a new session that is needed later', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open(profile);
    w.server.revoke(p.token());
    await w.advance(20 * SECOND);
    expect(p.of('session')).toHaveLength(2);
    expect(p.of('session')[1]?.body).toMatchObject(cleanProfile);
    expect(await p.client.start(profile)).toMatchObject({ resumed: false, profileTaken: true });
  });

  it('start-profile: a conversation that was resumed and then replaced says so', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const before = w.page({ storage });
    await before.open();
    before.client.stop();
    const p = w.page({ storage });
    expect(await p.open(profile)).toMatchObject({ resumed: true, profileTaken: false });
    w.server.revoke(p.token());
    await w.advance(20 * SECOND);
    expect(await p.client.start(profile)).toMatchObject({ resumed: false, profileTaken: true });
  });
});

describe('the token', () => {
  it('token-reuse: the next page goes on with the conversation', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const first = w.page({ storage });
    await first.open();
    const id = await first.say('hello');
    await w.server.reply(id, 'good day', 'member', 'sent');
    const token = first.token();
    first.client.stop();

    const next = w.page({ storage });
    expect((await next.open()).resumed).toBe(true);
    expect(next.of('session')[0]?.token).toBe(token);
    expect(next.token()).not.toBe(token);
    expect(next.texts()).toEqual(['hello', 'good day']);
  });

  it('storage-scope: a token is offered only to its own API with its own key', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    await w.page({ storage }).open();
    const otherApi = w.page({ storage, baseUrl: 'https://api.other.example' });
    await otherApi.open();
    const otherKey = w.page({ storage, key: `wpk_${'y'.repeat(24)}` });
    await rejection(otherKey.client.start());
    expect(otherApi.calls[0]?.token).toBeUndefined();
    expect(otherKey.calls[0]?.token).toBeUndefined();
    expect(storage.entries.size).toBe(2);
    expect([...storage.entries.keys()].every((k) => k.startsWith('vanyre-widget:'))).toBe(true);
  });

  it('storage-scope: two sites have two conversations', async () => {
    const w = createWorld();
    const shop = w.page();
    const blog = w.page({ origin: w.server.otherSite });
    await shop.open();
    await blog.open();
    await shop.say('from the shop');
    await w.advance(3 * SECOND);
    expect(shop.texts()).toEqual(['from the shop']);
    expect(blog.texts()).toEqual([]);

    // Even with the shop's token in its hands, the blog gets a session of its own.
    const copied = w.page({
      origin: w.server.otherSite,
      storage: memoryStorage(
        new Map((shop.storage as typeof blog.storage & { entries: Map<string, string> }).entries),
      ),
    });
    expect((await copied.open()).resumed).toBe(false);
    expect(copied.texts()).toEqual([]);
  });

  it('storage-broken: with a storage that throws the token lives in memory', async () => {
    const w = createWorld();
    const blocked = () => {
      throw new Error('blocked');
    };
    const p = w.page({ storage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
    await p.open();
    const id = await p.say('hello');
    await w.server.reply(id, 'good day', 'ai', 'sent');
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual(['hello', 'good day']);
    p.client.stop();
    expect((await p.open()).resumed).toBe(true);
    expect(p.texts()).toEqual(['hello', 'good day']);
  });
});

describe('sending', () => {
  it('send: shown at once, then with the id of the server, then as the server lists it', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const sent = p.client.send('  hello  ');
    expect(p.messages()).toEqual([
      {
        id: 'local:1',
        author: 'customer',
        body: 'hello',
        at: '2026-12-22T12:00:00.000Z',
        state: 'sending',
      },
    ]);
    const { messageId } = await sent;
    await w.settle();
    expect(p.messages()).toMatchObject([{ id: messageId, state: 'sent' }]);
    // Not stored yet: the list does not have it and it stays.
    await w.advance(9 * SECOND);
    expect(p.messages()).toMatchObject([{ id: messageId, state: 'sent' }]);
    await w.server.store(messageId);
    await w.advance(3 * SECOND);
    expect(p.messages()).toMatchObject([{ id: messageId, body: 'hello', state: 'sent' }]);
    expect(w.server.messages()).toHaveLength(1);
  });

  it('send-order: one request at a time, in the order of the calls', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    let busy = 0;
    let most = 0;
    p.wire.via = async (kind, go) => {
      if (kind !== 'post') return go();
      most = Math.max(most, ++busy);
      await new Promise<void>((resolve) => w.clock.setTimeout(resolve, SECOND));
      try {
        return await go();
      } finally {
        busy--;
      }
    };
    const texts = ['one', 'two', 'three', 'four'];
    const all = Promise.all(texts.map((text) => p.client.send(text)));
    expect(p.texts()).toEqual(texts.map((text) => `${text} (sending)`));
    await w.advance(5 * SECOND);
    const ids = (await all).map((m) => m.messageId);
    expect(most).toBe(1);
    expect(w.server.messages().map((m) => m.body)).toEqual(texts);
    expect(p.messages().map((m) => m.id)).toEqual(ids);
  });

  it('send-input: a text the server would refuse is refused here, without a call', async () => {
    const w = createWorld();
    const p = w.page();
    expect(await rejection(p.client.send('hello'))).toMatchObject({ code: 'not_started' });
    await p.open();
    for (const text of ['', '  \n ', 'a'.repeat(2001), 'a\u0000b', 'a\ud800']) {
      const error = await rejection(p.client.send(text));
      expect(error).toMatchObject({ code: 'invalid_input', field: 'text', localId: undefined });
    }
    expect(p.of('post')).toEqual([]);
    expect(p.messages()).toEqual([]);
  });

  it('send-limited: failed with the time to wait, and the conversation goes on', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    await w.server.fillMessages(p.token(), 30);
    const error = await rejection(p.client.send('hello'));
    expect(error).toMatchObject({ code: 'limited', localId: 'local:1' });
    expect(error.retryAfterMs).toBe(60 * SECOND);
    await w.settle();
    expect(p.texts()).toEqual(['hello (failed)']);
    expect(p.status()).toBe('live');
    await w.advance(90 * SECOND);
    expect(p.of('post')).toHaveLength(1);
    await p.client.retry('local:1');
    expect(w.server.messages()).toHaveLength(1);
  });

  it('send-lost-answer: stored but not answered: one message, the failed one goes when it is listed', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = (kind, go) => (kind === 'list' ? Promise.reject(new TypeError()) : go());
    w.server.loseNextPostAnswer();
    expect(await rejection(p.client.send('yes'))).toMatchObject({
      code: 'unreachable',
      localId: 'local:1',
    });
    await w.settle();
    expect(p.texts()).toEqual(['yes (failed)']);
    p.wire.via = (_kind, go) => go();
    await w.advance(5 * SECOND);
    expect(p.texts()).toEqual(['yes']);
    await w.advance(60 * SECOND);
    expect(w.server.messages()).toHaveLength(1);
    expect(p.of('post')).toHaveLength(1);
  });

  it('send-lost-answer: a poll follows at once', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.loseNextPostAnswer();
    await rejection(p.client.send('yes'));
    await w.settle();
    expect(p.calls.map((c) => [c.kind, c.at])).toEqual([
      ['session', 0],
      ['list', 0],
      ['post', 0],
      ['list', 0],
      ['list', 0],
    ]);
    expect(p.texts()).toEqual(['yes']);
  });

  it('send-lost-answer: listed before the send is given up, it still replaces the failed one', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = async (kind, go) => {
      if (kind !== 'post') return go();
      await go();
      return new Promise<never>(() => {});
    };
    const lost = rejection(p.client.send('yes'));
    await w.settle();
    await w.server.store(w.server.messages()[0]?.id as string);
    await w.advance(10 * SECOND);
    expect(p.texts()).toEqual(['yes', 'yes (sending)']);
    await w.advance(5 * SECOND);
    expect(await lost).toMatchObject({ code: 'unreachable' });
    await w.settle();
    expect(p.texts()).toEqual(['yes']);
  });

  it('send-lost-answer: a "yes" that never arrived stays when a later "yes" is listed', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('yes'));
    p.wire.via = (_kind, go) => go();
    await w.settle();
    const id = await p.say('yes');
    await w.advance(6 * SECOND);
    expect(p.messages().map((m) => [m.id, m.state])).toEqual([
      [id, 'sent'],
      ['local:1', 'failed'],
    ]);
    expect(w.server.messages()).toHaveLength(1);
  });

  it('send-lost-answer: a later "yes" listed before its own answer does not remove the first', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('yes'));
    p.wire.via = async (kind, go) => {
      if (kind !== 'post') return go();
      const answer = await go();
      await w.server.store(w.server.messages()[0]?.id as string);
      await new Promise<void>((resolve) => w.clock.setTimeout(resolve, 7 * SECOND));
      return answer;
    };
    const second = p.client.send('yes');
    await w.advance(6 * SECOND);
    expect(p.texts()).toEqual(['yes', 'yes (failed)', 'yes (sending)']);
    await w.advance(6 * SECOND);
    const { messageId } = await second;
    expect(p.messages().map((m) => m.id)).toEqual([messageId, 'local:1']);
  });

  it('send-lost-answer: an older "yes", and one the server refused, prove nothing', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    await p.say('yes');
    await w.advance(3 * SECOND);
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('yes'));
    await w.advance(9 * SECOND);
    expect(p.texts()).toEqual(['yes', 'yes (failed)']);

    p.wire.via = (_kind, go) => go();
    p.client.discard('local:2');
    await w.server.fillMessages(p.token(), 30);
    await rejection(p.client.send('no'));
    const other = w.page({
      storage: memoryStorage(new Map((p.storage as ReturnType<typeof memoryStorage>).entries)),
    });
    await other.open();
    await w.advance(60 * SECOND);
    await other.say('no');
    await w.advance(6 * SECOND);
    expect(p.texts()).toEqual(['yes', 'no', 'no (failed)']);
  });

  it('send-lost-answer: one listed "yes" takes the place of one failed "yes", the oldest', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.loseNextPostAnswer();
    p.wire.via = (kind, go) => (kind === 'list' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('yes'));
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('yes'));
    await w.advance(9 * SECOND);
    expect(p.messages().map((m) => [m.id.startsWith('local:') ? m.id : 'listed', m.state])).toEqual(
      [
        ['listed', 'sent'],
        ['local:2', 'failed'],
      ],
    );
  });

  it('send-lost-answer: what another tab said before the send began proves nothing', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const p = w.page({ storage });
    await p.open();
    const other = w.page({ storage });
    await other.open();
    await other.say('maybe');
    await w.advance(3 * SECOND);
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('maybe'));
    await w.advance(9 * SECOND);
    expect(p.texts()).toEqual(['maybe', 'maybe (failed)']);
  });

  it('retry: a failed message is sent again in its place, and only when asked', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('one'));
    await rejection(p.client.send('two'));
    p.wire.via = (_kind, go) => go();
    await w.advance(60 * SECOND);
    expect(p.texts()).toEqual(['one (failed)', 'two (failed)']);
    expect(p.of('post')).toHaveLength(2);
    const again = p.client.retry('local:1');
    expect(p.texts()).toEqual(['one (sending)', 'two (failed)']);
    const { messageId } = await again;
    await w.settle();
    expect(p.messages()).toMatchObject([
      { id: messageId, body: 'one', state: 'sent' },
      { id: 'local:2', body: 'two', state: 'failed' },
    ]);
    // Only a failed message can be retried.
    for (const id of [messageId, 'local:1', 'nothing']) {
      expect(await rejection(p.client.retry(id))).toMatchObject({ code: 'invalid_input' });
    }
    expect(w.server.messages()).toHaveLength(1);
  });

  it('discard: takes a failed message out of the list, and nothing else', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('one');
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    const lost = await rejection(p.client.send('two'));
    await w.settle();
    p.client.discard(id);
    expect(p.texts()).toEqual(['one', 'two (failed)']);
    p.client.discard(lost.localId as string);
    expect(p.texts()).toEqual(['one']);
  });
});

describe('the list', () => {
  it('receive: replies come in order, each change is told once, with arrays of its own', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.client.onMessages((messages) => {
      (messages as unknown[]).length = 0;
      throw new Error('the page is broken');
    });
    const seen: string[][] = [];
    const end = p.client.onMessages((messages) => seen.push(messages.map((m) => m.body)));
    expect(seen).toEqual([[]]);
    const id = await p.say('hello');
    await w.settle();
    await w.server.reply(id, 'good day', 'ai', 'sent');
    await w.advance(1);
    await w.server.reply(id, 'how can I help?', 'member', 'sent');
    await w.advance(3 * SECOND);
    expect(p.messages().map((m) => [m.author, m.body, m.state])).toEqual([
      ['customer', 'hello', 'sent'],
      ['ai', 'good day', 'sent'],
      ['member', 'how can I help?', 'sent'],
    ]);
    const told = p.told.length;
    await w.advance(30 * SECOND);
    expect(p.told).toHaveLength(told);
    expect(new Set(p.told.map((t) => t.messages)).size).toBe(told);
    end();
    const before = seen.length;
    await w.server.reply(id, 'more', 'member', 'sent');
    await w.advance(3 * SECOND);
    expect(p.texts()).toHaveLength(4);
    expect(seen).toHaveLength(before);
  });

  it('receive: a listener that calls the client leaves everybody with the last state', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.client.onMessages((messages) => {
      for (const m of messages) if (m.state === 'failed') p.client.discard(m.id);
    });
    const late: number[] = [];
    p.client.onMessages((messages) => late.push(messages.length));
    p.wire.via = (kind, go) => (kind === 'post' ? Promise.reject(new TypeError()) : go());
    await rejection(p.client.send('hello'));
    await w.settle();
    expect(p.texts()).toEqual([]);
    expect(late).toEqual([0, 1, 0]);
  });

  it('receive: a new conversation after a closed one goes on below the old one', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('one');
    await w.advance(3 * SECOND);
    await w.server.closeConversation(id);
    await p.say('two');
    await w.advance(6 * SECOND);
    expect(p.texts()).toEqual(['one', 'two']);
  });

  it('poll-visibility: 3 s while visible, 30 s hidden, at once when shown again', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    await w.advance(9 * SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 3, 6, 9]);
    p.client.setVisible(false);
    await w.advance(65 * SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 3, 6, 9, 39, 69]);
    p.client.setVisible(true);
    await w.advance(3 * SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 3, 6, 9, 39, 69, 74, 77]);
    p.client.setVisible(true);
    await w.settle();
    expect(p.of('list')).toHaveLength(9);
  });

  it('poll-one-at-a-time: the pause begins with the answer, and an "ask now" waits for it', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    let busy = 0;
    let most = 0;
    p.wire.via = async (kind, go) => {
      if (kind !== 'list') return go();
      most = Math.max(most, ++busy);
      await new Promise<void>((resolve) => w.clock.setTimeout(resolve, 5 * SECOND));
      busy--;
      return go();
    };
    await w.advance(4 * SECOND);
    p.client.setVisible(true);
    p.client.setVisible(true);
    await w.advance(16 * SECOND);
    expect(most).toBe(1);
    // 3 to 8, at once again 8 to 13, then the pause.
    expect(p.of('list').map((c) => c.at)).toEqual([0, 3, 8, 16]);
  });

  it('poll-repeats: messages behind one on its way come again and are shown once', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('hello');
    await w.server.reply(id, 'on its way', 'member', 'queued');
    await w.server.reply(id, 'one', 'member', 'sent');
    await w.advance(3 * SECOND);
    const told = p.told.length;
    const calls = p.of('list').length;
    await w.advance(9 * SECOND);
    expect(p.texts()).toEqual(['hello', 'one']);
    expect(p.told).toHaveLength(told);
    expect(p.of('list')).toHaveLength(calls + 3);
  });

  it('poll-late: a message that appears later than a newer one stands at its own time', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('hello');
    await w.advance(SECOND);
    const late = await w.server.reply(id, 'first', 'member', 'queued');
    await w.advance(SECOND);
    await w.server.reply(id, 'second', 'member', 'sent');
    await w.advance(5 * SECOND);
    expect(p.texts()).toEqual(['hello', 'second']);
    await late.settle();
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual(['hello', 'first', 'second']);
  });

  it('poll-late: times are compared as instants, equal ones by arrival', async () => {
    const w = createWorld();
    const item = (id: string, at: string) => ({ id, author: 'member', body: id, at });
    const pages: Record<string, unknown> = {
      '': {
        items: [
          item('b', '2026-12-22T11:00:00+01:00'),
          item('c', '2026-12-22T10:00:00.000Z'),
          item('a', '2026-12-22T09:59:59Z'),
        ],
        cursor: 'c1',
      },
    };
    const through = listAnswers((request) => {
      const after = new URL(request.url).searchParams.get('after') ?? '';
      const body = pages[after] ?? { items: [], cursor: after };
      return new Response(JSON.stringify(body), { headers: corsHeaders(request) });
    });
    const p = w.page({ through });
    await p.open();
    expect(p.texts()).toEqual(['a', 'b', 'c']);
  });

  it('poll-stuck: 120 behind a stuck one: no duplicate, one call per pause', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('hello');
    const stuck = await w.server.reply(id, 'stuck', 'member', 'queued');
    for (let i = 1; i <= 120; i++) await w.server.reply(id, `m${i}`, 'member', 'sent');
    await w.advance(6 * SECOND);
    expect(p.texts()).toHaveLength(101);
    const calls = p.of('list').length;
    await w.advance(30 * SECOND);
    expect(p.of('list')).toHaveLength(calls + 10);
    expect(new Set(p.messages().map((m) => m.id)).size).toBe(101);
    await stuck.settle();
    // The first page after it holds only repeats, so the rest comes one pause later.
    const before = p.of('list').length;
    await w.advance(3 * SECOND);
    expect(p.of('list')).toHaveLength(before + 1);
    expect(p.texts()).toHaveLength(101);
    await w.advance(3 * SECOND);
    expect(p.texts()).toHaveLength(122);
    expect(new Set(p.messages().map((m) => m.id)).size).toBe(122);
  });

  it('poll-catch-up: a long conversation is read without pauses', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const first = w.page({ storage });
    await first.open();
    const id = await first.say('hello');
    for (let i = 1; i <= 249; i++) await w.server.reply(id, `m${i}`, 'member', 'sent');
    first.client.stop();
    const p = w.page({ storage });
    await p.open();
    expect(p.texts()).toHaveLength(250);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 0, 0, 0]);
  });

  it('poll-catch-up: over an empty page whose cursor moved', async () => {
    const w = createWorld();
    const pages: Record<string, unknown> = {
      '': { items: [], cursor: 'hidden' },
      hidden: {
        items: [{ id: 'x', author: 'ai', body: 'hi', at: '2026-12-22T10:00:00Z' }],
        cursor: 'end',
      },
    };
    const through = listAnswers((request) => {
      const after = new URL(request.url).searchParams.get('after') ?? '';
      const body = pages[after] ?? { items: [], cursor: after };
      return new Response(JSON.stringify(body), { headers: corsHeaders(request) });
    });
    const p = w.page({ through });
    await p.open();
    expect(p.texts()).toEqual(['hi']);
    expect(p.of('list').map((c) => [c.at, c.after])).toEqual([
      [0, null],
      [0, 'hidden'],
      [0, 'end'],
    ]);
    await w.advance(3 * SECOND);
    expect(p.of('list')).toHaveLength(4);
  });

  it('poll-429: waits retry-after, whatever the page does, and at least the usual pause', async () => {
    const w = createWorld();
    let wait: string | null = '40';
    const p = w.page({
      through: listAnswers((request) =>
        wait === null
          ? null
          : new Response('{}', {
              status: 429,
              headers: { ...corsHeaders(request), 'retry-after': wait },
            }),
      ),
    });
    await p.open();
    await w.advance(20 * SECOND);
    p.client.setVisible(true);
    p.client.setVisible(false);
    p.client.setVisible(true);
    await w.advance(19 * SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0]);
    expect(p.status()).toBe('live');
    wait = '1';
    await w.advance(SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 40]);
    await w.advance(3 * SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 40, 43]);
    p.client.setVisible(false);
    await w.advance(29 * SECOND);
    expect(p.of('list')).toHaveLength(3);
    // The second is over, so showing the page asks at once.
    wait = null;
    p.client.setVisible(true);
    await w.settle();
    expect(p.of('list')).toHaveLength(4);
    expect(p.of('session')).toHaveLength(1);
  });
});
