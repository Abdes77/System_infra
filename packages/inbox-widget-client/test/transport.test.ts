// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ClockPort, FetchPort, WidgetRequestInit, WidgetResponse } from '../src/ports.ts';
import { createTransport, type Outcome, type Transport } from '../src/transport.ts';

// The platform's own fetch fits the port.
const platform: FetchPort = fetch;

const origin = 'https://app.example.com';
const token = 'tok_en-1.sig';
const at = '2026-12-22T10:00:00.000Z';
const sessionBody = { token: 'a.b', greeting: 'hello', expiresAt: at, resumed: false };

function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: ClockPort = {
    now: () => now,
    setTimeout: (run, ms) => {
      timers.set(next, { at: now + ms, run });
      return next++;
    },
    clearTimeout: (handle) => {
      timers.delete(handle as number);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at > now) continue;
      timers.delete(id);
      timer.run();
    }
  };
  return { clock, advance, timers };
}

function setup(answer: () => Promise<WidgetResponse>) {
  const calls: { url: string; init: WidgetRequestInit }[] = [];
  const time = fakeClock();
  const transport = createTransport({
    origin,
    clock: time.clock,
    fetch: (url, init) => {
      calls.push({ url, init });
      return answer();
    },
  });
  return { transport, calls, ...time };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers }));
const never = () => new Promise<never>(() => {});

const calls: [string, (t: Transport, signal?: AbortSignal) => Promise<Outcome<unknown>>][] = [
  ['session', (t, signal) => t.session({ key: 'wpk_x' }, signal)],
  ['post', (t, signal) => t.post(token, 'hi', signal)],
  ['list', (t, signal) => t.list(token, '', signal)],
];

const init = (method: string, headers: Record<string, string>) => ({
  method,
  headers,
  credentials: 'omit',
  mode: 'cors',
  redirect: 'error',
  cache: 'no-store',
  signal: expect.any(AbortSignal),
});

describe('requests', () => {
  it('transport-request: the session call', async () => {
    const t = setup(() => json(sessionBody));
    await t.transport.session({ key: 'wpk_x', token, name: 'Ada' });
    expect(t.calls).toEqual([
      {
        url: `${origin}/api/inbox/widget/session`,
        init: {
          ...init('POST', { 'content-type': 'application/json' }),
          body: JSON.stringify({ key: 'wpk_x', token, name: 'Ada' }),
        },
      },
    ]);
    expect(t.calls[0]?.url).not.toContain(token);
  });

  it('transport-request: the send call', async () => {
    const t = setup(() => json({ messageId: 'm1' }));
    await t.transport.post(token, 'hi');
    expect(t.calls).toEqual([
      {
        url: `${origin}/api/inbox/widget/messages`,
        init: {
          ...init('POST', {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          }),
          body: '{"text":"hi"}',
        },
      },
    ]);
  });

  it('transport-request: the list call has no body and no token in the URL', async () => {
    const t = setup(() => json({ items: [], cursor: '' }));
    await t.transport.list(token, '');
    await t.transport.list(token, 'c 1&x=#');
    expect(t.calls.map((c) => c.url)).toEqual([
      `${origin}/api/inbox/widget/messages`,
      `${origin}/api/inbox/widget/messages?after=c+1%26x%3D%23`,
    ]);
    for (const call of t.calls) {
      expect(call.init).toEqual(init('GET', { authorization: `Bearer ${token}` }));
      expect(call.url).not.toContain(token);
    }
    expect(typeof platform).toBe('function');
  });
});

describe('outcomes', () => {
  it.each(calls)('transport-outcomes: %s ok', async (_name, run) => {
    const body = { ...sessionBody, messageId: 'm1', items: [], cursor: 'c' };
    const t = setup(() => json(body));
    expect((await run(t.transport)).kind).toBe('ok');
    expect(t.timers.size).toBe(0);
  });

  it.each(calls)('transport-outcomes: %s refused, server and unreachable', async (_name, run) => {
    expect(await run(setup(() => json({}, 401)).transport)).toEqual({ kind: 'refused' });
    const shut = { json: { code: 'FORBIDDEN' } };
    expect(await run(setup(() => json(shut, 403)).transport)).toEqual({ kind: 'closed' });
    expect(await run(setup(() => json(shut, 500)).transport)).toEqual({
      kind: 'server',
      status: 500,
    });
    for (const status of [201, 403, 413, 500, 503]) {
      const t = setup(() => json(sessionBody, status));
      expect(await run(t.transport)).toEqual({ kind: 'server', status });
    }
    const offline = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await run(offline.transport)).toEqual({ kind: 'unreachable' });
    const thrown = setup(() => {
      throw new TypeError('Illegal invocation');
    });
    expect(await run(thrown.transport)).toEqual({ kind: 'unreachable' });
  });

  it.each<[string | undefined, number]>([
    ['7', 7_000],
    ['1', 1_000],
    ['0', 1_000],
    ['3600', 3_600_000],
    ['3601', 3_600_000],
    ['9'.repeat(400), 3_600_000],
    [undefined, 60_000],
    ['', 60_000],
    ['soon', 60_000],
    ['-5', 60_000],
    ['1.5', 60_000],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 60_000],
  ])('transport-outcomes: limited with retry-after %j', async (header, ms) => {
    const headers: Record<string, string> = header === undefined ? {} : { 'retry-after': header };
    const t = setup(() => json({}, 429, headers));
    expect(await t.transport.post(token, 'hi')).toEqual({ kind: 'limited', retryAfterMs: ms });
  });

  it.each(calls)('transport-outcomes: %s aborted by the caller', async (_name, run) => {
    const t = setup(never);
    const controller = new AbortController();
    const running = run(t.transport, controller.signal);
    controller.abort();
    expect(await running).toEqual({ kind: 'aborted' });
    expect(t.calls[0]?.init.signal.aborted).toBe(true);
    expect(t.timers.size).toBe(0);
    expect(await run(t.transport, controller.signal)).toEqual({ kind: 'aborted' });
    expect(t.calls).toHaveLength(1);
  });
});

describe('time limit', () => {
  it.each(calls)('transport-timeout: %s is unreachable after 15 s', async (_name, run) => {
    const t = setup(never);
    let outcome: Outcome<unknown> | undefined;
    const running = run(t.transport).then((o) => {
      outcome = o;
    });
    t.advance(14_999);
    await Promise.resolve();
    expect(outcome).toBeUndefined();
    t.advance(1);
    await running;
    expect(outcome).toEqual({ kind: 'unreachable' });
    expect(t.calls[0]?.init.signal.aborted).toBe(true);
  });

  it('transport-timeout: a body that never ends counts as no answer', async () => {
    const t = setup(() => Promise.resolve({ status: 200, headers: new Headers(), json: never }));
    const running = t.transport.list(token, '');
    await Promise.resolve();
    await Promise.resolve();
    t.advance(15_000);
    expect(await running).toEqual({ kind: 'unreachable' });
  });
});

describe('bodies', () => {
  it('transport-body: only the expected members are kept', async () => {
    const t = setup(() => json({ ...sessionBody, extra: 1 }));
    expect(await t.transport.session({ key: 'k' })).toEqual({ kind: 'ok', value: sessionBody });
  });

  it.each<[string, unknown]>([
    ['session', null],
    ['session', []],
    ['session', { ...sessionBody, token: 'a b' }],
    ['session', { ...sessionBody, token: 1 }],
    ['session', { ...sessionBody, greeting: null }],
    ['session', { ...sessionBody, expiresAt: 'tomorrow' }],
    ['session', { ...sessionBody, expiresAt: '5' }],
    ['session', { ...sessionBody, expiresAt: '2026-12-22T10:00:00' }],
    ['session', { ...sessionBody, expiresAt: '2026-13-45T10:00:00.000Z' }],
    ['session', { ...sessionBody, resumed: 'false' }],
    ['post', {}],
    ['post', { messageId: 5 }],
    ['post', { messageId: '' }],
    ['list', { items: [] }],
    ['list', { items: {}, cursor: '' }],
    ['list', { items: [], cursor: null }],
  ])('transport-body: a 200 of %s with %j is server', async (name, body) => {
    const run = calls.find(([n]) => n === name)?.[1];
    const t = setup(() => json(body));
    expect(await run?.(t.transport)).toEqual({ kind: 'server', status: 200 });
  });

  it('transport-body: no JSON is server, a connection lost in the body is unreachable', async () => {
    const html = setup(() => Promise.resolve(new Response('<html>')));
    expect(await html.transport.list(token, '')).toEqual({ kind: 'server', status: 200 });
    const lost = setup(() =>
      Promise.resolve({
        status: 200,
        headers: new Headers(),
        json: () => Promise.reject(new TypeError('terminated')),
      }),
    );
    expect(await lost.transport.list(token, '')).toEqual({ kind: 'unreachable' });
  });

  it('transport-body: a broken item or one of an unknown author is dropped, the others stay', async () => {
    const good = { id: '1', author: 'customer', body: 'hi', at };
    const items = [
      good,
      { ...good, id: '2', author: 'system' },
      { ...good, id: 3 },
      { ...good, id: '4', body: null },
      { ...good, id: '5', at: 'x' },
      { ...good, id: '8', at: 'message 1' },
      null,
      'text',
      { ...good, id: '6', author: 'ai', extra: true },
      { ...good, id: '7', author: 'member' },
    ];
    const t = setup(() => json({ items, cursor: 'next', extra: 1 }));
    expect(await t.transport.list(token, '')).toEqual({
      kind: 'ok',
      value: {
        cursor: 'next',
        items: [good, { ...good, id: '6', author: 'ai' }, { ...good, id: '7', author: 'member' }],
      },
    });
  });
});
