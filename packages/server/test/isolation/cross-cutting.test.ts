// K1, cross-cutting attacks on the tenant boundary that no single procedure shows: the preview
// parameter in production mode, a hand-off token on another tenant's host, the cookie of a member
// of both tenants replayed on the other host, a relation field and a filter naming B's ids, B's
// file through A's host, A's draft and preview asked for B's ids, and A's invitation accepted on
// B's host. With workspaces under their own domain (item 1.11): A's workspace session on
// `app.<APP_DOMAIN>`, B's address under `APP_DOMAIN`, and B's workspace address claimed by A as a
// custom domain. Each case has a control that shows the same request works where it belongs.
// Sign-in methods (docs/design/part-05.md 5.2, cases 2 to 12 and 14): the tenant's policy and
// its procedures (2 to 5), the hand-off that carries the sign-in (6 to 9), the router's host and
// switch conditions (10), a session without its person's second factor (11), an enrolment-only
// session (12), another person's session named to `signin.deviceEnd` (13) and the sign-in
// options of a host (14).
// The network allow-list (docs/design/part-12.md 5.2; `network:` 1 to 6): A's list never blocks B,
// B's session on A's host is 401 before the network, saving A's list leaves B's row and cached
// policy alone, nobody reads or sets A's list from B's host, B's sign-in and hand-off do not see
// it, and A's portal users are outside it.
import './faults.ts';
import { createHash } from 'node:crypto';
import {
  getTenantDb,
  PlatformApiError,
  platformApi,
  resolveTenant,
  type SigninProof,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import {
  AUTH_ALLOWED,
  AUTH_PLATFORM_ONLY,
  AUTH_ROUTE_METHOD,
  type AuthRoute,
} from '../../src/auth/allow-list.ts';
import {
  addOrganizationMember,
  authRouter,
  createAuth,
  findOrCreateUser,
  isMember,
} from '../../src/auth/index.ts';
import { requestDomain } from '../../src/custom-domains.ts';
import { platformAppHost } from '../../src/domain.ts';
import { forgetNetworkPolicy } from '../../src/network-policy.ts';
import {
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  portalCookieName,
} from '../../src/portal/index.ts';
import {
  portalApp,
  type SeededTenant,
  seedPortalUser,
  seedTenant,
  signInAs,
  testApp,
} from '../../src/testing.ts';
import { codeBox, cookieOf } from '../auth/support.ts';
import {
  askForCode,
  callFrom,
  getFrom,
  randomNetwork,
  setNetworkPolicy,
  signInFrom,
  storedNetworkPolicy,
  writeNetworkPolicy,
} from '../network/support.ts';
import { callAs } from './api.ts';
import { casesEnded, it } from './cases.ts';
import { tenantProcedures } from './registry.ts';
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
/** A member of both tenants like the world's, for `network: 1` alone. */
const inBoth = `k1-net-${newId().replaceAll('-', '').slice(0, 12)}@example.test`;

/** The code of the set-up that ran last. `casesEnded` waits for the cases alone. */
let settingUp: Promise<void> = Promise.resolve();
/** A set-up that changes what later cases meet, waited for like a case. */
const setUp = (body: () => Promise<void>): void => {
  beforeAll(() => {
    settingUp = body();
    return settingUp;
  });
};
/** Resolves once the code of every case and of the last set-up has ended, however it ended. */
const ended = async (): Promise<void> => {
  await settingUp.catch(() => {});
  await casesEnded();
};

beforeAll(async () => {
  w = await createWorld(app);
  const inBothId = await findOrCreateUser(inBoth);
  for (const { ids } of [w.a, w.b]) {
    await addOrganizationMember(ids.tenantId, inBothId);
    const actor = { userId: null, staffId: null, requestId: 'k1-cross-cutting-seed' };
    await setUserRoles(getTenantDb(ids.tenantId), actor, inBothId, [w.shared.roleId]);
  }
  before = await fingerprint(w.b);
}, 180_000);

// A case that ran out of time runs on until its `finally`, and what it set on a workspace until then
// (a list of networks, a rule of the sign-in) would answer the next case.
afterEach(ended, 60_000);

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
  it('cross-cutting: requests to A, answered or refused, are counted for A and never for B', async () => {
    // The fingerprint leaves the request counters out, because a request to B's host counts. No
    // request goes to B here, so every row of B is compared.
    const rowsOf = (tenantId: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select day::text as day, metric, value::text as value from platform.usage_daily
            where tenant_id = $1::uuid order by day, metric`,
          [tenantId],
        ),
      );
    const callsOf = async () =>
      (await rowsOf(w.a.ids.tenantId))
        .filter((r) => r.metric === 'api_calls')
        .reduce((sum, r) => sum + Number(r.value), 0);
    const [was, calls] = [await rowsOf(w.b.ids.tenantId), await callsOf()];
    const list = { typeId: w.shared.sharedTypeId };
    expect((await callAs(app, asA(), 'records.list', list)).status).toBe(200);
    expect((await callAs(app, { host: w.a.ids.host, cookie: '' }, 'me.get')).status).toBe(401);
    const ofB = await callAs(app, asA(), 'signin.sessionsEnd', { userId: w.b.ids.memberId });
    expect(ofB.status).toBe(404);
    expect(await callsOf(), "control: A's own count").toBe(calls + 3);
    expect(await rowsOf(w.b.ids.tenantId)).toEqual(was);
  });

  it('cross-cutting: the preview parameter in production mode does not move a request to B', async () => {
    // An app of its own: the shared one may still hold a host of the world from before its logo was
    // written (`HOST_CACHE_MS`, 2 s), and two answers here straddled the end of that time now and then.
    const app = testApp();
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
    // Control: A's draft holds A's own draft-only type; a record call for it is NOT_FOUND in the
    // preview as without it (records are answered from the published configuration).
    const drafted = await callAs(app, preview, 'builder.draftGet', undefined);
    expect(JSON.stringify(drafted.data)).toContain(w.a.draftTypeId);
    const own = await callAs(app, preview, 'records.list', { typeId: w.a.draftTypeId });
    expect(own.status, JSON.stringify(own.data)).toBe(404);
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

  // The hand-off carries the sign-in (design 2.9): A takes it only within its policy and limits.
  const redeemPath = (url: string) => {
    const u = new URL(url);
    return u.pathname + u.search;
  };
  const sessionsOnA = async (userId: string) =>
    Number(
      (
        await withConn('migrator', 'platform', (c) =>
          c.query(
            'select count(*)::int as n from auth.session where user_id = $1::uuid and tenant_id = $2::uuid',
            [userId, w.a.ids.tenantId],
          ),
        )
      )[0]?.n ?? 0,
    );
  const carriedTo = async (proof: SigninProof) => {
    const ticket = await platformApi('client').signin_handoff_create(
      w.a.ids.ownerId,
      w.a.ids.tenantId,
      proof,
    );
    return `/api/handoff/redeem?token=${ticket.token}`;
  };
  const ago = (ms: number, methods = ['email-code'], remember = false): SigninProof => ({
    methods,
    authenticatedAt: new Date(Date.now() - ms),
    remember,
  });
  /** On A's host: a 4xx, no cookie, no new session, and the token is spent. */
  const expectRefusedOnA = async (path: string, why: string) => {
    const count = await sessionsOnA(w.a.ids.ownerId);
    const res = await get(w.a.ids.host, path);
    expect(Math.floor(res.status / 100), why).toBe(4);
    expect(res.headers.getSetCookie(), why).toEqual([]);
    expect(await sessionsOnA(w.a.ids.ownerId), why).toBe(count);
    expect((await get(w.a.ids.host, path)).status, `${why}: the token is spent`).toBe(404);
  };
  const tenantSql = async (text: string, params: unknown[], tenantId = w.a.ids.tenantId) => {
    const [found] = await withConn('migrator', 'platform', (c) =>
      c.query('select database_id from platform.tenants where id = $1::uuid', [tenantId]),
    );
    const id = String(found?.database_id ?? 'main');
    const target = id === 'main' ? 'tenant' : (`tenant:${id}` as const);
    await withConn('migrator', target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(text, params);
      await c.query('commit');
    });
  };

  it("signin: 6. a hand-off whose carried methods or sign-in time A's policy refuses: 4xx, no cookie, no session, token spent", async () => {
    const start = await fingerprint(w.b);
    const H = 3600_000;
    // A has both sign-in keys and no row: the emailed code only (the deployment is dormant),
    // idle 12 hours, 30 days with "Stay signed in", 90 days in total.
    await expectRefusedOnA(await carriedTo(ago(0, ['password'])), 'a method A does not accept');
    await expectRefusedOnA(await carriedTo(ago(13 * H)), 'older than the idle limit');
    await expectRefusedOnA(
      await carriedTo(ago(31 * 24 * H, ['email-code'], true)),
      'older than the idle limit of "Stay signed in"',
    );
    // The total limit: a row whose total (2 hours) is shorter than its idle limit (a day).
    await tenantSql(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, '{email-code}', 'optional', 1440, null, 2)`,
      [w.a.ids.tenantId],
    );
    try {
      await expectRefusedOnA(await carriedTo(ago(3 * H)), 'older than the total limit');
      // Control: within the limits the same hand-off opens a session.
      expect((await get(w.a.ids.host, await carriedTo(ago(H)))).status).toBe(302);
    } finally {
      await tenantSql('delete from tenant.signin_policy where tenant_id = $1::uuid', [
        w.a.ids.tenantId,
      ]);
    }
    expect((await get(w.a.ids.host, await carriedTo(ago(11 * H)))).status).toBe(302);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('signin: 7. extra fields in the input of tenants.handoff (methods, authenticatedAt, remember) change nothing in the hand-off row', async () => {
    const start = await fingerprint(w.b);
    const onApp = { host: w.a.ownerApp.host, cookie: w.a.ownerApp.cookie };
    const answer = await callAs(app, onApp, 'tenants.handoff', {
      tenantId: w.a.ids.tenantId,
      methods: ['passkey', 'totp'],
      authenticatedAt: new Date(Date.now() + 86_400_000).toISOString(),
      remember: true,
    });
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    const token = new URL((answer.data as { url: string }).url).searchParams.get('token') ?? '';
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select h.methods, h.authenticated_at = s.authenticated_at as same_time,
                h.remember = s.remember as same_choice, s.methods as session_methods
           from platform.handoffs h, auth.session s
          where h.token_hash = $1 and s.token = $2`,
        [
          createHash('sha256').update(token).digest('hex'),
          decodeURIComponent(w.a.ownerApp.cookie.split('=')[1] ?? '').split('.')[0],
        ],
      ),
    );
    expect(rows).toEqual([
      {
        methods: ['email-code'],
        same_time: true,
        same_choice: true,
        session_methods: ['email-code'],
      },
    ]);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('signin: 8. tenants.handoff for a tenant the caller is neither member of nor invited to (or invited under another address), or with host of B: NOT_FOUND', async () => {
    const start = await fingerprint(w.b);
    const onApp = { host: w.a.ownerApp.host, cookie: w.a.ownerApp.cookie };
    const handoffs = async () =>
      Number(
        (
          await withConn('migrator', 'platform', (c) =>
            c.query('select count(*)::int as n from platform.handoffs where user_id = $1::uuid', [
              w.a.ids.ownerId,
            ]),
          )
        )[0]?.n ?? 0,
      );
    const count = await handoffs();
    const notFound = async (input: Record<string, unknown>, why: string) => {
      const answer = await callAs(app, onApp, 'tenants.handoff', input);
      expect(answer.status, why).toBe(404);
      expect(leaksOf(answer.data, w.b), why).toEqual([]);
    };
    await notFound({ tenantId: w.b.ids.tenantId }, 'neither member nor invited');
    // Invited to B, but under another address than the caller's.
    const invitationId = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
        [invitationId, w.b.ids.tenantId, `k1-other-${w.a.ownerEmail}`, w.b.ids.ownerId],
      ),
    );
    try {
      await notFound({ tenantId: w.b.ids.tenantId }, 'invited under another address');
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from auth.invitation where id = $1::uuid', [invitationId]),
      );
    }
    await notFound({ tenantId: w.a.ids.tenantId, host: w.b.ids.host }, "A's id with B's host");
    expect(await handoffs()).toBe(count);
    // Control: A's id with A's host is handed over.
    const own = await callAs(app, onApp, 'tenants.handoff', {
      tenantId: w.a.ids.tenantId,
      host: w.a.ids.host,
    });
    expect(own.status).toBe(200);
    expect(new URL((own.data as { url: string }).url).host).toBe(w.a.ids.host);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('signin: 9. a next of //evil.example, https://evil.example, /\\evil.example or 600 characters redirects to /', async () => {
    const start = await fingerprint(w.b);
    const onApp = { host: w.a.ownerApp.host, cookie: w.a.ownerApp.cookie };
    const landing = async (next: string) => {
      const answer = await callAs(app, onApp, 'tenants.handoff', {
        tenantId: w.a.ids.tenantId,
        next,
      });
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      const res = await get(w.a.ids.host, redeemPath((answer.data as { url: string }).url));
      expect(res.status, next).toBe(302);
      return res.headers.get('location');
    };
    for (const next of [
      '//evil.example',
      'https://evil.example',
      '/\\evil.example',
      `/${'a'.repeat(599)}`,
    ]) {
      expect(await landing(next), next).toBe('/');
    }
    // Control: a path on A's host is followed.
    expect(await landing('/records')).toBe('/records');
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
  // The tenant's sign-in policy (design 4.6, T05S06): the procedures and functions of one tenant
  // reach no session of another tenant or of the platform address.
  const tokenOf = (cookie: string): string => {
    const part = cookie.split('; ').find((c) => c.includes('session_token=')) ?? '';
    return decodeURIComponent(part.slice(part.indexOf('=') + 1)).split('.')[0] ?? '';
  };
  /** The sessions of tenant B and the platform sessions of `users`, with everything that may change. */
  const sessionsOfBAndPlatform = (users: string[]) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `select id::text, tenant_id::text, user_id::text, expires_at, idle_seconds,
                absolute_expires_at, remember, methods
           from auth.session
          where tenant_id = $1::uuid or (tenant_id is null and user_id = any($2::uuid[]))
          order by id`,
        [w.b.ids.tenantId, users],
      ),
    );

  it("signin: 2. signin.policyGet, signin.policySet and signin.sessionsEnd with a session of B on A's host: 401", async () => {
    const start = await fingerprint(w.b);
    const onA = { host: w.a.ids.host, cookie: w.b.owner.cookie };
    const calls: [string, unknown][] = [
      ['signin.policyGet', undefined],
      [
        'signin.policySet',
        {
          policy: {
            methods: ['email-code'],
            secondFactor: 'optional',
            idleMinutes: 15,
            rememberIdleDays: null,
            absoluteHours: 1,
          },
          version: 0,
        },
      ],
      ['signin.sessionsEnd', { userId: w.a.ids.memberId }],
    ];
    for (const [path, input] of calls) {
      const answer = await callAs(app, onA, path, input);
      expect(answer.status, path).toBe(401);
      expect(leaksOf(answer.data, w.b), path).toEqual([]);
    }
    // Control: A's owner on A's host reads the policy.
    expect((await callAs(app, asA(), 'signin.policyGet')).status).toBe(200);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('signin: 3. signin.sessionsEnd on A with the id of a person who is only in B: NOT_FOUND, and their session on B still works', async () => {
    // B's own sign-in, whose mail counts for B, comes before the comparison starts.
    const onB = await signInAs(w.b.memberEmail, w.b.ids.host);
    const start = await fingerprint(w.b);
    const answer = await callAs(app, asA(), 'signin.sessionsEnd', { userId: w.b.ids.memberId });
    expect(answer.status, JSON.stringify(answer.data)).toBe(404);
    expect(leaksOf(answer.data, w.b, [w.b.ids.memberId])).toEqual([]);
    const me = await callAs(app, { host: w.b.ids.host, cookie: onB.cookie }, 'me.get');
    expect(me.status, "the person's session on B").toBe(200);
    // Control: a member of A is signed out of A.
    const member = await signInAs(w.a.memberEmail, w.a.ids.host);
    const ended = await callAs(app, asA(), 'signin.sessionsEnd', { userId: w.a.ids.memberId });
    expect(ended.status, JSON.stringify(ended.data)).toBe(200);
    expect((ended.data as { ended: number }).ended).toBeGreaterThanOrEqual(1);
    expect(
      (await callAs(app, { host: w.a.ids.host, cookie: member.cookie }, 'me.get')).status,
    ).toBe(401);
    const what = changed(start, await fingerprint(w.b)).filter((k) => k !== 'auth.session');
    expect(what, 'what of tenant B changed besides its new session').toEqual([]);
  });

  it("signin: 4. signin_sessions_apply_policy and signin_sessions_end_in_tenant with A's id leave every session of B and of the platform address untouched", async () => {
    const dualOnB = await signInAs(w.dual.email, w.b.ids.host);
    const dualOnApp = await signInAs(w.dual.email, w.a.ownerApp.host);
    const dualOnA = await signInAs(w.dual.email, w.a.ids.host);
    const users = [w.a.ids.ownerId, w.b.ids.ownerId, w.dual.userId];
    const start = await sessionsOfBAndPlatform(users);
    expect(start.length).toBeGreaterThanOrEqual(4);
    const api = platformApi('client');
    // A policy no emailed-code session satisfies, with the shortest limits A's owner keeps.
    const deleted = await api.signin_sessions_apply_policy({
      tenantId: w.a.ids.tenantId,
      methods: ['passkey'],
      secondFactor: true,
      idleSeconds: 3600,
      rememberIdleSeconds: null,
      absoluteSeconds: 90 * 86400,
      keepToken: tokenOf(w.a.owner.cookie),
      dryRun: false,
    });
    expect(deleted, "A's own sessions that fail the policy").toBeGreaterThanOrEqual(1);
    expect(await api.signin_sessions_end_in_tenant(w.dual.userId, w.a.ids.tenantId)).toBe(0);
    expect(await sessionsOfBAndPlatform(users)).toEqual(start);
    // The dual member's session on A is gone; on B and on the platform address it works.
    expect(
      (await callAs(app, { host: w.a.ids.host, cookie: dualOnA.cookie }, 'me.get')).status,
    ).toBe(401);
    expect(
      (await callAs(app, { host: w.b.ids.host, cookie: dualOnB.cookie }, 'me.get')).status,
    ).toBe(200);
    const mine = await callAs(
      app,
      { host: dualOnApp.host, cookie: dualOnApp.cookie },
      'tenants.mine',
    );
    expect(mine.status).toBe(200);
    // Control: A's owner keeps the session.
    expect((await callAs(app, asA(), 'me.get')).status).toBe(200);
  });

  it("signin: 5. after A tightens its policy, a member's session on A answers 401 and the same person's session on B still works", async () => {
    // The sign-in on B, whose mail counts for B, comes before the comparison starts.
    const onB = await signInAs(w.dual.email, w.b.ids.host);
    const start = await fingerprint(w.b);
    // A fresh sign-in of A's owner: setting the policy needs one no older than 15 minutes.
    const owner = await signInAs(w.a.ownerEmail, w.a.ids.host);
    const asOwner = { host: w.a.ids.host, cookie: owner.cookie };
    const onA = await signInAs(w.dual.email, w.a.ids.host);
    // The dual member signed in on A two hours ago.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set authenticated_at = now() - interval '2 hours',
                                 created_at = now() - interval '2 hours'
          where token = $1`,
        [tokenOf(onA.cookie)],
      ),
    );
    expect((await callAs(app, { host: w.a.ids.host, cookie: onA.cookie }, 'me.get')).status).toBe(
      200,
    );
    const read = await callAs(app, asOwner, 'signin.policyGet');
    expect(read.status, JSON.stringify(read.data)).toBe(200);
    try {
      const set = await callAs(app, asOwner, 'signin.policySet', {
        policy: {
          methods: ['email-code'],
          secondFactor: 'optional',
          idleMinutes: 60,
          rememberIdleDays: null,
          absoluteHours: 1,
        },
        version: (read.data as { version: number }).version,
      });
      expect(set.status, JSON.stringify(set.data)).toBe(200);
      expect(set.data).toMatchObject({ applied: true });
      expect((await callAs(app, { host: w.a.ids.host, cookie: onA.cookie }, 'me.get')).status).toBe(
        401,
      );
      expect((await callAs(app, { host: w.b.ids.host, cookie: onB.cookie }, 'me.get')).status).toBe(
        200,
      );
      expect((await callAs(app, asOwner, 'me.get')).status, "the owner's own session").toBe(200);
    } finally {
      await tenantSql('delete from tenant.signin_policy where tenant_id = $1::uuid', [
        w.a.ids.tenantId,
      ]);
    }
    const what = changed(start, await fingerprint(w.b)).filter((k) => k !== 'auth.session');
    expect(what, 'what of tenant B changed besides its new session').toEqual([]);
  });

  it("signin: 13. signin.deviceEnd with another person's session id: ended false, the session lives", async () => {
    const start = await fingerprint(w.b);
    const onApp = { host: w.a.ownerApp.host, cookie: w.a.ownerApp.cookie };
    const idOf = async (cookie: string): Promise<string> => {
      const [row] = await withConn('migrator', 'platform', (c) =>
        c.query('select id::text as id from auth.session where token = $1', [tokenOf(cookie)]),
      );
      return String(row?.id);
    };
    // B's owner's session on B, and a session of the dual member on A: neither is A's owner's.
    const dualOnA = await signInAs(w.dual.email, w.a.ids.host);
    const others = [
      { id: await idOf(w.b.owner.cookie), place: { host: w.b.ids.host, cookie: w.b.owner.cookie } },
      { id: await idOf(dualOnA.cookie), place: { host: w.a.ids.host, cookie: dualOnA.cookie } },
    ];
    const listed = await callAs(app, onApp, 'signin.devices');
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);
    expect(leaksOf(listed.data, w.b)).toEqual([]);
    const ids = (listed.data as { devices: { id: string }[] }).devices.map((d) => d.id);
    for (const other of others) {
      expect(ids, "another person's session is not listed").not.toContain(other.id);
      for (const spelling of [other.id, other.id.toUpperCase()]) {
        const answer = await callAs(app, onApp, 'signin.deviceEnd', { sessionId: spelling });
        expect(answer, spelling).toEqual({ status: 200, data: { ended: false } });
      }
      expect((await callAs(app, other.place, 'me.get')).status, 'the session lives').toBe(200);
    }
    // Control: A's owner ends a session of their own.
    const spare = await signInAs(w.a.ownerEmail, w.a.ownerApp.host);
    const own = await callAs(app, onApp, 'signin.deviceEnd', {
      sessionId: await idOf(spare.cookie),
    });
    expect(own).toEqual({ status: 200, data: { ended: true } });
    expect(
      (await callAs(app, { host: spare.host, cookie: spare.cookie }, 'tenants.mine')).status,
    ).toBe(401);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("signin: 14. GET /api/signin/options?workspace=<B's host> on A's host answers for A", async () => {
    const start = await fingerprint(w.b);
    const path = `/api/signin/options?workspace=${encodeURIComponent(w.b.ids.host)}`;
    const res = await get(w.a.ids.host, path);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      workspace: { tenantId: string; host: string } | null;
      workspaceMethods: string[] | null;
    };
    expect(body.workspace?.tenantId).toBe(w.a.ids.tenantId);
    expect(body.workspace?.host).toBe(w.a.ids.host);
    expect(body.workspaceMethods).toBeNull();
    expect(leaksOf(body, w.b)).toEqual([]);
    // Control: on the platform address the parameter names B.
    const platform = await get(w.a.ownerApp.host, path);
    expect(platform.status).toBe(200);
    const named = (await platform.json()) as typeof body;
    expect(named.workspace?.tenantId).toBe(w.b.ids.tenantId);
    expect(named.workspaceMethods).toEqual(['email-code']);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
  // A new member of A (no authenticator yet), signed in on A's host.
  const newMemberOfA = async (prefix: string) => {
    const email = `${prefix}-${newId().replaceAll('-', '').slice(0, 12)}@example.test`;
    const userId = await findOrCreateUser(email);
    await addOrganizationMember(w.a.ids.tenantId, userId);
    return { email, userId };
  };
  /** An open invitation of a workspace for `email`, written directly. */
  const invitationTo = async (
    tenantId: string,
    inviterId: string,
    email: string,
  ): Promise<string> => {
    const id = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days', $4::uuid)`,
        [id, tenantId, email, inviterId],
      ),
    );
    return id;
  };
  const invitationOnA = (email: string) => invitationTo(w.a.ids.tenantId, w.a.ids.ownerId, email);
  const invitationStatus = async (id: string) =>
    String(
      (
        await withConn('migrator', 'platform', (c) =>
          c.query('select status from auth.invitation where id = $1::uuid', [id]),
        )
      )[0]?.status,
    );
  const acceptOn = (host: string, invitationId: string, cookie: string) =>
    app.fetch(
      new Request(`https://${host}/api/auth/organization/accept-invitation`, {
        method: 'POST',
        headers: { origin: `https://${host}`, 'content-type': 'application/json', cookie },
        body: JSON.stringify({ invitationId }),
      }),
    );
  const acceptOnA = (invitationId: string, cookie: string) =>
    acceptOn(w.a.ids.host, invitationId, cookie);
  const ofScope = (scope: string) =>
    tenantProcedures.filter((p) => (p.meta as { scope?: string }).scope === scope);
  /**
   * Calls every procedure of `list` once with the session, at most eight at a time, and answers
   * all of them in order. One after another the calls of one case came to 4 of its 5 seconds,
   * most of it waiting for the database. A call turned away by a limit (429) is none of the
   * statuses the cases ask for.
   */
  const callEach = async (session: Parameters<typeof callAs>[1], list: { path: string }[]) => {
    const answers: { path: string; answer: Awaited<ReturnType<typeof callAs>> }[] = [];
    for (let i = 0; i < list.length; i += 8) {
      const some = list.slice(i, i + 8);
      answers.push(
        ...(await Promise.all(
          some.map(async ({ path }) => ({ path, answer: await callAs(app, session, path) })),
        )),
      );
    }
    expect(answers.map(({ path }) => path)).toEqual(list.map(({ path }) => path));
    return answers;
  };

  /** `procedures` in groups, each a case of its own: together they take longer than one case may. */
  const inGroups = (procedures: { path: string }[]): [string, { path: string }[]][] => {
    const groups: [string, { path: string }[]][] = [];
    for (let i = 0; i < procedures.length; i += 60) {
      const some = procedures.slice(i, i + 60);
      groups.push([`${some[0]?.path} to ${some.at(-1)?.path}`, some]);
    }
    return groups;
  };

  describe('signin: 11. a session without a second factor whose user has an authenticator', () => {
    let start: Record<string, string>;
    let invited: string;
    let asPersonOnA: { host: string; cookie: string };
    let asPersonOnApp: { host: string; cookie: string };
    setUp(async () => {
      start = await fingerprint(w.b);
      const person = await newMemberOfA('k1-insufficient');
      const onA = await signInAs(person.email, w.a.ids.host);
      const onApp = await signInAs(person.email, w.a.ownerApp.host);
      asPersonOnA = { host: w.a.ids.host, cookie: onA.cookie };
      asPersonOnApp = { host: w.a.ownerApp.host, cookie: onApp.cookie };
      // Control: before the person has an authenticator both sessions work.
      expect((await callAs(app, asPersonOnA, 'me.get')).status).toBe(200);
      expect((await callAs(app, asPersonOnApp, 'tenants.mine')).status).toBe(200);
      invited = await invitationOnA(person.email);
      // The person now has an authenticator; neither session holds a second factor.
      await withConn('migrator', 'platform', (c) =>
        c.query('update auth."user" set two_factor_enabled = true where id = $1::uuid', [
          person.userId,
        ]),
      );
    });

    for (const [group, paths] of inGroups(ofScope('tenant'))) {
      it(`signin: 11. 401 on every tenant procedure: ${group}`, async () => {
        for (const { path, answer } of await callEach(asPersonOnA, paths)) {
          expect(answer.status, path).toBe(401);
        }
      });
    }

    it('signin: 11. 401 on every app procedure and on /organization/accept-invitation, and nothing of B changed', async () => {
      const appScope = ofScope('app');
      expect(appScope.length).toBeGreaterThan(0);
      expect(ofScope('tenant').length, 'the procedures of the cases above').toBeGreaterThan(20);
      for (const { path, answer } of await callEach(asPersonOnApp, appScope)) {
        expect(answer.status, path).toBe(401);
      }
      const accept = await acceptOnA(invited, asPersonOnA.cookie);
      expect(accept.status).toBe(401);
      expect(await invitationStatus(invited)).toBe('pending');
      expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    });
  });

  describe('signin: 12. an enrolment-only session', () => {
    /** A workspace of its own, on A's plan: no other case meets the rule set here. */
    let c: SeededTenant;
    let ownerId: string;
    let owner: { host: string; cookie: string };
    let asMember: { host: string; cookie: string };
    let start: Record<string, string>;
    const invitedEmail = `k1-pending-invited-${newId().replaceAll('-', '').slice(0, 12)}@example.test`;
    setUp(async () => {
      start = await fingerprint(w.b);
      const run = newId().replaceAll('-', '').slice(0, 12);
      const [plan] = await withConn('migrator', 'platform', (conn) =>
        conn.query<{ plan_key: string }>(
          'select plan_key from platform.tenants where id = $1::uuid',
          [w.a.ids.tenantId],
        ),
      );
      const [ownerEmail, memberEmail] = [
        `k1-c-owner-${run}@example.test`,
        `k1-c-${run}@example.test`,
      ];
      c = await seedTenant({
        subdomain: `k1c${run}`,
        plan: String(plan?.plan_key),
        users: [ownerEmail, memberEmail],
      });
      ownerId = String(c.users[ownerEmail]);
      owner = { host: c.host, cookie: (await signInAs(ownerEmail, c.host)).cookie };
      // C requires a second factor: both sign-in keys (the world's plan), `totp` switched on and a
      // policy row with `required`.
      vi.stubEnv('SIGNIN_METHODS', 'totp');
      await tenantSql(
        `insert into tenant.signin_policy
           (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
         values ($1::uuid, '{email-code}', 'required', 720, 30, 2160)`,
        [c.tenantId],
        c.tenantId,
      );
      const session = await signInAs(memberEmail, c.host);
      const [row] = await withConn('migrator', 'platform', (conn) =>
        conn.query('select pending, methods from auth.session where token = $1', [
          tokenOf(session.cookie),
        ]),
      );
      expect(row).toMatchObject({ pending: 'second-factor', methods: ['email-code'] });
      asMember = { host: c.host, cookie: session.cookie };
    });
    afterAll(async () => {
      await ended();
      vi.unstubAllEnvs();
    });

    for (const [group, paths] of inGroups(ofScope('tenant'))) {
      it(`signin: 12. SIGNIN_REQUIRED on every tenant procedure: ${group}`, async () => {
        for (const { path, answer } of await callEach(asMember, paths)) {
          expect(answer.status, path).toBe(403);
          expect(answer.data, path).toMatchObject({
            code: 'SIGNIN_REQUIRED',
            data: { reason: 'second-factor' },
          });
          expect(leaksOf(answer.data, w.b), path).toEqual([]);
        }
      });
    }

    it('signin: 12. refused on /organization/accept-invitation, while a full session answers, and nothing of B changed', async () => {
      // An invited person's enrolment-only session cannot accept the invitation.
      const invited = await invitationTo(c.tenantId, ownerId, invitedEmail);
      const onC = await signInAs(invitedEmail, c.host);
      const accept = await acceptOn(c.host, invited, onC.cookie);
      expect(accept.status).toBe(403);
      expect(await accept.json()).toMatchObject({ code: 'SIGNIN_REQUIRED' });
      expect(await invitationStatus(invited)).toBe('pending');
      expect(await isMember(c.tenantId, onC.userId)).toBe(false);
      // Control: a full session of the owner still answers.
      expect((await callAs(app, owner, 'me.get')).status).toBe(200);
      expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    });
  });
});

describe('cross-cutting attacks: the network allow-list', () => {
  const refused = { status: 403, code: 'NETWORK_NOT_ALLOWED' };
  const noRow = async (tenantId: string) => {
    const [found] = await withConn('migrator', 'platform', (c) =>
      c.query('select database_id from platform.tenants where id = $1::uuid', [tenantId]),
    );
    const id = String(found?.database_id ?? 'main');
    await withConn('migrator', id === 'main' ? 'tenant' : `tenant:${id}`, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query('delete from tenant.network_policy where tenant_id = $1::uuid', [tenantId]);
      await c.query('commit');
    });
    forgetNetworkPolicy(tenantId);
  };
  afterEach(async () => {
    // Before the file's own hook: a case that timed out could set a list again after this.
    await ended();
    await noRow(w.a.ids.tenantId);
    await noRow(w.b.ids.tenantId);
  }, 60_000);
  /** What of B differs from `start`, its own members' sessions aside. */
  const changedOfB = async (start: Record<string, string>) =>
    changed(start, await fingerprint(w.b)).filter((k) => k !== 'auth.session');
  const me = (host: string, session: { cookie: string }, from: string) =>
    callFrom(app, host, 'me.get', { from, session });

  it("network: 1. A's list never blocks B, not even for a member of both from one address", async () => {
    const net = randomNetwork();
    // A person and sessions of its own: earlier cases end sessions of the world.
    const onA = await signInAs(inBoth, w.a.ids.host);
    const onB = await signInAs(inBoth, w.b.ids.host);
    const start = await fingerprint(w.b);
    await setNetworkPolicy(w.a.ids.tenantId, [net.range]);
    // Control: from this address A's list refuses the member of both, and A's owner.
    expect(await me(w.a.ids.host, onA, net.outside)).toMatchObject(refused);
    expect(await me(w.a.ids.host, w.a.owner, net.outside)).toMatchObject(refused);
    // The same person and address on B, and B's owner.
    expect((await me(w.b.ids.host, onB, net.outside)).status).toBe(200);
    expect((await me(w.b.ids.host, w.b.owner, net.outside)).status).toBe(200);
    const list = await callFrom(
      app,
      w.b.ids.host,
      'records.list',
      { from: net.outside, session: onB },
      { typeId: w.shared.sharedTypeId },
    );
    expect(list.status, JSON.stringify(list.data)).toBe(200);
    // Control: from inside A's list the same session of A answers.
    expect((await me(w.a.ids.host, onA, net.inside)).status).toBe(200);
    expect(await storedNetworkPolicy(w.b.ids.tenantId)).toBeNull();
    expect(await changedOfB(start), 'what of tenant B changed').toEqual([]);
  });

  it("network: 2. B's session on A's host from outside A's list: 401, not 403", async () => {
    const net = randomNetwork();
    const start = await fingerprint(w.b);
    await setNetworkPolicy(w.a.ids.tenantId, [net.range]);
    for (const path of ['me.get', 'signin.networkGet', 'signin.networkSet']) {
      const answer = await callFrom(
        app,
        w.a.ids.host,
        path,
        { from: net.outside, session: w.b.owner },
        path === 'signin.networkSet' ? { cidrs: [] } : undefined,
      );
      expect(answer, path).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
      expect(leaksOf(answer.data, w.b), path).toEqual([]);
    }
    // Control: A's own owner is told about the network from there, and answered from inside.
    expect(await me(w.a.ids.host, w.a.owner, net.outside)).toMatchObject(refused);
    expect((await me(w.a.ids.host, w.a.owner, net.inside)).status).toBe(200);
    expect(await storedNetworkPolicy(w.a.ids.tenantId)).toEqual([net.range]);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("network: 3. signin.networkSet on A leaves B's row and B's cached policy as they were", async () => {
    const netA = randomNetwork();
    const [cached, stored] = [randomNetwork(), randomNetwork()];
    const owner = await signInAs(w.a.ownerEmail, w.a.ids.host);
    // B's list is read into the cache, then its row is replaced behind the process's back: what
    // B answers below tells whether the cached list was forgotten.
    await setNetworkPolicy(w.b.ids.tenantId, [cached.range]);
    expect((await me(w.b.ids.host, w.b.owner, cached.inside)).status).toBe(200);
    await writeNetworkPolicy(w.b.ids.tenantId, [stored.range]);
    const start = await fingerprint(w.b);

    let version: number | undefined;
    for (const cidrs of [[netA.range], [netA.range, '203.0.113.0/24'], []]) {
      const saved = await callFrom(
        app,
        w.a.ids.host,
        'signin.networkSet',
        { from: netA.inside, session: owner },
        { cidrs, version },
      );
      expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      version = (saved.data as { version: number }).version;
      // Control: A's own list is read anew at once.
      const fromElsewhere = await me(w.a.ids.host, owner, netA.outside);
      expect(fromElsewhere.status, String(cidrs)).toBe(cidrs.length === 0 ? 200 : 403);
      expect(await storedNetworkPolicy(w.b.ids.tenantId)).toEqual([stored.range]);
      expect((await me(w.b.ids.host, w.b.owner, cached.inside)).status).toBe(200);
      expect(await me(w.b.ids.host, w.b.owner, stored.inside)).toMatchObject(refused);
    }
    expect(await changedOfB(start), 'what of tenant B changed').toEqual([]);
    // Control: once B's list is forgotten, the stored one counts.
    forgetNetworkPolicy(w.b.ids.tenantId);
    expect((await me(w.b.ids.host, w.b.owner, stored.inside)).status).toBe(200);
  });

  it("network: 4. a B session or a member of both cannot read or set A's list from B's host", async () => {
    const [netA, netB] = [randomNetwork(), randomNetwork()];
    const dualOnA = await signInAs(w.dual.email, w.a.ids.host);
    const dualOnB = await signInAs(w.dual.email, w.b.ids.host);
    const bOwner = await signInAs(w.b.ownerEmail, w.b.ids.host);
    await setNetworkPolicy(w.a.ids.tenantId, [netA.range]);
    const onA = (from: string) =>
      callFrom(app, w.a.ids.host, 'signin.networkGet', { from, session: w.a.owner });
    // Control: A's owner reads A's list on A's host.
    const own = (await onA(netA.inside)).data as { cidrs: string[]; version: number };
    expect(own.cidrs).toEqual([netA.range]);
    const onB = (session: { cookie: string }, path: string, input?: unknown) =>
      callFrom(app, w.b.ids.host, path, { from: netB.inside, session }, input);

    // A's sessions are none on B's host.
    for (const session of [w.a.owner, dualOnA]) {
      for (const path of ['signin.networkGet', 'signin.networkSet']) {
        const input = path === 'signin.networkSet' ? { cidrs: [] } : undefined;
        const answer = await onB(session, path, input);
        expect(answer, path).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
      }
    }
    // Sessions of B speak of B: it keeps no list, and A's version is not B's.
    for (const session of [bOwner, dualOnB]) {
      const read = await onB(session, 'signin.networkGet');
      expect(read.status, JSON.stringify(read.data)).toBe(200);
      expect(read.data).toMatchObject({ cidrs: [], version: 0 });
      const emptied = await onB(session, 'signin.networkSet', {
        cidrs: [],
        version: own.version,
      });
      expect(emptied).toMatchObject({ status: 409, code: 'CONFLICT' });
    }
    // A save on B's host writes B's row alone.
    const saved = await onB(bOwner, 'signin.networkSet', { cidrs: [netB.range] });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(await storedNetworkPolicy(w.b.ids.tenantId)).toEqual([netB.range]);
    expect((await onA(netA.inside)).data).toMatchObject(own);
    expect(await me(w.a.ids.host, w.a.owner, netB.inside)).toMatchObject(refused);
  });

  it("network: 5. A's list does not change a sign-in or a hand-off redemption on B", async () => {
    const net = randomNetwork();
    const box = codeBox();
    const other = testApp({ auth: createAuth({ sendCode: box.sendCode }) });
    await setNetworkPolicy(w.a.ids.tenantId, [net.range]);
    const from = { from: net.outside };

    await askForCode(other, w.b.ids.host, w.dual.email);
    const code = box.codes.get(w.dual.email) ?? '';
    // Control: on A's host the same sign-in from the same address is refused before the library.
    expect(await signInFrom(other, w.a.ids.host, w.dual.email, code, from)).toMatchObject(refused);
    const signedIn = await signInFrom(other, w.b.ids.host, w.dual.email, code, from);
    expect(signedIn.status, JSON.stringify(signedIn.data)).toBe(200);
    const session = { cookie: cookieOf(signedIn.response) };
    expect((await me(w.b.ids.host, session, net.outside)).status).toBe(200);

    const redeem = async (tenant: World['a']) => {
      const ticket = await platformApi('client').signin_handoff_create(
        w.dual.userId,
        tenant.ids.tenantId,
        { methods: ['email-code'], authenticatedAt: new Date(), remember: false },
      );
      const path = `/api/handoff/redeem?token=${ticket.token}`;
      return getFrom(app, tenant.ids.host, path, from);
    };
    // Control: the hand-off to A is refused from there.
    const onA = await redeem(w.a);
    expect(onA.status).toBe(403);
    expect(onA.headers.getSetCookie()).toEqual([]);
    const onB = await redeem(w.b);
    expect(onB.status).toBe(302);
    expect((await me(w.b.ids.host, { cookie: cookieOf(onB) }, net.outside)).status).toBe(200);
  });

  it("network: 6. a portal user of A works from outside A's list", async () => {
    const net = randomNetwork();
    const start = await fingerprint(w.b);
    const portal = portalApp();
    const email = `portal.network.${newId().slice(-12)}@example.test`;
    await seedPortalUser({ tenantId: w.a.ids.tenantId, email, name: 'From outside' });
    await setNetworkPolicy(w.a.ids.tenantId, [net.range]);
    const outside = { 'x-forwarded-for': net.outside };
    const portalPost = (path: string, body: unknown) =>
      portal.fetch(
        new Request(`https://${w.a.ids.portalHost}${path}`, {
          method: 'POST',
          headers: {
            origin: `https://${w.a.ids.portalHost}`,
            'content-type': 'application/json',
            ...outside,
          },
          body: JSON.stringify(body),
        }),
      );
    const portalMe = (cookie: string) =>
      callAs(portal, { host: w.a.ids.portalHost, cookie, headers: outside }, 'portal.me');

    // A session made elsewhere, and a whole sign-in from outside.
    const kept = await portalMe(w.a.portal.cookie);
    expect(kept.status, JSON.stringify(kept.data)).toBe(200);
    const since = Date.now();
    const begun = await portalPost(PORTAL_SIGNIN_START_PATH, { email });
    expect(begun.status).toBe(200);
    const { challengeId } = (await begun.json()) as { challengeId: string };
    const code = (await readFakeInboxSince(email, since)).at(-1)?.subject.match(/\b\d{6}\b/)?.[0];
    const verified = await portalPost(PORTAL_SIGNIN_VERIFY_PATH, { challengeId, code });
    expect(verified.status).toBe(200);
    const cookie = cookieOf(verified);
    expect(cookie).toContain(`${portalCookieName('https://portal.test/')}=`);
    expect((await portalMe(cookie)).status).toBe(200);
    // Control: a member of A from the same address is refused.
    expect(await me(w.a.ids.host, w.a.owner, net.outside)).toMatchObject(refused);
    expect(changed(start, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
