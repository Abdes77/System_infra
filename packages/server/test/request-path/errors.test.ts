// Item 1 of the request path: request id, error mapping, reporting only with SENTRY_DSN.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envelopeOf, envelopeUrl, reportError } from '../../src/middleware/report.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { unique } from './support.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('request id and error mapping (item 1)', () => {
  it('an error nobody answered becomes a 500 with the request id, and is reported once', async () => {
    const reported: { error: unknown; requestId: string }[] = [];
    const app = testApp({
      reportError: (error, info) => void reported.push({ error, requestId: info.requestId }),
      routes: [
        {
          name: 'boom',
          stage: 'open',
          mount: (a) =>
            a.get('/api/boom', () => {
              throw new Error('boom');
            }),
        },
      ],
    });
    const res = await app.fetch(
      new Request('https://x.erp.test/api/boom', { headers: { 'x-request-id': 'req-12345678' } }),
    );
    expect(res.status).toBe(500);
    expect(res.headers.get('x-request-id')).toBe('req-12345678');
    expect(await res.text()).not.toContain('boom');
    expect(reported.map((r) => r.requestId)).toEqual(['req-12345678']);
  });

  it('an error thrown inside a procedure handler is a 500 and is reported once (T08AS13)', async () => {
    const reported: { error: unknown; requestId: string }[] = [];
    let mode: 'throw' | 'not_found' | 'answer' = 'throw';
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(({ errors }) => {
          if (mode === 'throw') throw new Error('handler broke');
          if (mode === 'not_found') throw errors.NOT_FOUND();
          return { name: 'x', logoUrl: null };
        }),
      },
    };
    const tenant = await seedTenant({
      subdomain: unique('t'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    const app = testApp({
      router: router as never,
      reportError: (error, info) => void reported.push({ error, requestId: info.requestId }),
    });
    const call = () =>
      app.fetch(
        new Request(`https://${tenant.host}/api/rpc/branding/get`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-request-id': 'req-rpc-0001' },
          body: '{}',
        }),
      );

    const broken = await call();
    expect(broken.status).toBe(500);
    expect(broken.headers.get('x-request-id')).toBe('req-rpc-0001');
    expect(await broken.text()).not.toContain('handler broke');
    expect(reported.map((r) => r.requestId)).toEqual(['req-rpc-0001']);
    expect(reported[0]?.error).toBeInstanceOf(Error);
    expect(String((reported[0]?.error as Error | undefined)?.message)).toBe('handler broke');

    // A contract error is an answer, not a failure: not reported.
    mode = 'not_found';
    expect((await call()).status).toBe(404);
    mode = 'answer';
    expect((await call()).status).toBe(200);
    expect(reported).toHaveLength(1);

    // A reporter that fails changes no answer.
    mode = 'throw';
    const failing = testApp({
      router: router as never,
      reportError: () => {
        throw new Error('reporter down');
      },
    });
    const res = await failing.fetch(
      new Request(`https://${tenant.host}/api/rpc/branding/get`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(res.status).toBe(500);
  });

  it('a request id that is not well formed is replaced', async () => {
    const res = await testApp().fetch(
      new Request('https://x.erp.test/api/health', { headers: { 'x-request-id': 'a b<' } }),
    );
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('Sentry reporting (item 1)', () => {
  it('sends nothing without SENTRY_DSN', async () => {
    vi.stubEnv('SENTRY_DSN', '');
    const send = vi.fn();
    vi.stubGlobal('fetch', send);
    await reportError(new Error('x'), { requestId: 'r' });
    expect(send).not.toHaveBeenCalled();
  });

  it('posts an event envelope when SENTRY_DSN is set', async () => {
    const dsn = 'https://publickey@o1.ingest.example/4242';
    vi.stubEnv('SENTRY_DSN', dsn);
    const send = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', send);
    await reportError(new Error('it broke'), { requestId: 'req-1' });
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://o1.ingest.example/api/4242/envelope/?sentry_key=publickey&sentry_version=7',
    );
    expect(String(init.body)).toContain('it broke');
  });

  it('reads the envelope address of a DSN, and refuses a malformed one', () => {
    expect(envelopeUrl('https://k@h.example/7')?.url).toBe(
      'https://h.example/api/7/envelope/?sentry_key=k&sentry_version=7',
    );
    expect(envelopeUrl('not a dsn')).toBeNull();
    expect(envelopeUrl('https://h.example/7')).toBeNull();
    expect(envelopeOf('plain', 'r', 'https://k@h.example/7').split('\n')).toHaveLength(3);
  });
});
