// What the APIs answer when `@erp/db` refuses a pool of another region's database (TS7BS12;
// docs/design/part-31.md 2.18): the 404 of an unknown host and one line `region.misrouted`, never a
// report, on the client API, its RPC stage, the portal API and an open webhook route. The host
// stages refuse a tenant of another region before that, so the tenant of this file lies in `na1`
// while its row is set to region `eu` by hand; the webhook's tenant comes from a provider's id and
// needs no such trick. A list of databases that cannot be read stays `503 SERVICE_UNAVAILABLE`.
import { platformApi, WrongRegionError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { OAUTH_CALLBACK_PATH, OAUTH_FINISH_PATH } from '../../src/connectors/oauth/redirect.ts';
import { newState, stateHash } from '../../src/connectors/oauth/state.ts';
import { platformAppHost } from '../../src/domain.ts';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { SCIM_PATH } from '../../src/scim/errors.ts';
import { OIDC_CALLBACK_PATH } from '../../src/sso/oidc.ts';
import { encodeSsoState, SSO_STATE_COOKIE } from '../../src/sso/state.ts';
import {
  portalApp,
  portalSignIn,
  postFakeEmailEvent,
  seedPortalUser,
  seedTenant,
  signInAs,
  testApp,
} from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { clientSessions } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/db/testing', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/testing')>();
  return {
    ...real,
    createTestTenant: (opts?: Parameters<typeof real.createTestTenant>[0]) =>
      real.createTestTenant({ ...opts, database: 'na1' }),
  };
});

let regions: TwoRegions;
let tenantId: string;
let host: string;
let portalHost: string;
/** The `cookie` header of a member's session and of a portal user's. */
let member: string;
let portalUser: string;

function deploy(region: 'eu' | 'na'): void {
  for (const [name, value] of Object.entries(regions.stubWithHelpers(region))) {
    vi.stubEnv(name, value);
  }
}
/** The region the tenant's row names; its data stays in `na1`. */
const rowSays = (region: 'eu' | 'na') =>
  regions.sql('platform', 'update platform.tenants set region = $2 where id = $1::uuid', [
    tenantId,
    region,
  ]);

beforeAll(async () => {
  regions = await twoRegions();
  deploy('na');
  const email = `${unique('owner')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('pg'), plan: 'standard', users: [email] });
  ({ tenantId, host } = tenant);
  await overrideFeatures(tenantId, { 'signin.sso': true, 'signin.scim': true, 'api.keys': true });
  portalHost = `${tenant.subdomain}.${portalDomain()}`;
  member = (await signInAs(email, host)).cookie;
  const customer = `${unique('p')}@example.test`;
  await seedPortalUser({ tenantId, email: customer });
  portalUser = (await portalSignIn(customer, portalHost)).cookie;
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

/** A minute no other case wrote a line in, ahead of the real ones. */
let minute = (Math.floor(Date.now() / 60_000) + 5) * 60_000;
const reported = vi.fn();
let lines: () => string[];

beforeEach(async () => {
  deploy('eu');
  await rowSays('eu');
  minute += 60_000;
  vi.spyOn(Date, 'now').mockReturnValue(minute);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  lines = () => warn.mock.calls.map(String).filter((l) => l.startsWith('region.misrouted'));
  reported.mockClear();
});

afterEach(() => {
  resetRegistryCaches();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const LINE = 'region.misrouted {"databaseId":"na1","databaseRegion":"na","appRegion":"eu"}';

function request(at: string, method: string, path: string, cookie = ''): Request {
  return new Request(`https://${at}${path}`, {
    method,
    headers: { origin: `https://${at}`, 'content-type': 'application/json', cookie },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
}

/** `404`, the same error as on an unknown host; one line although it is asked twice; no report. */
async function expectUnknownHost(
  app: { fetch(request: Request): Promise<Response> },
  ask: (at: string) => Request,
  own: string,
): Promise<void> {
  const nobody = own.replace(/^[^.]+/, unique('nobody'));
  const unknown = await app.fetch(ask(nobody));
  expect(unknown.status).toBe(404);
  // The error a client decodes (the oRPC handler leaves an empty `meta` out; the public API has no
  // envelope at all), and whether it came inside the envelope: any caller can tell the two apart.
  const errorOf = async (answer: Response) => {
    const body = (await answer.json()) as { json?: unknown };
    return 'json' in body
      ? { enveloped: true, error: body.json }
      : { enveloped: false, error: body };
  };
  const refusal = await errorOf(unknown);
  expect(refusal.error).toMatchObject({ code: 'NOT_FOUND' });
  for (let i = 0; i < 2; i += 1) {
    const answer = await app.fetch(ask(own));
    expect(answer.status).toBe(404);
    expect(await errorOf(answer)).toEqual(refusal);
    expect(answer.headers.getSetCookie().filter((c) => c.includes('session_token'))).toEqual([]);
    expect(answer.headers.get('retry-after')).toBeNull();
    expect(answer.headers.get('cache-control')).toBe(unknown.headers.get('cache-control'));
  }
  expect(lines()).toEqual([LINE]);
  expect(reported).not.toHaveBeenCalled();
}

describe('a database of another region is an unknown host', () => {
  it('on a route of the client API', async () => {
    const app = testApp({ reportError: reported });
    await expectUnknownHost(app, (at) => request(at, 'GET', `/api/files/${newId()}`), host);
  });

  it('in the RPC stage, before the procedure', async () => {
    const app = testApp({ reportError: reported });
    await expectUnknownHost(app, (at) => request(at, 'POST', '/api/rpc/me/get', member), host);
  });

  it('in a procedure', async () => {
    const app = testApp({ reportError: reported });
    await expectUnknownHost(app, (at) => request(at, 'POST', '/api/rpc/branding/get'), host);
  });

  it('on the public API, before the key is known', async () => {
    const app = testApp({ reportError: reported });
    const authorization = `Bearer ${mintApiKey(tenantId, newId()).key}`;
    const ask = (at: string) => {
      const asked = request(at, 'POST', '/api/v1/publicApi/self');
      asked.headers.set('authorization', authorization);
      return asked;
    };
    await expectUnknownHost(app, ask, host);
  });

  it('on the directory’s routes, before the token is known', async () => {
    const app = testApp({ reportError: reported });
    const ask = (at: string) => {
      const asked = request(at, 'GET', `${SCIM_PATH}/Users`);
      asked.headers.set('authorization', `Bearer ${'x'.repeat(43)}`);
      return asked;
    };
    await expectUnknownHost(app, ask, host);
  });

  it('where a company sign-in starts and where its provider sends the browser back', async () => {
    const connectionId = newId();
    const app = testApp({ reportError: reported });
    const start = `/api/sso/start?connection=${connectionId}`;
    await expectUnknownHost(app, (at) => request(at, 'GET', start), host);
    vi.mocked(console.warn).mockClear();
    vi.mocked(Date.now).mockReturnValue(minute + 60_000);
    minute += 60_000;
    // The answer is not sent to the sign-in page with a code: that would say there is a workspace.
    const cookie = `${SSO_STATE_COOKIE}=${encodeSsoState({
      connectionId,
      version: 1,
      host,
      state: 'state',
      next: '/',
      exp: Math.floor(minute / 1000) + 600,
    })}`;
    const back = `${OIDC_CALLBACK_PATH}/${connectionId}?code=code&state=state`;
    await expectUnknownHost(app, (at) => request(at, 'GET', back, cookie), host);
  });

  it('on the portal API', async () => {
    const app = portalApp({ reportError: reported });
    await expectUnknownHost(app, (at) => request(at, 'GET', '/api/portal/bootstrap'), portalHost);
  });

  it('in a portal procedure, also as the cause of another error', async () => {
    // The gate and the session are read in the tenant's own deployment; the handler is refused.
    deploy('na');
    await rowSays('na');
    const refusal = new WrongRegionError('main', 'eu');
    const thrown = [refusal, new Error('wrapped', { cause: refusal })];
    const router = {
      portal: {
        me: portalImpl.portal.me.handler(() => {
          throw thrown.shift();
        }),
      },
    } as unknown as Router<never, PortalContext>;
    const app = portalApp({ reportError: reported, router });
    for (let i = 0; i < 2; i += 1) {
      const answer = await app.fetch(request(portalHost, 'POST', '/api/rpc/portal/me', portalUser));
      expect(answer.status).toBe(404);
      expect(await answer.json()).toMatchObject({
        json: { defined: true, code: 'NOT_FOUND', message: 'Not found' },
      });
    }
    expect(thrown).toEqual([]);
    expect(lines()).toEqual([
      'region.misrouted {"databaseId":"main","databaseRegion":"eu","appRegion":"na"}',
    ]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('on an open webhook route, whose tenant comes from the provider’s id', async () => {
    await rowSays('na');
    const providerId = unique('provider');
    await regions.sql(
      'platform',
      `insert into platform.email_sends (provider_id, tenant_id, message_id)
       values ($1, $2::uuid, $3::uuid)`,
      [providerId, tenantId, newId()],
    );
    vi.mocked(Date.now).mockRestore();
    // Beside the lines of the other cases: this one is in the real minute.
    const app = testApp({ reportError: reported });
    const answer = await postFakeEmailEvent('delivered', providerId, { app });
    expect(answer.status).toBe(404);
    expect(await answer.json()).toMatchObject({ json: { code: 'NOT_FOUND' } });
    expect(lines()).toEqual([LINE]);
    expect(reported).not.toHaveBeenCalled();
    // The same event in the region that serves the tenant is taken.
    deploy('na');
    expect((await postFakeEmailEvent('delivered', providerId, { app })).status).toBe(204);
  });
});

describe('the OAuth callback of the app host, which is the control plane’s alone', () => {
  it('hands every code on to the tenant’s own host and reads nothing of its database', async () => {
    await rowSays('na');
    const app = testApp({ reportError: reported });
    const appHost = platformAppHost();
    const state = newState();
    await platformApi().oauth_state_put(stateHash(state), tenantId, newId(), { v: 1 });
    vi.mocked(Date.now).mockRestore();
    const at = async (query: string) => {
      const path = `${OAUTH_CALLBACK_PATH}?state=${state}${query}`;
      const answer = await app.fetch(request(appHost, 'GET', path));
      expect(answer.status, query).toBe(302);
      const to = new URL(answer.headers.get('location') ?? '');
      expect([to.host, to.pathname]).toEqual([host, OAUTH_FINISH_PATH]);
      expect(to.searchParams.get('state')).toBe(state);
      to.searchParams.delete('state');
      return Object.fromEntries(to.searchParams);
    };
    const sessions = clientSessions(regions.naDatabase);
    // The finish knows the connector and takes the one name it uses (`codeOf`).
    expect(await at('&code=a&auth_code=b')).toEqual({ code: 'a', auth_code: 'b' });
    expect(await at('&auth_code=b')).toEqual({ auth_code: 'b' });
    expect(await at('&code=a&auth_code=b&auth_code=c')).toEqual({ code: 'a' });
    expect(await at('&code=a')).toEqual({ code: 'a' });
    expect(await at('&auth_code=b&error=access_denied')).not.toHaveProperty('auth_code');
    // No connection there was opened or used (one left by an earlier case may have ended).
    expect(sessions).toEqual(expect.arrayContaining(clientSessions(regions.naDatabase)));
    expect(reported).not.toHaveBeenCalled();
  });
});

describe('a list of databases that cannot be read', () => {
  it('is 503 SERVICE_UNAVAILABLE and reported, not the 404', async () => {
    const list = 'platform_api.databases_list()';
    await regions.sql('platform', `alter function ${list} rename to databases_list_later`);
    await regions.sql(
      'platform',
      `create function ${list} returns table (id text) language plpgsql as $$
       begin raise exception 'the database is starting up' using errcode = '57P03'; end $$`,
    );
    try {
      await regions.sql('platform', `grant execute on function ${list} to erp_client`);
      const app = testApp({ reportError: reported });
      const answer = await app.fetch(request(host, 'POST', '/api/rpc/branding/get'));
      expect(answer.status).toBe(503);
      expect(await answer.json()).toMatchObject({ json: { code: 'SERVICE_UNAVAILABLE' } });
      expect(reported).toHaveBeenCalledTimes(1);
      expect(lines()).toEqual([]);
    } finally {
      await regions.sql('platform', `drop function ${list}`);
      await regions.sql(
        'platform',
        'alter function platform_api.databases_list_later() rename to databases_list',
      );
    }
  });
});
