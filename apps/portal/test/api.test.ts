// The client of the portal's API (QU23.6), with the real oRPC client and `fetch` answered here: a
// read refused for the rate is tried again after the seconds the refusal names, twice at most, a
// write never, and a query client of its own (as the page runtime has) changes nothing of it; what a
// refusal means for the page is one event; a link's client says nothing about the session; and what
// bootstrap answers is taken apart.
import { portalContract } from '@erp/api-contract';
import { QueryClient } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, BOOTSTRAP, refusal, stubFetch } from './support';

type Api = typeof import('../src/api');
let api: Api;
let reply: (request: Request) => Response | Promise<Response>;
let requests: Request[];
/** Every app event since the test began. */
let seen: [string, unknown][];
const stops: (() => void)[] = [];

beforeAll(async () => {
  requests = stubFetch((request) => reply(request));
  api = await import('../src/api');
  for (const name of ['unauthenticated', 'gone', 'slow', 'refused', 'refresh-required'] as const)
    stops.push(api.onAppEvent(name, (detail) => seen.push([name, detail ?? null])));
}, 60_000);
afterAll(() => {
  for (const stop of stops) stop();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.useFakeTimers();
  requests.length = 0;
  seen = [];
});
afterEach(() => {
  vi.useRealTimers();
});

const ID = '0190a000-0000-7000-8000-000000000001';
const busy = (retryAfterSeconds?: number) =>
  refusal(429, 'RATE_LIMITED', retryAfterSeconds === undefined ? undefined : { retryAfterSeconds });
/** The outcome of a call: what it answered, or the code (or name) of its error. */
const outcome = (call: Promise<unknown>): Promise<unknown> =>
  call.catch((error: unknown) => api.errorCode(error) ?? (error as Error).name);
/** Lets `ms` pass and what follows from it happen. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const read = (client = api.portalApi) => client.portal.records.labels({ typeId: ID, ids: [ID] });

const WRITES: Record<string, () => Promise<unknown>> = {
  'portal.records.create': () => api.portalApi.portal.records.create({ typeId: ID, values: {} }),
  'portal.records.update': () =>
    api.portalApi.portal.records.update({ typeId: ID, id: ID, version: 1, patch: {} } as never),
  'portal.records.remove': () =>
    api.portalApi.portal.records.remove({ typeId: ID, id: ID, version: 1 } as never),
  'portal.profileSet': () => api.portalApi.portal.profileSet({ name: 'Anna' }),
};

describe('a read refused for the rate', () => {
  it('is tried after the 2 s the refusal names, and its answer is given', async () => {
    reply = () => (requests.length === 1 ? busy(2) : answer({ [ID]: 'Quote 1' }));
    const call = outcome(read());
    await pass(1999);
    expect(requests).toHaveLength(1);
    await pass(1);
    expect(requests).toHaveLength(2);
    await expect(call).resolves.toEqual({ [ID]: 'Quote 1' });
    expect(seen).toEqual([]);
  });

  it('is tried at most twice more; then the page hears of it once', async () => {
    reply = () => refusal(429, 'TENANT_BUSY', { retryAfterSeconds: 2 });
    const call = outcome(read());
    await pass(3999);
    expect(requests).toHaveLength(2);
    expect(seen).toEqual([]);
    await pass(1);
    expect(requests).toHaveLength(3);
    await expect(call).resolves.toBe('TENANT_BUSY');
    await pass(600_000);
    expect(requests).toHaveLength(3);
    expect(seen).toEqual([['refused', 'busy']]);
  });

  it.each([
    [undefined, 1000],
    [0, 1000],
    [3600, 60_000],
  ])('named %s s, waits %i ms', async (seconds, ms) => {
    reply = () => (requests.length === 1 ? busy(seconds) : answer({}));
    const call = outcome(read());
    await pass(ms - 1);
    expect(requests).toHaveLength(1);
    await pass(1);
    expect(requests).toHaveLength(2);
    await expect(call).resolves.toEqual({});
  });

  it('is not tried more often for a query client of its own', async () => {
    reply = () => busy(1);
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    for (const client of [queries, api.queryClient]) {
      requests.length = 0;
      const call = outcome(client.fetchQuery({ queryKey: ['x'], queryFn: () => read() }));
      await pass(60_000);
      await expect(call).resolves.toBe('RATE_LIMITED');
      expect(requests).toHaveLength(3);
      client.clear();
    }
  });

  it('ends at once, without a word, when it is given up while it waits', async () => {
    reply = () => busy(30);
    const stop = new AbortController();
    const call = outcome(api.portalApi.portal.me(undefined, { signal: stop.signal }));
    await pass(5000);
    expect(seen).toEqual([['slow', true]]);
    stop.abort();
    await expect(call).resolves.toBe('AbortError');
    await pass(120_000);
    expect(requests).toHaveLength(1);
    expect(seen).toEqual([
      ['slow', true],
      ['slow', false],
    ]);
  });

  it.each(['NOT_FOUND', 'FORBIDDEN', 'CONFLICT', 'SERVICE_UNAVAILABLE', 'TENANT_MOVING'])(
    'refused with %s is not tried again',
    async (code) => {
      reply = () => refusal(400, code, { retryAfterSeconds: 1 });
      const call = outcome(read());
      await pass(60_000);
      await expect(call).resolves.toBe(code);
      expect(requests).toHaveLength(1);
    },
  );
});

describe('a browser without `AbortSignal.any`', () => {
  it('reads, and gives up what waits when the person goes or the caller does', async () => {
    const own = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
    // Laid over it: the test environment inherits it, so taking it away would leave it there.
    Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined });
    expect(AbortSignal.any).toBeUndefined();
    try {
      reply = () => answer({ [ID]: 'Quote 1' });
      await expect(outcome(read())).resolves.toEqual({ [ID]: 'Quote 1' });
      reply = () => busy(2);
      const waits = outcome(read());
      await pass(1000);
      api.endTenure();
      await expect(waits).resolves.toBe('AbortError');
      const caller = new AbortController();
      const given = outcome(
        api.portalApi.portal.records.labels({ typeId: ID, ids: [ID] }, { signal: caller.signal }),
      );
      await pass(1000);
      caller.abort();
      await expect(given).resolves.toBe('AbortError');
      await pass(60_000);
      expect(requests).toHaveLength(3);
      expect(seen).toEqual([]);
    } finally {
      if (own) Object.defineProperty(AbortSignal, 'any', own);
      else Reflect.deleteProperty(AbortSignal, 'any');
    }
  });
});

describe('a write', () => {
  it('is what the contract says changes something', () => {
    const changing: string[] = [];
    const walk = (node: object, path: string[]) => {
      const meta = (node as { '~orpc'?: { meta?: { effect?: string } } })['~orpc']?.meta;
      if (meta?.effect === 'change') changing.push(path.join('.'));
      if (!meta) for (const [key, next] of Object.entries(node)) walk(next, [...path, key]);
    };
    walk(portalContract, []);
    expect(changing.sort()).toEqual([...api.PORTAL_WRITES].sort());
    expect(Object.keys(WRITES).sort()).toEqual([...api.PORTAL_WRITES].sort());
  });

  it.each(Object.keys(WRITES))('%s is never tried again', async (name) => {
    reply = () => busy(1);
    const call = outcome((WRITES[name] as () => Promise<unknown>)());
    await pass(600_000);
    await expect(call).resolves.toBe('RATE_LIMITED');
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]?.url ?? '').pathname).toBe(`/api/rpc/${name.replaceAll('.', '/')}`);
    expect(seen).toEqual([['refused', 'busy']]);
  });

  it.each([
    ['TENANT_READ_ONLY', 'readOnly'],
    ['QUOTA_EXCEEDED', 'full'],
    ['SERVICE_UNAVAILABLE', 'unavailable'],
    ['TENANT_MOVING', 'unavailable'],
  ])('refused with %s raises `refused` with its kind', async (code, kind) => {
    reply = () => refusal(400, code);
    await expect(outcome(api.portalApi.portal.profileSet({ name: 'Anna' }))).resolves.toBe(code);
    expect(seen).toEqual([['refused', kind]]);
  });
});

describe('the quiet line', () => {
  it('begins when the first read has waited 4 s and ends with the last answer', async () => {
    let open = false;
    reply = () => (open ? answer({}) : busy(10));
    const first = outcome(read());
    await pass(1000);
    const second = outcome(read());
    await pass(2999);
    expect(seen).toEqual([]);
    await pass(1);
    expect(seen).toEqual([['slow', true]]);
    open = true;
    await pass(6000);
    await first;
    expect(seen).toEqual([['slow', true]]);
    await pass(1000);
    await second;
    expect(seen).toEqual([
      ['slow', true],
      ['slow', false],
    ]);
  });

  it('is not there for a short wait', async () => {
    reply = () => (requests.length < 3 ? busy(3) : answer({}));
    const call = outcome(read());
    await pass(60_000);
    await call;
    expect(requests).toHaveLength(3);
    expect(seen).toEqual([]);
  });
});

describe('what an answer means for the page', () => {
  const link = () => api.createPortalClient({ link: () => 'the-token' });

  it('raises `gone` for `portal.me` and `portal.config` of the session, not there or shut', async () => {
    for (const code of ['NOT_FOUND', 'TENANT_LOCKED']) {
      reply = () => refusal(404, code);
      for (const call of [() => api.portalApi.portal.me(), () => api.portalApi.portal.config()]) {
        seen = [];
        await outcome(call());
        expect(seen).toEqual([['gone', null]]);
      }
      seen = [];
      await outcome(read());
      await outcome(link().portal.me());
      await outcome(link().portal.config());
      expect(seen).toEqual([]);
    }
  });

  it('raises `unauthenticated` for the session, never for a link', async () => {
    reply = () => refusal(401, 'UNAUTHENTICATED');
    await outcome(link().portal.me());
    expect(seen).toEqual([]);
    await outcome(read());
    expect(seen).toEqual([['unauthenticated', null]]);
  });

  it('raises `refresh-required` for an old build and a chunk that is gone', async () => {
    reply = () => refusal(426, 'REFRESH_REQUIRED', { minBuild: 'x' });
    await outcome(read());
    await outcome(api.bootstrap());
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(seen).toEqual(Array(3).fill(['refresh-required', null]));
  });

  it('sends the build id to its own address, and a token only from a client made with one', async () => {
    reply = () => answer({});
    await read();
    await read(link());
    const [plain, linked] = requests;
    expect(new URL(plain?.url ?? '').origin).toBe(window.location.origin);
    expect(plain?.headers.get('x-build-id')).toBe('build-test');
    expect(plain?.headers.has('x-portal-link')).toBe(false);
    expect(linked?.headers.get('x-portal-link')).toBe('the-token');
  });
});

describe('bootstrap', () => {
  const asked = (body: object) => {
    reply = () => Response.json({ ...BOOTSTRAP, ...body });
    return api.bootstrap();
  };

  it('gives what the portal answers', async () => {
    const all = {
      name: 'Acme',
      title: { en: 'Help centre' },
      logoUrl: '/api/portal/logo',
      colors: { primary: '#123456', accent: '#abc' },
      design: 'compact-dark-topbar',
      mode: 'light',
      remember: false,
      locked: true,
    };
    await expect(asked(all)).resolves.toEqual(all);
  });

  it('leaves out a hostile colour, an unknown pack and mode, and a logo of another place', async () => {
    const answered = await asked({
      title: { en: ' ' },
      logoUrl: 'https://elsewhere.example/logo.png',
      colors: { primary: 'red;background:url(//x)', accent: 'var(--x)', other: '#123456' },
      design: '__proto__',
      mode: 'sepia',
    });
    expect(answered).toEqual({
      name: 'Acme Trading',
      title: null,
      logoUrl: null,
      colors: {},
      mode: null,
      remember: true,
      locked: false,
    });
  });

  it('is null without a portal, and fails for every other answer and for none', async () => {
    reply = () => refusal(404, 'NOT_FOUND');
    await expect(api.bootstrap()).resolves.toBeNull();
    const failing: (() => Response)[] = [
      () => busy(1),
      () => refusal(503, 'SERVICE_UNAVAILABLE'),
      () => new Response('<!doctype html>', { status: 200 }),
      () => Response.json({}),
      () => {
        throw new TypeError('no network');
      },
    ];
    for (const fails of failing) {
      requests.length = 0;
      reply = fails;
      const call = outcome(api.bootstrap());
      await pass(60_000);
      expect(['Error', 'TypeError', 'SyntaxError']).toContain(await call);
      expect(requests).toHaveLength(1);
    }
    expect(seen).toEqual([]);
  });
});
