// Workspaces under their own domain through the client API (item 1.11, docs/design/part-01.md
// sections 2.8 and 5, row 1.11). `APP_DOMAIN` keeps the test value (`app.<APP_DOMAIN>` is the app
// host); `TENANT_DOMAIN` is a domain of this file. Provisioning gives `<name>.<TENANT_DOMAIN>`;
// `<name>.<APP_DOMAIN>`, `app.<TENANT_DOMAIN>` and every reserved or look-alike name reach no
// tenant and cannot be signed up; a session made on the workspace is refused on the app host and
// the other way round, so the app host hands over only through the one-time link; a custom name
// under either domain is refused. Host parsing: ports, case, a trailing dot, extra labels.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PlatformApiError, platformApi, resolveTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { requestDomain } from '../../src/custom-domains.ts';
import { provision } from '../../src/provision.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  ensureCrmTemplate,
  ensureStandardPlan,
  startSignup,
  unique,
} from '../signup/support.ts';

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

const APP_DOMAIN = APP_HOST.slice('app.'.length);
const WS = `ws-${unique('d').slice(1, 9)}.example`;
const LOOK_ALIKES = ['4pp', '4dmin', 'supp0rt', 'w-w-w', 'my-admin', 'login-acme', 'st4ff'];

const app = testApp();
let workspace: { tenantId: string; host: string; subdomain: string; email: string };
const savedInbox = process.env.FAKE_INBOX_DIR;

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-tenant-domain-'));
  vi.stubEnv('TENANT_DOMAIN', `${WS}:8443`);
  await ensureStandardPlan();
  await ensureCrmTemplate();
  const signup = await startSignup();
  const made = await provision(signup.id);
  workspace = {
    tenantId: made.tenantId,
    host: made.host,
    subdomain: signup.subdomain,
    email: signup.email,
  };
}, 60_000);

afterAll(() => {
  vi.unstubAllEnvs();
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
});

const visit = (host: string) => app.as(null, host).call('branding.get');

describe('workspace hosts under TENANT_DOMAIN', () => {
  it('provisioning gives <name>.<TENANT_DOMAIN>, in the domain table and the organization', async () => {
    expect(workspace.host).toBe(`${workspace.subdomain}.${WS}`);
    expect((await resolveTenant(workspace.host))?.tenantId).toBe(workspace.tenantId);
    const [org] = await withConn('migrator', 'platform', (c) =>
      c.query<{ metadata: string }>('select metadata from auth.organization where id = $1', [
        workspace.tenantId,
      ]),
    );
    expect(JSON.parse(org?.metadata ?? '{}')).toMatchObject({ host: workspace.host });
  });

  it('the workspace answers with ports, case and a trailing dot', async () => {
    const { host } = workspace;
    for (const on of [host, host.toUpperCase(), `${host}:8443`, `${host}.`]) {
      const res = await visit(on);
      expect(res.status, on).toBe(200);
    }
  });

  it('<name>.<APP_DOMAIN>, app.<TENANT_DOMAIN>, extra labels, reserved names and look-alikes reach no tenant', async () => {
    const { subdomain } = workspace;
    // A row under APP_DOMAIN, as it was before TENANT_DOMAIN: it must not help.
    const old = `${subdomain}.${APP_DOMAIN}`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'subdomain', 'active', now())`,
        [old, workspace.tenantId],
      ),
    );
    const hosts = [
      old,
      old.toUpperCase(),
      `${old}.:443`,
      `app.${WS}`,
      `x.${subdomain}.${WS}`,
      WS,
      ...['admin', 'www', 'api', 'support', ...LOOK_ALIKES].map((n) => `${n}.${WS}`),
    ];
    for (const host of hosts) {
      const res = await visit(host);
      expect(res.status, host).toBe(404);
    }
    // app.<APP_DOMAIN> stays the app host: a procedure of the app host answers there.
    expect((await app.as(null, APP_HOST).call('tenants.mine')).status).toBe(401);
    expect((await app.as(null, `app.${WS}`).call('tenants.mine')).status).toBe(404);
  });

  it('a session made on the workspace is refused on app.<APP_DOMAIN>; the app host hands over only through the one-time link', async () => {
    const onWorkspace = await signInAs(workspace.email, workspace.host);
    expect((await app.as(onWorkspace, workspace.host).call('me.get')).status).toBe(200);
    expect((await app.as(onWorkspace, APP_HOST).call('tenants.mine')).status).toBe(401);

    const onApp = await signInAs(workspace.email, APP_HOST);
    expect((await app.as(onApp, workspace.host).call('me.get')).status).toBe(401);
    const mine = await app.as(onApp, APP_HOST).call('tenants.mine');
    expect(mine.status).toBe(200);
    expect((mine.data as { tenants: { id: string; host: string }[] }).tenants).toContainEqual(
      expect.objectContaining({ id: workspace.tenantId, host: workspace.host }),
    );
    const handoff = await app.as(onApp, APP_HOST).call('tenants.handoff', {
      tenantId: workspace.tenantId,
    });
    expect(handoff.status).toBe(200);
    const url = new URL((handoff.data as { url: string }).url);
    expect(url.hostname).toBe(workspace.host);
    // The link works on the workspace only, once.
    const redeemed = await app.as(null, url.host).get(`${url.pathname}${url.search}`);
    expect(redeemed.status).toBe(302);
    const cookie = redeemed.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    expect(cookie).not.toBe('');
    expect((await app.as({ cookie }, workspace.host).call('me.get')).status).toBe(200);
    expect((await app.as({ cookie }, APP_HOST).call('tenants.mine')).status).toBe(401);
    const again = await app.as(null, url.host).get(`${url.pathname}${url.search}`);
    expect(again.status).toBe(404);
  });

  it('a reserved or look-alike name, app included, cannot be signed up or provisioned', async () => {
    const email = `${unique('owner')}@example.test`;
    const userId = await findOrCreateUser(email);
    const session = await signInAs(email, APP_HOST);
    for (const subdomain of ['app', 'admin', ...LOOK_ALIKES]) {
      const res = await app.as(session, APP_HOST).call('signup.start', {
        workspaceName: 'Acme Ltd',
        seats: 1,
        subdomain,
      });
      expect(res.status, subdomain).toBe(422);
      expect((res.data as { data: { issues: unknown[] } }).data.issues, subdomain).toEqual([
        { path: 'subdomain', code: 'reserved' },
      ]);
      // The platform function itself refuses the signup, so nothing can be provisioned.
      await expect(
        platformApi().signup_create({
          id: newId(),
          email,
          userId,
          companyName: 'Acme Ltd',
          subdomain,
          planKey: 'standard',
          seats: 1,
        }),
        subdomain,
      ).rejects.toBeInstanceOf(PlatformApiError);
    }
  });

  it('a custom name at or under either domain is refused', async () => {
    const actor = { userId: null, staffId: null, requestId: 'tenant-domain-test' };
    for (const name of [
      WS,
      `shop.${WS}`,
      `${workspace.subdomain}.${WS}`,
      `SHOP.${WS}.`,
      APP_DOMAIN,
      `shop.${APP_DOMAIN}`,
      `a.b.${APP_DOMAIN}`,
      `app.example-shop.test`,
    ]) {
      await expect(requestDomain(workspace.tenantId, actor, name), name).rejects.toMatchObject({
        code: 'RESERVED_HOSTNAME',
      });
    }
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(`select 1 from platform.tenant_domains where tenant_id = $1 and kind = 'custom'`, [
        workspace.tenantId,
      ]),
    );
    expect(rows).toEqual([]);
  });
});
