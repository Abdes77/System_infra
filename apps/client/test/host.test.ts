// Which kind of address the client app is on (QDEP.2): `app.<domain>` by its first label; in test
// hosting the shared address is APP_DOMAIN itself (`erp-test.vercel.app`), learned once from the
// client API (`tenants.mine` answers 404 on a workspace, 401 or 200 on the shared address) and
// kept per hostname. An unclear answer decides nothing and is asked again on the next start.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetLearnedHostKinds,
  hostKindKey,
  isAppHost,
  learnHostKind,
  redeemUrl,
} from '../src/host';

const answer = (status: number) =>
  vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status }));

beforeEach(() => {
  localStorage.clear();
  forgetLearnedHostKinds();
});
afterEach(() => vi.restoreAllMocks());

describe('isAppHost', () => {
  it('app.<domain> by its first label, as before', () => {
    expect(isAppHost('app.example.com')).toBe(true);
    expect(isAppHost('APP.localhost')).toBe(true);
    expect(isAppHost('acme.example-ws.com')).toBe(false);
    expect(isAppHost('erp-test.vercel.app')).toBe(false);
  });
});

describe('learnHostKind', () => {
  it('learns the shared address of test hosting from a 401 or a 200, and keeps it', async () => {
    for (const [hostname, status] of [
      ['erp-test.vercel.app', 401],
      ['erp-other.vercel.app', 200],
    ] as const) {
      const fetch = answer(status);
      expect(await learnHostKind({ hostname, fetch })).toBe('app');
      expect(fetch).toHaveBeenCalledTimes(1);
      const [url, init] = fetch.mock.calls[0] ?? [];
      expect(url).toBe('/api/rpc/tenants/mine');
      expect(init?.method).toBe('POST');
      expect(isAppHost(hostname)).toBe(true);
      expect(localStorage.getItem(hostKindKey(hostname))).toBe('app');
    }
  });

  it('learns a workspace from a 404', async () => {
    const fetch = answer(404);
    expect(await learnHostKind({ hostname: 'acme.vercel.app', fetch })).toBe('workspace');
    expect(isAppHost('acme.vercel.app')).toBe(false);
    expect(localStorage.getItem(hostKindKey('acme.vercel.app'))).toBe('workspace');
  });

  it('asks once per hostname: the stored answer serves the next start', async () => {
    const first = answer(401);
    await learnHostKind({ hostname: 'erp-test.vercel.app', fetch: first });
    forgetLearnedHostKinds();
    const second = answer(404);
    expect(await learnHostKind({ hostname: 'ERP-test.vercel.app', fetch: second })).toBe('app');
    expect(second).not.toHaveBeenCalled();
    expect(isAppHost('erp-test.vercel.app')).toBe(true);
  });

  it('never asks on app.<domain>', async () => {
    const fetch = answer(404);
    expect(await learnHostKind({ hostname: 'app.example.com', fetch })).toBe('app');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an unclear answer or a failure decides nothing and is not kept', async () => {
    for (const fetch of [
      answer(503),
      answer(500),
      answer(409),
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    ]) {
      expect(await learnHostKind({ hostname: 'erp-test.vercel.app', fetch })).toBe('workspace');
      expect(isAppHost('erp-test.vercel.app')).toBe(false);
      expect(localStorage.getItem(hostKindKey('erp-test.vercel.app'))).toBeNull();
    }
  });

  it('without storage the answer holds for this page only', async () => {
    expect(
      await learnHostKind({ hostname: 'erp-test.vercel.app', fetch: answer(401), storage: null }),
    ).toBe('app');
    expect(localStorage.getItem(hostKindKey('erp-test.vercel.app'))).toBeNull();
    expect(isAppHost('erp-test.vercel.app')).toBe(true);
  });

  it('a stored value that is not a kind is ignored', async () => {
    localStorage.setItem(hostKindKey('erp-test.vercel.app'), 'admin');
    expect(isAppHost('erp-test.vercel.app')).toBe(false);
    const fetch = answer(401);
    expect(await learnHostKind({ hostname: 'erp-test.vercel.app', fetch })).toBe('app');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('redeemUrl', () => {
  it('keeps the scheme and port of the page', () => {
    const here = { protocol: 'http:', port: '3000' } as Location;
    expect(redeemUrl('https://acme.ws.localhost/api/handoff/redeem?token=t', here)).toBe(
      'http://acme.ws.localhost:3000/api/handoff/redeem?token=t',
    );
  });
});
