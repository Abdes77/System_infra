// The outbound Worker (docs/design/part-19.md 2.5 and 4.1): a script reaches only its run's API
// host, over https, with no port, no user-info and no IP literal; redirects are not followed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import outbound, { allowed } from '../cloudflare/outbound.mjs';

const API = 'api.host';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('allowed', () => {
  it('passes the api host', () => {
    expect(allowed('https://api.host', API)).toBe(true);
    expect(allowed('https://api.host/api/v1/records?x=1#y', API)).toBe(true);
  });

  it('passes an upper-case host (URL lower-cases hosts)', () => {
    expect(allowed('https://API.HOST/x', API)).toBe(true);
  });

  it.each([
    ['another host', 'https://evil.example/x'],
    ['a sub-domain of the api host', 'https://x.api.host/'],
    ['a host that ends like it', 'https://notapi.host/'],
    ['http:', 'http://api.host/x'],
    ['user-info naming the api host', 'https://api.host@evil.example/'],
    ['user-info before the api host', 'https://evil.example@api.host/'],
    ['a password', 'https://u:p@api.host/'],
    ['a port', 'https://api.host:8443/'],
    ['port 443 written out', 'https://api.host:443/'],
    ['an empty port', 'https://api.host:/'],
    ['an IPv4 literal', 'https://127.0.0.1/'],
    ['an IPv4 literal in hex', 'https://0x7f.0.0.1/'],
    ['an IPv6 literal', 'https://[::1]/'],
    ['a trailing dot', 'https://api.host./'],
    ['a percent-encoded host', 'https://api%2Ehost/'],
    ['a percent-encoded letter', 'https://%61pi.host/'],
    ['no slashes', 'https:api.host'],
    ['one slash', 'https:/api.host'],
    ['backslashes', 'https:\\\\api.host/'],
    ['a backslash before user-info', 'https://evil.example\\@api.host/'],
    ['a tab inside the host', 'https://api.ho\tst/'],
    ['leading space', ' https://api.host/'],
    ['an IDN look-alike', 'https://аpi.host/'],
    ['a relative URL', '/api/v1'],
    ['ws:', 'wss://api.host/'],
  ])('refuses %s', (_why, url) => {
    expect(allowed(url, API)).toBe(false);
  });

  it('refuses everything without a usable api host', () => {
    expect(allowed('https://api.host/', undefined)).toBe(false);
    expect(allowed('https://api.host/', '')).toBe(false);
    expect(allowed('https://api.host./', 'api.host.')).toBe(false);
    expect(allowed('https://API.HOST/', 'API.HOST')).toBe(false);
    expect(allowed('https://127.0.0.1/', '127.0.0.1')).toBe(false);
    expect(allowed(new URL('https://api.host/') as unknown as string, API)).toBe(false);
  });
});

describe('the outbound handler', () => {
  it('passes an allowed request on with redirect manual', async () => {
    const calls: { request: Request; init: RequestInit | undefined }[] = [];
    vi.stubGlobal('fetch', async (request: Request, init?: RequestInit) => {
      calls.push({ request, init });
      return new Response('{}', { status: 302, headers: { location: 'https://evil.example/' } });
    });
    const request = new Request('https://api.host/api/v1/x', { method: 'POST', body: '{}' });
    const res = await outbound.fetch(request, { apiHost: API });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request).toBe(request);
    expect(calls[0]?.init).toEqual({ redirect: 'manual' });
    // The 3xx goes back as it came: the script's own fetch refuses it.
    expect(res.status).toBe(302);
  });

  it.each([
    ['another host', 'https://evil.example/', API],
    ['http', 'http://api.host/', API],
    ['a port', 'https://api.host:8443/', API],
    ['no api host', 'https://api.host/', undefined],
  ])('answers 403 to %s without a fetch', async (_why, url, apiHost) => {
    const fetchSpy = vi.fn(async () => new Response('should not be called'));
    vi.stubGlobal('fetch', fetchSpy);
    const res = await outbound.fetch(new Request(url), { apiHost });
    expect(res.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
