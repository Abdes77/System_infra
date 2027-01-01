// The one client of Neon's API (`@erp/db/neon-api`, TS6BS03) with an injected `fetch`: what a call
// sends and where, its bounds and refusals, that no error carries the key, a URL or a body, the
// API base, the endpoint host rule, the paged list and the bounded wait. No hosted call is made.
import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NEON_API_URL,
  NEON_ID,
  NeonApiError,
  type NeonClientOptions,
  neonClient,
  neonEndpointHost,
  neonPages,
  neonUntil,
} from '../../src/hosts/neon-api.ts';

const KEY = 'neon-test-key-SECRET-0123456789';
const MARKER = 'RECORDED-SECRET-BODY';
const ENDPOINT_HOST = 'ep-calm-river-d4e5f6.eu-central-1.aws.neon.tech';

afterEach(() => {
  vi.unstubAllEnvs();
});

interface Sent {
  url: string;
  init: RequestInit;
}

/** A `fetch` that answers from `answer` and records what it was given. */
function fakeFetch(answer: (sent: Sent) => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    sent.push(call);
    return answer(call);
  }) as typeof fetch;
  return { fetch: fetchFn, sent };
}

const client = (fetchFn: typeof fetch, more: Partial<NeonClientOptions> = {}) =>
  neonClient({ apiKey: KEY, fetch: fetchFn, ...more });

/** The `NeonApiError` of `run`, checked to say nothing of the key, a URL or a body. */
async function refusal(run: () => unknown): Promise<NeonApiError> {
  let error: unknown = null;
  try {
    await run();
  } catch (e) {
    error = e;
  }
  if (!(error instanceof NeonApiError)) throw new Error('not refused with a NeonApiError');
  expect(error.cause).toBeUndefined();
  for (const text of [error.message, inspect(error)]) {
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(MARKER);
  }
  // A stack names source files, so only the message is searched for a URL.
  expect(error.message).not.toMatch(/https?:|neon\.tech|example/);
  expect(String(error.stack)).not.toMatch(/https?:|console\.neon\.tech|example\.test/);
  return error;
}

describe('a call', () => {
  it('sends the method, the key in the Authorization header only, and no redirect', async () => {
    const f = fakeFetch(() => Response.json({ project: { id: 'p1' } }));
    const answer = await client(f.fetch).call('GET', 'projects/p1', 'get project');
    expect(answer).toEqual({ status: 200, json: { project: { id: 'p1' } } });
    expect(f.sent).toHaveLength(1);
    const { url, init } = f.sent[0] as Sent;
    expect(url).toBe(`${NEON_API_URL}/projects/p1`);
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}`, Accept: 'application/json' });
  });

  it('sends a body as JSON, and trims the key', async () => {
    const f = fakeFetch(() => Response.json({}, { status: 201 }));
    const c = client(f.fetch, { apiKey: ` ${KEY}\n` });
    const body = { project: { name: 'erp-a' } };
    expect((await c.call('POST', 'projects', 'create project', body)).status).toBe(201);
    const { init } = f.sent[0] as Sent;
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual(body);
    expect(init.headers).toEqual({
      Authorization: `Bearer ${KEY}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
  });

  it('refuses a path that leads to another origin, or to no URL, before any request', async () => {
    const f = fakeFetch(() => Response.json({}));
    for (const path of [
      'https://evil.example.test/projects',
      '//evil.example.test/projects',
      'http://console.neon.tech/api/v2/projects',
      'https://[example.test',
    ]) {
      const error = await refusal(() => client(f.fetch).call('GET', path, 'get project'));
      expect([error.kind, error.message], path).toEqual(['failed', 'Neon get project: no answer']);
    }
    expect(f.sent).toHaveLength(0);
  });

  it('ends at a redirect without following it', async () => {
    const f = fakeFetch(({ init }) => {
      // What the platform's fetch does with a 302 and `redirect: 'error'`.
      if (init.redirect === 'error') throw new TypeError('redirect to https://evil.example.test');
      return Response.json({});
    });
    const error = await refusal(() => client(f.fetch).call('GET', 'projects', 'list projects'));
    expect([error.kind, error.status]).toEqual(['failed', undefined]);
    expect(f.sent).toHaveLength(1);
  });

  it('is bounded while the answer is awaited', async () => {
    const f = fakeFetch(
      ({ init }) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const c = client(f.fetch, { callTimeoutMs: 20 });
    const error = await refusal(() => c.call('GET', 'projects', 'list projects'));
    expect([error.kind, error.message]).toEqual(['failed', 'Neon list projects: no answer']);
  });

  it('is bounded while the body stalls', async () => {
    const f = fakeFetch(({ init }) => {
      // As the platform's fetch: the signal of the request also ends the reading of its body.
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`{"a":"${MARKER}`));
          init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
        },
      });
      return new Response(body, { status: 200 });
    });
    const c = client(f.fetch, { callTimeoutMs: 20 });
    const error = await refusal(() => c.call('GET', 'projects', 'list projects'));
    expect([error.kind, error.status]).toEqual(['failed', 200]);
  });

  it('says the status of a refused answer and nothing of its body', async () => {
    const f = fakeFetch(() => Response.json({ message: `${MARKER} ${KEY}` }, { status: 422 }));
    const error = await refusal(() =>
      client(f.fetch).call('POST', 'projects', 'create project', { secret: MARKER }, [404]),
    );
    expect([error.kind, error.status]).toEqual(['failed', 422]);
    expect(error.message).toBe('Neon create project: HTTP 422');
  });

  it('answers an accepted status and 204 without reading a body', async () => {
    const f = fakeFetch(({ init }) =>
      init.method === 'DELETE'
        ? Response.json({ message: MARKER }, { status: 404 })
        : new Response(null, { status: 204 }),
    );
    const c = client(f.fetch);
    expect(await c.call('DELETE', 'projects/p1', 'delete project', undefined, [404, 423])).toEqual({
      status: 404,
      json: null,
    });
    expect(await c.call('GET', 'projects/p1', 'get project')).toEqual({ status: 204, json: null });
  });

  it('fails for an answer that is not JSON', async () => {
    const f = fakeFetch(() => new Response(`<html>${MARKER}</html>`, { status: 200 }));
    const error = await refusal(() => client(f.fetch).call('GET', 'projects', 'list projects'));
    expect([error.kind, error.status]).toEqual(['failed', 200]);
    expect(error.message).toBe('Neon list projects: HTTP 200, no JSON');
  });

  it('says nothing of a network error', async () => {
    const f = fakeFetch(() => {
      throw new Error(`connect ECONNREFUSED ${NEON_API_URL} ${KEY}`);
    });
    const error = await refusal(() => client(f.fetch).call('GET', 'projects', 'list projects'));
    expect(error.message).toBe('Neon list projects: no answer');
  });
});

describe('the key and the API base', () => {
  it('refuses an empty key and every base but https or a loopback stand-in', async () => {
    const f = fakeFetch(() => Response.json({}));
    expect((await refusal(() => client(f.fetch, { apiKey: ' ' }))).message).toBe(
      'NEON_API_KEY is not set',
    );
    const refusedBases: [string, string][] = [
      ['not a url', 'NEON_API_URL is not a URL'],
      ['http://console.neon.tech/api/v2', 'NEON_API_URL is not an https URL'],
      ['http://127.0.0.1.example.test/api/v2', 'NEON_API_URL is not an https URL'],
      ['ftp://localhost/api/v2', 'NEON_API_URL is not an https URL'],
      ...[
        `https://${MARKER}@neon.example.test/api/v2`,
        `https://user:${MARKER}@neon.example.test/api/v2`,
        `https://neon.example.test/api/v2?key=${MARKER}`,
        `https://neon.example.test/api/v2#${MARKER}`,
        `http://user:${MARKER}@localhost:1/api/v2`,
      ].map((url): [string, string] => [
        url,
        'NEON_API_URL holds credentials, a query or a fragment',
      ]),
    ];
    for (const [apiUrl, message] of refusedBases) {
      const error = await refusal(() => client(f.fetch, { apiUrl }));
      expect([error.kind, error.message], apiUrl).toEqual(['config', message]);
    }
    expect(f.sent).toHaveLength(0);
  });

  it('is local for http on the loopback host only, and calls the given base', async () => {
    const f = fakeFetch(() => Response.json({}));
    const local = (apiUrl?: string) => client(f.fetch, { apiUrl }).local;
    expect(['http://localhost:4010/api/v2', 'http://127.0.0.1:4010/api/v2'].map(local)).toEqual([
      true,
      true,
    ]);
    expect(
      [undefined, ' ', 'https://neon.example.test/api/v2', 'https://localhost/api/v2'].map(local),
    ).toEqual([false, false, false, false]);
    for (const apiUrl of ['http://127.0.0.1:4010/api/v2', 'http://127.0.0.1:4010/api/v2/']) {
      await client(f.fetch, { apiUrl }).call('GET', 'projects?limit=1', 'list projects');
      expect(f.sent.at(-1)?.url).toBe('http://127.0.0.1:4010/api/v2/projects?limit=1');
    }
  });
});

describe('neonEndpointHost', () => {
  it('answers a Neon endpoint host in lower case and refuses every other, local or not', () => {
    expect(neonEndpointHost(ENDPOINT_HOST)).toBe(ENDPOINT_HOST);
    expect(neonEndpointHost(ENDPOINT_HOST.toUpperCase(), true)).toBe(ENDPOINT_HOST);
    for (const host of [
      'neon.tech',
      '.neon.tech',
      'evilneon.tech',
      'neon.tech.evil.example',
      'db.evil.example',
      `${ENDPOINT_HOST}:5432`,
      `user@${ENDPOINT_HOST}`,
      `evil.example/${ENDPOINT_HOST}`,
      '',
      null,
      undefined,
      7,
      [ENDPOINT_HOST],
    ]) {
      expect(neonEndpointHost(host), String(host)).toBeNull();
      expect(neonEndpointHost(host, true), String(host)).toBeNull();
    }
  });

  it('answers a loopback host for a local client outside production only', () => {
    for (const host of ['localhost', '127.0.0.1']) {
      expect(neonEndpointHost(host)).toBeNull();
      expect(neonEndpointHost(host, true)).toBe(host);
      for (const name of ['NODE_ENV', 'APP_ENV', 'VERCEL_ENV']) {
        vi.stubEnv(name, ' Production ');
        expect(neonEndpointHost(host, true), name).toBeNull();
        expect(neonEndpointHost(ENDPOINT_HOST), name).toBe(ENDPOINT_HOST);
        vi.unstubAllEnvs();
      }
    }
  });

  it('has an id pattern that keeps a path inside its place', () => {
    expect(NEON_ID.test('restless-cell-39913324')).toBe(true);
    for (const id of ['', '../x', 'a/b', 'A', 'a?b', 'a'.repeat(61)]) {
      expect(NEON_ID.test(id), id).toBe(false);
    }
  });
});

describe('neonPages', () => {
  type Pagination = { next?: string; cursor?: string };

  /** Reads the names of `pages` (by cursor) with the cursor called `name`. */
  async function read(
    name: 'next' | 'cursor',
    pages: Record<string, { items: string[]; pagination?: Pagination }>,
  ) {
    const f = fakeFetch(({ url }) =>
      Response.json(pages[new URL(url).searchParams.get('cursor') ?? ''] ?? null),
    );
    const items = await neonPages(
      client(f.fetch),
      'projects',
      { search: 'erp-', limit: '2' },
      'list projects',
      (json) => {
        const page = json as { items: string[]; pagination?: Pagination };
        return { items: page.items, next: page.pagination?.[name] };
      },
    );
    return { items, queries: f.sent.map((s) => new URL(s.url).search) };
  }

  it('reads every page with either name of the cursor', async () => {
    for (const name of ['next', 'cursor'] as const) {
      expect(
        await read(name, {
          '': { items: ['a', 'b'], pagination: { [name]: 'c 2' } },
          'c 2': { items: ['c'], pagination: {} },
        }),
      ).toEqual({
        items: ['a', 'b', 'c'],
        queries: ['?search=erp-&limit=2', '?search=erp-&limit=2&cursor=c+2'],
      });
    }
  });

  it('ends at a repeated cursor, an empty one and a page without items', async () => {
    const repeated = await read('cursor', {
      '': { items: ['a'], pagination: { cursor: 'x' } },
      x: { items: ['b'], pagination: { cursor: 'x' } },
    });
    expect([repeated.items, repeated.queries.length]).toEqual([['a', 'b'], 2]);
    const empty = await read('next', { '': { items: ['a'], pagination: { next: '' } } });
    expect([empty.items, empty.queries.length]).toEqual([['a'], 1]);
    const noItems = await read('cursor', {
      '': { items: ['a'], pagination: { cursor: 'x' } },
      x: { items: [], pagination: { cursor: 'y' } },
    });
    expect([noItems.items, noItems.queries.length]).toEqual([['a'], 2]);
  });

  it('reads at most 100 pages, and passes on what a call or the reader throws', async () => {
    let page = 0;
    const endless = fakeFetch(() => Response.json({ next: `c${++page}` }));
    const items = await neonPages(client(endless.fetch), 'projects', {}, 'list projects', (j) => ({
      items: [page],
      next: (j as { next: string }).next,
    }));
    expect([items.length, endless.sent.length]).toEqual([100, 100]);

    const down = fakeFetch(() => Response.json({ message: MARKER }, { status: 500 }));
    const list = (f: typeof fetch) =>
      neonPages(client(f), 'projects', {}, 'list projects', () => {
        throw new NeonApiError('failed', 'Neon list projects: no projects');
      });
    expect((await refusal(() => list(down.fetch))).status).toBe(500);
    expect((await refusal(() => list(endless.fetch))).message).toContain('no projects');
  });
});

describe('a paged list that is cut short', () => {
  /** Reads a list whose answers are `pages` in turn, the last one again and again. */
  async function cuts(pages: { items: string[]; cursor?: string }[] | (() => unknown)) {
    let asked = 0;
    const f = fakeFetch(() => {
      const page = typeof pages === 'function' ? pages() : pages[Math.min(asked, pages.length - 1)];
      asked++;
      return Response.json(page);
    });
    const onCut = vi.fn();
    const read = (json: unknown) => {
      const { items, cursor } = json as { items: string[]; cursor?: string };
      return { items, next: cursor };
    };
    const items = await neonPages(client(f.fetch), 'projects', {}, 'list projects', read, onCut);
    return [items.length, asked, onCut.mock.calls.length];
  }

  it('tells the caller when every answer names another cursor', async () => {
    let page = 0;
    expect(await cuts(() => ({ items: ['a'], cursor: `c${++page}` }))).toEqual([100, 100, 1]);
  });

  it('tells it at an empty page with a new cursor and at a page that repeats its cursor', async () => {
    expect(await cuts([{ items: [], cursor: 'x' }])).toEqual([0, 1, 1]);
    expect(await cuts([{ items: ['a'], cursor: 'x' }])).toEqual([2, 2, 1]);
  });

  it('says nothing at the end of a list, also when the empty last page repeats the cursor', async () => {
    expect(await cuts([{ items: ['a'] }])).toEqual([1, 1, 0]);
    expect(await cuts([{ items: [], cursor: '' }])).toEqual([0, 1, 0]);
    const last = { items: [], cursor: 'x' };
    expect(await cuts([{ items: ['a'], cursor: 'x' }, last])).toEqual([1, 2, 0]);
  });
});

describe('neonUntil', () => {
  /** A clock that only `sleep` moves. */
  function waiting(timeoutMs: number) {
    let t = 1_000;
    const slept: number[] = [];
    return {
      slept,
      options: {
        timeoutMs,
        pollMs: 1_000,
        now: () => t,
        sleep: async (ms: number) => {
          slept.push(ms);
          t += ms;
        },
      },
    };
  }

  it('answers the first value, also null or false, sleeping only between two steps', async () => {
    const w = waiting(5_000);
    let steps = 0;
    expect(
      await neonUntil('ready', w.options, async () => (++steps < 3 ? undefined : 'value')),
    ).toBe('value');
    expect([steps, w.slept]).toEqual([3, [1_000, 1_000]]);
    expect(await neonUntil('ready', w.options, async () => null)).toBeNull();
    expect(await neonUntil('ready', w.options, async () => false)).toBe(false);
    expect(w.slept).toHaveLength(2);
  });

  it('ends at its limit after a last step, with its own error or the one it is given', async () => {
    const w = waiting(3_000);
    const step = vi.fn(async () => undefined);
    const error = await refusal(() => neonUntil('project ready', w.options, step));
    expect([error.kind, error.message]).toEqual([
      'failed',
      'Neon project ready: not done within 3 s',
    ]);
    expect([step.mock.calls.length, w.slept.length]).toEqual([4, 3]);

    // A limit of nothing is still one step, and no sleep.
    const none = waiting(0);
    const own = new Error('own');
    await expect(
      neonUntil('x', { ...none.options, onTimeout: () => own }, async () => undefined),
    ).rejects.toBe(own);
    expect(none.slept).toEqual([]);
  });

  it('passes on what a step throws, at once', async () => {
    const w = waiting(3_000);
    const own = new Error('own');
    await expect(neonUntil('x', w.options, () => Promise.reject(own))).rejects.toBe(own);
    expect(w.slept).toEqual([]);
  });
});
