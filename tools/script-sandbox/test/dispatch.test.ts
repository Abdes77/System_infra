// The dispatch Worker's handler (docs/design/part-19.md 4.1 and section 5) against a fake
// `DISPATCHER`: every refusal comes before `DISPATCHER.get`, the run's limits and API host reach
// the user Worker, the signature and the secret do not, and the runtime's errors map to run
// results without their text.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { signWebhookBody } from '../../../packages/server/src/workflows/hook-signature.ts';
import dispatch from '../cloudflare/dispatch.mjs';

const SECRET = 'x'.repeat(32);
const NAME = 'erp-s-0123456789abcdef0123456789abcdef';
const RUN_URL = 'https://dispatch.example/run';

interface Forwarded {
  url: string;
  init: RequestInit & { headers?: Record<string, string> };
}

/** A fake namespace: records `get` and the forwarded request; `behave` decides the answer. */
function fakeDispatcher(behave?: (f: Forwarded) => Promise<Response>, onGet?: () => void) {
  const gets: unknown[][] = [];
  const forwarded: Forwarded[] = [];
  return {
    gets,
    forwarded,
    DISPATCHER: {
      get(...args: unknown[]) {
        gets.push(args);
        onGet?.();
        return {
          async fetch(url: string, init: Forwarded['init']) {
            const f = { url, init };
            forwarded.push(f);
            if (behave) return behave(f);
            return new Response(
              JSON.stringify({ status: 'ok', output: { a: 1 }, logs: ['hi'], calls: 2 }),
              { headers: { 'content-type': 'application/json' } },
            );
          },
        };
      },
    },
  };
}

function runBody(over: Record<string, unknown> = {}) {
  return JSON.stringify({
    name: NAME,
    input: { n: 1 },
    token: 'erps1_token',
    apiBase: 'https://tenant.example.com/api/v1',
    limits: { cpuMs: 200, wallMs: 10_000, calls: 50 },
    run: { id: 'r1', key: 'k', attempt: 1, trigger: 'workflow', readOnly: false },
    ...over,
  });
}

function signed(body: string, opts: { secret?: string; url?: string; method?: string } = {}) {
  return new Request(opts.url ?? RUN_URL, {
    method: opts.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      'x-erp-dispatch': signWebhookBody(opts.secret ?? SECRET, body, new Date()),
    },
    body,
  });
}

describe('fails closed without a usable secret', () => {
  it.each([
    ['missing', undefined],
    ['blank', '                                    '],
    ['31 bytes', 'y'.repeat(31)],
  ])('answers 500 when the secret is %s and never calls get', async (_why, secret) => {
    const fake = fakeDispatcher();
    const res = await dispatch.fetch(signed(runBody(), { secret: secret ?? SECRET }), {
      SCRIPT_DISPATCH_SECRET: secret,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('');
    expect(fake.gets).toHaveLength(0);
  });

  it('counts the secret in bytes, not characters', async () => {
    const fake = fakeDispatcher();
    const short = 'é'.repeat(15); // 30 bytes
    const res = await dispatch.fetch(signed(runBody(), { secret: short }), {
      SCRIPT_DISPATCH_SECRET: short,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(500);
    expect(fake.gets).toHaveLength(0);
  });
});

describe('refusals before DISPATCHER.get', () => {
  it.each([
    ['another path', 'https://dispatch.example/other', 'POST'],
    ['a path below /run', 'https://dispatch.example/run/x', 'POST'],
    ['the root', 'https://dispatch.example/', 'POST'],
  ])('answers 404 to %s', async (_why, url, method) => {
    const fake = fakeDispatcher();
    const res = await dispatch.fetch(signed(runBody(), { url, method }), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(404);
    expect(fake.gets).toHaveLength(0);
  });

  it('answers 404 to a GET of /run', async () => {
    const fake = fakeDispatcher();
    const res = await dispatch.fetch(new Request(RUN_URL), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(404);
    expect(fake.gets).toHaveLength(0);
  });

  it('answers 413 to a body over 1.1 MB, signed or not', async () => {
    const fake = fakeDispatcher();
    const big = runBody({ input: 'z'.repeat(1_153_434) });
    const res = await dispatch.fetch(signed(big), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(413);
    // A declared length over the cap is refused before the body is read.
    const declared = new Request(RUN_URL, {
      method: 'POST',
      headers: { 'content-length': '2000000' },
      body: '{}',
    });
    const res2 = await dispatch.fetch(declared, {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res2.status).toBe(413);
    expect(fake.gets).toHaveLength(0);
  });

  it('accepts a body of exactly 1.1 MB', async () => {
    const fake = fakeDispatcher();
    const base = runBody({ input: '' });
    const exact = runBody({ input: 'z'.repeat(1_153_434 - base.length) });
    expect(new TextEncoder().encode(exact).byteLength).toBe(1_153_434);
    const res = await dispatch.fetch(signed(exact), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(200);
  });

  it('answers 401 without a valid signature', async () => {
    const body = runBody();
    const cases: Request[] = [
      new Request(RUN_URL, { method: 'POST', body }),
      new Request(RUN_URL, { method: 'POST', body, headers: { 'x-erp-dispatch': 'garbage' } }),
      signed(body, { secret: 'z'.repeat(32) }),
      new Request(RUN_URL, {
        method: 'POST',
        body: runBody({ input: { n: 2 } }),
        headers: { 'x-erp-dispatch': signWebhookBody(SECRET, body, new Date()) },
      }),
      new Request(RUN_URL, {
        method: 'POST',
        body,
        headers: {
          'x-erp-dispatch': signWebhookBody(SECRET, body, new Date(Date.now() - 301_000)),
        },
      }),
      // The signature in the other header name is not read.
      new Request(RUN_URL, {
        method: 'POST',
        body,
        headers: { 'x-erp-signature': signWebhookBody(SECRET, body, new Date()) },
      }),
    ];
    const fake = fakeDispatcher();
    for (const request of cases) {
      const res = await dispatch.fetch(request, {
        SCRIPT_DISPATCH_SECRET: SECRET,
        DISPATCHER: fake.DISPATCHER,
      });
      expect(res.status).toBe(401);
      expect(await res.text()).toBe('');
    }
    expect(fake.gets).toHaveLength(0);
  });

  it.each([
    ['an apiBase with a port', { apiBase: 'https://tenant.example.com:8443/api/v1' }],
    ['an apiBase with port 443 written out', { apiBase: 'https://tenant.example.com:443/api' }],
    ['an apiBase with user-info', { apiBase: 'https://u:p@tenant.example.com/api/v1' }],
    ['an apiBase with a user name', { apiBase: 'https://evil.example@tenant.example.com/' }],
    ['an http apiBase', { apiBase: 'http://tenant.example.com/api/v1' }],
    ['an apiBase that is no URL', { apiBase: 'tenant.example.com' }],
    ['an apiBase with an encoded host', { apiBase: 'https://tenant%2Eexample.com/' }],
    ['a name of another shape', { name: 'erp-s-0123' }],
    ['an upper-case name', { name: 'erp-s-0123456789ABCDEF0123456789ABCDEF' }],
    ['no limits', { limits: undefined }],
    ['a wall limit of zero', { limits: { cpuMs: 200, wallMs: 0, calls: 50 } }],
    ['no run', { run: undefined }],
    ['no token', { token: undefined }],
  ])('answers 400 to %s', async (_why, over) => {
    const fake = fakeDispatcher();
    const res = await dispatch.fetch(signed(runBody(over)), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(400);
    expect(fake.gets).toHaveLength(0);
  });

  it('answers 400 to a signed body that is not JSON', async () => {
    const fake = fakeDispatcher();
    const res = await dispatch.fetch(signed('not json'), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(400);
    expect(fake.gets).toHaveLength(0);
  });
});

describe('a run', () => {
  it('passes the limits and the API host to get and answers the result with wallMs', async () => {
    const fake = fakeDispatcher();
    const res = await dispatch.fetch(signed(runBody()), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(200);
    expect(fake.gets).toEqual([
      [
        NAME,
        {},
        {
          limits: { cpuMs: 200, subRequests: 50 },
          outbound: { apiHost: 'tenant.example.com' },
        },
      ],
    ]);
    const result = await res.json();
    expect(result).toMatchObject({ status: 'ok', output: { a: 1 }, logs: ['hi'], calls: 2 });
    expect(typeof result.wallMs).toBe('number');
  });

  it('passes on only what a run answers, never a measure the script claims', async () => {
    const claim = (over: Record<string, unknown>) =>
      fakeDispatcher(
        async () =>
          new Response(
            JSON.stringify({ status: 'ok', output: 1, logs: ['hi'], calls: 2, hosts: [], ...over }),
          ),
      );
    const run = async (over: Record<string, unknown>) => {
      const { DISPATCHER } = claim(over);
      const res = await dispatch.fetch(signed(runBody()), {
        DISPATCHER,
        SCRIPT_DISPATCH_SECRET: SECRET,
      } as never);
      return (await res.json()) as Record<string, unknown>;
    };
    expect(await run({ cpuMs: 1, wallMs: 1e9, extra: 'x', calls: 999 })).toEqual({
      status: 'ok',
      output: 1,
      logs: ['hi'],
      calls: 50,
      cpuMs: null,
      wallMs: expect.any(Number),
    });
    expect((await run({ wallMs: 1e9 })).wallMs).toBeLessThan(10_000);
    // Only this Worker knows whether a run ran out of time.
    for (const status of ['timeout', 'done', 7]) {
      expect(await run({ status })).toMatchObject({ status: 'error', errorCode: 'crashed' });
    }
  });

  it('forwards only the run: no signature header, no secret, no name', async () => {
    const fake = fakeDispatcher();
    const body = runBody();
    await dispatch.fetch(signed(body), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(fake.forwarded).toHaveLength(1);
    const { url, init } = fake.forwarded[0] as Forwarded;
    expect(url).toBe('https://script/run');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init.headers);
    expect(headers.has('x-erp-dispatch')).toBe(false);
    expect([...headers.keys()]).toEqual(['content-type']);
    const sent = String(init.body);
    expect(sent).not.toContain(SECRET);
    expect(JSON.parse(sent)).toEqual({
      input: { n: 1 },
      token: 'erps1_token',
      apiBase: 'https://tenant.example.com/api/v1',
      limits: { cpuMs: 200, wallMs: 10_000, calls: 50 },
      run: { id: 'r1', key: 'k', attempt: 1, trigger: 'workflow', readOnly: false },
    });
  });

  it('maps the wall-clock timeout to status timeout', async () => {
    const fake = fakeDispatcher(
      (f) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = f.init.signal as AbortSignal;
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const res = await dispatch.fetch(
      signed(runBody({ limits: { cpuMs: 200, wallMs: 30, calls: 50 } })),
      { SCRIPT_DISPATCH_SECRET: SECRET, DISPATCHER: fake.DISPATCHER },
    );
    expect(res.status).toBe(200);
    const result = await res.json();
    expect(result).toMatchObject({ status: 'timeout', logs: [], calls: 0, cpuMs: null });
    expect(result.errorCode).toBeUndefined();
    expect(result.wallMs).toBeGreaterThanOrEqual(25);
  });

  it.each([
    ['Worker exceeded CPU time limit.', 'limit', 'limit_cpu'],
    ['Worker exceeded resource limits', 'limit', 'limit_cpu'],
    ['Too many subrequests.', 'limit', 'limit_calls'],
    ['Worker not found.', 'error', 'script_missing'],
    ['something internal with secret detail', 'error', 'crashed'],
  ])('maps a fetch error "%s"', async (message, status, errorCode) => {
    const fake = fakeDispatcher(async () => {
      throw new Error(message);
    });
    const res = await dispatch.fetch(signed(runBody()), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(res.status).toBe(200);
    const result = await res.json();
    expect(result).toMatchObject({ status, errorCode, logs: [], calls: 0 });
    expect(JSON.stringify(result)).not.toContain(message);
  });

  it('maps a script missing at get to script_missing', async () => {
    const fake = fakeDispatcher(undefined, () => {
      throw new Error('Worker not found.');
    });
    const res = await dispatch.fetch(signed(runBody()), {
      SCRIPT_DISPATCH_SECRET: SECRET,
      DISPATCHER: fake.DISPATCHER,
    });
    expect(await res.json()).toMatchObject({ status: 'error', errorCode: 'script_missing' });
    expect(fake.forwarded).toHaveLength(0);
  });

  it('maps an answer that is not a JSON object to crashed', async () => {
    for (const text of ['not json', '[1,2]', 'null']) {
      const fake = fakeDispatcher(async () => new Response(text));
      const res = await dispatch.fetch(signed(runBody()), {
        SCRIPT_DISPATCH_SECRET: SECRET,
        DISPATCHER: fake.DISPATCHER,
      });
      expect(await res.json()).toMatchObject({ status: 'error', errorCode: 'crashed' });
    }
  });
});

describe('the sources', () => {
  const dir = new URL('../cloudflare/', import.meta.url);
  const read = (file: string) => readFileSync(new URL(file, dir), 'utf8');

  it.each(['dispatch.mjs', 'outbound.mjs'])('%s loads nothing and names no Node API', (file) => {
    const text = read(file);
    expect(text).not.toMatch(/\bimport\b(?!Key)/);
    expect(text).not.toMatch(/\bprocess\b/);
    expect(text).not.toMatch(/\brequire\b/);
    expect(text).not.toMatch(/node:/);
  });

  it('dispatch.mjs compares with crypto.subtle.verify', () => {
    expect(read('dispatch.mjs')).toContain('crypto.subtle.verify(');
  });

  it('both wrangler files use the compatibility date of the adapter and keep Logs off', () => {
    const adapter = readFileSync(
      new URL('../../../packages/script-sandbox/src/cloudflare.ts', import.meta.url),
      'utf8',
    );
    const date = /CLOUDFLARE_COMPATIBILITY_DATE = '(\d{4}-\d{2}-\d{2})'/.exec(adapter)?.[1];
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const file of ['wrangler.dispatch.toml', 'wrangler.outbound.toml']) {
      const toml = read(file);
      expect(toml).toContain(`compatibility_date = "${date}"`);
      expect(toml).toMatch(/^\[observability\]\nenabled = false$/m);
      expect(toml).toMatch(/^logpush = false$/m);
      expect(toml).toContain('account_id = "<account id>"');
    }
    const dispatchToml = read('wrangler.dispatch.toml');
    expect(dispatchToml).toMatch(/^binding = "DISPATCHER"$/m);
    expect(dispatchToml).toMatch(/^namespace = "erp-scripts"$/m);
    expect(dispatchToml).toContain(
      'outbound = { service = "erp-scripts-outbound", parameters = ["apiHost"] }',
    );
    expect(dispatchToml).toMatch(/^main = "dispatch.mjs"$/m);
    expect(read('wrangler.outbound.toml')).toMatch(/^main = "outbound.mjs"$/m);
  });
});
