// Test hosting mode of the client API (QDEP.2, `DEPLOY_MODE=test`): a free test deployment on
// vercel.app. Honoured only for the one shape (APP_ENV staging, TENANT_DOMAIN=vercel.app, APP_DOMAIN
// and ADMIN_HOST each one label under it, not reserved, different), also on the host's production
// deployment (VERCEL_ENV=production); then the platform address is APP_DOMAIN itself and a workspace
// `<name>.vercel.app` serves. Each failing condition, `APP_ENV=Production ` included, makes every
// route answer 503 with `deploy-mode-invalid`; with DEPLOY_MODE unset the nested setting stays
// refused under VERCEL_ENV=production. The two platform hosts never resolve to a workspace at any
// caller, even with a `tenant_domains` row of their own (tenancy.md §6.1, §6.2), no creation path
// gives a workspace their names, and self-signup is off.
import { type Actor, commitChange, getTenantDb, platformApi, resolveTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import {
  ConnectionInputError,
  callConnector,
  createConnection,
} from '../../src/connectors/index.ts';
import {
  DEPLOY_MODE_INVALID,
  deployModeProblem,
  deployModeTest,
  domainSettingsProblem,
  isPlatformHost,
  isPlatformSubdomain,
  PLATFORM_DOMAINS,
  platformAppHost,
  platformHosts,
  resolveWorkspace,
  settingsRefusal,
} from '../../src/domain.ts';
import { tenantLink } from '../../src/jobs/tenant-link.ts';
import { ProvisionError, provision } from '../../src/provision.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { signInAtDeployment as signInAs } from '../auth/support.ts';
import { ensureStandardPlan } from '../signup/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const APP_LABEL = `erp-t${tag()}`;
/** As the owner would name it (`erp-test-admin`): a look-alike, so never a workspace anyway. */
const ADMIN_LABEL = `${APP_LABEL}-admin`;
/** An admin host whose label is not reserved in any way: only the wrapper keeps it apart. */
const OTHER_ADMIN_LABEL = `erp-o${tag()}`;
const OTHER_ADMIN = `${OTHER_ADMIN_LABEL}.vercel.app`;
const APP = `${APP_LABEL}.vercel.app`;
const ADMIN = `${ADMIN_LABEL}.vercel.app`;
/** The sign-in secret the suite's own environment (APP_ENV=test) derives, so cookies stay valid. */
const AUTH_SECRET = 'local-only-auth-secret-for-test-0123456789abcdef';

/** The honoured shape, on the host's production deployment as a free Vercel project has it. */
function honour(extra: Record<string, string | undefined> = {}): void {
  const values: Record<string, string | undefined> = {
    DEPLOY_MODE: 'test',
    APP_ENV: 'staging',
    TENANT_DOMAIN: 'vercel.app',
    APP_DOMAIN: APP,
    ADMIN_HOST: ADMIN,
    VERCEL_ENV: 'production',
    AUTH_SECRET,
    ...extra,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

afterEach(() => vi.unstubAllEnvs());

const app = createApp();
const client = testApp();

const PATHS = [
  ['GET', '/api/health'],
  ['GET', '/api/build'],
  ['POST', '/api/rpc/branding/get'],
  ['POST', '/api/rpc/tenants/mine'],
  ['GET', '/api/auth/get-session'],
  ['GET', '/api/handoff/redeem?token=x'],
  ['GET', '/api/nowhere'],
  ['GET', '/elsewhere'],
] as const;

const request = (host: string, method: string, path: string) =>
  new Request(`https://${host}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });

/** [case, the change to the honoured shape]: each one condition of the mode failing. */
const REFUSED: [string, Record<string, string | undefined>][] = [
  ['an unknown mode', { DEPLOY_MODE: 'preview' }],
  ['an unknown mode that starts like test', { DEPLOY_MODE: 'testing' }],
  ['APP_ENV unset', { APP_ENV: undefined }],
  ['APP_ENV blank', { APP_ENV: '  ' }],
  ['APP_ENV production', { APP_ENV: 'production' }],
  ['APP_ENV Production with a space', { APP_ENV: 'Production ' }],
  ['APP_ENV PRODUCTION with spaces', { APP_ENV: '  PRODUCTION  ' }],
  ['APP_ENV development (local defaults)', { APP_ENV: 'development' }],
  ['APP_ENV test (local defaults)', { APP_ENV: 'test' }],
  ['TENANT_DOMAIN unset', { TENANT_DOMAIN: undefined }],
  ['TENANT_DOMAIN a domain outside the list', { TENANT_DOMAIN: 'example.com' }],
  ['TENANT_DOMAIN another shared domain', { TENANT_DOMAIN: 'netlify.app' }],
  ['TENANT_DOMAIN under the listed domain', { TENANT_DOMAIN: `x.vercel.app` }],
  ['TENANT_DOMAIN ending like the listed domain', { TENANT_DOMAIN: 'evilvercel.app' }],
  ['APP_DOMAIN unset', { APP_DOMAIN: undefined }],
  ['APP_DOMAIN the listed domain itself', { APP_DOMAIN: 'vercel.app' }],
  ['APP_DOMAIN two labels under it', { APP_DOMAIN: `a.${APP}` }],
  ['APP_DOMAIN outside it', { APP_DOMAIN: `${APP_LABEL}.example.com` }],
  ['APP_DOMAIN not a hostname', { APP_DOMAIN: `https://${APP}` }],
  ['APP_DOMAIN a reserved name', { APP_DOMAIN: 'app.vercel.app' }],
  ['APP_DOMAIN another reserved name', { APP_DOMAIN: 'www.vercel.app' }],
  ['ADMIN_HOST unset', { ADMIN_HOST: undefined }],
  ['ADMIN_HOST two labels under it', { ADMIN_HOST: `admin.${APP}` }],
  ['ADMIN_HOST outside it', { ADMIN_HOST: `admin.example.com` }],
  ['ADMIN_HOST not a hostname', { ADMIN_HOST: `${ADMIN}/x` }],
  ['ADMIN_HOST a reserved name', { ADMIN_HOST: 'admin.vercel.app' }],
  ['ADMIN_HOST equal to APP_DOMAIN', { ADMIN_HOST: APP.toUpperCase() }],
];

describe('DEPLOY_MODE: the decision', () => {
  it('the shared platform domains are a fixed list in code', () => {
    expect(PLATFORM_DOMAINS).toEqual(['vercel.app']);
    expect(Object.isFrozen(PLATFORM_DOMAINS)).toBe(true);
    expect(DEPLOY_MODE_INVALID).toBe('deploy-mode-invalid');
  });

  it('the honoured shape: test mode, read trimmed and in lower case, nesting lifted', () => {
    for (const mode of ['test', ' Test ', 'TEST']) {
      honour({ DEPLOY_MODE: mode });
      expect(deployModeProblem(), mode).toBeNull();
      expect(deployModeTest(), mode).toBe(true);
      expect(domainSettingsProblem(), mode).toBeNull();
      expect(settingsRefusal(), mode).toBeNull();
      expect(platformAppHost(), mode).toBe(APP);
    }
    // Case, a port and a trailing dot are read as for the other domain settings.
    honour({ TENANT_DOMAIN: 'Vercel.APP.', APP_DOMAIN: `${APP.toUpperCase()}:443` });
    expect(deployModeTest()).toBe(true);
    // Any APP_ENV that is not production nor local: the hosted test uses staging.
    honour({ APP_ENV: 'preview', VERCEL_ENV: 'preview' });
    expect(deployModeTest()).toBe(true);
  });

  it.each(REFUSED)('%s: refused, not honoured, named in the problem', (_case, change) => {
    honour(change);
    const problem = deployModeProblem();
    expect(problem).not.toBeNull();
    expect(deployModeTest()).toBe(false);
    expect(settingsRefusal()).toEqual({ reason: 'deploy-mode-invalid', problem });
  });

  it('DEPLOY_MODE unset: everything as before', () => {
    honour({ DEPLOY_MODE: undefined });
    expect(deployModeProblem()).toBeNull();
    expect(deployModeTest()).toBe(false);
    expect(platformHosts()).toEqual([]);
    expect(isPlatformHost(APP)).toBe(false);
    expect(platformAppHost()).toBe(`app.${APP}`);
    // The nested setting stays refused on the host's production deployment.
    expect(domainSettingsProblem()).toMatch(/one under the other/);
    expect(settingsRefusal()?.reason).toBe('tenant-domain-invalid');
    vi.stubEnv('DEPLOY_MODE', '   ');
    expect(deployModeProblem()).toBeNull();
    expect(settingsRefusal()?.reason).toBe('tenant-domain-invalid');
  });

  it('the platform hosts are known while DEPLOY_MODE is set, honoured or not', () => {
    honour();
    expect(platformHosts()).toEqual([APP, ADMIN]);
    for (const host of [APP, ADMIN, APP.toUpperCase(), `${APP}.`, `${ADMIN}:443`]) {
      expect(isPlatformHost(host), host).toBe(true);
    }
    expect(isPlatformHost(`x.${APP}`)).toBe(false);
    expect(isPlatformSubdomain(APP_LABEL)).toBe(true);
    expect(isPlatformSubdomain(` ${ADMIN_LABEL.toUpperCase()} `)).toBe(true);
    expect(isPlatformSubdomain('acme')).toBe(false);
    honour({ APP_ENV: 'production' });
    expect(platformHosts()).toEqual([APP, ADMIN]);
  });
});

describe('DEPLOY_MODE: the client API refuses in production configuration', () => {
  it.each(REFUSED)('%s: every route answers 503 deploy-mode-invalid', async (_case, change) => {
    honour(change);
    for (const [method, path] of PATHS) {
      for (const host of [APP, `acme.vercel.app`, `app.${APP}`]) {
        const res = await app.fetch(request(host, method, path));
        expect(res.status, `${method} ${host}${path}`).toBe(503);
        expect(await res.json()).toEqual({ ok: false, reason: 'deploy-mode-invalid' });
      }
    }
  });

  it('logs one line naming the problem when the API is made', () => {
    honour({ APP_ENV: 'Production ' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      createApp();
      const lines = log.mock.calls.map((c) => c.join(' '));
      expect(lines).toEqual([
        'api: refusing to serve: DEPLOY_MODE=test is refused with APP_ENV=production',
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it('DEPLOY_MODE unset with nested domains: still refused under VERCEL_ENV=production', async () => {
    honour({ DEPLOY_MODE: undefined });
    for (const [method, path] of PATHS) {
      const res = await app.fetch(request(`app.${APP}`, method, path));
      expect(res.status, `${method} ${path}`).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
    }
  });
});

describe('DEPLOY_MODE=test honoured: the hosts, the workspaces, signup', () => {
  let workspace: SeededTenant;
  let owner: string;

  beforeAll(async () => {
    honour();
    owner = `owner${tag()}@example.test`;
    workspace = await seedTenant({
      subdomain: `ws${tag()}`,
      plan: `plan${tag()}`,
      users: [owner],
    });
    vi.unstubAllEnvs();
  }, 60_000);

  afterAll(async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.tenant_domains where hostname = any($1::text[])', [
        [APP, ADMIN, OTHER_ADMIN],
      ]),
    );
  });

  it('serves on the app host and on a workspace host, also on the production deployment', async () => {
    honour();
    expect(workspace.host).toBe(`${workspace.subdomain}.vercel.app`);
    const health = await app.fetch(request(APP, 'GET', '/api/health'));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, region: 'eu' });
    // The platform address is APP_DOMAIN itself: a procedure of the app host answers there.
    expect((await client.as(null, APP).call('tenants.mine')).status).toBe(401);
    expect((await client.as(null, APP).call('branding.get')).status).toBe(404);
    // app.<APP_DOMAIN> is nothing in test mode.
    expect((await client.as(null, `app.${APP}`).call('tenants.mine')).status).toBe(404);
    // The workspace answers.
    expect((await client.as(null, workspace.host).call('branding.get')).status).toBe(200);
    expect((await client.as(null, workspace.host).call('tenants.mine')).status).toBe(404);
    const session = await signInAs(owner, workspace.host);
    expect((await client.as(session, workspace.host).call('me.get')).status).toBe(200);
    // The app host lists the workspace and hands over into it.
    const onApp = await signInAs(owner, APP);
    const mine = await client.as(onApp, APP).call('tenants.mine');
    expect(mine.status).toBe(200);
    expect((mine.data as { tenants: { id: string }[] }).tenants).toContainEqual(
      expect.objectContaining({ id: workspace.tenantId, host: workspace.host }),
    );
    const handoff = await client.as(onApp, APP).call('tenants.handoff', {
      tenantId: workspace.tenantId,
    });
    expect(handoff.status).toBe(200);
    expect(new URL((handoff.data as { url: string }).url).hostname).toBe(workspace.host);
  }, 60_000);

  /** [case, ADMIN_HOST, its label, whether `resolveTenant` alone would resolve it]. */
  const ADMIN_CASES: [string, string, string, boolean][] = [
    ['an admin host named like erp-test-admin (a look-alike)', ADMIN, ADMIN_LABEL, false],
    ['an admin host of any other name', OTHER_ADMIN, OTHER_ADMIN_LABEL, true],
  ];

  it.each(ADMIN_CASES)(
    '%s: a tenant_domains row for the platform hosts gives no tenant at any caller',
    async (_case, admin, adminLabel, bites) => {
      honour({ ADMIN_HOST: admin });
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
           select h, $2::uuid, 'subdomain', 'active', now() from unnest($1::text[]) h
           on conflict do nothing`,
          [[APP, admin], workspace.tenantId],
        ),
      );
      // The row bites without the wrapper: resolution itself gives the workspace for the app
      // host, and for an admin host whose label is not a look-alike (`-admin` is one).
      expect((await resolveTenant(APP))?.tenantId).toBe(workspace.tenantId);
      expect((await resolveTenant(admin))?.tenantId ?? null).toBe(
        bites ? workspace.tenantId : null,
      );

      // The wrapper every caller uses, by hostname and by an honoured preview name.
      for (const host of [APP, admin, APP.toUpperCase(), `${admin}.`, `${APP}:443`]) {
        expect(await resolveWorkspace(host), host).toBeNull();
      }
      for (const name of [APP_LABEL, adminLabel.toUpperCase()]) {
        expect(await resolveWorkspace(workspace.host, { previewTenant: name }), name).toBeNull();
      }
      expect((await resolveWorkspace(workspace.host))?.tenantId).toBe(workspace.tenantId);

      // middleware/host.ts: the app host stays the app host, the admin host is nothing.
      expect((await client.as(null, APP).call('branding.get')).status).toBe(404);
      expect((await client.as(null, APP).call('tenants.mine')).status).toBe(401);
      expect((await client.as(null, admin).call('branding.get')).status).toBe(404);
      expect((await client.as(null, admin).call('tenants.mine')).status).toBe(404);
      // ... and through a preview name, where the host's deployment honours one (not production).
      vi.stubEnv('VERCEL_ENV', 'preview');
      for (const name of [APP_LABEL, adminLabel]) {
        const manifest = await client
          .as(null, workspace.host)
          .get(`/api/manifest.webmanifest?__tenant=${name}`);
        expect(manifest.status, name).toBe(404);
        const rpc = await client.fetch(
          new Request(`https://${APP}/api/rpc/branding/get`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-tenant': name },
            body: JSON.stringify({ json: {} }),
          }),
        );
        expect(rpc.status, name).toBe(404);
      }
      vi.stubEnv('VERCEL_ENV', 'production');

      // auth/instance.ts (§6.1): a session made on either platform host carries no tenant, and
      // (§6.2) is refused on the workspace.
      for (const host of [APP, admin]) {
        const session = await signInAs(owner, host);
        const [row] = await withConn('migrator', 'platform', (c) =>
          c.query<{ tenant_id: string | null; host: string | null }>(
            `select tenant_id::text, host from auth.session
              where user_id = $1::uuid order by created_at desc limit 1`,
            [session.userId],
          ),
        );
        expect(row, host).toEqual({ tenant_id: null, host });
        expect((await client.as(session, workspace.host).call('me.get')).status, host).toBe(401);
      }

      // jobs/tenant-link.ts and procedures/tenants.ts: an organization whose stored host is a
      // platform host has no link, is not listed and cannot be handed over into.
      const onApp = await signInAs(owner, APP);
      const metadata = async (host: string) =>
        withConn('migrator', 'platform', (c) =>
          c.query('update auth.organization set metadata = $2 where id = $1::uuid', [
            workspace.tenantId,
            JSON.stringify({ host }),
          ]),
        );
      try {
        for (const host of [APP, admin]) {
          await metadata(host);
          await expect(tenantLink(workspace.tenantId, '/'), host).rejects.toMatchObject({
            code: 'no_host',
          });
          const mine = await client.as(onApp, APP).call('tenants.mine');
          expect(mine.status, host).toBe(200);
          expect((mine.data as { tenants: unknown[] }).tenants, host).toEqual([]);
          const handoff = await client.as(onApp, APP).call('tenants.handoff', {
            tenantId: workspace.tenantId,
          });
          expect(handoff.status, host).toBe(404);
        }
      } finally {
        await metadata(workspace.host);
      }
      expect(await tenantLink(workspace.tenantId, '/x')).toBe(`https://${workspace.host}/x`);

      // connectors/store.ts and connectors/call.ts: a platform host is the platform's own.
      const db = getTenantDb(workspace.tenantId);
      const actor: Actor = {
        userId: workspace.users[owner] ?? null,
        staffId: null,
        requestId: `req-${tag()}`,
      };
      for (const host of [APP, admin]) {
        const created = createConnection(
          db,
          actor,
          {
            id: newId(),
            key: `c_${tag()}`,
            name: 'Platform host',
            connector: 'http',
            settings: { baseUrl: `https://${host}/v1`, auth: 'none' },
          },
          { features: ['connectors.http'] },
        );
        await expect(created, host).rejects.toBeInstanceOf(ConnectionInputError);
        await expect(created, host).rejects.toMatchObject({
          issues: [expect.objectContaining({ path: 'settings.baseUrl', code: 'host' })],
        });
        const id = await storedConnection(db, actor, host);
        const res = await callConnector(db, actor, {
          connectionId: id,
          operation: 'request',
          input: { method: 'GET', path: '/ping' },
          source: 'test',
          features: ['connectors.http'],
        });
        expect(res, host).toMatchObject({ ok: false, code: 'self_host' });
      }
    },
    120_000,
  );

  it('self-signup is off: start and status answer a named refusal', async () => {
    honour();
    const session = await signInAs(owner, APP);
    const terms = await client.as(session, APP).call('signup.terms', {});
    expect(terms.status).toBe(422);
    expect((terms.data as { data: { issues: unknown[] } }).data.issues).toEqual([
      { path: 'signup', code: 'self_signup_off' },
    ]);
    const start = await client.as(session, APP).call('signup.start', {
      workspaceName: 'Acme Ltd',
      seats: 1,
      subdomain: `acme${tag()}`,
    });
    expect(start.status).toBe(422);
    expect((start.data as { data: { issues: unknown[] } }).data.issues).toEqual([
      { path: 'signup', code: 'self_signup_off' },
    ]);
    const status = await client.as(session, APP).call('signup.status', { signupId: newId() });
    expect(status.status).toBe(422);
    expect((status.data as { data: { issues: unknown[] } }).data.issues).toEqual([
      { path: 'signup', code: 'self_signup_off' },
    ]);
  }, 60_000);

  it('provisioning never gives a workspace the name of a platform host', async () => {
    await ensureStandardPlan();
    const userId = workspace.users[owner] ?? null;
    const signupFor = (subdomain: string) =>
      platformApi().signup_create({
        id: newId(),
        email: `owner${tag()}@example.test`,
        userId,
        companyName: 'Platform name',
        subdomain,
        planKey: 'standard',
        seats: 1,
      });
    for (const [admin, subdomain] of [
      [ADMIN, APP_LABEL],
      [OTHER_ADMIN, OTHER_ADMIN_LABEL],
    ] as const) {
      honour({ ADMIN_HOST: admin });
      const signup = await signupFor(subdomain);
      const refused = provision(signup.id);
      await expect(refused, subdomain).rejects.toBeInstanceOf(ProvisionError);
      await expect(refused, subdomain).rejects.toMatchObject({ reason: 'platform_host' });
      // Nothing was written for it: the signup is not paid and has no tenant.
      expect(await platformApi().signup_get(signup.id), subdomain).toMatchObject({
        status: 'started',
        tenantId: null,
      });
    }
    // A look-alike admin label (`-admin`) cannot even be signed up.
    honour();
    await expect(signupFor(ADMIN_LABEL)).rejects.toMatchObject({ code: 'RESERVED_SUBDOMAIN' });
  });
});

/** A connection row naming `host`, written as `create` would for an earlier setting. */
async function storedConnection(
  db: ReturnType<typeof getTenantDb>,
  actor: Actor,
  host: string,
): Promise<string> {
  const id = newId();
  return commitChange(db, {
    actor,
    action: 'connection.create',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, status)
         values ($1::uuid, $2::uuid, $3, $4, 'http', $5, $6::jsonb, null, '{}'::text[], 'active')`,
        [
          tx.tenantId,
          id,
          `c_${tag()}`,
          'Stored platform host',
          host,
          JSON.stringify({ baseUrl: `https://${host}/v1`, auth: 'none' }),
        ],
      );
      return id;
    },
    audit: () => ({}),
    events: () => [{ topic: 'connection.create', payload: { connectionId: id } }],
  });
}
