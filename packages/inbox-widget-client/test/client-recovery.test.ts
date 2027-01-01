// @vitest-environment node
// What the client does when lists fail, sessions die, the device sleeps, the clock is wrong or the
// page stops it, against the fake server through a browser's CORS handling.
import { describe, expect, it } from 'vitest';
import type { Handle } from '../src/testing/index.ts';
import {
  createWorld,
  HOUR,
  memoryStorage,
  type Page,
  pathOf,
  readable,
  rejection,
  SECOND,
} from './client-world.ts';

type Entries = ReturnType<typeof memoryStorage>;
const lost = () => Promise.reject(new TypeError('Failed to fetch'));

/** Fails the lists only: the session and the sends work. */
const listDown: Page['wire']['via'] = (kind, go) => (kind === 'list' ? lost() : go());

/** A server that forgets every session: each session call starts a new one. */
const forgetful =
  (handle: Handle): Handle =>
  async (request) => {
    if (pathOf(request) !== 'session' || request.method !== 'POST') return handle(request);
    const { token: _token, ...body } = (await request.json()) as Record<string, unknown>;
    return handle(
      new Request(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(body),
      }),
    );
  };

describe('failing lists', () => {
  it('poll-backoff: 3, 6, 12, 24, 48, then 60 s, and a good list resets it', async () => {
    const w = createWorld();
    const p = w.page({ through: readable });
    await p.open();
    w.server.answerWith(503);
    await w.advance(300 * SECOND);
    // The first failure comes 3 s after the good list.
    expect(p.gaps('list')).toEqual([3, 3, 6, 12, 24, 48, 60, 60, 60]);
    expect(p.of('session')).toHaveLength(1);
    w.server.answerWith(null);
    await w.advance(60 * SECOND);
    const good = p.of('list').length;
    w.server.answerWith(502);
    await w.advance(24 * SECOND);
    expect(p.gaps('list', good - 1)).toEqual([3, 3, 6, 12]);
  });

  it('poll-backoff: hidden never under 30 s, and chance spreads each pause by 20 %', async () => {
    const w = createWorld();
    const hidden = w.page({ through: readable });
    const early = w.page({ through: readable, random: () => 0 });
    const late = w.page({ through: readable, random: () => 1 });
    for (const p of [hidden, early, late]) await p.open();
    hidden.client.setVisible(false);
    w.server.answerWith(500);
    await w.advance(400 * SECOND);
    expect(hidden.gaps('list').slice(0, 7)).toEqual([30, 30, 30, 30, 30, 48, 60]);
    const rounded = (gaps: number[]) => gaps.slice(1, 7).map((s) => Math.round(s * 10) / 10);
    expect(rounded(early.gaps('list'))).toEqual([2.4, 4.8, 9.6, 19.2, 38.4, 48]);
    expect(rounded(late.gaps('list'))).toEqual([3.6, 7.2, 14.4, 28.8, 57.6, 72]);
  });

  it('list-down-session-up: both pauses grow, and a good session call does not reset them', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = listDown;
    await w.advance(HOUR);
    expect(p.of('list').length).toBeLessThanOrEqual(100);
    expect(p.of('list').length).toBeGreaterThan(50);
    expect(p.of('session').length).toBeLessThanOrEqual(20);
    expect(p.of('session').length).toBeGreaterThan(8);
    expect(p.gaps('list').slice(0, 8)).toEqual([3, 3, 6, 12, 24, 48, 60, 60]);
    const checks = p.gaps('session').slice(1);
    expect(checks.slice(0, 4)).toEqual([6, 12, 24, 48]);
    expect(checks.every((gap, i) => gap >= (checks[i - 1] ?? 0))).toBe(true);
    expect(checks.at(-1)).toBe(300);
    // A send still gets through.
    await p.client.send('hello');
    expect(w.server.messages()).toHaveLength(1);

    p.wire.via = (_kind, go) => go();
    await w.advance(60 * SECOND);
    expect(p.status()).toBe('live');
    const [lists, sessions] = [p.of('list').length, p.of('session').length];
    p.wire.via = listDown;
    await w.advance(20 * SECOND);
    expect(p.gaps('list', lists - 1).slice(0, 3)).toEqual([3, 3, 6]);
    expect(p.gaps('session', sessions).slice(0, 1)).toEqual([6]);
  });
});

describe('offline and back', () => {
  it('offline-and-back: only the session call is repeated, on its own wait, then all goes on', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('hello');
    await w.advance(3 * SECOND);
    w.server.setOffline(true);
    await w.advance(3 * SECOND);
    expect(p.status()).toBe('live');
    await w.advance(3 * SECOND);
    expect(p.status()).toBe('reconnecting');
    const [lists, checks] = [p.of('list').length, p.of('session').length];
    await w.advance(100 * SECOND);
    expect(p.of('list')).toHaveLength(lists);
    expect(p.gaps('session', checks - 1)).toEqual([6, 12, 24, 48]);
    await w.server.reply(id, 'are you there?', 'member', 'sent');
    w.server.setOffline(false);
    await w.advance(100 * SECOND);
    expect(p.status()).toBe('live');
    expect(p.texts()).toEqual(['hello', 'are you there?']);
    // 6 s after the good check, again at once for the new message, then as usual.
    expect(p.gaps('list', lists)).toEqual([0, 3, 3]);
  });

  it('offline-and-back: a send waits, ends the wait of the check and goes out once', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.setOffline(true);
    await w.advance(100 * SECOND);
    expect(p.status()).toBe('reconnecting');
    const checks = p.of('session').length;
    const first = p.client.send('one');
    await w.settle();
    expect(p.of('session')).toHaveLength(checks + 1);
    expect(p.of('post')).toEqual([]);
    expect(p.texts()).toEqual(['one (sending)']);

    // A second one right after it does not ask again before 3 s have passed.
    w.server.setOffline(false);
    await w.advance(SECOND);
    const second = p.client.send('two');
    await w.settle();
    expect(p.of('session')).toHaveLength(checks + 1);
    await w.advance(2 * SECOND);
    expect(p.of('session')).toHaveLength(checks + 2);
    await Promise.all([first, second]);
    expect(p.status()).toBe('live');
    expect(w.server.messages().map((m) => m.body)).toEqual(['one', 'two']);
  });

  it('offline-and-back: the online event asks at once', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.setOffline(true);
    await w.advance(200 * SECOND);
    w.server.setOffline(false);
    p.client.setVisible(true);
    await w.settle();
    expect(p.status()).toBe('live');
  });

  it('offline-and-back: a send or the online event during a session call that fails is not left to the long wait', async () => {
    const asks: ((p: Page) => unknown)[] = [
      (p) => p.client.send('hello'),
      (p) => p.client.setVisible(true),
    ];
    for (const ask of asks) {
      const w = createWorld();
      const p = w.page();
      await p.open();
      w.server.setOffline(true);
      // The waits have grown to 300 s; this call began before the network was back and hangs.
      await w.advance(700 * SECOND);
      let hanging = 0;
      p.wire.via = (kind, go) => {
        if (kind !== 'session') return go();
        hanging++;
        return new Promise(() => {});
      };
      while (hanging === 0) await w.advance(SECOND);
      const asked = ask(p);
      const checks = p.of('session').length;
      p.wire.via = (_kind, go) => go();
      w.server.setOffline(false);
      // Given up after 15 s, then 3 s.
      await w.advance(16 * SECOND);
      expect(p.of('session')).toHaveLength(checks);
      expect(p.status()).toBe('reconnecting');
      await w.advance(3 * SECOND);
      expect(p.of('session')).toHaveLength(checks + 1);
      expect(p.status()).toBe('live');
      await asked;
    }
  });

  it('offline-and-back: asking during a session call shortens one wait only', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.setOffline(true);
    p.wire.via = async (kind, go) => {
      if (kind === 'session') {
        await new Promise<void>((resolve) => w.clock.setTimeout(resolve, SECOND));
      }
      return go();
    };
    await w.advance(6 * SECOND);
    expect(p.of('session')).toHaveLength(2);
    p.client.setVisible(true);
    await w.advance(60 * SECOND);
    // Each call takes 1 s: 3 s after the first, then the wait has grown as usual.
    expect(p.gaps('session', 1)).toEqual([4, 13, 25]);
  });

  it('offline-and-back: a session call that is limited waits its retry-after, sends too', async () => {
    const w = createWorld();
    let limited = false;
    const p = w.page({
      through: (handle) => async (request) =>
        limited && pathOf(request) === 'session'
          ? new Response('{}', {
              status: 429,
              headers: {
                'access-control-allow-origin': w.server.site,
                'access-control-expose-headers': 'retry-after',
                'retry-after': '50',
              },
            })
          : handle(request),
    });
    await p.open();
    w.server.setOffline(true);
    await w.advance(6 * SECOND);
    limited = true;
    await w.advance(6 * SECOND);
    const checks = p.of('session').length;
    w.server.setOffline(false);
    limited = false;
    const sent = p.client.send('hello');
    p.client.setVisible(true);
    await w.advance(49 * SECOND);
    expect(p.of('session')).toHaveLength(checks);
    await w.advance(SECOND);
    expect(p.of('session')).toHaveLength(checks + 1);
    await sent;
    expect(w.server.messages()).toHaveLength(1);
  });

  it('offline-and-back: a new session that never worked is not doubted: lists go on, sends go out', async () => {
    const w = createWorld();
    const p = w.page();
    p.wire.via = listDown;
    await p.open();
    await w.advance(60 * SECOND);
    expect(p.of('session')).toHaveLength(1);
    expect(p.status()).toBe('reconnecting');
    await p.client.send('hello');
    await w.settle();
    expect(p.status()).toBe('live');
    // The send proved the session, so now it can be checked.
    await w.advance(60 * SECOND);
    expect(p.of('session').length).toBeGreaterThan(1);
    p.wire.via = (_kind, go) => go();
    await w.advance(60 * SECOND);
    expect(p.status()).toBe('live');
  });
});

describe('a dead session', () => {
  it("expired-in-browser: two failed lists, one session call, the visitor's words stay", async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('hello');
    await w.server.reply(id, 'good day', 'member', 'sent');
    await w.advance(3 * SECOND);
    p.wire.via = (kind, go) => (kind === 'post' ? lost() : go());
    await rejection(p.client.send('hello?'));
    p.wire.via = (_kind, go) => go();
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual(['hello', 'good day', 'hello? (failed)']);
    const dead = p.token();
    w.server.revoke(dead);
    await w.advance(6 * SECOND);
    expect(p.of('session')).toHaveLength(2);
    expect(p.of('session')[1]?.token).toBe(dead);
    expect(p.token()).not.toBe(dead);
    expect(p.status()).toBe('live');
    expect(p.texts()).toEqual(['hello? (failed)']);
    await w.advance(10 * SECOND);
    expect(p.of('list').at(-1)).toMatchObject({ after: null, token: p.token() });
    expect(p.of('session')).toHaveLength(2);
  });

  it('expired-in-browser: a send that meets the dead token is failed, never repeated', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.revoke(p.token());
    expect(await rejection(p.client.send('hello'))).toMatchObject({ code: 'unreachable' });
    await w.advance(30 * SECOND);
    expect(p.status()).toBe('live');
    expect(p.texts()).toEqual(['hello (failed)']);
    expect(w.server.messages()).toEqual([]);
    // A "hello" in the new session cannot be the one sent to the old.
    const other = w.page({ storage: memoryStorage(new Map((p.storage as Entries).entries)) });
    await other.open();
    await other.say('hello');
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual(['hello', 'hello (failed)']);
    await p.client.retry('local:1');
    expect(w.server.messages()).toHaveLength(2);
  });

  it('expired-readable: a refused list leads to a new session at once', async () => {
    const w = createWorld();
    const p = w.page({ through: readable });
    await p.open();
    w.server.revoke(p.token());
    await w.advance(3 * SECOND);
    expect(p.of('session').map((c) => c.at)).toEqual([0, 3]);
    expect(p.status()).toBe('live');
    await w.advance(3 * SECOND);
    expect(p.of('list').at(-1)).toMatchObject({ at: 6, token: p.token() });
  });

  it('expired-readable: a session that ends while the lists fail is renewed, not refused for good', async () => {
    const w = createWorld();
    const p = w.page({ through: readable });
    await p.open();
    p.wire.via = listDown;
    // Checks at 6, 12, 24, 48 and 96 s; the list of 156 s fails without one.
    await w.advance(160 * SECOND);
    const checks = p.of('session').length;
    expect(p.of('list').at(-1)?.at).toBeGreaterThan(p.of('session').at(-1)?.at as number);
    w.server.revoke(p.token());
    p.wire.via = (_kind, go) => go();
    await w.advance(120 * SECOND);
    expect(p.status()).toBe('live');
    expect(p.of('session')).toHaveLength(checks + 1);
    await p.client.send('hello');
    expect(w.server.messages()).toHaveLength(1);
  });

  it('one-new-session: a new session refused after a failed list stops, without another', async () => {
    const w = createWorld();
    const p = w.page({ through: readable });
    p.wire.via = listDown;
    await p.open();
    w.server.revoke(p.token());
    p.wire.via = (_kind, go) => go();
    await w.advance(HOUR);
    expect(p.of('session')).toHaveLength(1);
    expect(p.status()).toBe('refused');
  });

  it('expired-readable: a refused send recovers and goes out once more', async () => {
    const w = createWorld();
    const p = w.page({ through: readable });
    await p.open();
    w.server.revoke(p.token());
    const { messageId } = await p.client.send('hello');
    expect(p.of('post')).toHaveLength(2);
    expect(p.of('session')).toHaveLength(2);
    expect(w.server.messages()).toMatchObject([{ id: messageId, body: 'hello' }]);
  });

  it('expired-readable: a send refused twice is failed, and polling goes on', async () => {
    const w = createWorld();
    const p = w.page({
      through: (handle) =>
        readable(async (request) =>
          pathOf(request) === 'post' && request.method === 'POST'
            ? new Response('{}', { status: 401 })
            : handle(request),
        ),
    });
    await p.open();
    expect(await rejection(p.client.send('hello'))).toMatchObject({
      code: 'refused',
      localId: 'local:1',
    });
    expect(p.of('post')).toHaveLength(2);
    await w.settle();
    expect(p.status()).toBe('live');
    const lists = p.of('list').length;
    await w.advance(9 * SECOND);
    expect(p.of('list')).toHaveLength(lists + 3);
  });

  it('refused-stops: a refused session check ends everything until start', async () => {
    const w = createWorld();
    let paused = false;
    const p = w.page({
      through: (handle) =>
        readable(async (request) =>
          paused && request.method !== 'OPTIONS'
            ? new Response('{}', { status: 401 })
            : handle(request),
        ),
    });
    await p.open();
    paused = true;
    const waiting = [p.client.send('one'), p.client.send('two')].map(rejection);
    expect(await Promise.all(waiting)).toMatchObject([
      { code: 'refused', localId: 'local:1' },
      { code: 'refused', localId: 'local:2' },
    ]);
    await w.settle();
    expect(p.status()).toBe('refused');
    expect(p.texts()).toEqual(['one (failed)', 'two (failed)']);
    expect(w.timers.size).toBe(0);
    const calls = p.calls.length;
    p.client.setVisible(true);
    await w.advance(HOUR);
    expect(p.calls).toHaveLength(calls);
    expect(await rejection(p.client.send('three'))).toMatchObject({ code: 'not_started' });
    paused = false;
    expect((await p.open()).resumed).toBe(true);
    expect(p.status()).toBe('live');
    await p.client.retry('local:1');
    expect(w.server.messages()).toMatchObject([{ body: 'one' }]);
  });

  // The API's answer is readable on every site, so no page stands between: unlike a refusal.
  it('closed: a start of a closed chat says so, and a later one works', async () => {
    const w = createWorld();
    await w.server.setOpen(false);
    const p = w.page();
    expect(await rejection(p.client.start())).toMatchObject({ code: 'closed', message: 'closed' });
    expect(p.status()).toBe('closed');
    await w.advance(HOUR);
    expect(p.calls).toHaveLength(1);
    expect(w.timers.size).toBe(0);
    await w.server.setOpen(true);
    await p.open();
    expect(p.status()).toBe('live');
  });

  it('closed: the list of a conversation ends it without another call, and it goes on once open', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    await p.client.send('one');
    await w.server.setOpen(false);
    await w.advance(5 * SECOND);
    expect(p.status()).toBe('closed');
    expect(p.texts()).toEqual(['one']);
    const calls = p.calls.length;
    await w.advance(HOUR);
    expect(p.calls).toHaveLength(calls);
    expect(w.timers.size).toBe(0);
    await w.server.setOpen(true);
    expect((await p.open()).resumed).toBe(true);
    expect(p.status()).toBe('live');
  });

  it('closed: no waiting message goes out, none is lost, and each can be sent again', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    await w.server.setOpen(false);
    const waiting = [p.client.send('one'), p.client.send('two')].map(rejection);
    expect(await Promise.all(waiting)).toMatchObject([
      { code: 'closed', localId: 'local:1' },
      { code: 'closed', localId: 'local:2' },
    ]);
    await w.settle();
    expect(p.status()).toBe('closed');
    expect(p.of('post')).toHaveLength(1);
    expect(p.texts()).toEqual(['one (failed)', 'two (failed)']);
    expect(w.server.messages()).toEqual([]);
    await w.server.setOpen(true);
    await p.open();
    await p.client.retry('local:1');
    await p.client.retry('local:2');
    expect(w.server.messages()).toMatchObject([{ body: 'one' }, { body: 'two' }]);
  });

  it('refused-stops: a list refused right after a good check stops too', async () => {
    const w = createWorld();
    let paused = false;
    const p = w.page({
      through: (handle) =>
        readable(async (request) =>
          paused && request.method === 'GET'
            ? new Response('{}', { status: 401 })
            : handle(request),
        ),
    });
    await p.open();
    paused = true;
    await w.advance(HOUR);
    expect(p.status()).toBe('refused');
    expect(p.calls.map((c) => [c.kind, c.at])).toEqual([
      ['session', 0],
      ['list', 0],
      ['list', 3],
      ['session', 3],
      ['list', 6],
    ]);
  });

  it('one-new-session: without a good messages call no second session is made', async () => {
    const w = createWorld();
    let paused = false;
    const refusing = (handle: Handle): Handle => {
      const inner = forgetful(handle);
      return async (request) =>
        paused && pathOf(request) !== 'session' && request.method !== 'OPTIONS'
          ? new Response('{}', { status: 401 })
          : inner(request);
    };
    const p = w.page({ through: refusing });
    await p.open();
    paused = true;
    await w.advance(2 * HOUR);
    expect(p.of('session')).toHaveLength(2);
    // Not even by sends.
    for (const text of ['one', 'two', 'three']) await rejection(p.client.send(text));
    await w.advance(HOUR);
    expect(p.of('session')).toHaveLength(2);

    const early = w.page({ through: refusing });
    await early.open();
    await w.advance(2 * HOUR);
    expect(early.of('session')).toHaveLength(1);

    const clear = w.page({ through: (handle) => readable(refusing(handle)) });
    await clear.open();
    await w.advance(2 * HOUR);
    expect(clear.of('session')).toHaveLength(1);
    expect(clear.status()).toBe('refused');
  });

  it('one-new-session: a refused send makes none while the new one never worked', async () => {
    const w = createWorld();
    const p = w.page({
      through: (handle) =>
        readable(async (request) =>
          pathOf(request) === 'post' && request.method === 'POST'
            ? new Response('{}', { status: 401 })
            : forgetful(handle)(request),
        ),
    });
    p.wire.via = listDown;
    await p.open();
    expect(await rejection(p.client.send('one'))).toMatchObject({ code: 'refused' });
    expect(p.of('session')).toHaveLength(1);
    const lists = p.of('list').length;
    await w.advance(60 * SECOND);
    expect(p.of('list').length).toBeGreaterThan(lists);
  });
});

describe('long times and wrong clocks', () => {
  it('renew: 48 hours of polling are one conversation', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.client.setVisible(false);
    const id = await p.say('hello');
    await w.advance(24 * HOUR);
    await w.server.reply(id, 'sorry for the wait', 'member', 'sent');
    await w.advance(24 * HOUR);
    expect(p.texts()).toEqual(['hello', 'sorry for the wait']);
    expect(p.of('session').map((c) => Math.round(c.at / 3600))).toEqual([0, 12, 24, 36, 48]);
    expect(new Set(p.told.map((t) => t.status))).toEqual(new Set(['idle', 'starting', 'live']));
  });

  it('renew: a send after a night of sleep does not meet a dead token', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.sleep(25 * HOUR);
    const { messageId } = await p.client.send('good morning');
    expect(p.calls.slice(-3).map((c) => c.kind)).toContain('session');
    expect(p.of('post')).toHaveLength(1);
    expect(w.server.messages()).toMatchObject([{ id: messageId }]);
    await w.settle();
    expect(p.status()).toBe('live');
  });

  it('renew: when it fails the send waits and goes out with the next good session', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.sleep(13 * HOUR);
    w.server.setOffline(true);
    const sent = p.client.send('good morning');
    await w.settle();
    expect(p.status()).toBe('reconnecting');
    expect(p.texts()).toEqual(['good morning (sending)']);
    w.server.setOffline(false);
    await w.advance(6 * SECOND);
    await sent;
    expect(w.server.messages()).toHaveLength(1);
  });

  it('send-lost-asleep: stored, answer lost, 25 h asleep: still one message on the server', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = (kind, go) => (kind === 'list' ? lost() : go());
    w.server.loseNextPostAnswer();
    await rejection(p.client.send('hello'));
    w.sleep(25 * HOUR);
    p.wire.via = (_kind, go) => go();
    await w.advance(HOUR);
    expect(p.status()).toBe('live');
    expect(w.server.messages()).toHaveLength(1);
    expect(p.of('post')).toHaveLength(1);
    // The old session is out of reach, so whether it arrived is the visitor's to judge.
    expect(p.texts()).toEqual(['hello (failed)']);
  });

  it('clock-jump: a day back or forward costs one session call and stretches no pause', async () => {
    for (const day of [-24 * HOUR, 24 * HOUR]) {
      const w = createWorld();
      const p = w.page();
      await p.open();
      await p.say('hello');
      await w.advance(3 * SECOND);
      w.jump(day);
      await w.advance(9 * SECOND);
      expect(p.of('session')).toHaveLength(2);
      expect([...new Set(p.of('list').map((c) => c.at))]).toEqual([0, 3, 6, 9, 12]);
      expect(p.texts()).toEqual(['hello']);
      expect(p.status()).toBe('live');
    }
  });

  it('clock-jump: a clock set back while offline does not hold a send', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.setOffline(true);
    await w.advance(100 * SECOND);
    w.jump(-24 * HOUR);
    w.server.setOffline(false);
    await p.client.send('hello');
    expect(w.server.messages()).toHaveLength(1);
  });
});

describe('another tab', () => {
  it('other-tab: a dead session is replaced by the one the other tab has made', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const mine = w.page({ storage });
    await mine.open();
    await mine.say('old');
    await w.advance(3 * SECOND);
    await mine.client.send('answered, not listed');
    w.server.revoke(mine.token());
    const other = w.page({ storage });
    expect((await other.open()).resumed).toBe(false);
    await other.say('from the other tab');
    const theirs = other.token();
    await w.advance(20 * SECOND);
    expect(mine.of('session').at(-1)?.token).toBe(theirs);
    expect(mine.texts()).toEqual(['from the other tab']);
    expect(mine.status()).toBe('live');
  });

  it('other-tab: the same session with a newer token: nothing disappears', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const mine = w.page({ storage });
    await mine.open();
    const id = await mine.say('hello');
    await w.server.reply(id, 'good day', 'member', 'sent');
    await w.advance(3 * SECOND);
    mine.wire.via = (kind, go) => (kind === 'post' ? lost() : go());
    await rejection(mine.client.send('lost'));
    mine.wire.via = (_kind, go) => go();
    await mine.client.send('not stored yet');
    const other = w.page({ storage });
    expect((await other.open()).resumed).toBe(true);
    const texts = ['hello', 'good day', 'lost (failed)', 'not stored yet'];
    await w.settle();
    expect(mine.texts()).toEqual(texts);
    const theirs = other.token();
    const [before, lists] = [mine.told.length, mine.of('list').length];
    mine.wire.via = lost;
    await w.advance(8 * SECOND);
    mine.wire.via = (_kind, go) => go();
    await w.advance(30 * SECOND);
    expect(mine.status()).toBe('live');
    // The list was asked from the beginning, once, with the newer token.
    const whole = mine
      .of('list')
      .slice(lists)
      .filter((c) => c.after === null);
    expect(whole).toMatchObject([{ token: mine.token() }]);
    expect(mine.of('session')[1]?.token).toBe(theirs);
    for (const { messages } of mine.told.slice(before)) {
      expect(messages.map((m) => (m.state === 'sent' ? m.body : `${m.body} (${m.state})`))).toEqual(
        texts,
      );
    }
  });
});

describe('stopping', () => {
  it('stop: everything ends, waiting sends are told, and then it is quiet', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    p.wire.via = (_kind, _go) => new Promise(() => {});
    const sends = [p.client.send('one'), p.client.send('two')].map(rejection);
    p.client.setVisible(true);
    await w.settle();
    const calls = p.calls.length;
    p.client.stop();
    expect(await Promise.all(sends)).toMatchObject([
      { code: 'stopped', localId: 'local:1' },
      { code: 'stopped', localId: 'local:2' },
    ]);
    expect(p.status()).toBe('stopped');
    expect(p.texts()).toEqual(['one (failed)', 'two (failed)']);
    await w.settle();
    expect(w.timers.size).toBe(0);
    const told = p.told.length;
    p.client.setVisible(true);
    p.client.stop();
    await w.advance(HOUR);
    expect(p.calls).toHaveLength(calls);
    expect(p.told).toHaveLength(told);
    expect((p.storage as Entries).entries.size).toBe(1);
    for (const act of [() => p.client.send('three'), () => p.client.retry('local:1')]) {
      expect(await rejection(act())).toMatchObject({ code: 'not_started' });
    }
  });

  it('stop: during a pause and during a retry-after no timer is left', async () => {
    const w = createWorld();
    let limited = false;
    const p = w.page({
      through: (handle) => async (request) =>
        limited
          ? readable(async () => new Response('{}', { status: 429 }))(request)
          : handle(request),
    });
    await p.open();
    expect(w.timers.size).toBe(1);
    p.client.stop();
    expect(w.timers.size).toBe(0);
    await p.open();
    limited = true;
    await w.advance(3 * SECOND);
    expect(w.timers.size).toBe(2);
    p.client.stop();
    expect(w.timers.size).toBe(0);
  });

  it('stop: during start and during a session check', async () => {
    const w = createWorld();
    const p = w.page();
    const start = rejection(p.client.start());
    p.client.stop();
    expect(await start).toMatchObject({ code: 'stopped' });
    await w.settle();
    expect(p.told.map((t) => t.status)).toEqual(['idle', 'starting', 'stopped']);
    expect(w.timers.size).toBe(0);

    await p.open();
    p.wire.via = (kind, go) => (kind === 'session' ? new Promise(() => {}) : go());
    w.server.setOffline(true);
    await w.advance(6 * SECOND);
    expect(p.status()).toBe('reconnecting');
    p.client.stop();
    await w.settle();
    expect(p.status()).toBe('stopped');
    expect(w.timers.size).toBe(0);
  });

  it('stop-start: goes on with the same conversation; an old answer changes nothing', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('hello');
    await w.advance(3 * SECOND);
    // The request arrives and is stored, but the client is stopped before the answer.
    let answer = () => {};
    p.wire.via = async (kind, go) => {
      const got = await go();
      if (kind === 'post') await new Promise<void>((resolve) => (answer = resolve));
      return got;
    };
    const cut = rejection(p.client.send('cut off'));
    await w.settle();
    p.client.stop();
    expect(await cut).toMatchObject({ code: 'stopped' });
    p.wire.via = (_kind, go) => go();
    expect((await p.open()).resumed).toBe(true);
    const told = p.told.length;
    answer();
    await w.settle();
    expect(p.told).toHaveLength(told);
    expect(p.texts()).toEqual(['hello', 'cut off (failed)']);
    await w.server.store(w.server.messages()[1]?.id as string);
    await w.server.reply(id, 'good day', 'member', 'sent');
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual(['hello', 'cut off', 'good day']);
    expect(w.server.messages()).toHaveLength(3);
    expect(p.gaps('list').slice(-1)).toEqual([0]);
  });

  it('stop-start: stopped and started at once, only the new run lives', async () => {
    const w = createWorld();
    const p = w.page();
    const old = rejection(p.client.start());
    p.client.stop();
    await p.open();
    expect(await old).toMatchObject({ code: 'stopped' });
    expect(p.status()).toBe('live');
    await w.advance(9 * SECOND);
    expect(p.of('list').map((c) => c.at)).toEqual([0, 3, 6, 9]);
  });
});
