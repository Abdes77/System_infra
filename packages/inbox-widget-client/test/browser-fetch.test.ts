// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { WidgetRequestInit } from '../src/ports.ts';
import { browserFetch, createFakeWidgetServer, type Handle } from '../src/testing/index.ts';
import { MESSAGES_PATH, SESSION_PATH } from '../src/wire.ts';

const api = 'https://api.example.com';
const site = 'https://shop.example.com';
const url = `${api}/thing`;

function init(extra: Partial<WidgetRequestInit> = {}): WidgetRequestInit {
  return {
    method: 'GET',
    headers: {},
    credentials: 'omit',
    mode: 'cors',
    redirect: 'error',
    cache: 'no-store',
    signal: new AbortController().signal,
    ...extra,
  };
}

const auth = () => init({ headers: { authorization: 'Bearer a.b' } });

/** A server that allows `authorization` and `content-type` and answers `headers`. */
function server(headers: Record<string, string> = {}, status = 200, origin = site) {
  const calls: Request[] = [];
  const handle: Handle = async (request) => {
    calls.push(request);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': request.headers.get('origin') ?? '',
          'access-control-allow-methods': 'GET,POST,OPTIONS',
          'access-control-allow-headers': 'authorization,content-type',
        },
      });
    }
    return new Response('{"a":1}', {
      status,
      headers: { 'access-control-allow-origin': origin, ...headers },
    });
  };
  return { handle, calls };
}

describe('browserFetch', () => {
  it('browser: sets Origin across origins, on a GET and a POST', async () => {
    const s = server();
    const send = browserFetch(s.handle, { origin: site });
    await send(url, init());
    await send(url, init({ method: 'POST', body: '{}' }));
    expect(s.calls.map((c) => c.headers.get('origin'))).toEqual([site, site]);
  });

  it('browser: leaves Origin out on a same-origin GET only', async () => {
    const s = server();
    const send = browserFetch(s.handle, { origin: api });
    await send(url, init({ headers: { origin: 'https://lie.example' } }));
    await send(url, init({ method: 'POST', body: '{}' }));
    expect(s.calls.map((c) => c.headers.get('origin'))).toEqual([null, api]);
  });

  it.each([
    ['another origin', 'https://other.example.com'],
    ['a star', '*'],
    ['nothing', ''],
  ])('browser: a TypeError when the answer allows %s', async (_name, allowed) => {
    const s = server({}, 200, allowed);
    const send = browserFetch(s.handle, { origin: site });
    await expect(send(url, init())).rejects.toThrow(TypeError);
  });

  it('browser: a same-origin answer needs no CORS header', async () => {
    const s = server({ 'x-secret': 'seen' }, 401, '');
    const answer = await browserFetch(s.handle, { origin: api })(url, init());
    expect([answer.status, answer.headers.get('x-secret')]).toEqual([401, 'seen']);
  });

  it('browser: hides headers that are neither safelisted nor exposed', async () => {
    const s = server({
      'retry-after': '5',
      'x-secret': 'hidden',
      'content-type': 'application/json',
      'access-control-expose-headers': 'retry-after',
    });
    const answer = await browserFetch(s.handle, { origin: site })(url, init());
    expect(answer.headers.get('Retry-After')).toBe('5');
    expect(answer.headers.get('content-type')).toBe('application/json');
    expect(answer.headers.get('x-secret')).toBeNull();
    expect(answer.headers.get('access-control-allow-origin')).toBeNull();
    expect(await answer.json()).toEqual({ a: 1 });
  });

  it('browser: hides retry-after when it is not exposed', async () => {
    const s = server({ 'retry-after': '5' }, 429);
    const answer = await browserFetch(s.handle, { origin: site })(url, init());
    expect(answer.headers.get('retry-after')).toBeNull();
  });

  it('browser: honours the signal before, during and after the call', async () => {
    const s = server();
    const send = browserFetch(s.handle, { origin: site });
    const before = new AbortController();
    before.abort();
    await expect(send(url, init({ signal: before.signal }))).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(s.calls).toHaveLength(0);

    const during = new AbortController();
    const never = browserFetch(() => new Promise<Response>(() => {}), { origin: site });
    const call = never(url, init({ signal: during.signal }));
    during.abort();
    await expect(call).rejects.toMatchObject({ name: 'AbortError' });

    const after = new AbortController();
    const answer = await send(url, init({ signal: after.signal }));
    after.abort();
    await expect(answer.json()).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('browser: refuses credentials other than omit', async () => {
    const s = server();
    const send = browserFetch(s.handle, { origin: site });
    const wrong = { ...init(), credentials: 'include' } as unknown as WidgetRequestInit;
    await expect(send(url, wrong)).rejects.toThrow(TypeError);
    expect(s.calls).toHaveLength(0);
  });

  it.each([301, 302, 303, 307, 308])('browser: refuses a redirect (%i)', async (status) => {
    const s = server({ location: 'https://elsewhere.example' }, status);
    const send = browserFetch(s.handle, { origin: site });
    await expect(send(url, init())).rejects.toThrow(TypeError);
  });

  it('browser: refuses a request header the preflight does not allow', async () => {
    const s = server();
    const send = browserFetch(s.handle, { origin: site });
    const extra = init({ headers: { authorization: 'Bearer a.b', 'x-extra': '1' } });
    await expect(send(url, extra)).rejects.toThrow(TypeError);
    expect(s.calls.map((c) => c.method)).toEqual(['OPTIONS']);
    expect(s.calls[0]?.headers.get('access-control-request-headers')).toBe('authorization,x-extra');
  });

  it('browser: a preflight that is refused stops the call and is asked again', async () => {
    let calls = 0;
    const send = browserFetch(
      async () => {
        calls++;
        return new Response(null, { status: 429 });
      },
      { origin: site },
    );
    await expect(send(url, auth())).rejects.toThrow(TypeError);
    await expect(send(url, auth())).rejects.toThrow(TypeError);
    expect(calls).toBe(2);
  });

  it('browser: asks the preflight once per path and page', async () => {
    const s = server();
    const first = browserFetch(s.handle, { origin: site });
    await first(url, auth());
    await first(`${url}?after=1`, auth());
    await first(`${api}/other`, auth());
    const asked = () => s.calls.filter((c) => c.method === 'OPTIONS').length;
    expect(asked()).toBe(2);
    const second = browserFetch(s.handle, { origin: site });
    await second(url, auth());
    expect(asked()).toBe(3);
  });

  it('browser: puts the address on every call, the preflight included', async () => {
    const s = server();
    const send = browserFetch(s.handle, { origin: site, address: '10.1.2.3' });
    await send(url, auth());
    expect(s.calls.map((c) => [c.method, c.headers.get('x-forwarded-for')])).toEqual([
      ['OPTIONS', '10.1.2.3'],
      ['GET', '10.1.2.3'],
    ]);
  });

  it("browser: against the fake, the limiter counts a page's preflights and calls", async () => {
    const fake = createFakeWidgetServer({ now: () => 0 });
    const page = () => browserFetch(fake.handle, { origin: fake.site, address: '10.9.9.9' });
    const start = init({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: fake.key }),
    });
    for (let i = 0; i < 10; i++) {
      expect((await page()(`${fake.base}${SESSION_PATH}`, start)).status).toBe(200);
    }
    await expect(page()(`${fake.base}${SESSION_PATH}`, start)).rejects.toThrow(TypeError);
    expect(fake.calls).toHaveLength(21);
  });

  it('browser: against the fake, a refusal is a TypeError across origins', async () => {
    const fake = createFakeWidgetServer();
    const send = browserFetch(fake.handle, { origin: fake.site });
    await expect(send(`${fake.base}${MESSAGES_PATH}`, auth())).rejects.toThrow(TypeError);
  });
});
