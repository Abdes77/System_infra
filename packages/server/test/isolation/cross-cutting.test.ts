// K1, cross-cutting attacks on the tenant boundary that no single procedure shows: the preview
// parameter in production mode, a hand-off token on another tenant's host, the cookie of a member
// of both tenants replayed on the other host, a relation field and a filter naming B's ids, B's
// file through A's host, A's draft and preview asked for B's ids, and A's invitation accepted on
// B's host. With workspaces under their own domain (item 1.11): A's workspace session on
// `app.<APP_DOMAIN>`, B's address under `APP_DOMAIN`, and B's workspace address claimed by A as a
// custom domain. Each case has a control that shows the same request works where it belongs.
// Sign-in methods (docs/design/part-05.md 5.2, case 10): the router's host and switch conditions.
import './faults.ts';
import { createHash } from 'node:crypto';
import { PlatformApiError, platformApi, resolveTenant } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AUTH_ALLOWED,
  AUTH_PLATFORM_ONLY,
  AUTH_ROUTE_METHOD,
  type AuthRoute,
} from '../../src/auth/allow-list.ts';
import { authRouter, createAuth, isMember } from '../../src/auth/index.ts';
import { requestDomain } from '../../src/custom-domains.ts';
import { platformAppHost } from '../../src/domain.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
let w: World;
let before: Record<string, string>;

beforeAll(async () => {
  w = await createWorld(app);
  before = await fingerprint(w.b);
}, 180_000);

afterAll(() => {
  // Each case restores what it set; this only guards against a case that threw midway.
  process.env.APP_ENV = savedEnv;
  restoreDomains();
});
const savedEnv = process.env.APP_ENV;
const savedDomains = {
  APP_DOMAIN: process.env.APP_DOMAIN,
  TENANT_DOMAIN: process.env.TENANT_DOMAIN,
};
function restoreDomains(): void {
  for (const [name, value] of Object.entries(savedDomains)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
/**
 * Two domains, as production must have them (item 1.11): the workspaces under the domain of the
 * world's hosts, the platform under another one that neither contains nor lies under it.
 */
function twoDomains(): { app: string; tenant: string } {
  const tenant = w.a.ids.host.slice(w.a.ids.subdomain.length + 1);
  const app = `platform-${tenant}`;
  process.env.APP_DOMAIN = app;
  process.env.TENANT_DOMAIN = tenant;
  return { app, tenant };
}

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};
const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const get = (host: string, path: string, cookie?: string) =>
  app.fetch(
    new Request(`https://${host}${path}`, {
      headers: { origin: `https://${host}`, ...(cookie ? { cookie } : {}) },
      redirect: 'manual',
    }),
  );

describe('cross-cutting attacks', () => {
  it('cross-cutting: the preview parameter in production mode does not move a request to B', async () => {
    process.env.APP_ENV = 'production';
    // A production API serves only with a valid workspace domain (otherwise every answer is 503).
    twoDomains();
    try {
      const preview = { query: `__tenant=${w.b.ids.subdomain}` };
      const headers = { 'x-tenant': w.b.ids.subdomain };
      const me = await callAs(app, { ...asA(), ...preview, headers }, 'me.get');
      expect(me.status, JSON.stringify(me.data)).toBe(200);
      expect((me.data as { tenant: { id: string } }).tenant.id).toBe(w.a.ids.tenantId);
      expect(leaksOf(me.data, w.b)).toEqual([]);
      const branding = await callAs(app, { host: w.a.ids.host, ...preview }, 'branding.get');
      const own = await callAs(app, { host: w.a.ids.host }, 'branding.get');
      expect(branding).toEqual(own);
      expect(leaksOf(branding.data, w.b)).toEqual([]);
    } finally {
      process.env.APP_ENV = savedEnv;
      restoreDomains();
    }
    // Control: outside production the same parameter does move the request to B, so the
    // refusal above is production's and not a parameter that never worked.
    process.env.APP_ENV = 'test';
    try {
      const preview = { query: `__tenant=${w.b.ids.subdomain}` };
      const moved = await callAs(app, { host: w.a.ids.host, ...preview }, 'branding.get');
      const ofB = await callAs(app, { host: w.b.ids.host }, 'branding.get');
      expect(moved).toEqual(ofB);
      const own = await callAs(app, { host: w.a.ids.host }, 'branding.get');
      expect(moved).not.toEqual(own);
    } finally {
      process.env.APP_ENV = savedEnv;
    }
    await expectBUnchanged();
  });

  it("cross-cutting: A's hand-off token on B's host is refused, sets no cookie and is spent", async () => {
    const ticket = await platformApi('client').handoff_create(w.a.ids.ownerId, w.a.ids.tenantId);
    const path = `/api/handoff/redeem?token=${ticket.token}`;
    const onB = await get(w.b.ids.host, path);
    expect(onB.status).toBeGreaterThanOrEqual(400);
    expect(onB.status).toBeLessThan(500);
    expect(onB.headers.getSetCookie()).toEqual([]);
    expect(leaksOf(await onB.text(), w.b)).toEqual([]);
    await expectBUnchanged();
    // The refused redemption spent the token: not even A's own host takes it now.
    expect((await get(w.a.ids.host, path)).status).toBe(404);
    // Control: a fresh token of A works on A's host.
    const fresh = await platformApi('client').handoff_create(w.a.ids.ownerId, w.a.ids.tenantId);
    const onA = await get(w.a.ids.host, `/api/handoff/redeem?token=${fresh.token}`);
    expect(onA.status).toBe(302);
    // The token is stored hashed: the plain token is no key of anything, its hash is.
    const stored = await platformApi('client').handoff_create(w.a.ids.ownerId, w.a.ids.tenantId);
    expect(await platformApi('client').handoff_redeem(stored.token)).toBeNull();
    const hash = createHash('sha256').update(stored.token).digest('hex');
    expect(await platformApi('client').handoff_redeem(hash)).not.toBeNull();
  });

  it('cross-cutting: the cookie of a member of both tenants, from A, is refused on B', async () => {
    const onA = await callAs(app, { host: w.a.ids.host, cookie: w.dual.onA.cookie }, 'me.get');
    expect(onA.status, 'control: the cookie works on its own host').toBe(200);
    for (const [path, input] of [
      ['me.get', undefined],
      ['records.list', { typeId: w.b.ids.sharedTypeId }],
      ['records.get', { typeId: w.b.ids.sharedTypeId, id: w.b.ids.recordId }],
      ['config.resolved', undefined],
    ] as const) {
      const onB = await callAs(app, { host: w.b.ids.host, cookie: w.dual.onA.cookie }, path, input);
      expect(onB.status, path).toBe(401);
      expect(leaksOf(onB.data, w.b, [w.b.ids.recordId]), path).toEqual([]);
    }
    await expectBUnchanged();
  });

  it("cross-cutting: a relation field holding B's record id resolves no label", async () => {
    const created = await callAs(app, asA(), 'records.create', {
      typeId: w.shared.sharedTypeId,
      values: { [w.shared.nameFieldId]: 'points at B', [w.shared.refFieldId]: w.b.ids.recordId },
    });
    expect([200, 422], JSON.stringify(created.data)).toContain(created.status);
    expect(leaksOf(created.data, w.b, [w.b.ids.recordId])).toEqual([]);
    const labels = await callAs(app, asA(), 'records.labels', {
      typeId: w.shared.sharedTypeId,
      ids: [w.b.ids.recordId],
    });
    expect(labels).toEqual({ status: 200, data: {} });
    if (created.status === 200) {
      const id = (created.data as { id: string }).id;
      const read = await callAs(app, asA(), 'records.get', { typeId: w.shared.sharedTypeId, id });
      expect(read.status).toBe(200);
      // The value is returned as stored (permissions.md §3.7); nothing else of the target.
      expect(leaksOf(read.data, w.b, [w.b.ids.recordId])).toEqual([]);
      const list = await callAs(app, asA(), 'records.list', { typeId: w.shared.sharedTypeId });
      expect(leaksOf(list.data, w.b, [w.b.ids.recordId])).toEqual([]);
    }
    // Control: A's own record has its label.
    const own = await callAs(app, asA(), 'records.labels', {
      typeId: w.shared.sharedTypeId,
      ids: [w.a.ids.recordId],
    });
    expect(Object.keys(own.data as object)).toEqual([w.a.ids.recordId]);
    await expectBUnchanged();
  });

  it("cross-cutting: a filter expression naming B's field id is refused", async () => {
    const filter = {
      v: 1,
      root: { op: 'eq', left: { field: w.b.ids.fieldId }, right: { value: w.b.sentinel } },
    };
    for (const [path, input] of [
      ['records.list', { typeId: w.shared.sharedTypeId, filter }],
      ['records.totals', { typeId: w.shared.sharedTypeId, filter, measures: [{ fn: 'count' }] }],
      [
        'records.totals',
        {
          typeId: w.shared.sharedTypeId,
          groupBy: { field: w.b.ids.fieldId },
          measures: [{ fn: 'count' }],
        },
      ],
    ] as const) {
      const answer = await callAs(app, asA(), path, input);
      expect(answer.status, JSON.stringify(answer.data)).toBe(422);
      expect(JSON.stringify(answer.data)).toContain('unknown_field');
      expect(leaksOf(answer.data, w.b, [w.b.ids.fieldId, w.b.sentinel])).toEqual([]);
    }
    // Control: the same filter on A's shared field is answered.
    const own = await callAs(app, asA(), 'records.list', {
      typeId: w.shared.sharedTypeId,
      filter: { ...filter, root: { ...filter.root, left: { field: w.shared.nameFieldId } } },
    });
    expect(own.status).toBe(200);
    await expectBUnchanged();
  });

  it("cross-cutting: B's file id through /api/files/:id on A's host is not found", async () => {
    for (const cookie of [w.a.owner.cookie, undefined]) {
      const res = await get(w.a.ids.host, `/api/files/${w.b.ids.fileId}`, cookie);
      expect(res.status).toBe(404);
      expect(leaksOf(await res.text(), w.b, [w.b.ids.fileId])).toEqual([]);
    }
    // Control: A's own logo is served on A's host, and B's on B's.
    expect((await get(w.a.ids.host, `/api/files/${w.a.ids.fileId}`)).status).toBe(200);
    expect((await get(w.b.ids.host, `/api/files/${w.b.ids.fileId}`)).status).toBe(200);
    await expectBUnchanged();
  });

  it("cross-cutting: A's draft and preview asked for with B's ids give nothing of B", async () => {
    const preview = { ...asA(), headers: { 'x-config-preview': '1' } };
    const calls: [string, unknown][] = [
      ['records.get', { typeId: w.shared.sharedTypeId, id: w.b.ids.recordId }],
      ['records.labels', { typeId: w.shared.sharedTypeId, ids: [w.b.ids.recordId] }],
      ['records.list', { typeId: w.b.draftTypeId }],
      ['records.list', { typeId: w.b.ids.typeId }],
      ['config.resolved', undefined],
      ['builder.draftGet', undefined],
    ];
    for (const [path, input] of calls) {
      const answer = await callAs(app, preview, path, input);
      expect([200, 404], `${path}: ${JSON.stringify(answer.data)}`).toContain(answer.status);
      const sent = [w.b.ids.recordId, w.b.draftTypeId, w.b.ids.typeId];
      expect(leaksOf(answer.data, w.b, answer.status === 200 ? [] : sent), path).toEqual([]);
    }
    // Control: A's preview knows A's own draft-only type (no role has rights on it: 403), the
    // published configuration does not (404).
    const own = await callAs(app, preview, 'records.list', { typeId: w.a.draftTypeId });
    expect(own.status, JSON.stringify(own.data)).toBe(403);
    const published = await callAs(app, asA(), 'records.list', { typeId: w.a.draftTypeId });
    expect(published.status, JSON.stringify(published.data)).toBe(404);
    await expectBUnchanged();
  });

  it("cross-cutting: an invitation of A accepted on B's host is refused and makes no member", async () => {
    const email = `invitee.cross.${w.a.sentinel}@example.test`;
    const invited = await callAs(app, asA(), 'members.invite', {
      email,
      roleIds: [w.shared.roleId],
    });
    expect(invited.status, JSON.stringify(invited.data)).toBe(200);
    const invitationId = (invited.data as { id: string }).id;
    const accept = (host: string, cookie: string) =>
      app.fetch(
        new Request(`https://${host}/api/auth/organization/accept-invitation`, {
          method: 'POST',
          headers: { origin: `https://${host}`, 'content-type': 'application/json', cookie },
          body: JSON.stringify({ invitationId }),
        }),
      );
    const onB = await signInAs(email, w.b.ids.host);
    // Signing in on B's host made a session of B; from here nothing of B may change.
    const signedIn = await fingerprint(w.b);
    const refused = await accept(w.b.ids.host, onB.cookie);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(await isMember(w.b.ids.tenantId, onB.userId)).toBe(false);
    expect(await isMember(w.a.ids.tenantId, onB.userId)).toBe(false);
    expect(changed(signedIn, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    // Control: on A's host the same invitation is accepted.
    const onA = await signInAs(email, w.a.ids.host);
    expect((await accept(w.a.ids.host, onA.cookie)).status).toBe(200);
    expect(await isMember(w.a.ids.tenantId, onA.userId)).toBe(true);
  });

  it("cross-cutting: with two domains, A's workspace session is refused on app.<APP_DOMAIN> and B's old address reaches nobody", async () => {
    // An earlier case signed someone in on B's host: compare with B as it is now.
    const start = await fingerprint(w.b);
    const domains = twoDomains();
    const oldOfB = `${w.b.ids.subdomain}.${domains.app}`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'subdomain', 'active', now())`,
        [oldOfB, w.b.ids.tenantId],
      ),
    );
    try {
      for (const appEnv of ['test', 'production']) {
        process.env.APP_ENV = appEnv;
        const own = await callAs(app, asA(), 'me.get');
        expect(own.status, 'control: the cookie works on its workspace').toBe(200);
        const appHost = `app.${domains.app}`;
        const onApp = await callAs(
          app,
          { host: appHost, cookie: w.a.owner.cookie },
          'tenants.mine',
        );
        expect(onApp.status, appEnv).toBe(401);
        expect(leaksOf(onApp.data, w.b)).toEqual([]);
        // B's address under APP_DOMAIN (a row as it was before TENANT_DOMAIN was set) and the app
        // address under TENANT_DOMAIN reach no tenant, with A's cookie or without one.
        for (const host of [
          oldOfB,
          `${w.a.ids.subdomain}.${domains.app}`,
          `app.${domains.tenant}`,
        ]) {
          for (const cookie of [undefined, w.a.owner.cookie]) {
            const res = await callAs(app, { host, ...(cookie ? { cookie } : {}) }, 'branding.get');
            expect(res.status, host).toBe(404);
            expect(leaksOf(res.data, w.b)).toEqual([]);
          }
        }
      }
      process.env.APP_ENV = savedEnv;
      // Control: with one domain the same row is B's address again.
      restoreDomains();
      expect((await resolveTenant(oldOfB))?.tenantId).toBe(w.b.ids.tenantId);
    } finally {
      process.env.APP_ENV = savedEnv;
      restoreDomains();
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.tenant_domains where hostname = $1', [oldOfB]),
      );
    }
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("cross-cutting: A cannot claim B's workspace address, or any name under either domain, as a custom domain", async () => {
    const start = await fingerprint(w.b);
    const actor = { userId: w.a.ids.ownerId, staffId: null, requestId: 'cross-cutting-domains' };
    const refusedNames = (app: string, tenant: string) => [
      `${w.b.ids.subdomain}.${tenant}`,
      `x.${w.b.ids.subdomain}.${tenant}`,
      `${w.b.ids.subdomain}.${app}`,
      `admin.${app}`,
      `fresh${w.a.sentinel}.${tenant}`.toLowerCase(),
      tenant,
      app,
    ];
    try {
      for (const setting of ['one domain', 'two domains'] as const) {
        const domains =
          setting === 'two domains'
            ? twoDomains()
            : { app: process.env.APP_DOMAIN ?? '', tenant: process.env.APP_DOMAIN ?? '' };
        for (const name of refusedNames(domains.app, domains.tenant)) {
          const attempt = requestDomain(w.a.ids.tenantId, actor, name.toUpperCase());
          await expect(attempt, `${setting}: ${name}`).rejects.toBeInstanceOf(PlatformApiError);
          await expect(
            requestDomain(w.a.ids.tenantId, actor, name),
            `${setting}: ${name}`,
          ).rejects.toMatchObject({ code: 'RESERVED_HOSTNAME' });
        }
        // B's workspace address is still B's.
        const ref = await resolveTenant(`${w.b.ids.subdomain}.${domains.tenant}`);
        expect(ref?.tenantId, setting).toBe(w.b.ids.tenantId);
        restoreDomains();
      }
    } finally {
      restoreDomains();
    }
    const ofA = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select hostname from platform.tenant_domains where tenant_id = $1::uuid and kind = 'custom'`,
        [w.a.ids.tenantId],
      ),
    );
    expect(ofA).toEqual([]);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
  it('signin: 10. platform-only routes answer 404 on a tenant host, every new route 404 on every host while SIGNIN_METHODS is empty, a password route 404 on a tenant whose policy lacks it', async () => {
    const start = await fingerprint(w.b);
    const platform = platformAppHost('localhost');
    const route = (r: AuthRoute) => {
      const [method = 'GET', path = ''] = r.split(' ');
      return (host: string) =>
        new Request(`https://${host}/api/auth${path}`, {
          method,
          headers: { origin: `https://${host}`, cookie: w.a.owner.cookie },
          ...(method === 'POST' ? { body: '{}' } : {}),
        });
    };
    const methodOf = (r: AuthRoute) => AUTH_ROUTE_METHOD[r] ?? [];
    const newRoutes = AUTH_ALLOWED.filter((r) => methodOf(r).some((m) => m !== 'email-code'));
    const allMethods = ['password', 'passkey', 'google', 'microsoft', 'totp'];
    const providers = {
      GOOGLE_CLIENT_ID: 'k1-google',
      GOOGLE_CLIENT_SECRET: 'k1-google-secret',
      MICROSOFT_CLIENT_ID: 'k1-microsoft',
      MICROSOFT_CLIENT_SECRET: 'k1-microsoft-secret',
    };
    const spies: { mockRestore(): void }[] = [];
    try {
      // Every new route, every host, while SIGNIN_METHODS is empty: 404, the library untouched.
      vi.stubEnv('SIGNIN_METHODS', '');
      const dormant = createAuth({ builtMethods: allMethods });
      const dormantCalls = vi.spyOn(dormant, 'handler');
      spies.push(dormantCalls);
      for (const host of [w.a.ids.host, w.b.ids.host, platform]) {
        for (const r of newRoutes) {
          const res = await authRouter(dormant).fetch(route(r)(host));
          expect(res.status, `${r} on ${host}`).toBe(404);
        }
      }
      expect(dormantCalls).not.toHaveBeenCalled();

      // Every platform-only route on a tenant host, its method built and on: 404.
      const allOn = createAuth({
        builtMethods: allMethods,
        tenantFeatures: async () => ['signin.methods', 'signin.policy'],
      });
      const allOnCalls = vi.spyOn(allOn, 'handler');
      spies.push(allOnCalls);
      vi.stubEnv('SIGNIN_METHODS', allMethods.join(','));
      for (const [name, value] of Object.entries(providers)) vi.stubEnv(name, value);
      for (const host of [w.a.ids.host, w.b.ids.host]) {
        for (const r of AUTH_PLATFORM_ONLY) {
          const res = await authRouter(allOn).fetch(route(r)(host));
          expect(res.status, `${r} on ${host}`).toBe(404);
        }
      }
      expect(allOnCalls).not.toHaveBeenCalled();

      // A password route on B, whose policy lacks the password (no sign-in key): 404 from the
      // policy, for the password is built and switched on. Control: A offers it, the library
      // answers there.
      vi.unstubAllEnvs();
      vi.stubEnv('SIGNIN_METHODS', 'password');
      const password = createAuth({
        builtMethods: ['password'],
        tenantFeatures: async (id) => (id === w.a.ids.tenantId ? ['signin.methods'] : []),
      });
      const passwordCalls = vi.spyOn(password, 'handler');
      spies.push(passwordCalls);
      const passwordRoutes = AUTH_ALLOWED.filter((r) => methodOf(r).includes('password'));
      expect(passwordRoutes.length).toBe(3);
      for (const r of passwordRoutes) {
        const res = await authRouter(password).fetch(route(r)(w.b.ids.host));
        expect(res.status, `${r} on B`).toBe(404);
      }
      expect(passwordCalls).not.toHaveBeenCalled();
      const control = await authRouter(password).fetch(route('POST /sign-in/email')(w.a.ids.host));
      expect(control.status, 'control: the library answers on A').not.toBe(404);
      expect(passwordCalls).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      for (const spy of spies) spy.mockRestore();
    }
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
