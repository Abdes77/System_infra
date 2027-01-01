// The hosting projects per region (TS7BS05; docs/design/part-31.md 2.17, Q31.46): `hostingFor`
// reaches the project of a region, `attachWorkspaceHost` puts a new workspace's own address on it,
// and custom domains follow the region of the deployment. The mock first; then the provider's API
// with a stubbed `fetch`.
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import {
  checkDomain,
  HostingConflictError,
  HostingUnavailableError,
  hostingAvailable,
  hostingFor,
  mockHostedDomains,
  setMockDomains,
} from '../../src/adapters/hosting.ts';
import {
  recheckPendingDomains,
  removeCustomDomain,
  requestDomain,
} from '../../src/custom-domains.ts';
import { attachWorkspaceHost } from '../../src/regions/workspace-host.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const TOKEN = 'token-of-the-hosting-test';
const host = (label = 'ws') => `${unique(label)}.example.test`;

beforeEach(() => {
  // Nothing of the machine's own settings reaches a case.
  for (const name of [
    'APP_REGION',
    'APP_ENV',
    'VERCEL_ENV',
    'HOSTING_API_TOKEN',
    'HOSTING_TEAM_ID',
    'HOSTING_CNAME_TARGET',
    'HOSTING_MOCK_VERIFIED',
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_EU',
    'HOSTING_PROJECT_ID_NA',
    'HOSTING_PORTAL_PROJECT_ID',
    'HOSTING_PORTAL_PROJECT_ID_EU',
    'HOSTING_PORTAL_PROJECT_ID_NA',
    'HOSTING_SITE_PROJECT_ID',
    'HOSTING_SITE_PROJECT_ID_EU',
    'HOSTING_SITE_PROJECT_ID_NA',
  ]) {
    vi.stubEnv(name, undefined);
  }
  // A request looks up a keyed hash of the name; a hosted environment always has this secret.
  vi.stubEnv('AUTH_SECRET', 'regions-test-secret-0123456789abcdef');
  setMockDomains({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('attachWorkspaceHost with the mock', () => {
  it.each(['na', 'ca'])(
    'puts a %s workspace on the na project, never the eu one',
    async (region) => {
      quiet();
      const name = host(region);
      expect(await attachWorkspaceHost(name, region)).toBe('attached');
      expect(mockHostedDomains('client', 'na')).toEqual([name]);
      expect(mockHostedDomains('client', 'eu')).toEqual([]);
      expect(mockHostedDomains('portal', 'na')).toEqual([]);
    },
  );

  it('asks nothing for an eu workspace, whichever deployment runs it', async () => {
    for (const deployment of [undefined, 'na']) {
      vi.stubEnv('APP_REGION', deployment);
      expect(await attachWorkspaceHost(host('eu'), 'eu')).toBe('wildcard');
    }
    expect(mockHostedDomains('client', 'eu')).toEqual([]);
    expect(mockHostedDomains('client', 'na')).toEqual([]);
  });

  it('twice is once', async () => {
    quiet();
    const name = host();
    expect(await attachWorkspaceHost(name, 'na')).toBe('attached');
    expect(await attachWorkspaceHost(name, 'na')).toBe('attached');
    expect(mockHostedDomains('client', 'na')).toEqual([name]);
  });

  it('refuses a name another project or region holds', async () => {
    const name = host();
    await hostingFor('eu').add(name);
    await expect(attachWorkspaceHost(name, 'na')).rejects.toBeInstanceOf(HostingConflictError);
    const portal = host('portal');
    await hostingFor('na', 'portal').add(portal);
    await expect(attachWorkspaceHost(portal, 'na')).rejects.toBeInstanceOf(HostingConflictError);
    expect(await hostingFor('na').holds(portal)).toBe(false);
    expect(await hostingFor('na', 'portal').holds(portal)).toBe(true);
    expect(mockHostedDomains('client', 'na')).toEqual([]);
  });

  it('logs an unverified name once and counts it as attached; a verified one says nothing', async () => {
    const warn = quiet();
    const pending = host('pending');
    const done = host('done');
    setMockDomains({ [done]: { verified: true } });
    expect(await attachWorkspaceHost(pending, 'na')).toBe('attached');
    expect(await attachWorkspaceHost(done, 'na')).toBe('attached');
    expect(warn.mock.calls).toEqual([[`regions.host_unverified {"host":"${pending}"}`]]);
  });
});

let regions: TwoRegions;
beforeAll(async () => {
  regions = await twoRegions();
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

/**
 * This process is the North American deployment; an active tenant of its region, in its database,
 * with the feature of custom domains.
 */
async function naTenant(): Promise<string> {
  for (const [name, value] of Object.entries(regions.stubWithHelpers('na'))) {
    vi.stubEnv(name, value);
  }
  const { tenantId } = await regions.createTenant('na');
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('domains.custom') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"domains.custom": true}'::jsonb)`,
      [tenantId],
    );
  });
  return tenantId;
}

describe('custom domains in the North American deployment', () => {
  it('requests, re-checks and removes a name on the na project', async () => {
    vi.stubEnv('APP_REGION', 'na');
    const tenantId = await naTenant();
    const actor = { userId: null, staffId: null, requestId: 'ts7bs05' };
    const name = host('shop');

    expect((await requestDomain(tenantId, actor, name)).status).toBe('pending');
    expect(mockHostedDomains('client', 'na')).toEqual([name]);
    expect(mockHostedDomains('client', 'eu')).toEqual([]);

    setMockDomains({ [name]: { verified: true } });
    await hostingFor('na').add(name); // the new fixtures forgot what the mock held
    expect(await recheckPendingDomains(tenantId)).toEqual([name]);

    expect(await removeCustomDomain(tenantId, actor, name)).toBe(true);
    expect(mockHostedDomains('client', 'na')).toEqual([]);
    expect(mockHostedDomains('client', 'eu')).toEqual([]);
  });
});

/** Stubs `fetch`; returns the requests as `METHOD /path`. */
function provider(answer: (method: string, path: string) => { status: number; json?: unknown }) {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL, init: RequestInit) => {
      const url = new URL(String(input));
      const method = init.method ?? 'GET';
      requests.push(`${method} ${url.pathname}`);
      const a = answer(method, url.pathname);
      return new Response(JSON.stringify(a.json ?? {}), { status: a.status });
    }),
  );
  return requests;
}
const ok = () => ({ status: 200, json: { verified: true, misconfigured: false } });
const projectsAsked = (requests: string[]) => [
  ...new Set(requests.flatMap((r) => /\/projects\/([^/]+)/.exec(r)?.[1] ?? [])),
];

describe('the provider', () => {
  beforeEach(() => {
    vi.stubEnv('HOSTING_API_TOKEN', TOKEN);
    vi.stubEnv('HOSTING_PROJECT_ID', 'prj_here');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_here_portal');
    vi.stubEnv('HOSTING_SITE_PROJECT_ID', 'prj_here_site');
  });

  it('names the project of the region in each URL', async () => {
    vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID_NA', 'prj_na_portal');
    vi.stubEnv('HOSTING_SITE_PROJECT_ID_NA', 'prj_na_site');
    for (const [hosting, project] of [
      [hostingFor('na'), 'prj_na'],
      [hostingFor('na', 'portal'), 'prj_na_portal'],
      [hostingFor('na', 'site'), 'prj_na_site'],
      [hostingFor('eu'), 'prj_here'],
      [hostingFor('eu', 'portal'), 'prj_here_portal'],
      [hostingFor('eu', 'site'), 'prj_here_site'],
    ] as const) {
      const requests = provider(ok);
      const name = host();
      await hosting.add(name);
      await hosting.check(name);
      await hosting.holds(name);
      await hosting.remove(name);
      expect(projectsAsked(requests)).toEqual([project]);
    }
    const requests = provider(ok);
    await attachWorkspaceHost(host(), 'ca');
    expect(projectsAsked(requests)).toEqual(['prj_na']);
  });

  it('takes the region variable over the one without a region for its own region', async () => {
    vi.stubEnv('HOSTING_PROJECT_ID_EU', 'prj_eu');
    const requests = provider(ok);
    await checkDomain(host());
    expect(projectsAsked(requests)).toEqual(['prj_eu']);
  });

  it.each([
    [undefined, 'na'],
    ['na', 'eu'],
  ])('APP_REGION %s: no fallback to HOSTING_PROJECT_ID for %s', async (deployment, other) => {
    vi.stubEnv('APP_REGION', deployment);
    // An empty variable is no variable.
    vi.stubEnv(`HOSTING_PROJECT_ID_${other.toUpperCase()}`, '  ');
    const requests = provider(ok);
    for (const project of ['client', 'portal', 'site'] as const) {
      const hosting = hostingFor(other, project);
      expect(hosting.available()).toBe(false);
      for (const ask of [hosting.add, hosting.check, hosting.remove, hosting.holds]) {
        await expect(ask(host())).rejects.toThrow(
          `hosting: the ${project} project of region ${other} is not configured`,
        );
      }
    }
    expect(requests).toEqual([]);
    expect(hostingAvailable()).toBe(true);
  });

  it.each([
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_EU',
    'HOSTING_PORTAL_PROJECT_ID',
    'HOSTING_SITE_PROJECT_ID',
  ])('is unavailable for another region given the id of this deployment (%s)', async (variable) => {
    vi.stubEnv(variable, 'prj_pasted');
    vi.stubEnv('HOSTING_PROJECT_ID_NA', ' prj_pasted ');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID_NA', 'prj_pasted');
    vi.stubEnv('HOSTING_SITE_PROJECT_ID_NA', 'prj_pasted');
    const requests = provider(ok);
    const name = host();
    await expect(attachWorkspaceHost(name, 'ca')).rejects.toBeInstanceOf(HostingUnavailableError);
    for (const project of ['client', 'portal', 'site'] as const) {
      const hosting = hostingFor('na', project);
      expect(hosting.available()).toBe(false);
      await expect(hosting.remove(name)).rejects.toBeInstanceOf(HostingUnavailableError);
    }
    expect(requests).toEqual([]);
    // This deployment's own projects keep working.
    await hostingFor('eu').remove(name);
    expect(requests).toHaveLength(1);
  });

  it('asks only the na project for a custom domain of the na deployment', async () => {
    vi.stubEnv('APP_REGION', 'na');
    vi.stubEnv('HOSTING_PROJECT_ID_EU', 'prj_eu');
    const tenantId = await naTenant();
    const actor = { userId: null, staffId: null, requestId: 'ts7bs05' };
    const name = host('shop');
    // The project holds the name from the moment it was added, not before.
    let added = false;
    const requests = provider((method, path) => {
      if (method === 'POST' && path.endsWith('/domains')) added = true;
      return added ? ok() : { status: 404 };
    });
    // The mock's re-check does not say which project it asked; the URLs do.
    const asked = () => projectsAsked(requests.splice(0));

    await requestDomain(tenantId, actor, name);
    expect(asked()).toEqual(['prj_here']);
    expect(await recheckPendingDomains(tenantId)).toEqual([name]);
    expect(asked()).toEqual(['prj_here']);
    expect(await removeCustomDomain(tenantId, actor, name)).toBe(true);
    expect(asked()).toEqual(['prj_here']);
  });

  it('is unavailable for another region in production without its id or without a token', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('HOSTING_API_TOKEN', undefined);
    await expect(attachWorkspaceHost(host(), 'na')).rejects.toBeInstanceOf(HostingUnavailableError);
    vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
    await expect(attachWorkspaceHost(host(), 'na')).rejects.toBeInstanceOf(HostingUnavailableError);
    expect(mockHostedDomains('client', 'na')).toEqual([]);
  });

  describe('a 409', () => {
    beforeEach(() => vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na'));
    const answering = (get: number) =>
      provider((method, path) => {
        if (method === 'POST' && path.endsWith('/domains')) return { status: 409 };
        if (path.startsWith('/v9/')) return { status: get, json: { verified: true } };
        return ok();
      });

    it('is a success when the project holds the name', async () => {
      const requests = answering(200);
      const name = host();
      expect(await attachWorkspaceHost(name, 'na')).toBe('attached');
      expect(requests).toContain(`GET /v9/projects/prj_na/domains/${name}`);
    });

    it('is a conflict when it does not', async () => {
      const requests = answering(404);
      await expect(attachWorkspaceHost(host(), 'na')).rejects.toBeInstanceOf(HostingConflictError);
      expect(requests.map((r) => r.split(' ')[0])).toEqual(['POST', 'GET']);
    });

    it('is an error when the project cannot be asked', async () => {
      answering(403);
      await expect(attachWorkspaceHost(host(), 'na')).rejects.toThrow(
        'hosting: the provider answered 403',
      );
    });
  });

  it('logs a name the project holds but has not verified', async () => {
    vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
    const warn = quiet();
    provider((method) =>
      method === 'POST' ? { status: 200 } : { status: 200, json: { verified: false } },
    );
    const name = host();
    expect(await attachWorkspaceHost(name, 'na')).toBe('attached');
    expect(warn.mock.calls).toEqual([[`regions.host_unverified {"host":"${name}"}`]]);
  });

  it('ends a request that never answers after 10 s as an error', async () => {
    vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
    vi.useFakeTimers();
    // `AbortSignal.timeout` runs on a timer of Node's own, so the faked clock drives a stand-in.
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), ms);
      return controller.signal;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: URL, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          }),
      ),
    );
    let outcome: unknown = 'waiting';
    const attached = attachWorkspaceHost(host(), 'na').catch((error: unknown) => {
      outcome = error;
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(outcome).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);
    await attached;
    expect(outcome).toEqual(new Error('hosting: the provider did not answer in time'));
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it('takes a body cut off by the timeout for no answer', async () => {
    vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
    const controller = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 200,
        json: async () => {
          controller.abort();
          throw new Error('aborted');
        },
      })),
    );
    await expect(hostingFor('na').add(host())).rejects.toThrow('did not answer in time');
  });

  it('puts no token in an error', async () => {
    vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
    provider(() => ({ status: 500, json: { error: { message: TOKEN } } }));
    const name = host();
    const hosting = hostingFor('na');
    for (const ask of [hosting.add, hosting.check, hosting.remove, hosting.holds]) {
      const error = await ask(name).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error?.message).toBe('hosting: the provider answered 500');
      expect(String(error?.stack)).not.toContain(TOKEN);
    }
  });
});
