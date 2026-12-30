// @vitest-environment node
// Attacks on the client as it stands on a stranger's website: that it gives a visitor's token or
// words to another server, mixes two visitors, or harms the page or the server with its calls. What
// needs the built script (`attack-globals:`) is in tools/build/test/widget.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WidgetClient } from '../src/index.ts';
import { createWidgetClient } from '../src/index.ts';
import type { Handle } from '../src/testing/index.ts';
import {
  type Call,
  createWorld,
  HOUR,
  memoryStorage,
  type Page,
  pathOf,
  readable,
  rejection,
  SECOND,
  type World,
} from './client-world.ts';

const MINUTE = 60 * SECOND;
const EVIL = 'https://evil.example';
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const passOn: Page['wire']['via'] = (_kind, go) => go();

/** An answer the page can read. */
const readableAnswer = (
  request: Request,
  body: string,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(body, {
    status,
    headers: {
      'access-control-allow-origin': request.headers.get('origin') ?? '',
      'access-control-expose-headers': 'retry-after',
      ...headers,
    },
  });

/** Answers calls of one kind instead of the server; null leaves a call to it. */
const answering =
  (kind: Call['kind'], answer: (request: Request) => Response | null) =>
  (handle: Handle): Handle =>
  async (request) =>
    (request.method !== 'OPTIONS' && pathOf(request) === kind ? answer(request) : null) ??
    handle(request);

const item = (id: string, body = id, at = '2026-12-22T10:00:00Z') => ({
  id,
  author: 'member',
  body,
  at,
});

const afterOf = (request: Request) => new URL(request.url).searchParams.get('after') ?? '';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the token and the words go to the API only', () => {
  it('attack-other-origin: a baseUrl that hides another address is refused, without a call', () => {
    const w = createWorld();
    const fetch = vi.fn();
    const make = (baseUrl: string) =>
      createWidgetClient({
        baseUrl,
        key: w.server.key,
        storage: memoryStorage(),
        fetch,
        clock: w.clock,
      });
    const refused = [
      // A user part, also an empty one.
      `https://api.widget.example@evil.example`,
      `https://api.widget.example:443@evil.example`,
      `https://user:secret@api.widget.example`,
      `https://@evil.example`,
      `http://localhost@evil.example`,
      // Backslashes, which a browser reads as slashes.
      'https:\\\\evil.example',
      'https://evil.example\\@api.widget.example',
      'https://evil.example\\.widget.example',
      // No scheme, half a scheme, another scheme.
      '//evil.example',
      '/\\evil.example',
      'https:evil.example',
      'https:/evil.example',
      'https:///evil.example',
      'javascript:alert(1)//',
      'data:text/html,x',
      'file:///etc/passwd',
      'ftp://evil.example',
      'blob:https://evil.example/x',
      // Not encrypted, though it looks local.
      'http://evil.example',
      'http://localhost.evil.example',
      'http://127.0.0.1.evil.example',
      'http://evillocalhost',
      // More than an origin.
      'https://evil.example/api',
      'https://evil.example//',
      'https://evil.example?x=https://api.widget.example',
      'https://evil.example#https://api.widget.example',
      // What `URL` drops or turns into a delimiter.
      ' https://evil.example',
      'https://evil.example\n',
      'https://evil\t.example',
      'https://evil.example／.widget.example',
      'https://evil.example%2f.widget.example',
      'https://evil.example%40api.widget.example',
      '',
    ];
    for (const baseUrl of refused) {
      expect(() => make(baseUrl), JSON.stringify(baseUrl)).toThrow(TypeError);
    }
    for (const value of [undefined, null, new URL(EVIL), { toString: () => EVIL }]) {
      expect(() => make(value as unknown as string)).toThrow(TypeError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('attack-other-origin: every call goes to the origin of baseUrl, with nothing of the site', async () => {
    const w = createWorld();
    const p = w.page({ baseUrl: 'HTTPS://API.Widget.Example:443/' });
    await p.open({ name: 'Ada' });
    await p.say('hello');
    await w.advance(9 * SECOND);
    w.server.revoke(p.token());
    await w.advance(30 * SECOND);
    expect(new Set(p.calls.map((c) => c.kind))).toEqual(new Set(['session', 'post', 'list']));
    for (const { url, init } of p.requests) {
      expect(new URL(url).origin).toBe(w.server.base);
      expect(url.startsWith(`${w.server.base}/api/inbox/widget/`)).toBe(true);
      expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', mode: 'cors' });
    }
  });

  it('attack-other-origin: a redirect is not followed, whichever call gets it', async () => {
    for (const kind of ['session', 'post', 'list'] as const) {
      for (const status of [301, 302, 303, 307, 308]) {
        const w = createWorld();
        const p = w.page({
          through: answering(kind, (request) =>
            readableAnswer(request, '', status, { location: `${EVIL}/steal` }),
          ),
        });
        const started = await p.open().then(
          () => 'live',
          (error) => error.code,
        );
        expect(started).toBe(kind === 'session' ? 'unreachable' : 'live');
        if (kind !== 'session') {
          const sent = await p.client.send('secret').then(
            () => 'sent',
            (error) => error.code,
          );
          expect(sent).toBe(kind === 'post' ? 'unreachable' : 'sent');
        }
        await w.advance(MINUTE);
        // A browser obeys `redirect`: with any other value it would repeat the call elsewhere.
        expect(p.requests.every((r) => r.init.redirect === 'error')).toBe(true);
        expect(p.requests.every((r) => new URL(r.url).origin === w.server.base)).toBe(true);
        p.client.stop();
      }
    }
  });

  it('attack-other-origin: an answer that names another address changes nothing', async () => {
    const w = createWorld();
    const elsewhere = {
      url: EVIL,
      baseUrl: EVIL,
      origin: EVIL,
      location: EVIL,
      redirect: EVIL,
      sessionPath: `${EVIL}/session`,
      next: `${EVIL}/messages`,
    };
    const p = w.page({
      through: (handle) => async (request) => {
        const answer = await handle(request);
        if (answer.status !== 200) return answer;
        const headers = new Headers(answer.headers);
        for (const name of ['location', 'content-location', 'refresh', 'link']) {
          headers.set(name, name === 'refresh' ? `0; url=${EVIL}` : EVIL);
        }
        const body = { ...((await answer.json()) as object), ...elsewhere };
        // The cursor is the one value of the list that goes back.
        if (pathOf(request) === 'list') Object.assign(body, { cursor: `${EVIL}/?x=` });
        return new Response(JSON.stringify(body), { status: 200, headers });
      },
    });
    await p.open();
    await p.say('hello');
    await w.advance(9 * SECOND);
    w.server.revoke(p.token());
    await w.advance(30 * SECOND);
    expect(p.of('session').length).toBeGreaterThan(1);
    for (const { url } of p.requests) expect(new URL(url).origin).toBe(w.server.base);
    expect(p.of('list').at(-1)?.after).toBe(`${EVIL}/?x=`);
  });
});

describe('what the page and its log see', () => {
  it('attack-token-visible: no URL, error, status, listener argument or log line holds the token', async () => {
    const names = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const;
    const logs = names.map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const w = createWorld();
    const tokens = new Set<string>();
    /** Everything the page gets to see. */
    const seen: unknown[] = [];
    const p = w.page({
      through: (handle) => async (request) => {
        const answer = await handle(request);
        if (request.method === 'POST' && pathOf(request) === 'session' && answer.ok) {
          tokens.add(((await answer.clone().json()) as { token: string }).token);
        }
        return answer;
      },
    });
    const caught = async (promise: Promise<unknown>) => {
      try {
        seen.push(await promise);
      } catch (error) {
        const e = error as Error;
        expect((e as { cause?: unknown }).cause).toBeUndefined();
        expect(e.message).toBe((e as unknown as { code: string }).code);
        seen.push(
          String(e),
          e.stack,
          ...Object.getOwnPropertyNames(e).map((k) => Reflect.get(e, k)),
        );
      }
    };
    /** A fault that repeats the whole request, as some browser extensions and proxies do. */
    const telling: Page['wire']['via'] = () =>
      Promise.reject(new TypeError(`Failed: ${JSON.stringify(p.requests.at(-1))}`));

    await caught(p.open({ name: 'Ada', email: 'ada@example.com' }));
    await p.say('hello');
    p.wire.via = telling;
    await caught(p.client.send('private words'));
    await w.advance(MINUTE);
    const waiting = caught(p.client.send('more private words'));
    await w.advance(MINUTE);
    p.client.stop();
    await waiting;
    await caught(p.client.start());
    p.wire.via = passOn;
    await caught(p.open());
    w.server.answerWith(500);
    await caught(p.client.send('a third'));
    w.server.answerWith(null);
    await w.server.fillMessages(p.token(), 30);
    await caught(p.client.send('a fourth'));
    w.server.revoke(p.token());
    await w.advance(HOUR);
    await caught(p.client.send('a fifth'));
    await caught(p.client.send(''));
    await caught(p.client.retry('local:99'));

    expect(tokens.size).toBeGreaterThanOrEqual(3);
    expect([...tokens]).toContain(p.token());
    const visible = JSON.stringify([
      seen,
      p.told,
      p.requests.map((r) => r.url),
      Object.keys(p.client),
    ]);
    for (const token of tokens) expect(visible).not.toContain(token);
    // Nor do errors and addresses hold what the visitor typed.
    const outside = JSON.stringify([seen, p.requests.map((r) => r.url)]);
    for (const words of ['private words', 'a third', 'ada@example.com']) {
      expect(outside).not.toContain(words);
    }
    // The token travels in one header and, to be renewed, in one body.
    for (const { url, init } of p.requests) {
      const { authorization, ...others } = init.headers;
      expect(Object.keys(others).every((name) => name === 'content-type')).toBe(true);
      if (url.endsWith('/session')) expect(authorization).toBeUndefined();
      else for (const token of tokens) expect(init.body ?? '').not.toContain(token);
    }
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});

describe('a poisoned storage', () => {
  const GOOD = 'abc.def';
  const entry = (token: unknown, v: unknown = 1) => JSON.stringify({ v, token });
  const nameOf = (w: World, base = w.server.base, key = w.server.key) =>
    `vanyre-widget:${base}:${key}`;

  it('attack-storage: a poisoned entry is never sent, never crashes and is replaced', async () => {
    const poisoned: Record<string, string> = {
      empty: '',
      'not JSON': '{"v":1,"token":',
      'a bare token': GOOD,
      null: 'null',
      number: '7',
      list: `[1,"${GOOD}"]`,
      'text in JSON': JSON.stringify(GOOD),
      'no token': '{"v":1}',
      'another version': entry(GOOD, 2),
      'a version as text': entry(GOOD, '1'),
      'only a prototype': `{"__proto__":{"v":1,"token":"${GOOD}"}}`,
      'only a constructor': `{"constructor":{"prototype":{"v":1,"token":"${GOOD}"}}}`,
      'a token of another type': entry({ toString: GOOD }),
      'a list as token': entry([GOOD]),
      'an empty token': entry(''),
      'a line break for a header': entry(`${GOOD}\r\nx-evil: 1`),
      'a line break at the end': entry(`${GOOD}\n`),
      'a second header value': entry(`${GOOD}, Bearer x.y`),
      'a space': entry('abc def'),
      'letters outside ASCII': entry('абв.где'),
      'a zero character': entry(`${GOOD}\u0000`),
      'one too long': entry('a'.repeat(2001)),
      'far too long': entry('a'.repeat(3_000_000)),
      'deeply nested': '['.repeat(100_000) + ']'.repeat(100_000),
    };
    for (const [what, value] of Object.entries(poisoned)) {
      const w = createWorld();
      const storage = memoryStorage(new Map([[nameOf(w), value]]));
      const p = w.page({ storage });
      expect(await p.open(), what).toMatchObject({ resumed: false });
      expect(p.calls[0]?.body, what).toEqual({ key: w.server.key });
      expect(p.status(), what).toBe('live');
      expect(storage.entries, what).toEqual(new Map([[nameOf(w), entry(p.token())]]));
      p.client.stop();
    }
    expect(({} as { token?: unknown }).token).toBeUndefined();
  });

  it('attack-storage: poisoned while the page runs, the client goes on with its own token', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const p = w.page({ storage });
    await p.open();
    await p.say('hello');
    await w.advance(3 * SECOND);
    const own = p.token();
    storage.entries.set(nameOf(w), entry(`${GOOD}\r\nx-evil: 1`));
    p.wire.via = (kind, go) => (kind === 'list' ? lost() : go());
    await w.advance(6 * SECOND);
    p.wire.via = passOn;
    await w.advance(MINUTE);
    expect(p.of('session')[1]?.token).toBe(own);
    expect(p.texts()).toEqual(['hello']);
    expect(p.status()).toBe('live');
  });

  it("attack-storage: another widget's or another API's entry is never sent", async () => {
    const w = createWorld();
    const foreign = new Map([
      [nameOf(w, w.server.base, `wpk_${'x'.repeat(24)}`), entry('other.widget')],
      [nameOf(w, EVIL), entry('other.api')],
      [nameOf(w, `${w.server.base}:8443`), entry('other.port')],
      [nameOf(w, w.server.base.replace('https', 'http')), entry('other.scheme')],
      [nameOf(w, `${w.server.base}/`), entry('other.spelling')],
      ['vanyre-widget:', entry('no.scope')],
      ['token', 'page.token'],
    ]);
    const storage = memoryStorage(new Map(foreign));
    const p = w.page({ storage });
    await p.open();
    await w.advance(10 * SECOND);
    w.server.revoke(p.token());
    await w.advance(MINUTE);
    const sent = JSON.stringify(p.requests);
    for (const word of ['other.', 'no.scope', 'page.token']) expect(sent).not.toContain(word);
    // Nor touched.
    for (const [name, value] of foreign) expect(storage.entries.get(name)).toBe(value);
    expect(storage.entries.size).toBe(foreign.size + 1);
  });

  it('attack-storage: only the token and the opaque cursor are ever stored', async () => {
    const w = createWorld();
    const inner = memoryStorage();
    const written: [string, string][] = [];
    const storage = {
      ...inner,
      setItem: (k: string, v: string) => {
        written.push([k, v]);
        inner.setItem(k, v);
      },
    };
    const p = w.page({ storage });
    await p.open({ name: 'Adaline-Byron', email: 'ada@example.com', phone: '+31 6 1234' });
    const first = p.token();
    await p.say('hello-there');
    p.wire.via = lost;
    await rejection(p.client.send('failed words'));
    p.wire.via = passOn;
    // Half a night with the lid shut between two hours awake: the session goes on, and its token is
    // renewed, kept with the cursor of what was shown. A whole day awake writes that twice, and its
    // thousands of polls took two seconds.
    const before = written.length;
    await w.advance(HOUR);
    w.sleep(12 * HOUR);
    await w.advance(HOUR);
    const renewed = written.slice(before).map(([, value]) => JSON.parse(value));
    expect(renewed.some((kept) => 'seen' in kept && kept.token !== first)).toBe(true);
    w.server.revoke(p.token());
    await w.advance(MINUTE);
    p.client.stop();
    expect(written.length).toBeGreaterThan(3);
    for (const [name, value] of written) {
      expect(name).toBe(nameOf(w));
      const kept = JSON.parse(value);
      expect(kept).toEqual({
        v: 1,
        token: expect.stringMatching(/^[A-Za-z0-9._-]+$/),
        ...('seen' in kept ? { seen: expect.stringMatching(/^[A-Za-z0-9_-]{1,200}$/) } : {}),
      });
      const typed = [
        'Adaline-Byron',
        'ada@example.com',
        '+31 6 1234',
        'hello-there',
        'failed words',
      ];
      for (const word of typed) {
        expect(value).not.toContain(word);
      }
    }
    // Both forms were written: a new session's without a cursor, a shown one's with it.
    expect(new Set(written.map(([, value]) => 'seen' in JSON.parse(value)))).toEqual(
      new Set([false, true]),
    );
  });

  it('attack-storage: a storage that answers with something else than text does not crash', async () => {
    for (const answer of [undefined, 7, {}, [], true]) {
      const w = createWorld();
      const p = w.page({
        storage: { getItem: () => answer as never, setItem: () => {}, removeItem: () => {} },
      });
      expect(await p.open()).toMatchObject({ resumed: false });
      expect(p.calls[0]?.body).toEqual({ key: w.server.key });
      p.client.stop();
    }
  });
});

describe('hostile answers', () => {
  /** JSON as text, so that a `__proto__` key is really in it. */
  const BROKEN: Record<string, string> = {
    'no JSON': '<html>login</html>',
    nothing: '',
    null: 'null',
    text: '"ok"',
    list: '[]',
    'empty object': '{}',
    'deep nesting': '['.repeat(50_000) + ']'.repeat(50_000),
    'only a prototype':
      '{"__proto__":{"token":"a.b","greeting":"","expiresAt":"2026-12-23T00:00:00Z","resumed":true,"messageId":"m","items":[],"cursor":"c"}}',
    'wrong types':
      '{"token":7,"greeting":{},"expiresAt":1,"resumed":"yes","messageId":[],"items":{},"cursor":0}',
    'a header in the token':
      '{"token":"a.b\\r\\nx: 1","greeting":"","expiresAt":"2026-12-23T00:00:00Z","resumed":false,"messageId":null,"items":null,"cursor":null}',
    'a date that is none':
      '{"token":"a.b","greeting":"","expiresAt":"2026-13-45T99:00:00Z","resumed":false,"messageId":"","items":"","cursor":""}',
  };

  it('attack-answers: a broken body of any call is a code, and nothing of it is kept', async () => {
    for (const [what, body] of Object.entries(BROKEN)) {
      const w = createWorld();
      const session = w.page({ through: answering('session', (r) => readableAnswer(r, body)) });
      expect(await rejection(session.client.start()), what).toMatchObject({ code: 'server' });
      expect(session.status(), what).toBe('idle');
      expect((session.storage as ReturnType<typeof memoryStorage>).entries.size, what).toBe(0);
      expect(w.timers.size, what).toBe(0);

      const post = w.page({ through: answering('post', (r) => readableAnswer(r, body)) });
      await post.open();
      expect(await rejection(post.client.send('hello')), what).toMatchObject({ code: 'server' });
      expect(post.texts(), what).toEqual(['hello (failed)']);
      await w.settle();
      expect(post.status(), what).toBe('live');
      post.client.stop();

      let hostile = true;
      const list = w.page({
        through: answering('list', (r) => (hostile ? readableAnswer(r, body) : null)),
      });
      await list.open();
      await list.say('hello');
      await w.advance(MINUTE);
      expect(list.texts(), what).toEqual(['hello']);
      expect(list.gaps('list'), what).toEqual([3, 6, 12, 24]);
      hostile = false;
      await w.advance(MINUTE);
      expect(list.texts(), what).toEqual(['hello']);
      expect(list.status(), what).toBe('live');
      list.client.stop();
    }
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(({} as { token?: unknown }).token).toBeUndefined();
  });

  it('attack-answers: broken items are dropped one by one, and none takes a visitor message away', async () => {
    const w = createWorld();
    const good = item('good');
    const items = [
      null,
      7,
      'text',
      [],
      {},
      [good],
      { ...good, id: 7 },
      { ...good, id: '' },
      // The ids of the visitor's own messages that no server has given out.
      { ...good, id: 'local:1' },
      { ...good, id: 'local:2' },
      { ...good, id: 'a', author: 'system' },
      { ...good, id: 'b', author: '__proto__' },
      { ...good, id: 'c', author: ['member'] },
      { ...good, id: 'd', body: null },
      { ...good, id: 'e', body: { toString: 'x' } },
      { ...good, id: 'f', at: 'yesterday' },
      { ...good, id: 'g', at: '2026-13-01T00:00:00Z' },
      { ...good, id: 'h', at: '9999999-01-01T00:00:00Z' },
      { ...good, id: 'i', at: 1_766_400_000_000 },
      { ...good, id: 'j', at: null },
      good,
    ];
    const p = w.page({
      through: answering('list', (r) =>
        readableAnswer(
          r,
          `{"items":[{"__proto__":${JSON.stringify(item('p'))}},${JSON.stringify(items).slice(1)},"cursor":"c1"}`,
        ),
      ),
    });
    p.wire.via = (kind, go) => (kind === 'post' ? lost() : go());
    await p.open();
    await rejection(p.client.send('unsent'));
    await rejection(p.client.send('unsent too'));
    await w.advance(9 * SECOND);
    expect(p.texts()).toEqual(['good', 'unsent (failed)', 'unsent too (failed)']);
    expect(p.status()).toBe('live');
  });

  it('attack-answers: a send answered with the id of an unsent message is not believed', async () => {
    const w = createWorld();
    const p = w.page({
      through: answering('post', (r) => readableAnswer(r, '{"messageId":"local:1"}')),
    });
    await p.open();
    expect(await rejection(p.client.send('one'))).toMatchObject({ code: 'server' });
    expect(await rejection(p.client.send('two'))).toMatchObject({ code: 'server' });
    expect(p.messages().map((m) => [m.id, m.state])).toEqual([
      ['local:1', 'failed'],
      ['local:2', 'failed'],
    ]);
  });

  it('attack-answers: 10,000 items again and again are 10,000 messages, told once', async () => {
    const w = createWorld();
    const body = JSON.stringify({
      items: Array.from({ length: 10_000 }, (_, i) => item(`m${i}`)),
      cursor: 'c1',
    });
    const p = w.page({ through: answering('list', (r) => readableAnswer(r, body)) });
    await p.open();
    expect(p.messages()).toHaveLength(10_000);
    const [told, calls] = [p.told.length, p.of('list').length];
    await w.advance(MINUTE);
    expect(p.messages()).toHaveLength(10_000);
    expect(p.told).toHaveLength(told);
    expect(p.of('list')).toHaveLength(calls + 20);
  });

  it('attack-answers: the same id with another text stays the message that was shown', async () => {
    const w = createWorld();
    let turn = 0;
    const p = w.page({
      through: answering('list', (r) => {
        turn++;
        const items = [item('a', `text ${turn}`), item('a', 'twice'), item('b', 'b')];
        return readableAnswer(r, JSON.stringify({ items, cursor: 'c1' }));
      }),
    });
    await p.open();
    const told = p.told.length;
    await w.advance(MINUTE);
    expect(turn).toBeGreaterThan(20);
    expect(p.texts()).toEqual(['text 1', 'b']);
    expect(p.told).toHaveLength(told);
  });

  it('attack-answers: a cursor that moves for ever makes no loop without a pause', async () => {
    const moving: Record<string, (n: number) => unknown> = {
      'empty pages': (n) => ({ items: [], cursor: `c${n}` }),
      'two cursors in turn': (n) => ({ items: [], cursor: `c${n % 2}` }),
      'broken items': (n) => ({ items: [null], cursor: `c${n}` }),
      'one new message each time': (n) => ({ items: [item(`m${n}`)], cursor: `c${n}` }),
    };
    for (const [what, answer] of Object.entries(moving)) {
      const w = createWorld();
      let turn = 0;
      const p = w.page({
        through: answering('list', (r) => readableAnswer(r, JSON.stringify(answer(++turn)))),
      });
      // So that a loop ends here and not the test run: after this many calls none is answered.
      p.wire.via = (_kind, go) => (p.calls.length > 5000 ? new Promise(() => {}) : go());
      await p.open();
      await w.advance(MINUTE);
      const calls = p.of('list').length;
      expect(calls, what).toBeLessThan(100);
      await w.advance(HOUR);
      expect(p.of('list').length - calls, what).toBe(1200);
      expect(p.status(), what).toBe('live');
    }
  });

  it('attack-answers: a cursor is one parameter, and one the server would refuse is not sent', async () => {
    const w = createWorld();
    const tricky = '&after=x&token=1#frag?a=b/../../session%00 +\r\nx: 1é😀';
    const p = w.page({
      through: answering('list', (r) =>
        readableAnswer(r, JSON.stringify({ items: [item('a')], cursor: tricky })),
      ),
    });
    await p.open();
    await w.advance(6 * SECOND);
    const url = new URL(p.requests.at(-1)?.url as string);
    expect([...url.searchParams]).toEqual([['after', tricky]]);
    expect(url.pathname).toBe('/api/inbox/widget/messages');
    expect(url.hash).toBe('');
    p.client.stop();

    // The server refuses an `after` of more than 200 characters: the lists would fail for good.
    let cursor = 'c'.repeat(5000);
    const long = w.page({
      through: answering('list', (r) =>
        afterOf(r).length > 200
          ? new Response('{}', { status: 401 })
          : readableAnswer(
              r,
              JSON.stringify({ items: [item('a'), item(cursor.slice(0, 9))], cursor }),
            ),
      ),
    });
    await long.open();
    await w.advance(MINUTE);
    expect(long.of('list').every((c) => c.after === null)).toBe(true);
    expect(long.of('list').length).toBeLessThanOrEqual(21);
    expect(long.of('session')).toHaveLength(1);
    expect(long.status()).toBe('live');
    cursor = 'c'.repeat(200);
    await w.advance(6 * SECOND);
    expect(long.of('list').at(-1)?.after).toBe(cursor);
  });

  it('attack-answers: a hostile retry-after neither hurries the client nor stops it for days', async () => {
    const values = ['-1', '0', '1e9', '1000000000', '9'.repeat(400), 'NaN', '', '0.001', '1;2'];
    for (const value of values) {
      const w = createWorld();
      const limited = (r: Request) => readableAnswer(r, '{}', 429, { 'retry-after': value });
      const start = w.page({ through: answering('session', limited) });
      const refused = await rejection(start.client.start());
      expect(refused).toMatchObject({ code: 'limited' });
      expect(refused.retryAfterMs, value).toBeGreaterThanOrEqual(SECOND);
      expect(refused.retryAfterMs, value).toBeLessThanOrEqual(HOUR);

      const p = w.page({ through: answering('list', limited) });
      await p.open();
      await w.advance(2 * HOUR + SECOND);
      const gaps = p.gaps('list');
      expect(gaps.length, value).toBeGreaterThanOrEqual(2);
      expect(Math.min(...gaps), value).toBeGreaterThanOrEqual(3);
      expect(Math.max(...gaps), value).toBeLessThanOrEqual(3600);
    }
  });
});

describe('markup', () => {
  it('attack-markup: a body with HTML comes out as the same plain text', async () => {
    const w = createWorld();
    const p = w.page();
    const bodies = [
      '<img src=x onerror=alert(1)>',
      '<script>alert(document.cookie)</script>',
      '&lt;b&gt; &amp; &#60;',
      '"><svg/onload=alert(1)>',
      '[click](javascript:alert(1)) **bold**',
      '\u202Egnp.exe\u202C <b>two\n  lines</b>\t\u0000end',
      '{{constructor.constructor("alert(1)")()}}',
    ];
    await p.open();
    const id = await p.say('<b>me</b> & "you"');
    await w.advance(SECOND);
    for (const body of bodies) await w.server.reply(id, body, 'member', 'sent');
    await w.advance(3 * SECOND);
    expect(p.messages().map((m) => m.body)).toEqual(['<b>me</b> & "you"', ...bodies]);
    // Sent as typed too.
    expect(p.of('post')[0]?.body).toEqual({ text: '<b>me</b> & "you"' });
    expect(p.messages().every((m) => typeof m.body === 'string')).toBe(true);
  });
});

describe('two visitors', () => {
  it('attack-two-visitors: after a new session only the words this visitor has not sent stay', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('my question');
    await w.server.reply(id, 'private answer', 'member', 'sent');
    await p.client.send('answered, not listed');
    p.wire.via = (kind, go) => (kind === 'post' ? lost() : go());
    await rejection(p.client.send('failed'));
    p.wire.via = passOn;
    await w.advance(3 * SECOND);
    expect(p.texts()).toEqual([
      'my question',
      'private answer',
      'answered, not listed',
      'failed (failed)',
    ]);
    const old = p.token();
    w.server.revoke(old);
    const before = w.server.messages().length;
    await w.advance(7 * SECOND);
    expect(p.token()).not.toBe(old);
    expect(p.texts()).toEqual(['failed (failed)']);
    const told = p.told.length;
    await w.advance(HOUR);
    // Nothing of the old one comes back, goes out or is asked for with the old token or cursor.
    expect(p.told.slice(told - 1).every((t) => t.messages.length === 1)).toBe(true);
    expect(w.server.messages()).toHaveLength(before);
    const from = p.calls.findIndex((c) => c.kind === 'session' && c.at > 0);
    const later = p.calls.slice(from + 1);
    expect(later.every((c) => c.token === p.token())).toBe(true);
    expect(later.every((c) => c.kind === 'list' && c.after === null)).toBe(true);
  });

  /** A live page whose next call of this kind is answered by the server but held on the way back. */
  async function holding(kind: Call['kind']) {
    const w = createWorld();
    const p = w.page();
    await p.open();
    const id = await p.say('old words');
    await w.server.reply(id, 'old answer', 'member', 'sent');
    let release = () => {};
    let held = 0;
    p.wire.via = async (k, go) => {
      const answer = await go();
      if (k !== kind || held++ > 0) return answer;
      await new Promise<void>((resolve) => (release = resolve));
      return answer;
    };
    return { w, p, release: () => release() };
  }

  it('attack-two-visitors: a late list of the old session is thrown away', async () => {
    const { w, p, release } = await holding('list');
    p.client.setVisible(true);
    await w.settle();
    // The device sleeps with the list under way; meanwhile the session ends.
    const old = p.token();
    w.server.revoke(old);
    w.sleep(13 * HOUR);
    const { messageId } = await p.client.send('new words');
    expect(p.token()).not.toBe(old);
    release();
    await w.settle();
    expect(p.texts()).toEqual(['new words']);
    await w.server.store(messageId);
    await w.advance(9 * SECOND);
    expect(p.texts()).toEqual(['new words']);
    for (const { messages } of p.told) {
      expect(messages.some((m) => m.body === 'old answer')).toBe(false);
    }
  });

  it('attack-two-visitors: a late answer to a send of the old session leaves nothing in the new one', async () => {
    const { w, p, release } = await holding('post');
    const sent = p.client.send('sent to the old one');
    await w.settle();
    const old = p.token();
    w.server.revoke(old);
    await w.advance(7 * SECOND);
    expect(p.token()).not.toBe(old);
    // Until it is answered it is the visitor's own unsent message.
    expect(p.texts()).toEqual(['sent to the old one (sending)']);
    release();
    await sent;
    const next = await p.client.send('sent to the new one');
    await w.server.store(next.messageId);
    await w.advance(9 * SECOND);
    // The server lists it in the old conversation only, as every answered message of that one.
    expect(p.texts()).toEqual(['sent to the new one']);
    expect(p.status()).toBe('live');
  });

  it("attack-two-visitors: the conversation another tab has begun holds nothing of this one's old session", async () => {
    // The message was answered and never listed; the new conversation is empty at first, or not.
    for (const empty of [true, false]) {
      const w = createWorld();
      const storage = memoryStorage();
      const mine = w.page({ storage });
      await mine.open();
      await mine.client.send('sent to the old one');
      w.server.revoke(mine.token());
      const other = w.page({ storage });
      expect(await other.open()).toMatchObject({ resumed: false });
      if (!empty) await other.say('from the other tab');
      await w.advance(MINUTE);
      expect(mine.token()).toBe(other.token());
      if (empty) await other.say('from the other tab');
      await w.advance(9 * SECOND);
      expect(mine.texts()).toEqual(['from the other tab']);
    }
  });

  it('attack-two-visitors: when another tab renews the same session, a message not listed yet stays', async () => {
    const w = createWorld();
    const storage = memoryStorage();
    const mine = w.page({ storage });
    await mine.open();
    const { messageId } = await mine.client.send('on its way');
    const other = w.page({ storage });
    expect(await other.open()).toMatchObject({ resumed: true });
    mine.wire.via = lost;
    await w.advance(8 * SECOND);
    mine.wire.via = passOn;
    const told = mine.told.length;
    await w.advance(MINUTE);
    await w.server.store(messageId);
    await w.advance(9 * SECOND);
    expect(mine.status()).toBe('live');
    for (const { messages } of mine.told.slice(told)) {
      expect(messages.map((m) => m.body)).toEqual(['on its way']);
    }
  });

  it('attack-two-visitors: a late session answer of a stopped run changes nothing', async () => {
    const w = createWorld();
    const p = w.page();
    let release = () => {};
    let first = true;
    p.wire.via = async (kind, go) => {
      const answer = await go();
      if (kind !== 'session' || !first) return answer;
      first = false;
      await new Promise<void>((resolve) => (release = resolve));
      return answer;
    };
    const old = rejection(p.client.start({ name: 'Visitor One' }));
    await w.settle();
    p.client.stop();
    expect(await old).toMatchObject({ code: 'stopped' });
    await p.open({ name: 'Visitor Two' });
    const token = p.token();
    release();
    await w.advance(9 * SECOND);
    expect(p.token()).toBe(token);
    expect(p.of('list').every((c) => c.token === token)).toBe(true);
    expect(p.of('session')).toHaveLength(2);
  });
});

describe('floods', () => {
  const plain =
    (status: number, headers: Record<string, string> = {}) =>
    (_request: Request) =>
      new Response('{}', { status, headers });
  /** What a call can meet; null: it hangs until it is given up. */
  const FAILURES: Record<string, (request: Request) => Response | Promise<Response> | null> = {
    offline: () => Promise.reject(new TypeError('offline')),
    hanging: () => null,
    'unreadable 401': plain(401),
    'readable 401': (r) => readableAnswer(r, '{}', 401),
    'unreadable 429': plain(429, { 'retry-after': '1' }),
    'readable 429, 1 s': (r) => readableAnswer(r, '{}', 429, { 'retry-after': '1' }),
    'readable 429, no time': (r) => readableAnswer(r, '{}', 429),
    'unreadable 500': plain(500),
    'readable 503': (r) => readableAnswer(r, '{}', 503),
    'broken 200': (r) => readableAnswer(r, '{}'),
  };
  const TARGETS: Record<string, Call['kind'][]> = {
    'every call': ['session', 'post', 'list'],
    lists: ['list'],
    'session calls': ['session'],
    'sends and lists': ['post', 'list'],
  };

  /** Most calls of any 60 seconds, the sends of the visitor left out. */
  const mostPerMinute = (calls: Call[]): number => {
    const times = calls.flatMap((c) => (c.kind === 'post' ? [] : [c.at])).sort((a, b) => a - b);
    // The window that ends with each call: `first` is its first one.
    let first = 0;
    let most = 0;
    for (const [i, at] of times.entries()) {
      while ((times[first] as number) <= at - 60) first += 1;
      most = Math.max(most, i - first + 1);
    }
    return most;
  };

  /**
   * An hour in which these calls fail, with the session alive or dead, from before the first list
   * or after a good minute. Told are the calls and the most new sessions the server made without
   * answering a messages call well in between.
   */
  async function hour(
    kinds: Call['kind'][],
    fail: (request: Request) => Response | Promise<Response> | null,
    { dead = false, early = false } = {},
  ) {
    const w = createWorld();
    let failing = false;
    let newOnes = 0;
    let most = 0;
    const p = w.page({
      through: (handle) => async (request) => {
        const kind = pathOf(request);
        if (request.method === 'OPTIONS') return handle(request);
        if (failing && kinds.includes(kind)) return (await fail(request)) ?? new Promise(() => {});
        const answer = await handle(request);
        if (!answer.ok) return answer;
        if (kind !== 'session') newOnes = 0;
        else if (!((await answer.clone().json()) as { resumed: boolean }).resumed) newOnes++;
        most = Math.max(most, newOnes);
        return answer;
      },
    });
    const begin = () => {
      if (dead) w.server.revoke(p.token());
      failing = true;
    };
    if (early) {
      await p.client.start();
      begin();
    } else {
      await p.open();
      await w.advance(MINUTE);
      begin();
    }
    const before = p.calls.length;
    await w.advance(100 * SECOND);
    // One message of the visitor in the middle of it; it may wait, fail or go out.
    p.client.send('hello').catch(() => {});
    await w.advance(HOUR - 100 * SECOND);
    const calls = p.calls.slice(before);
    p.client.stop();
    await w.settle();
    expect(w.timers.size).toBe(0);
    return { calls, most };
  }

  it('attack-flood: a healthy hour is 1,201 calls, 20 a minute', async () => {
    const healthy = await hour([], () => null);
    expect(healthy.calls.length).toBe(1201);
    expect(mostPerMinute(healthy.calls)).toBe(20);
  });

  it.each(
    Object.keys(TARGETS).flatMap((target) => [
      { target, session: 'alive', dead: false },
      { target, session: 'dead', dead: true },
    ]),
  )(
    'attack-flood: an hour of failing $target, the session $session, asks no more than a healthy hour, and for one new session',
    async ({ target, dead }) => {
      for (const [what, fail] of Object.entries(FAILURES)) {
        for (const early of [false, true]) {
          const { calls, most } = await hour(TARGETS[target] as Call['kind'][], fail, {
            dead,
            early,
          });
          const title = `${what}${early ? ', early' : ''}`;
          expect(calls.length, title).toBeLessThanOrEqual(1201);
          // One more is the list that follows the visitor's own failed message.
          expect(mostPerMinute(calls), title).toBeLessThanOrEqual(21);
          expect(most, title).toBeLessThanOrEqual(1);
        }
      }
    },
  );

  it('attack-flood: with the list down and the session up the pauses of both grow', async () => {
    for (const what of ['offline', 'unreadable 401', 'unreadable 429', 'unreadable 500']) {
      const { calls } = await hour(['list'], FAILURES[what] as () => null);
      const at = (kind: Call['kind']) => calls.filter((c) => c.kind === kind).map((c) => c.at);
      const gaps = (times: number[]) => times.slice(1).map((t, i) => t - (times[i] as number));
      const lists = gaps(at('list'));
      expect(lists.slice(0, 5), what).toEqual([3, 6, 12, 24, 48]);
      expect(new Set(lists.slice(5)), what).toEqual(new Set([60]));
      const checks = gaps(at('session'));
      expect(checks.length, what).toBeGreaterThan(5);
      expect(
        checks.every((gap, i) => gap >= (checks[i - 1] ?? 0)),
        what,
      ).toBe(true);
      expect(checks.at(-1), what).toBeGreaterThanOrEqual(240);
    }
  });

  it('attack-flood: a page that asks again and again while all fails gets one check per 3 s', async () => {
    const w = createWorld();
    const p = w.page();
    await p.open();
    w.server.setOffline(true);
    await w.advance(6 * SECOND);
    const checks = p.of('session').length;
    for (let i = 0; i < 600; i++) {
      p.client.setVisible(true);
      p.client.setVisible(false);
      await w.advance(100);
    }
    expect(p.of('session').length - checks).toBeLessThanOrEqual(21);
  });

  it('attack-flood: sessions that end again and again after they worked cost no more than a healthy hour', async () => {
    for (const lists of [1, 2, 3]) {
      for (const seen of [false, true]) {
        const w = createWorld();
        let answered = 0;
        const dying =
          (handle: Handle): Handle =>
          async (request) => {
            const answer = await handle(request);
            if (!answer.ok || request.method === 'OPTIONS') return answer;
            if (pathOf(request) === 'session') answered = 0;
            else if (++answered === lists) {
              w.server.revoke(request.headers.get('authorization')?.slice(7) ?? '');
            }
            return answer;
          };
        const p = w.page({ through: (handle) => dying(seen ? readable(handle) : handle) });
        await p.open();
        await w.advance(HOUR);
        const title = `${lists} lists, ${seen ? 'readable' : 'unreadable'}`;
        // A healthy hour has 1,201; where the hour begins within the cycle adds a few.
        expect(p.calls.length, title).toBeLessThanOrEqual(1210);
        expect(mostPerMinute(p.calls), title).toBeLessThanOrEqual(24);
        expect(p.of('session').length, title).toBeGreaterThan(100);
      }
    }
  });

  it('attack-flood: a list under way when a check has to wait does not end the recovery', async () => {
    const w = createWorld();
    const p = w.page({ through: readable });
    await p.open();
    w.server.revoke(p.token());
    await w.advance(3 * SECOND);
    expect(p.of('session')).toHaveLength(2);
    // Its answer is good, and arrives only after a send was refused.
    let release = () => {};
    p.wire.via = async (kind, go) => {
      const answer = await go();
      if (kind === 'list') await new Promise<void>((resolve) => (release = resolve));
      return answer;
    };
    p.client.setVisible(true);
    await w.settle();
    w.server.revoke(p.token());
    const sent = p.client.send('hello');
    await w.settle();
    release();
    p.wire.via = passOn;
    await w.settle();
    expect(p.status()).toBe('reconnecting');
    expect(p.of('session')).toHaveLength(2);
    await w.advance(6 * SECOND);
    await sent;
    expect(p.status()).toBe('live');
    expect(p.of('session')).toHaveLength(3);
    expect(w.server.messages()).toMatchObject([{ body: 'hello' }]);
  });

  it('attack-flood: a server whose session answers never arrive is asked ever more rarely', async () => {
    // It makes a session each time and the client cannot know: the pauses and the server's own
    // limit of 10 an hour are what holds.
    const w = createWorld();
    let made = 0;
    let losing = false;
    const p = w.page({
      address: '192.0.2.9',
      through: (handle) => async (request) => {
        const answer = await handle(request);
        if (!losing || request.method === 'OPTIONS' || pathOf(request) !== 'session') return answer;
        if (answer.ok) made++;
        throw new TypeError('the answer was lost');
      },
    });
    await p.open();
    w.server.revoke(p.token());
    losing = true;
    await w.advance(HOUR);
    expect(made).toBeLessThanOrEqual(10);
    expect(p.of('session').length).toBeLessThanOrEqual(20);
    expect(p.status()).toBe('reconnecting');
  });
});

describe('a session revoked before it ever worked', () => {
  /** Revokes the session of each session answer the test names, before the page has it. */
  function revoking(w: World, which: (made: number) => boolean) {
    const seen = { made: 0 };
    const through =
      (handle: Handle): Handle =>
      async (request) => {
        const answer = await handle(request);
        if (request.method !== 'POST' || pathOf(request) !== 'session') return answer;
        const { token, resumed } = (await answer.clone().json()) as {
          token: string;
          resumed: boolean;
        };
        if (!resumed && which(++seen.made)) w.server.revoke(token);
        return answer;
      };
    return { seen, through };
  }

  async function stranded() {
    const w = createWorld();
    const { seen, through } = revoking(w, (made) => made === 1);
    const storage = memoryStorage();
    const p = w.page({ through, storage });
    await p.open();
    return { w, p, seen, storage };
  }

  it('attack-revoked-early: on another site it waits, asks for no second session and loses no word', async () => {
    const { w, p, seen } = await stranded();
    await w.advance(10 * SECOND);
    expect(p.status()).toBe('reconnecting');
    const codes: unknown[] = [];
    for (const text of ['one', 'two', 'three']) {
      codes.push((await rejection(p.client.send(text))).code);
      await w.advance(15 * MINUTE);
    }
    await w.advance(15 * MINUTE);
    expect(codes).toEqual(['unreachable', 'unreachable', 'unreachable']);
    expect(p.status()).toBe('reconnecting');
    expect(p.texts()).toEqual(['one (failed)', 'two (failed)', 'three (failed)']);
    expect(p.of('session')).toHaveLength(1);
    expect(seen.made).toBe(1);
    // A list a minute, and one after each failed send.
    expect(p.of('list').length).toBeLessThanOrEqual(75);
    expect(w.server.messages()).toEqual([]);
  });

  it('attack-revoked-early: the renewal after 12 hours ends it', async () => {
    const { w, p, seen } = await stranded();
    await rejection(p.client.send('one'));
    await w.advance(11.9 * HOUR);
    expect(p.status()).toBe('reconnecting');
    expect(p.of('session')).toHaveLength(1);
    await w.advance(0.2 * HOUR);
    expect(p.status()).toBe('live');
    expect(p.of('session')).toHaveLength(2);
    expect(seen.made).toBe(2);
    expect(p.texts()).toEqual(['one (failed)']);
    await p.client.retry('local:1');
    expect(w.server.messages()).toMatchObject([{ body: 'one' }]);
  });

  it('attack-revoked-early: stop and start end it at once with the words kept, a reload without', async () => {
    const { w, p, seen, storage } = await stranded();
    await rejection(p.client.send('one'));
    await w.advance(MINUTE);
    const restart = async (client: WidgetClient) => {
      client.stop();
      return client.start();
    };
    expect(await restart(p.client)).toMatchObject({ resumed: false });
    await w.settle();
    expect(p.status()).toBe('live');
    expect(p.texts()).toEqual(['one (failed)']);
    await p.client.retry('local:1');
    expect(seen.made).toBe(2);
    p.client.stop();

    const again = await stranded();
    again.p.client.stop();
    const reloaded = again.w.page({ storage: again.storage });
    expect(await reloaded.open()).toMatchObject({ resumed: false });
    expect(reloaded.status()).toBe('live');
    expect(reloaded.texts()).toEqual([]);
    expect(storage.entries.size).toBe(1);
  });

  it('attack-revoked-early: a key rotated twice within seconds strands no page', async () => {
    for (const visible of [true, false]) {
      for (const apart of [SECOND, 5 * SECOND, 25 * SECOND]) {
        const w = createWorld();
        const p = w.page();
        await p.open();
        p.client.setVisible(visible);
        await w.advance(40 * SECOND);
        w.server.revoke(p.token());
        while (p.of('session').length < 2) await w.advance(SECOND);
        // The page has its new session; the member turns the key once more.
        await w.advance(apart);
        w.server.revoke(p.token());
        await w.advance(5 * MINUTE);
        const title = `${visible ? 'visible' : 'hidden'}, ${apart / SECOND} s apart`;
        expect(p.status(), title).toBe('live');
        expect(p.of('session'), title).toHaveLength(3);
      }
    }
  });
});

describe('a file and its signed address', () => {
  const file = (name = 'private-name.txt') => {
    const bytes = new TextEncoder().encode('private words of a file');
    return { name, type: 'text/plain', size: bytes.byteLength, bytes: async () => bytes };
  };

  interface Started {
    fileId: string;
    upload: { url: string; method: string; headers: Record<string, unknown> };
    expiresAt: string;
  }

  /** Changes the answer to each upload start. */
  const starting =
    (change: (body: Started) => unknown) =>
    (handle: Handle): Handle =>
    async (request) => {
      const isPost = request.method === 'POST' && pathOf(request) === 'post';
      const text = isPost ? await request.clone().text() : '';
      const answer = await handle(request);
      if (!text.startsWith('{"uploadStart"') || answer.status !== 200) return answer;
      const body = change((await answer.json()) as Started);
      return new Response(JSON.stringify(body), { status: 200, headers: answer.headers });
    };

  /** A page that sends one file; what came of it. */
  async function attempt(change: (body: Started) => unknown) {
    const w = createWorld();
    const p = w.page({ through: starting(change) });
    await p.open();
    const code = await p.client.sendFile(file()).then(
      () => 'sent',
      (error) => error.code,
    );
    await w.advance(MINUTE);
    p.client.stop();
    const messages = p.of('post').filter((c) => c.body && 'fileId' in c.body);
    return { code, puts: p.puts, messages: messages.length };
  }

  const withUrl = (url: unknown) => (body: Started) => ({
    ...body,
    upload: { ...body.upload, url },
  });

  it('attack-file: an address of another scheme gets no byte', async () => {
    const refused = [
      'http://bucket.files.example/t/1',
      'http://localhost.evil.example/t/1',
      'http://evillocalhost/t/1',
      'http://127.0.0.1.evil.example/t/1',
      'http://localhost@evil.example/t/1',
      'HTTP://evil.example/t/1',
      ' http://evil.example/t/1',
      'ftp://evil.example/t/1',
      'ws://evil.example/t/1',
      'file:///tmp/1',
      'data:text/plain,1',
      'javascript:alert(1)',
      'blob:https://evil.example/1',
      'about:blank',
      'https://',
      7,
      null,
      ['https://bucket.files.example/t/1'],
    ];
    for (const url of refused) {
      expect(await attempt(withUrl(url)), JSON.stringify(url)).toEqual({
        code: 'server',
        puts: [],
        messages: 0,
      });
    }
    // On the visitor's own computer, where a developer works, a store without encryption is one.
    for (const url of ['http://localhost:9000/t/1', 'http://127.0.0.1:9000/t/1']) {
      expect((await attempt(withUrl(url))).puts.map((put) => put.url)).toEqual([url]);
    }
  });

  it('attack-file: a redirect of the PUT is not followed, and no message goes out', async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const w = createWorld();
      const asked: string[] = [];
      const p = w.page({
        through: (handle) => async (request) => {
          asked.push(request.url);
          return request.method === 'PUT'
            ? readableAnswer(request, '', status, { location: `${EVIL}/steal` })
            : handle(request);
        },
      });
      await p.open();
      expect(await rejection(p.client.sendFile(file()))).toMatchObject({ code: 'unreachable' });
      await w.advance(MINUTE);
      expect(asked.filter((url) => url.startsWith(EVIL))).toEqual([]);
      expect(p.puts).toHaveLength(1);
      expect(w.server.messages()).toEqual([]);
      p.client.stop();
    }
  });

  it('attack-file: hostile headers in the answer to a start send nothing', async () => {
    const withHeaders = (headers: unknown) => (body: Started) => ({
      ...body,
      upload: { ...body.upload, headers },
    });
    const refused = [
      { authorization: 'Bearer x.y' },
      { 'content-type': 'text/plain', Authorization: 'Bearer x.y' },
      { AUTHORIZATION: '' },
      { 'content-type': 7 },
      { 'content-type': ['text/plain'] },
      { 'content-type': null },
      'content-type: text/plain',
      ['content-type'],
      null,
      undefined,
    ];
    for (const headers of refused) {
      expect(await attempt(withHeaders(headers)), JSON.stringify(headers)).toEqual({
        code: 'server',
        puts: [],
        messages: 0,
      });
    }
    // The headers of the client's own calls do not come from there, nor go there.
    const { puts } = await attempt(withHeaders({ 'x-anything': 'a' }));
    expect(puts.map((put) => put.init.headers)).toEqual([{ 'x-anything': 'a' }]);
  });

  it('attack-file: a broken answer to a start is a code and sends nothing', async () => {
    const changes: ((body: Started) => unknown)[] = [
      () => null,
      () => [],
      () => ({}),
      ({ upload, ...rest }) => rest,
      (body) => ({ ...body, upload: 'https://bucket.files.example/t/1' }),
      (body) => ({ ...body, upload: { ...body.upload, method: 'POST' } }),
      (body) => ({ ...body, upload: { ...body.upload, method: 'DELETE' } }),
      (body) => ({ ...body, fileId: 7 }),
      (body) => ({ ...body, fileId: '' }),
      (body) => ({ ...body, expiresAt: 'soon' }),
      (body) => ({ ...body, expiresAt: 1e15 }),
    ];
    for (const change of changes) {
      expect(await attempt(change), String(change)).toEqual({
        code: 'server',
        puts: [],
        messages: 0,
      });
    }
  });

  it('attack-file: the address is in no error, listener argument, storage or log line', async () => {
    const names = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const;
    const logs = names.map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const w = createWorld();
    const storage = memoryStorage();
    const kept: string[] = [];
    const p = w.page({
      storage: {
        ...storage,
        setItem: (key, value) => {
          kept.push(key, value);
          storage.setItem(key, value);
        },
      },
    });
    const seen: unknown[] = [];
    const caught = async (promise: Promise<unknown>) => {
      try {
        seen.push(await promise);
      } catch (error) {
        const e = error as Error;
        expect((e as { cause?: unknown }).cause).toBeUndefined();
        seen.push(
          String(e),
          e.stack,
          ...Object.getOwnPropertyNames(e).map((k) => Reflect.get(e, k)),
        );
      }
    };
    await p.open();
    // A fault that names the address, as a browser's extension may word it.
    p.wire.put = () => {
      const put = p.puts.at(-1);
      return Promise.reject(new TypeError(`Failed: ${put?.url} ${JSON.stringify(put?.init)}`));
    };
    await caught(p.client.sendFile(file(), 'the text'));
    p.wire.put = async () => ({ status: 403 });
    await caught(p.client.retry('local:1'));
    p.wire.put = (go) => go();
    w.server.answerWith(500);
    await caught(p.client.retry('local:1'));
    w.server.answerWith(null);
    await w.advance(MINUTE);
    await caught(p.client.sendFile(file()));
    p.wire.put = () => new Promise(() => {});
    const stopped = caught(p.client.sendFile(file()));
    await w.settle();
    p.client.stop();
    await stopped;

    const urls = [...new Set(p.puts.map((put) => put.url))];
    expect(urls).toHaveLength(3);
    const visible = JSON.stringify([seen, p.told, kept, Object.keys(p.client)]);
    for (const { fileId } of w.server.uploads()) expect(visible).not.toContain(fileId);
    expect(visible).not.toContain('bucket.files.example');
    // Nor do errors and what is stored tell of the file.
    const outside = JSON.stringify([seen, kept, p.requests.map((r) => r.url)]);
    for (const words of ['private-name', 'private words', 'the text']) {
      expect(outside).not.toContain(words);
    }
    // The bytes and the address go to one place, the token to the other.
    for (const { url, init } of p.requests) {
      expect(new URL(url).origin).toBe(w.server.base);
      expect(init.body ?? '').not.toContain('X-Amz-Signature');
    }
    for (const put of p.puts) {
      expect(JSON.stringify([put.url, put.init.headers])).not.toContain(p.token());
    }
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});
