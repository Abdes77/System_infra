// The hosting adapter (step S097): the mock follows its fixtures, and with HOSTING_API_TOKEN set
// the adapter calls the provider's API (stubbed here; the live check is in docs/HUMAN_TODO.md).
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDomain,
  checkDomain,
  HostingConflictError,
  HostingUnavailableError,
  hostingAvailable,
  mockHostedDomains,
  removeDomain,
  setMockDomains,
} from '../../src/adapters/hosting.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const KEYS = [
  'HOSTING_API_TOKEN',
  'HOSTING_PROJECT_ID',
  'HOSTING_TEAM_ID',
  'HOSTING_CNAME_TARGET',
  'HOSTING_MOCK_VERIFIED',
  'HOSTING_SITE_PROJECT_ID',
] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
beforeEach(() => {
  for (const k of KEYS) delete process.env[k];
  setMockDomains({});
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
});

describe('the mock', () => {
  it('asks for a CNAME and does not verify a name without a fixture', async () => {
    const added = await addDomain('a.example.test');
    expect(added.verified).toBe(false);
    expect(added.record).toEqual({
      type: 'CNAME',
      name: 'a.example.test',
      value: 'cname.mock-hosting.test',
    });
    expect(mockHostedDomains()).toEqual(['a.example.test']);
    await removeDomain('a.example.test');
    expect(mockHostedDomains()).toEqual([]);
  });

  it('follows the fixtures and HOSTING_MOCK_VERIFIED', async () => {
    setMockDomains({
      'ok.example.test': { verified: true },
      'txt.example.test': { verified: false, record: { type: 'TXT', name: '_v', value: 'x' } },
    });
    expect((await checkDomain('ok.example.test')).verified).toBe(true);
    expect(await checkDomain('txt.example.test')).toEqual({
      verified: false,
      record: { type: 'TXT', name: '_v', value: 'x' },
    });
    process.env.HOSTING_MOCK_VERIFIED = 'x.example.test, y.example.test';
    expect((await checkDomain('y.example.test')).verified).toBe(true);
    expect((await checkDomain('z.example.test')).verified).toBe(false);
  });

  it('refuses a name a fixture marks as taken, and does not hold it', async () => {
    setMockDomains({ 'held.example.test': { verified: true, taken: true } });
    await expect(addDomain('held.example.test')).rejects.toBeInstanceOf(HostingConflictError);
    expect(mockHostedDomains()).toEqual([]);
  });
});

describe('the provider', () => {
  const requests: { method: string; url: string; auth: string | null; body: unknown }[] = [];
  const stub = (answers: (method: string, url: URL) => { status: number; json?: unknown }) => {
    requests.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL, init: RequestInit) => {
        const url = new URL(String(input));
        const method = init.method ?? 'GET';
        requests.push({
          method,
          url: `${url.pathname}${url.search}`,
          auth: new Headers(init.headers).get('authorization'),
          body: init.body ? JSON.parse(String(init.body)) : undefined,
        });
        const a = answers(method, url);
        return new Response(JSON.stringify(a.json ?? {}), { status: a.status });
      }),
    );
  };
  beforeEach(() => {
    process.env.HOSTING_API_TOKEN = 'token-for-tests';
    process.env.HOSTING_PROJECT_ID = 'prj_1';
    process.env.HOSTING_TEAM_ID = 'team_1';
  });

  it('adds the domain to the project and reports the record and the verification', async () => {
    stub((method, url) => {
      if (method === 'POST' && url.pathname === '/v10/projects/prj_1/domains') {
        return { status: 200, json: { name: 'a.example.test', verified: true } };
      }
      if (url.pathname === '/v9/projects/prj_1/domains/a.example.test') {
        return { status: 200, json: { verified: true } };
      }
      if (url.pathname === '/v6/domains/a.example.test/config') {
        return {
          status: 200,
          json: { misconfigured: false, recommendedCNAME: [{ value: 'c.vercel-dns-9.com.' }] },
        };
      }
      return { status: 500 };
    });
    expect(await addDomain('a.example.test')).toEqual({
      verified: true,
      record: { type: 'CNAME', name: 'a.example.test', value: 'c.vercel-dns-9.com' },
    });
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/v10/projects/prj_1/domains?teamId=team_1',
      auth: 'Bearer token-for-tests',
      body: { name: 'a.example.test' },
    });
  });

  it('asks for the ownership TXT record while the domain is unverified', async () => {
    stub((method, url) => {
      if (url.pathname.endsWith('/verify')) return { status: 200, json: { verified: false } };
      if (url.pathname === '/v9/projects/prj_1/domains/b.example.test') {
        return {
          status: 200,
          json: {
            verified: false,
            verification: [
              { type: 'TXT', domain: '_vercel.example.test', value: 'vc-domain-verify=1' },
            ],
          },
        };
      }
      return { status: 500 };
    });
    expect(await checkDomain('b.example.test')).toEqual({
      verified: false,
      record: { type: 'TXT', name: '_vercel.example.test', value: 'vc-domain-verify=1' },
    });
  });

  it('is not verified while DNS is misconfigured, and falls back to the configured target', async () => {
    process.env.HOSTING_CNAME_TARGET = 'edge.example.net';
    stub((_m, url) =>
      url.pathname.includes('/config')
        ? { status: 200, json: { misconfigured: true } }
        : { status: 200, json: { verified: true } },
    );
    expect(await checkDomain('c.example.test')).toEqual({
      verified: false,
      record: { type: 'CNAME', name: 'c.example.test', value: 'edge.example.net' },
    });
  });

  it('treats an unknown domain as not verified, and a failing provider as an error', async () => {
    stub(() => ({ status: 404 }));
    expect((await checkDomain('d.example.test')).verified).toBe(false);
    stub(() => ({ status: 503 }));
    await expect(checkDomain('d.example.test')).rejects.toThrow(
      'hosting: the provider answered 503',
    );
    await expect(addDomain('d.example.test')).rejects.toThrow('503');
  });

  it('refuses a name the provider already holds (409) instead of taking it over', async () => {
    stub((method) =>
      method === 'POST'
        ? { status: 409, json: { error: { code: 'domain_already_in_use' } } }
        : { status: 200, json: { verified: true, misconfigured: false } },
    );
    await expect(addDomain('taken.example.test')).rejects.toBeInstanceOf(HostingConflictError);
    // Nothing is asked after the refusal: no check, and above all no removal.
    expect(requests.map((r) => r.method)).toEqual(['POST']);
  });

  it('removes a domain; one the project does not hold is not an error', async () => {
    stub(() => ({ status: 404 }));
    await removeDomain('e.example.test');
    expect(requests[0]).toMatchObject({
      method: 'DELETE',
      url: '/v9/projects/prj_1/domains/e.example.test?teamId=team_1',
    });
    stub(() => ({ status: 403 }));
    await expect(removeDomain('e.example.test')).rejects.toThrow('403');
  });

  it('needs the project id with the token', async () => {
    delete process.env.HOSTING_PROJECT_ID;
    await expect(checkDomain('f.example.test')).rejects.toThrow('HOSTING_PROJECT_ID');
  });
});

describe('the third project: the websites', () => {
  const NAME = 'w.example.test';
  const calls: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal('fetch', async (input: URL | string | Request) => {
      calls.push(String(input instanceof Request ? input.url : input));
      return new Response(JSON.stringify({ verified: true, misconfigured: false }), {
        status: 200,
      });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses in the mock a name any other project holds, for every pair', async () => {
    const projects = ['client', 'portal', 'site'] as const;
    for (const holder of projects) {
      for (const other of projects.filter((p) => p !== holder)) {
        setMockDomains({});
        await addDomain(NAME, holder);
        await expect(addDomain(NAME, other), `${holder} ${other}`).rejects.toBeInstanceOf(
          HostingConflictError,
        );
        expect(mockHostedDomains(other)).toEqual([]);
        await removeDomain(NAME, other);
        expect(mockHostedDomains(holder)).toEqual([NAME]);
      }
    }
    expect(calls).toEqual([]);
  });

  it('is HOSTING_SITE_PROJECT_ID at the provider, never the id of another project', async () => {
    process.env.HOSTING_API_TOKEN = 'token-for-tests';
    process.env.HOSTING_PROJECT_ID = 'prj_client';
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_portal');
    process.env.HOSTING_SITE_PROJECT_ID = 'prj_site';
    await addDomain(NAME, 'site');
    await checkDomain(NAME, 'site');
    await removeDomain(NAME, 'site');
    const projectCalls = calls.filter((url) => url.includes('/projects/'));
    expect(projectCalls.length).toBeGreaterThanOrEqual(3);
    for (const url of projectCalls) expect(url).toContain('/projects/prj_site');
  });

  it('is unavailable without its id, with a token or in production: nothing is asked', async () => {
    const refused = async () => {
      expect(hostingAvailable('site')).toBe(false);
      await expect(addDomain(NAME, 'site')).rejects.toBeInstanceOf(HostingUnavailableError);
      await expect(checkDomain(NAME, 'site')).rejects.toBeInstanceOf(HostingUnavailableError);
      await expect(removeDomain(NAME, 'site')).rejects.toBeInstanceOf(HostingUnavailableError);
    };
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_portal');
    process.env.HOSTING_API_TOKEN = 'token-for-tests';
    process.env.HOSTING_PROJECT_ID = 'prj_client';
    await refused();
    delete process.env.HOSTING_API_TOKEN;
    vi.stubEnv('APP_ENV', 'production');
    await refused();
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('VERCEL_ENV', 'production');
    await refused();
    expect(calls).toEqual([]);
    // With its id and no token the mock answers, in production too.
    process.env.HOSTING_SITE_PROJECT_ID = 'prj_site';
    expect(hostingAvailable('site')).toBe(true);
    expect((await addDomain(NAME, 'site')).verified).toBe(false);
  });

  it('serves from the mock without a token outside production', () => {
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('VERCEL_ENV', '');
    expect(hostingAvailable('site')).toBe(true);
  });
});
