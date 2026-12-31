import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handlesRequest,
  NAVIGATION_FALLBACK_MS,
  navigateWithFallback,
  wholeResponse,
} from '../src/pwa/sw-navigate';

const request = new Request('https://app.test/inbox');
/** What the cache gives: a new response at every look, as the browser's does. */
const given: Response[] = [];
const shellOfCache = () => {
  given.push(new Response('shell', { headers: { 'content-type': 'text/html' } }));
  return given.at(-1);
};
/** The shell, whole and in a response of its own: never the one the cache gave. */
async function expectShell(answer: Response | undefined): Promise<void> {
  expect(given).not.toContain(answer);
  expect(answer?.headers.get('content-type')).toBe('text/html');
  expect(await answer?.clone().text()).toBe('shell');
}

/** A cache storage that holds the shell only in cache `c` under `/index.html`. */
function caches(hasShell: boolean) {
  return {
    open: async (name: string) => ({
      match: async (path: string) =>
        hasShell && name === 'c' && path === '/index.html' ? shellOfCache() : undefined,
    }),
  };
}

function setup(hasShell: boolean) {
  let resolve!: (r: Response) => void;
  let reject!: (e: unknown) => void;
  const network = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const clear = vi.fn((h: unknown) => clearTimeout(h as never));
  const promise = navigateWithFallback(request, {
    fetch: () => network,
    caches: caches(hasShell),
    cacheName: 'c',
    shell: '/index.html',
    clearTimeout: clear,
  });
  return { resolve, reject, promise, clear };
}

describe('navigateWithFallback', () => {
  beforeEach(() => vi.useFakeTimers());
  // No case leaves the 4-second timer behind.
  afterEach(() => {
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('uses the network when it answers at 3.9 s', async () => {
    const t = setup(true);
    await vi.advanceTimersByTimeAsync(3900);
    const net = new Response('net');
    t.resolve(net);
    expect(await t.promise).toBe(net);
    expect(t.clear).toHaveBeenCalled();
  });

  it('answers the shell at 4 s when the network is later (4.1 s)', async () => {
    const t = setup(true);
    let answer: Response | undefined;
    void t.promise.then((r) => {
      answer = r;
    });
    expect(NAVIGATION_FALLBACK_MS).toBe(4000);
    await vi.advanceTimersByTimeAsync(3999);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await expectShell(answer);
    await vi.advanceTimersByTimeAsync(100);
    t.resolve(new Response('late'));
    await expectShell(await t.promise);
    expect(t.clear).toHaveBeenCalled();
  });

  it('drops a late network failure after the shell answered', async () => {
    const t = setup(true);
    await vi.advanceTimersByTimeAsync(NAVIGATION_FALLBACK_MS);
    await expectShell(await t.promise);
    t.reject(new Error('late'));
    await vi.advanceTimersByTimeAsync(100);
  });

  it('keeps the network answer or error when the cache cannot be read', async () => {
    const broken = { open: () => Promise.reject(new Error('cache')) };
    const deps = { caches: broken, cacheName: 'c', shell: '/index.html' };
    const err = new Error('offline');
    await expect(
      navigateWithFallback(request, { ...deps, fetch: () => Promise.reject(err) }),
    ).rejects.toBe(err);
    const net = new Response('net');
    const slow = navigateWithFallback(request, {
      ...deps,
      fetch: () => new Promise((resolve) => setTimeout(() => resolve(net), 5000)),
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await slow).toBe(net);
  });

  it('answers the shell when the network fails at once', async () => {
    const t = setup(true);
    t.reject(new Error('offline'));
    await expectShell(await t.promise);
    expect(t.clear).toHaveBeenCalled();
  });

  it('awaits the network however long when there is no shell', async () => {
    const t = setup(false);
    await vi.advanceTimersByTimeAsync(10_000);
    const net = new Response('net');
    t.resolve(net);
    expect(await t.promise).toBe(net);
    expect(t.clear).toHaveBeenCalled();
  });

  it('rejects when there is no shell and the network fails', async () => {
    const t = setup(false);
    const err = new Error('offline');
    const settled = expect(t.promise).rejects.toBe(err);
    t.reject(err);
    await settled;
    expect(t.clear).toHaveBeenCalled();
  });
});

describe('wholeResponse', () => {
  it('has the bytes, the status and the headers of the cached one, and has read it to the end', async () => {
    const bytes = new Uint8Array([0, 255, 13, 10]);
    const hit = new Response(bytes, {
      status: 203,
      statusText: 'kept',
      headers: { 'content-type': 'text/javascript', 'cache-control': 'max-age=1' },
    });
    const whole = await wholeResponse(hit);
    expect(hit.bodyUsed).toBe(true);
    expect([whole.status, whole.statusText]).toEqual([203, 'kept']);
    expect([...whole.headers]).toEqual([...hit.headers]);
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(bytes);
  });
});

describe('handlesRequest', () => {
  const origin = 'https://app.test';
  const r = (url: string, method = 'GET', mode = 'cors') => ({ url, method, mode });
  it('leaves /api, non-GET and other origins alone', () => {
    expect(handlesRequest(r('https://app.test/api'), origin)).toBeNull();
    expect(handlesRequest(r('https://app.test/api/rpc/x'), origin)).toBeNull();
    expect(handlesRequest(r('https://app.test/inbox', 'POST', 'navigate'), origin)).toBeNull();
    expect(handlesRequest(r('https://other.test/x', 'GET', 'navigate'), origin)).toBeNull();
  });
  it('tells navigations from files', () => {
    expect(handlesRequest(r('https://app.test/inbox', 'GET', 'navigate'), origin)).toBe('navigate');
    expect(handlesRequest(r('https://app.test/assets/a.js'), origin)).toBe('file');
  });
});
