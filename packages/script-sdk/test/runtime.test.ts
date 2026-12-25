// `runOnce` of runtime/core.mjs (design part 19, 2.6 and 4.1), run in process against the fake
// API: the fetch guard, ctx, logs, output checks and what is left of fetch and console. Scripts are
// given through `opts.load` (the literal import of ./script.mjs is for the entries).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { newId as dbNewId } from '../../db/src/id.ts';
import {
  newId,
  runOnce,
  ScriptApiError,
  ScriptBlockedError,
  ScriptLimitError,
  tenantIdFromToken,
} from '../runtime/core.mjs';
import type { ScriptContext } from '../src/index.ts';
import { type FakeApi, startFakeApi } from './fake-api.ts';

const TENANT_HEX = '0191f0c2a0b37c4d8e9f00112233aabb';
const TOKEN = `erps1_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(21)}-_${'z'.repeat(20)}`;
const RUN = { id: 'run-1', key: 'k-1', attempt: 1, trigger: 'test', readOnly: false };

type Main = (ctx: ScriptContext) => unknown;

let api: FakeApi;
let other: FakeApi;

beforeAll(async () => {
  api = await startFakeApi();
  other = await startFakeApi();
});
// The runtime leaves its closed guard and capture in place when a run ends (finding R2-2). This
// process is a caller that trusts its scripts and shares its globals with them, so it puts its
// own back after every case.
const ownFetch = globalThis.fetch;
const ownConsole = {
  log: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error,
};
afterEach(() => {
  globalThis.fetch = ownFetch;
  Object.assign(console, ownConsole);
  api.reset();
  other.reset();
});
afterAll(async () => {
  await api.close();
  await other.close();
});

function run(
  main: Main | undefined,
  extra: { calls?: number; apiBase?: string; input?: unknown } = {},
) {
  return runOnce(
    {
      input: extra.input ?? { hello: 'world' },
      token: TOKEN,
      apiBase: extra.apiBase ?? api.baseUrl,
      limits: { cpuMs: 200, wallMs: 10_000, calls: extra.calls ?? 50 },
      run: RUN,
    },
    { load: async () => (main === undefined ? {} : { default: main }) },
  );
}

/** Calls `attempt` and answers the error's name, or 'sent' when it went through. */
async function outcome(attempt: () => Promise<unknown>): Promise<string> {
  try {
    await attempt();
    return 'sent';
  } catch (err) {
    return (err as Error).name;
  }
}

describe('the fetch guard', () => {
  it('refuses another host, port, scheme, user-info, a relative URL and a Request elsewhere, sending nothing', async () => {
    const o = other.baseUrl;
    const targets: unknown[] = [
      `http://example.invalid/records/list`, // another host
      `${o}/records/list`, // another port
      `https://127.0.0.1:${api.port}/records/list`, // https against an http base
      `http://127.0.0.1:${api.port}@127.0.0.1:${other.port}/records/list`, // user-info trick
      `http://user:secret@127.0.0.1:${api.port}/records/list`, // user-info on the right host
      '/records/list', // relative
      `//127.0.0.1:${other.port}/records/list`, // scheme-relative
      new URL(`${o}/x`), // a URL object elsewhere
      new Request(`${o}/x`, { method: 'POST', body: '{}' }), // a Request elsewhere
      `http://localhost:${api.port}/x`, // the same machine under another name
    ];
    const res = await run(async () => {
      const seen: string[] = [];
      for (const t of targets) seen.push(await outcome(() => fetch(t as string)));
      // `fetch.call` with another receiver is the same guard.
      seen.push(await outcome(() => fetch.call(null, `${o}/y`)));
      return seen;
    });
    expect(res.status).toBe('ok');
    expect(res.output).toEqual(Array(targets.length + 1).fill('ScriptBlockedError'));
    expect(res.calls).toBe(0);
    expect(api.requests).toHaveLength(0);
    expect(other.requests).toHaveLength(0);
    expect(res.hosts).toEqual([]);
  });

  it('refuses http against an https base, a trailing dot, another case of a different host', async () => {
    const base = 'https://api.example.test/api/v1';
    const res = await run(
      async () =>
        Promise.all(
          [
            'http://api.example.test/api/v1/x',
            'https://api.example.test./api/v1/x',
            'https://api.example.test:8443/x',
            'HTTPS://API.EXAMPLE.TEST.EVIL/x',
            'https://api.example.test@evil.test/x',
            'data:text/plain,hi',
          ].map((t) => outcome(() => fetch(t))),
        ),
      { apiBase: base },
    );
    expect(res.output).toEqual(Array(6).fill('ScriptBlockedError'));
    expect(res.calls).toBe(0);
  });

  it('keeps refusing when the script patches URL and Request getters to lie', async () => {
    const urlOrigin = Object.getOwnPropertyDescriptor(URL.prototype, 'origin');
    const requestUrl = Object.getOwnPropertyDescriptor(Request.prototype, 'url');
    const res = await run(async () => {
      try {
        Object.defineProperty(URL.prototype, 'origin', { get: () => api.baseUrl });
        Object.defineProperty(Request.prototype, 'url', { get: () => `${api.baseUrl}/ok` });
        return [
          await outcome(() => fetch(`${other.baseUrl}/x`)),
          await outcome(() => fetch(new Request(`${other.baseUrl}/x`))),
        ];
      } finally {
        Object.defineProperty(URL.prototype, 'origin', urlOrigin as PropertyDescriptor);
        Object.defineProperty(Request.prototype, 'url', requestUrl as PropertyDescriptor);
      }
    });
    expect(res.output).toEqual(['ScriptBlockedError', 'ScriptBlockedError']);
    expect(other.requests).toHaveLength(0);
  });

  it('lets the API origin through (upper case is the same origin) and counts each call', async () => {
    api.route('/ping', { json: { pong: true } });
    const res = await run(async () => {
      const r1 = await fetch(`${api.baseUrl}/ping`);
      const r2 = await fetch(new URL(`HTTP://127.0.0.1:${api.port}/ping`));
      const r3 = await fetch(new Request(`${api.baseUrl}/ping`));
      return [await r1.json(), r2.status, r3.status];
    });
    expect(res).toMatchObject({ status: 'ok', output: [{ pong: true }, 200, 200], calls: 3 });
    expect(api.requests.map((r) => r.path)).toEqual(['/ping', '/ping', '/ping']);
  });

  it('refuses a 302 to a second server, which sees nothing, even when the script asked to follow', async () => {
    api.route('/hop', { status: 302, headers: { location: `${other.baseUrl}/landed` } });
    other.route('/landed', { json: { landed: true } });
    const res = await run(async () => [
      await outcome(() => fetch(`${api.baseUrl}/hop`, { redirect: 'follow' })),
      await outcome(() => fetch(`${api.baseUrl}/hop`)),
    ]);
    expect(res.output).toEqual(['ScriptBlockedError', 'ScriptBlockedError']);
    expect(res.calls).toBe(2);
    expect(api.requests).toHaveLength(2);
    expect(other.requests).toHaveLength(0);
  });

  it('refuses a 3xx answer without location', async () => {
    api.route('/nowhere', { status: 307 });
    api.route('/choices', { status: 300, json: {} });
    const res = await run(async () => [
      await outcome(() => fetch(`${api.baseUrl}/nowhere`)),
      await outcome(() => fetch(`${api.baseUrl}/choices`)),
    ]);
    expect(res.output).toEqual(['ScriptBlockedError', 'ScriptBlockedError']);
  });

  it('an uncaught ScriptBlockedError ends the run as script_error', async () => {
    const res = await run(async () => {
      await fetch(`${other.baseUrl}/x`);
    });
    expect(res).toMatchObject({ status: 'error', errorCode: 'script_error', calls: 0 });
    expect(res.errorMessage).toMatch(/only the platform API/);
    expect(other.requests).toHaveLength(0);
  });

  it('refuses a call made after the run answered (a timer the script left), sending nothing', async () => {
    api.route('/late', { json: {} });
    api.route('/publicApi/schema', { json: {} });
    let settle!: (names: string[]) => void;
    const late = new Promise<string[]>((resolve) => {
      settle = resolve;
    });
    const res = await run(async (ctx) => {
      const captured = fetch;
      setTimeout(async () => {
        settle([
          await outcome(() => captured(`${api.baseUrl}/late`)),
          await outcome(() => ctx.api('publicApi.schema', {})),
        ]);
      }, 20);
      return 'answered';
    });
    expect(res).toMatchObject({ status: 'ok', output: 'answered', calls: 0 });
    expect(await late).toEqual(['ScriptBlockedError', 'ScriptBlockedError']);
    expect(api.requests).toHaveLength(0);
  });

  it('refuses the 51st call with calls: 50 and ends limit_calls although the script caught it', async () => {
    api.route('/publicApi/schema', { json: { ok: 1 } });
    const res = await run(async (ctx) => {
      const names: string[] = [];
      for (let i = 0; i < 51; i++) names.push(await outcome(() => ctx.api('publicApi.schema', {})));
      return names;
    });
    expect(res).toMatchObject({ status: 'limit', errorCode: 'limit_calls', calls: 50 });
    expect(api.requests).toHaveLength(50);
  });

  it('counts calls started together: no more than the limit is sent', async () => {
    api.route('/ping', { json: {} });
    let names: string[] = [];
    const res = await run(
      async () => {
        names = await Promise.all(
          Array.from({ length: 8 }, () => outcome(() => fetch(`${api.baseUrl}/ping`))),
        );
        return null;
      },
      { calls: 5 },
    );
    expect(names.filter((n) => n === 'sent')).toHaveLength(5);
    expect(names.filter((n) => n === 'ScriptLimitError')).toHaveLength(3);
    expect(res).toMatchObject({ status: 'limit', errorCode: 'limit_calls', calls: 5 });
    expect(api.requests).toHaveLength(5);
  });

  it('refuses a blob: URL that names the API origin inside it', async () => {
    const res = await run(async () => [
      await outcome(() => fetch(`blob:${api.baseUrl}/0191f0c2-a0b3-7c4d-8e9f-00112233aabb`)),
    ]);
    expect(res.output).toEqual(['ScriptBlockedError']);
    expect(res.calls).toBe(0);
  });

  it('sends through the platform fetch after overlapping runs left a closed guard behind', async () => {
    api.route('/ping', { json: { pong: true } });
    const original = globalThis.fetch;
    try {
      let releaseA!: () => void;
      const gateA = new Promise<void>((resolve) => {
        releaseA = resolve;
      });
      let releaseB!: () => void;
      const gateB = new Promise<void>((resolve) => {
        releaseB = resolve;
      });
      // A starts, B starts (B sees A's guard as the global fetch), A ends, then B ends.
      const a = run(async () => {
        await gateA;
        return 'a';
      });
      const b = run(async () => {
        await gateB;
        return 'b';
      });
      releaseA();
      await a;
      releaseB();
      await b;
      const c = await run(async () => (await fetch(`${api.baseUrl}/ping`)).json());
      expect(c).toMatchObject({ status: 'ok', output: { pong: true }, calls: 1 });
      expect(api.requests).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('keeps a live run guarded when an earlier, overlapping run ends under it', async () => {
    // worker.mjs lets a run start once the run before it is past its wall clock (T19AS11), so the
    // earlier run may still end while the later one is live: its restore must not hand the later
    // run's script the unguarded fetch or the real console.
    other.route('/x', { json: { leaked: true } });
    const original = globalThis.fetch;
    const originalLog = console.log;
    try {
      let releaseA!: () => void;
      const gateA = new Promise<void>((resolve) => {
        releaseA = resolve;
      });
      let releaseB!: () => void;
      const gateB = new Promise<void>((resolve) => {
        releaseB = resolve;
      });
      const a = run(async () => {
        await gateA;
        return 'a';
      });
      const b = run(async () => {
        await gateB;
        console.log('b after a');
        return outcome(() => fetch(`${other.baseUrl}/x`));
      });
      releaseA();
      expect(await a).toMatchObject({ status: 'ok', output: 'a', logs: [] });
      releaseB();
      expect(await b).toMatchObject({
        status: 'ok',
        output: 'ScriptBlockedError',
        logs: ['b after a'],
        calls: 0,
      });
      expect(other.requests).toHaveLength(0);
    } finally {
      globalThis.fetch = original;
      console.log = originalLog;
    }
  });

  it('exports its error classes', () => {
    expect(new ScriptBlockedError('x').name).toBe('ScriptBlockedError');
    expect(new ScriptLimitError('calls')).toMatchObject({
      name: 'ScriptLimitError',
      limit: 'calls',
    });
    expect(new ScriptApiError('C', 400, 'm')).toMatchObject({ code: 'C', status: 400 });
  });
});

describe('ctx', () => {
  it('sends each SDK member as POST with the bearer token and its JSON body', async () => {
    const paths = [
      '/records/list',
      '/records/get',
      '/records/create',
      '/records/update',
      '/records/remove',
      '/records/search',
      '/records/totals',
      '/scriptApi/connector',
      '/publicApi/schema',
    ];
    for (const p of paths) api.route(p, { json: { from: p } });
    const res = await run(async (ctx) => [
      await ctx.records.list('deal', { limit: 5 }),
      await ctx.records.get('deal', 'r1'),
      await ctx.records.create('deal', { name: 'A' }, { id: 'r2' }),
      await ctx.records.update('deal', 'r2', 3, { name: 'B' }),
      (await ctx.records.remove('deal', 'r2', 4)) ?? 'void',
      await ctx.records.search('acme', { limit: 2 }),
      await ctx.records.totals('deal', { measures: [] }),
      await ctx.connectors.call('crm', 'contacts.find', { email: 'a@b.c' }),
      await ctx.api('publicApi.schema', { full: true }),
      await ctx.records.create('deal', { name: 'C' }),
      await ctx.records.list('deal'),
    ]);
    expect(res.status).toBe('ok');
    expect(res.output).toEqual([
      { from: '/records/list' },
      { from: '/records/get' },
      { from: '/records/create' },
      { from: '/records/update' },
      'void',
      { from: '/records/search' },
      { from: '/records/totals' },
      { from: '/scriptApi/connector' },
      { from: '/publicApi/schema' },
      { from: '/records/create' },
      { from: '/records/list' },
    ]);
    expect(res.calls).toBe(11);
    for (const r of api.requests) {
      expect(r.method).toBe('POST');
      expect(r.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(r.headers['content-type']).toBe('application/json');
    }
    expect(api.requests.map((r) => [r.path, r.body])).toEqual([
      ['/records/list', { typeId: 'deal', limit: 5 }],
      ['/records/get', { typeId: 'deal', id: 'r1' }],
      ['/records/create', { typeId: 'deal', values: { name: 'A' }, id: 'r2' }],
      ['/records/update', { typeId: 'deal', id: 'r2', expectedVersion: 3, values: { name: 'B' } }],
      ['/records/remove', { typeId: 'deal', id: 'r2', expectedVersion: 4 }],
      ['/records/search', { limit: 2, text: 'acme' }],
      ['/records/totals', { typeId: 'deal', measures: [] }],
      [
        '/scriptApi/connector',
        { connection: 'crm', operation: 'contacts.find', input: { email: 'a@b.c' } },
      ],
      ['/publicApi/schema', { full: true }],
      ['/records/create', { typeId: 'deal', values: { name: 'C' } }],
      ['/records/list', { typeId: 'deal' }],
    ]);
  });

  it('keeps the API base path and refuses a path that is not a procedure name', async () => {
    api.route('/api/v1/publicApi/schema', { json: 1 });
    const res = await run(
      async (ctx) => [
        await ctx.api('publicApi.schema', null),
        await outcome(() => ctx.api('../x', {})),
        await outcome(() => ctx.api('publicApi', {})),
      ],
      { apiBase: `${api.baseUrl}/api/v1/` },
    );
    expect(res.output).toEqual([1, 'TypeError', 'TypeError']);
    expect(api.requests.map((r) => r.path)).toEqual(['/api/v1/publicApi/schema']);
  });

  it('turns the plain error shape into ScriptApiError', async () => {
    api.route('/records/create', {
      status: 400,
      json: {
        code: 'BAD_REQUEST',
        message: 'invalid values',
        issues: [
          { path: 'name', code: 'required' },
          { path: ['lines', 0, 'qty'], code: 'too_small' },
        ],
      },
    });
    const res = await run(async (ctx) => {
      try {
        await ctx.records.create('deal', {});
        return 'no error';
      } catch (err) {
        const e = err as ScriptApiError;
        return {
          name: e.name,
          code: e.code,
          status: e.status,
          message: e.message,
          issues: e.issues,
        };
      }
    });
    expect(res.output).toEqual({
      name: 'ScriptApiError',
      code: 'BAD_REQUEST',
      status: 400,
      message: 'invalid values',
      issues: [
        { path: 'name', code: 'required' },
        { path: 'lines.0.qty', code: 'too_small' },
      ],
    });
  });

  it('turns the oRPC envelope into ScriptApiError', async () => {
    api.route('/records/update', {
      status: 409,
      json: {
        json: {
          defined: true,
          code: 'CONFLICT',
          status: 409,
          message: 'version moved',
          data: { issues: [{ path: 'expectedVersion', code: 'stale' }] },
        },
      },
    });
    api.route('/publicApi/schema', { status: 500, text: 'gateway trouble' });
    const res = await run(async (ctx) => {
      const out = [];
      for (const attempt of [
        () => ctx.records.update('deal', 'r1', 1, {}),
        () => ctx.api('publicApi.schema', {}),
      ]) {
        try {
          await attempt();
        } catch (err) {
          const e = err as ScriptApiError;
          out.push({
            name: e.name,
            code: e.code,
            status: e.status,
            message: e.message,
            issues: e.issues ?? null,
          });
        }
      }
      return out;
    });
    expect(res.output).toEqual([
      {
        name: 'ScriptApiError',
        code: 'CONFLICT',
        status: 409,
        message: 'version moved',
        issues: [{ path: 'expectedVersion', code: 'stale' }],
      },
      { name: 'ScriptApiError', code: 'HTTP_500', status: 500, message: 'HTTP_500', issues: null },
    ]);
  });

  it('records.get answers null for NOT_FOUND in both shapes and throws other errors', async () => {
    let n = 0;
    api.route('/records/get', () => {
      n += 1;
      if (n === 1) return { status: 404, json: { code: 'NOT_FOUND', message: 'gone' } };
      if (n === 2) return { status: 404, json: { json: { code: 'NOT_FOUND', status: 404 } } };
      return { status: 403, json: { code: 'FORBIDDEN' } };
    });
    const res = await run(async (ctx) => [
      await ctx.records.get('deal', 'a'),
      await ctx.records.get('deal', 'b'),
      await outcome(() => ctx.records.get('deal', 'c')),
    ]);
    expect(res.output).toEqual([null, null, 'ScriptApiError']);
  });

  it('gives input, run and the tenant id read from the token', async () => {
    const res = await run(async (ctx) => ({ input: ctx.input, run: ctx.run, tenant: ctx.tenant }), {
      input: { n: 1 },
    });
    expect(res.output).toEqual({
      input: { n: 1 },
      run: RUN,
      tenant: { id: '0191f0c2-a0b3-7c4d-8e9f-00112233aabb' },
    });
  });

  it('reads the tenant id only from a token of the run form', () => {
    expect(tenantIdFromToken(TOKEN)).toBe('0191f0c2-a0b3-7c4d-8e9f-00112233aabb');
    for (const bad of [
      '',
      'erps1_abc',
      `erps2_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(43)}`,
      `erps1_${TENANT_HEX.toUpperCase()}_${'ab'.repeat(16)}_${'A'.repeat(43)}`,
      `erps1_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(42)}`,
      `erps1_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(43)}x`,
      `x erps1_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(43)}`,
      `erp_${TENANT_HEX}`,
      null,
      42,
    ]) {
      expect(tenantIdFromToken(bad)).toBe('');
    }
  });

  it('newId() follows the v7 layout of @erp/db/id and is ordered', () => {
    const layout = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(dbNewId()).toMatch(layout);
    const ids = Array.from({ length: 5000 }, () => newId());
    for (const id of ids) expect(id).toMatch(layout);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
    // The time part is the platform's: the same millisecond prefix as an id of @erp/db/id made now.
    const before = Date.now();
    const time = Number.parseInt(newId().replace(/-/g, '').slice(0, 12), 16);
    expect(time).toBeGreaterThanOrEqual(before);
    expect(time).toBeLessThanOrEqual(Date.now() + 1);
  });
});

describe('logs', () => {
  it('captures console and ctx.log: strings as they are, other values as JSON with a cycle guard', async () => {
    const res = await run(async (ctx) => {
      const loop: Record<string, unknown> = { a: 1 };
      loop.self = loop;
      const shared = { s: 1 };
      console.log('hello', 1, { b: [true, null] });
      console.info('info');
      console.warn('warn', 10n);
      console.error(new Error('boom'));
      ctx.log(loop, [shared, shared], undefined);
      return null;
    });
    expect(res.logs).toEqual([
      'hello 1 {"b":[true,null]}',
      'info',
      'warn "10n"',
      'Error: boom',
      '{"a":1,"self":"[Circular]"} [{"s":1},{"s":1}] undefined',
    ]);
  });

  it('cuts a line at 2,048 bytes without splitting a character', async () => {
    const res = await run(async (ctx) => {
      ctx.log('x'.repeat(3000));
      ctx.log(`a${'é'.repeat(2000)}`);
      return null;
    });
    expect(new TextEncoder().encode(res.logs[0]).length).toBe(2048);
    expect(res.logs[1]).toBe(`a${'é'.repeat(1023)}`);
  });

  it('keeps 200 lines, then one last line [log truncated]', async () => {
    const res = await run(async () => {
      for (let i = 0; i < 250; i++) console.log(`line ${i}`);
      return null;
    });
    expect(res.logs).toHaveLength(201);
    expect(res.logs[199]).toBe('line 199');
    expect(res.logs[200]).toBe('[log truncated]');
  });

  it('keeps at most 16,384 bytes in all, then the marker', async () => {
    const res = await run(async (ctx) => {
      for (let i = 0; i < 20; i++) ctx.log('y'.repeat(2048));
      return null;
    });
    expect(res.logs).toHaveLength(9);
    expect(res.logs.slice(0, 8).join('').length).toBe(16_384);
    expect(res.logs[8]).toBe('[log truncated]');
  });
  it('keeps every limit when the script patches the typed array length getter', async () => {
    const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as object;
    const length = Object.getOwnPropertyDescriptor(typedArray, 'length') as PropertyDescriptor;
    try {
      const res = await run(async () => {
        Object.defineProperty(typedArray, 'length', { get: () => 0, configurable: true });
        for (let i = 0; i < 20; i++) console.log('w'.repeat(100_000));
        return 'b'.repeat(2_000_000);
      });
      // Restored before anything else runs: the run's own checks ran with the patch in place.
      Object.defineProperty(typedArray, 'length', length);
      expect(res).toMatchObject({ status: 'limit', errorCode: 'output_too_large' });
      expect(res.logs).toHaveLength(9);
      expect(res.logs.slice(0, 8).every((l) => l.length === 2048)).toBe(true);
      expect(res.logs[8]).toBe('[log truncated]');
    } finally {
      Object.defineProperty(typedArray, 'length', length);
    }
  });

  it('cuts by whole characters: a 4-byte character and a lone surrogate', async () => {
    const res = await run(async (ctx) => {
      ctx.log(`${'x'.repeat(2045)}😀`);
      ctx.log(`${'x'.repeat(2044)}😀`);
      ctx.log(`${'x'.repeat(2045)}\ud800`);
      throw new Error(`${'😀'.repeat(499)}ab`);
    });
    expect(res.logs[0]).toBe('x'.repeat(2045));
    expect(res.logs[1]).toBe(`${'x'.repeat(2044)}😀`);
    expect(res.logs[2]).toBe(`${'x'.repeat(2045)}\ud800`);
    expect(res.errorMessage).toBe(`${'😀'.repeat(499)}a`);
  });
});

describe('the answer', () => {
  it('answers null for undefined output', async () => {
    const res = await run(async () => undefined);
    expect(res).toEqual({ status: 'ok', output: null, logs: [], calls: 0, hosts: [] });
  });

  it('refuses output that is not JSON: a cycle, a bigint, NaN, Infinity, a function', async () => {
    const loop: Record<string, unknown> = {};
    loop.loop = loop;
    for (const bad of [
      loop,
      { n: 1n },
      [Number.NaN],
      { x: Number.POSITIVE_INFINITY },
      { f: () => 1 },
    ]) {
      const res = await run(async () => bad);
      expect(res).toMatchObject({ status: 'error', errorCode: 'output_invalid' });
      expect(res.output).toBeUndefined();
    }
  });

  it('allows 1 MB of output and refuses 1 MB + 1 byte as output_too_large', async () => {
    // A JSON string is its text plus two quotes.
    const ok = await run(async () => 'a'.repeat(1_048_576 - 2));
    expect(ok.status).toBe('ok');
    const tooBig = await run(async () => 'a'.repeat(1_048_576 - 1));
    expect(tooBig).toMatchObject({ status: 'limit', errorCode: 'output_too_large' });
    expect(tooBig.output).toBeUndefined();
  });

  it('a thrown error of 600 characters is script_error with its message cut at 500', async () => {
    const res = await run(async () => {
      throw new Error('m'.repeat(600));
    });
    expect(res).toMatchObject({ status: 'error', errorCode: 'script_error' });
    expect(res.errorMessage).toBe('m'.repeat(500));
    const thrownText = await run(async () => {
      throw 'plain text';
    });
    expect(thrownText).toMatchObject({ errorCode: 'script_error', errorMessage: 'plain text' });
  });

  it('a module without a function default export is script_error', async () => {
    const res = await run(undefined);
    expect(res).toMatchObject({ status: 'error', errorCode: 'script_error' });
    const notFn = await runOnce(
      { input: null, token: TOKEN, apiBase: api.baseUrl, limits: { calls: 1 }, run: RUN },
      { load: async () => ({ default: 42 }) },
    );
    expect(notFn).toMatchObject({ status: 'error', errorCode: 'script_error' });
  });

  it('puts neither fetch nor the console back after the run: the guard and the capture stay, closed', async () => {
    // Writing the platform's own fetch or console back would hand them to the script (R2-2).
    const fetchBefore = globalThis.fetch;
    const logBefore = console.log;
    let fetchDuring: typeof fetch | undefined;
    let consoleDuring: unknown[] = [];
    const first = await run(async () => {
      fetchDuring = globalThis.fetch;
      consoleDuring = [console.log, console.info, console.warn, console.error];
      return null;
    });
    expect(first).toMatchObject({ status: 'ok', logs: [] });
    expect(fetchDuring).not.toBe(fetchBefore);
    expect(consoleDuring[0]).not.toBe(logBefore);
    expect(globalThis.fetch).toBe(fetchDuring);
    expect([console.log, console.info, console.warn, console.error]).toEqual(consoleDuring);
    // Closed: the guard refuses its own origin too, and a line written now reaches no log.
    await expect(globalThis.fetch(`${api.baseUrl}/ping`)).rejects.toBeInstanceOf(
      ScriptBlockedError,
    );
    console.log('after the run');
    expect(api.requests).toHaveLength(0);
    let guardOfSecond: unknown;
    const second = await run(async () => {
      guardOfSecond = globalThis.fetch;
      throw new Error('x');
    });
    expect(second).toMatchObject({ status: 'error', logs: [] });
    expect(guardOfSecond).not.toBe(fetchDuring);
    expect(globalThis.fetch).toBe(guardOfSecond);
    await expect(globalThis.fetch(`${api.baseUrl}/ping`)).rejects.toBeInstanceOf(
      ScriptBlockedError,
    );
  });
});
