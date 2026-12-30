// @vitest-environment node
// `nameRequired`: a new session without a name is never used. Everything waits in the status
// `profile` until `start` comes with one.
import { describe, expect, it } from 'vitest';
import type { WidgetProfile } from '../src/index.ts';
import type { Handle } from '../src/testing/index.ts';
import {
  createWorld,
  HOUR,
  memoryStorage,
  type Page,
  type PageOptions,
  pathOf,
  readable,
  rejection,
  SECOND,
  type World,
} from './client-world.ts';

const MINUTE = 60 * SECOND;
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const passOn: Page['wire']['via'] = (_kind, go) => go();
const ADA: WidgetProfile = { name: 'Ada', email: 'ada@example.com' };
type Entries = ReturnType<typeof memoryStorage>;
const size = (p: Page) => (p.storage as Entries).entries.size;
const NEEDS_NAME = { code: 'invalid_input', field: 'name' };

const strict = (w: World, options: PageOptions = {}) => w.page({ ...options, nameRequired: true });

/** The storage of a visitor whose session has ended. */
async function ended(w: World) {
  const storage = memoryStorage();
  const p = w.page({ storage });
  await p.open(ADA);
  await p.say('long ago');
  p.client.stop();
  w.server.advance(25 * HOUR);
  return storage;
}

/** The storage of a visitor whose session lives. */
async function seeded(w: World) {
  const storage = memoryStorage();
  const p = w.page({ storage });
  await p.open(ADA);
  p.client.stop();
  return storage;
}

/** A nameless page that talks, with two messages waiting when its session has ended. */
async function heldInTheMiddle(w: World, options: PageOptions = {}) {
  const p = strict(w, { ...options, storage: await seeded(w) });
  await p.open();
  await p.say('hello');
  await w.advance(3 * SECOND);
  p.wire.via = lost;
  await w.advance(10 * SECOND);
  expect(p.status()).toBe('reconnecting');
  const sends = [p.client.send('one'), p.client.send('two')];
  for (const s of sends) s.catch(() => {});
  w.server.revoke(p.token());
  p.wire.via = passOn;
  p.calls.length = 0;
  await w.advance(MINUTE);
  return { p, sends };
}

describe('a start that finds the session ended', () => {
  it('waits in `profile` with nothing sent, listed, stored or timed', async () => {
    const w = createWorld();
    const storage = await ended(w);
    const p = strict(w, { storage });
    expect(await p.open()).toEqual({ greeting: 'greeting', resumed: false, profileTaken: false });
    expect(p.status()).toBe('profile');
    expect(storage.entries.size).toBe(0);
    expect(p.client.hasStoredSession()).toBe(false);
    expect(w.timers.size).toBe(0);
    p.client.setVisible(false);
    p.client.setVisible(true);
    expect(await p.client.peek()).toEqual({ alive: false, unread: false });
    await w.advance(HOUR);
    expect(p.calls.map((c) => c.kind)).toEqual(['session']);
    expect(w.timers.size).toBe(0);
  });

  it('goes on with a name: two session calls, the second without a token', async () => {
    const w = createWorld();
    const p = strict(w, { storage: await ended(w) });
    await p.open();
    const sent = p.client.send('before the name');
    await w.settle();
    expect(p.texts()).toEqual(['before the name (sending)']);
    expect(await p.open(ADA)).toEqual({ greeting: 'greeting', resumed: false, profileTaken: true });
    const { messageId } = await sent;
    await w.server.store(messageId);
    await w.advance(3 * SECOND);
    expect(p.status()).toBe('live');
    expect(p.texts()).toEqual(['before the name']);
    expect(p.of('session').map((c) => c.body)).toEqual([
      { key: w.server.key, token: expect.any(String) },
      { key: w.server.key, ...ADA },
    ]);
    expect(p.of('post').map((c) => c.token)).toEqual([p.token()]);
    p.client.stop();
  });

  it('a start without a name is told so, without a call, and changes nothing', async () => {
    const w = createWorld();
    const p = strict(w);
    await p.open();
    expect(p.status()).toBe('profile');
    const told = p.told.length;
    expect(await rejection(p.client.start())).toMatchObject(NEEDS_NAME);
    expect(await rejection(p.client.start({ email: 'ada@example.com' }))).toMatchObject(NEEDS_NAME);
    expect(await rejection(p.client.start({ name: '  ' }))).toMatchObject(NEEDS_NAME);
    expect(p.calls).toHaveLength(1);
    expect(p.told).toHaveLength(told);
    // Nothing of the refused forms goes out later.
    await p.open({ name: 'Ada' });
    expect(p.of('session')[1]?.body).toEqual({ key: w.server.key, name: 'Ada' });
    p.client.stop();
  });

  it('with a name, or a session that lives, it is as without the option', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const p = strict(w, { storage });
    expect(await p.open(ADA)).toMatchObject({ resumed: false, profileTaken: true });
    p.client.stop();
    const back = strict(w, { storage });
    expect(await back.open()).toMatchObject({ resumed: true });
    expect(back.status()).toBe('live');
    expect(back.of('list')).toHaveLength(1);
    back.client.stop();
    const loose = w.page();
    await loose.open();
    expect(loose.status()).toBe('live');
    loose.client.stop();
  });
});

describe('a session that ends in the middle of a conversation', () => {
  it('nothing goes out; with a name both waiting messages go out once and in order', async () => {
    for (const through of [undefined, readable]) {
      const w = createWorld();
      const { p, sends } = await heldInTheMiddle(w, through ? { through } : {});
      expect(p.status()).toBe('profile');
      expect(p.texts()).toEqual(['one (sending)', 'two (sending)']);
      expect(p.of('session')).toHaveLength(1);
      expect(p.of('post')).toEqual([]);
      expect(size(p)).toBe(0);
      expect(w.timers.size).toBe(0);
      const calls = p.calls.length;
      await w.advance(26 * HOUR);
      expect(p.calls).toHaveLength(calls);

      const answers = await Promise.all([p.client.start(ADA), p.client.start(ADA)]);
      expect(answers.map((a) => [a.resumed, a.profileTaken])).toEqual([
        [false, true],
        [false, true],
      ]);
      for (const sent of sends) await w.server.store((await sent).messageId);
      await w.advance(3 * SECOND);
      expect(p.status()).toBe('live');
      expect(p.texts()).toEqual(['one', 'two']);
      expect(w.server.messages().map((m) => m.body)).toEqual(['hello', 'one', 'two']);
      expect(p.of('session')).toHaveLength(2);
      expect(p.of('session')[1]?.body).toEqual({ key: w.server.key, ...ADA });
      expect(p.of('post').map((c) => c.body)).toEqual([{ text: 'one' }, { text: 'two' }]);
      p.client.stop();
    }
  });

  it('a name given earlier in this page is used, without `profile`', async () => {
    const w = createWorld();
    const p = strict(w, { through: readable });
    await p.open(ADA);
    w.server.revoke(p.token());
    // One list is good first, so that the session is known to have worked.
    await w.advance(MINUTE);
    p.client.stop();
    expect(p.told.map((t) => t.status)).not.toContain('profile');
    expect(p.of('session').every((c) => c.body?.name === 'Ada')).toBe(true);
  });

  it('a name that comes while the nameless call is under way is not lost', async () => {
    const w = createWorld();
    const p = strict(w, { storage: await ended(w) });
    const [first, second] = await Promise.all([p.client.start(), p.client.start(ADA)]);
    await w.settle();
    expect(first).toMatchObject({ resumed: false, profileTaken: false });
    expect(second).toMatchObject({ resumed: false, profileTaken: true });
    expect(p.status()).toBe('live');
    expect(p.told.map((t) => t.status)).not.toContain('profile');
    expect(p.of('session').map((c) => c.body)).toEqual([
      { key: w.server.key, token: expect.any(String) },
      { key: w.server.key, ...ADA },
    ]);
    p.client.stop();
  });

  it('a send under way with the ended token waits too and makes no session call', async () => {
    const w = createWorld();
    const p = strict(w, { storage: await seeded(w), through: readable });
    await p.open();
    let answer: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      answer = resolve;
    });
    p.wire.via = async (kind, go) => {
      if (kind === 'post') await gate;
      return go();
    };
    w.server.revoke(p.token());
    const sent = p.client.send('under way');
    await w.advance(4 * SECOND);
    expect(p.status()).toBe('profile');
    answer();
    p.wire.via = passOn;
    await w.advance(MINUTE);
    expect(p.status()).toBe('profile');
    expect(p.of('session')).toHaveLength(2);
    expect(p.of('post')).toHaveLength(1);
    expect(w.timers.size).toBe(0);
    await p.open(ADA);
    await sent;
    expect(p.of('session')).toHaveLength(3);
    expect(p.of('post')).toHaveLength(2);
    expect(w.server.messages().map((m) => m.body)).toEqual(['under way']);
    p.client.stop();
  });

  it('messages of the ended session are gone, as with any new session', async () => {
    const w = createWorld();
    const { p } = await heldInTheMiddle(w);
    expect(p.messages().some((m) => m.body === 'hello')).toBe(false);
    p.client.stop();
  });
});

describe('the start with a name', () => {
  it('that fails leaves `profile`, the waiting messages and no timer; the next one works', async () => {
    const w = createWorld();
    const { p, sends } = await heldInTheMiddle(w);
    p.wire.via = lost;
    expect(await rejection(p.client.start(ADA))).toMatchObject({ code: 'unreachable' });
    expect(p.status()).toBe('profile');
    expect(p.texts()).toEqual(['one (sending)', 'two (sending)']);
    p.wire.via = async () => ({
      status: 429,
      headers: { get: () => '30' },
      json: async () => ({}),
    });
    expect(await rejection(p.client.start(ADA))).toMatchObject({
      code: 'limited',
      retryAfterMs: 30_000,
    });
    p.wire.via = passOn;
    expect(await rejection(p.client.start())).toMatchObject(NEEDS_NAME);
    const calls = p.calls.length;
    await w.advance(HOUR);
    expect(p.calls).toHaveLength(calls);
    expect(w.timers.size).toBe(0);
    await p.open(ADA);
    await Promise.all(sends);
    expect(p.of('post')).toHaveLength(2);
    expect(p.status()).toBe('live');
    p.client.stop();
  });

  it('that is refused ends everything', async () => {
    const w = createWorld();
    const { p, sends } = await heldInTheMiddle(w, { through: readable });
    p.wire.via = async () => ({
      status: 401,
      headers: { get: () => null },
      json: async () => ({}),
    });
    expect(await rejection(p.client.start(ADA))).toMatchObject({ code: 'refused' });
    expect(p.status()).toBe('refused');
    for (const sent of sends) expect(await rejection(sent)).toMatchObject({ code: 'refused' });
    expect(p.texts()).toEqual(['one (failed)', 'two (failed)']);
    expect(w.timers.size).toBe(0);
  });

  it('goes on with the session another tab has begun meanwhile', async () => {
    const w = createWorld();
    const storage = await ended(w);
    const p = strict(w, { storage });
    await p.open();
    const other = strict(w, { storage });
    await other.open(ADA);
    const theirs = other.token();
    await other.say('from the other tab');
    expect(await p.open({ name: 'Ada L' })).toMatchObject({ resumed: true, profileTaken: false });
    expect(p.of('session')[1]?.token).toBe(theirs);
    expect(p.texts()).toEqual(['from the other tab']);
    p.client.stop();
    other.client.stop();
  });

  it('a token another tab stores during the nameless call is not taken away', async () => {
    const w = createWorld();
    const storage = await ended(w);
    const [name] = [...storage.entries.keys()] as [string];
    const theirs = JSON.stringify({ v: 1, token: 'other.tab', seen: 'c1' });
    const p = strict(w, { storage });
    p.wire.via = async (_kind, go) => {
      const answer = await go();
      storage.entries.set(name, theirs);
      return answer;
    };
    await p.open();
    expect(p.status()).toBe('profile');
    expect(storage.entries.get(name)).toBe(theirs);
    p.client.stop();
  });

  it('says "resumed" of the session another tab has begun, not what an older one had taken', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const p = strict(w, { storage, through: readable });
    await p.open({ name: 'Ada' });
    await p.client.start({ email: 'ada@example.com' });
    w.server.revoke(p.token());
    await w.advance(4 * SECOND);
    expect(p.status()).toBe('profile');
    const other = strict(w, { storage });
    await other.open(ADA);
    expect(await p.open({ name: 'Ada' })).toMatchObject({ resumed: true, profileTaken: false });
    p.client.stop();
    other.client.stop();
  });

  it('a start without a name beside it shares its answer', async () => {
    const w = createWorld();
    const p = strict(w);
    await p.open();
    const answers = await Promise.all([p.client.start(ADA), p.client.start()]);
    expect(answers.map((a) => a.profileTaken)).toEqual([true, true]);
    expect(p.of('session')).toHaveLength(2);
    p.client.stop();
  });

  it('nothing of the time before slows or hurries the calls after it', async () => {
    const listDown: Page['wire']['via'] = (kind, go) => (kind === 'list' ? lost() : go());
    /**
     * The calls of a conversation whose list comes and goes, with the seconds since its start, and
     * each status on the way.
     */
    async function callsAfter(w: World, p: Page): Promise<string[]> {
      p.calls.length = 0;
      p.told.length = 0;
      const t0 = w.seconds();
      p.wire.via = listDown;
      await p.open(ADA);
      await p.say('hello');
      await w.advance(2 * MINUTE);
      p.wire.via = passOn;
      await w.advance(MINUTE);
      p.wire.via = listDown;
      await w.advance(2 * MINUTE);
      p.client.stop();
      const statuses = p.told.map((t) => t.status).filter((s, i, all) => s !== all[i - 1]);
      return [...p.calls.map((c) => `${c.kind} ${c.at - t0}`), ...statuses];
    }
    const fresh = createWorld();
    const usual = await callsAfter(fresh, strict(fresh));
    expect(usual.filter((c) => c.startsWith('session')).length).toBeGreaterThan(3);

    // Offline for long, with the session ended.
    const offline = createWorld();
    const seed = await seeded(offline);
    const lostLong = strict(offline, { storage: seed });
    await lostLong.open();
    offline.server.revoke(lostLong.token());
    lostLong.wire.via = lost;
    await offline.advance(MINUTE);
    lostLong.wire.via = passOn;
    await offline.advance(5 * MINUTE);
    expect(lostLong.status()).toBe('profile');
    expect(await callsAfter(offline, lostLong)).toEqual(usual);

    // A second session of the page, then asleep until that one has ended too.
    const asleep = createWorld();
    const slept = strict(asleep, { through: readable });
    await slept.open({ name: 'Ada' });
    await slept.say('hello');
    await asleep.advance(4 * SECOND);
    asleep.server.revoke(slept.token());
    await asleep.advance(4 * SECOND);
    expect(slept.of('session')).toHaveLength(2);
    await slept.client.start({ email: 'ada@example.com' });
    asleep.sleep(25 * HOUR);
    await asleep.advance(4 * SECOND);
    expect(slept.status()).toBe('profile');
    expect(await callsAfter(asleep, slept)).toEqual(usual);
  });

  it('a list that has to wait leaves no timer in `profile`', async () => {
    const w = createWorld();
    const p = strict(w, { storage: await seeded(w), through: readable });
    await p.open();
    p.wire.via = async (kind, go) =>
      kind === 'list'
        ? { status: 429, headers: { get: () => '300' }, json: async () => ({}) }
        : go();
    await w.advance(4 * SECOND);
    w.server.revoke(p.token());
    const sent = p.client.send('waits');
    await w.advance(SECOND);
    expect(p.status()).toBe('profile');
    expect(w.timers.size).toBe(0);
    p.client.stop();
    expect(await rejection(sent)).toMatchObject({ code: 'stopped' });
  });

  it('the new session is proven like any other: refused at its first list it stops', async () => {
    const w = createWorld();
    const { p } = await heldInTheMiddle(w, { through: readable });
    const refuse = async () => ({
      status: 401,
      headers: { get: () => null },
      json: async () => ({}),
    });
    p.wire.via = (kind, go) => (kind === 'list' ? refuse() : go());
    await p.open(ADA);
    expect(p.status()).toBe('refused');
    expect(p.of('session')).toHaveLength(2);
    expect(w.timers.size).toBe(0);
  });

  it('a list lost right after it is the first failure of the new session', async () => {
    const w = createWorld();
    const { p } = await heldInTheMiddle(w);
    p.wire.via = (kind, go) => (kind === 'list' ? lost() : go());
    await p.open(ADA);
    expect(p.status()).toBe('live');
    p.calls.length = 0;
    await w.advance(3 * SECOND);
    expect(p.of('list')).toHaveLength(1);
    p.client.stop();
  });
});

describe('stop', () => {
  it('ends the wait as always; waiting messages are told', async () => {
    const w = createWorld();
    const { p, sends } = await heldInTheMiddle(w);
    p.client.stop();
    expect(p.status()).toBe('stopped');
    for (const sent of sends) expect(await rejection(sent)).toMatchObject({ code: 'stopped' });
    expect(w.timers.size).toBe(0);
    expect(await rejection(p.client.send('x'))).toMatchObject({ code: 'not_started' });
    await p.open(ADA);
    expect(p.status()).toBe('live');
    p.client.stop();
  });

  it('during the start with a name nothing of its late answer is used', async () => {
    const w = createWorld();
    const { p } = await heldInTheMiddle(w);
    const code = rejection(p.client.start(ADA));
    expect(p.status()).toBe('starting');
    p.client.stop();
    expect(await code).toMatchObject({ code: 'stopped' });
    await w.advance(MINUTE);
    expect(p.status()).toBe('stopped');
    expect(size(p)).toBe(0);
    expect(p.of('list')).toEqual([]);
  });

  it('a server that never resumes gets no more than one nameless session', async () => {
    const forgetful =
      (handle: Handle): Handle =>
      async (request) => {
        if (pathOf(request) !== 'session' || request.method !== 'POST') return handle(request);
        const { token: _token, ...body } = (await request.json()) as Record<string, unknown>;
        const { url, headers } = request;
        return handle(new Request(url, { method: 'POST', headers, body: JSON.stringify(body) }));
      };
    const w = createWorld();
    const p = strict(w, { through: forgetful });
    await p.open();
    await w.advance(2 * HOUR);
    expect(p.of('session')).toHaveLength(1);
    expect(p.status()).toBe('profile');
    p.client.stop();
  });
});
