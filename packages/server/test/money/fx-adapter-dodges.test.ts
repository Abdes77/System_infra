// The rate adapter's download (T14RS05 hardening): the dodges of the size limit and of the
// same-origin redirect rule that fx-adapter.test.ts does not try. A fake fetch; no network.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type FxAdapter, fxAdapter } from '../../src/adapters/index.ts';

const DAILY = readFileSync(join(import.meta.dirname, 'fixtures', 'eurofxref-daily.xml'), 'utf8');
const START = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

function fakeFetch(answer: (url: string) => Response) {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push(url);
    return answer(url);
  }) as typeof fetch;
  return { fn, calls };
}

const ecb = (fetch: typeof globalThis.fetch, maxBytes?: number): FxAdapter => {
  const adapter = fxAdapter({ FX_SOURCE: 'ecb' }, { fetch, maxBytes });
  if (!adapter) throw new Error('expected an adapter');
  return adapter;
};

const redirect = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });

describe('fx adapter: the size limit cannot be dodged', () => {
  it('counts the bytes when content-length claims less than is sent', async () => {
    const body = 'x'.repeat(4096);
    const { fn } = fakeFetch(
      () => new Response(body, { status: 200, headers: { 'content-length': '10' } }),
    );
    await expect(ecb(fn, 1024).latest()).rejects.toThrow(/larger than 1024 bytes/);
  });

  it.each(['abc', '-1', ''])('counts the bytes when content-length is %j', async (length) => {
    const { fn } = fakeFetch(
      () => new Response('x'.repeat(4096), { status: 200, headers: { 'content-length': length } }),
    );
    await expect(ecb(fn, 1024).latest()).rejects.toThrow(/larger than 1024 bytes/);
  });
});

describe('fx adapter: redirects stay on the same origin', () => {
  it.each([
    ['a protocol-relative location', '//evil.example.test/eurofxref-daily.xml'],
    ['backslashes for slashes', '\\\\evil.example.test\\eurofxref-daily.xml'],
    ['the host as user info', 'https://www.ecb.europa.eu@evil.example.test/eurofxref-daily.xml'],
    ['user info on the same host', 'https://user@www.ecb.europa.eu/eurofxref-daily.xml'],
    ['another scheme', 'ftp://www.ecb.europa.eu/eurofxref-daily.xml'],
    ['a javascript: location', 'javascript:alert(1)'],
    ['a data: location', 'data:text/xml,<x/>'],
    ['a host with a trailing dot', 'https://www.ecb.europa.eu./eurofxref-daily.xml'],
    ['a sibling host', 'https://ecb.europa.eu/eurofxref-daily.xml'],
  ])('refuses %s', async (_name, location) => {
    const { fn, calls } = fakeFetch((url) =>
      url === START ? redirect(location) : new Response(DAILY),
    );
    await expect(ecb(fn).latest()).rejects.toThrow(/redirect/);
    expect(calls).toEqual([START]);
  });

  it('follows the same origin written with capitals and the default port', async () => {
    const { fn, calls } = fakeFetch((url) =>
      url === START
        ? redirect('HTTPS://WWW.ECB.EUROPA.EU:443/moved/daily.xml', 308)
        : new Response(DAILY),
    );
    expect(await ecb(fn).latest()).toHaveLength(1);
    expect(calls).toEqual([START, 'https://www.ecb.europa.eu/moved/daily.xml']);
  });

  it.each([300, 304])('follows no %i answer: it is refused', async (status) => {
    const { fn, calls } = fakeFetch(
      () => new Response(null, { status, headers: { location: '/moved/daily.xml' } }),
    );
    await expect(ecb(fn).latest()).rejects.toThrow(new RegExp(`answered ${status}`));
    expect(calls).toEqual([START]);
  });

  it('never shows user info, a query or the body in its errors', async () => {
    const { fn } = fakeFetch(() => new Response('secret body', { status: 500 }));
    const adapter = fxAdapter(
      { FX_SOURCE: 'ecb', FX_ECB_URL: 'https://u:p4ss@rates.example.test/x/?token=t0k' },
      { fetch: fn },
    );
    const error = await adapter?.latest().catch((e: unknown) => e);
    expect(String(error)).toMatch(/answered 500/);
    expect(String(error)).not.toMatch(/p4ss|t0k|secret body|u:/);
  });
});
