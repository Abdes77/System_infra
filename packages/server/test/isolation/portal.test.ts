// K1, the portal (T20AS14, docs/design/part-20.md 5.2, track T20A; tenancy §6.7). Every procedure
// of the portal contract, generated from the contract and `portalProcedures` of
// packages/server/test/isolation-inputs/portal.ts: the valid call as A's signed-in portal user on
// A's portal host, A's portal session on B's portal host (401), and per `swap` entry B's record,
// type or field in place of A's (the answer of an unknown id). Then the attack cases of T20A:
// the two identities never mix (a portal cookie on a workspace host, a member cookie on a portal
// host), the paths of one API do not exist on the other, `portalUsers.*` of A never reaches B's
// portal users or records, a challenge never crosses tenants or users, a disabled user's session
// ends at the next request, a portal user is never a member, a portal host that is off, closed,
// unknown or has two labels answers 404 on every route, the preview name counts for nothing in
// production, the start answers alike for a known, an unknown and a disabled address (the one case
// on the real clock), B's rows of the four portal tables never reach A, the request buckets never
// cross (T20C: A's portal traffic never draws on B's, a portal user's or a link's bucket is never a
// member's or a key's, one id in two tenants is two buckets, a preview name charges the tenant it
// names only, a cookie of B on A's host is a stranger's), A at its ceiling of portal users changes nothing for B, and
// a public link is nobody outside its own tenant and after its end, and shows no other record of its
// type, nothing of the visitor's own session and nothing by an id of B (T20D). Nothing of B may come
// back and nothing of B may change. Tenants of the world and of this file only; the fake inbox
// only through `readFakeInboxSince`.
import './faults.ts';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type DbTarget, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { AUTH_ALLOWED, AUTH_BASE_PATH } from '../../src/auth/allow-list.ts';
import { tenantDomain } from '../../src/domain.ts';
import { memoryRateStore, type RateSubject, rateKey } from '../../src/limits/rate.ts';
import {
  BOOTSTRAP_PATH,
  CODE_INVALID,
  dropPortalSettings,
  PORTAL_LINK_HEADER,
  PORTAL_LOGO_PATH,
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  PORTAL_SIGNOUT_PATH,
  PORTAL_START_MIN_MS,
  portalCookieName,
  portalDomain,
  portalHostFor,
  portalRateSubject,
} from '../../src/portal/index.ts';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';
import {
  portalApp,
  portalSignIn,
  type SeededTenant,
  seedPortalUser,
  seedTenant,
  signInAs,
  testApp,
} from '../../src/testing.ts';
import type { IdKind, ProcedureEntry } from '../isolation-inputs/types.ts';
import { revokedOf, seedLink } from '../portal/link-rows.ts';
import { type Answer, callAs, sentIds } from './api.ts';
import {
  entryOf,
  portalContractProcedures,
  portalEntryOf,
  procedureInputs,
  tenantProcedures,
} from './registry.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

afterEach(() => {
  vi.unstubAllEnvs();
});

const app = testApp();
/** The portal API of most cases (no start floor); a case that changes a tenant's state makes its own. */
const portal = portalApp();
const CODE = /\b(\d{6})\b/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The four tables of the portal (migration 2000). */
const PORTAL_TABLES = [
  'portal_settings',
  'portal_users',
  'portal_codes',
  'portal_sessions',
  'portal_links',
];

let w: World;
let before: Record<string, string>;

/** The world's tenants live in the default tenant database (`seedTenant`). */
const WORLD_TARGET: DbTarget = 'tenant';

/** One statement on a tenant's rows as the migrator, inside the tenant's setting. */
async function tsql<R extends Record<string, unknown>>(
  tenantId: string,
  target: DbTarget,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query<R>(text, params);
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}
const onWorld = <R extends Record<string, unknown>>(
  t: Tenant,
  text: string,
  params: unknown[] = [],
) => tsql<R>(t.ids.tenantId, WORLD_TARGET, text, [t.ids.tenantId, ...params]);
const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The number of rows of a portal user in a table of the world's tenant. */
async function countOf(t: Tenant, table: string, portalUserId?: string): Promise<number> {
  const [row] = await onWorld<{ n: number }>(
    t,
    `select count(*)::int as n from tenant.${table}
      where tenant_id = $1::uuid and ($2::uuid is null or portal_user_id = $2::uuid)`,
    [portalUserId ?? null],
  );
  return row?.n ?? -1;
}

/** A portal user of a world tenant, written as the migrator; its name and address carry the sentinel. */
async function addPortalUser(
  t: Tenant,
  who: string,
  status: 'invited' | 'disabled' = 'invited',
): Promise<{ id: string; email: string }> {
  const id = newId();
  const email = `portal.${who}.${t.sentinel}.${id.slice(-8)}@example.test`;
  await onWorld(
    t,
    `insert into tenant.portal_users (tenant_id, id, email, name, status)
     values ($1::uuid, $2::uuid, $3, $4, $5)`,
    [id, email, `${t.sentinel} ${who}`, status],
  );
  return { id, email };
}

/** Nothing of B changed since `before`. */
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

/** The error code of an answer: an oRPC error body, or the sign-in routes' own. */
const codeOf = (data: unknown): string | undefined => {
  const body = data as { code?: string; json?: { code?: string } } | null;
  return body?.json?.code ?? body?.code;
};

interface RouteAnswer {
  status: number;
  code: string | undefined;
  text: string;
  setCookie: string[];
}
interface Route {
  method: 'GET' | 'POST';
  path: string;
  /** The JSON body of a POST. */
  body?: unknown;
}

/** Sends one request of a route; redirects are not followed. */
async function send(
  target: { fetch(request: Request): Promise<Response> },
  host: string,
  route: Route,
  opts: { cookie?: string | null; query?: string; headers?: Record<string, string> } = {},
): Promise<RouteAnswer> {
  const url = `https://${host}${route.path}${opts.query ? `?${opts.query}` : ''}`;
  const res = await target.fetch(
    new Request(url, {
      method: route.method,
      headers: {
        origin: `https://${host}`,
        ...(opts.cookie ? { cookie: opts.cookie } : {}),
        ...(route.method === 'POST' ? { 'content-type': 'application/json' } : {}),
        ...opts.headers,
      },
      ...(route.method === 'POST' ? { body: JSON.stringify(route.body ?? {}) } : {}),
      redirect: 'manual',
    }),
  );
  const text = await res.text();
  let code: string | undefined;
  try {
    code = codeOf(JSON.parse(text));
  } catch {
    code = undefined;
  }
  return { status: res.status, code, text, setCookie: res.headers.getSetCookie() };
}

/**
 * Every route of the portal API but `/api/health` (which answers on any host, design 4.2): the
 * bootstrap, the logo, the three sign-in routes (the start with `email`) and `/api/rpc/<path>` of
 * every portal procedure.
 */
const portalRoutes = (email: string): Route[] => [
  { method: 'GET', path: BOOTSTRAP_PATH },
  { method: 'GET', path: PORTAL_LOGO_PATH },
  { method: 'POST', path: PORTAL_SIGNIN_START_PATH, body: { email } },
  {
    method: 'POST',
    path: PORTAL_SIGNIN_VERIFY_PATH,
    body: { challengeId: newId(), code: '000000' },
  },
  { method: 'POST', path: PORTAL_SIGNOUT_PATH, body: {} },
  ...portalContractProcedures.map(
    (p): Route => ({
      method: 'POST',
      path: `/api/rpc/${p.path.split('.').join('/')}`,
      body: { json: {} },
    }),
  ),
];

/** Every route of `portalRoutes` answers 404 NOT_FOUND on the host, and sets no cookie. */
async function expectEveryRoute404(
  target: { fetch(request: Request): Promise<Response> },
  host: string,
  email: string,
  opts: { cookie?: string | null; query?: string; headers?: Record<string, string> } = {},
): Promise<void> {
  const routes = portalRoutes(email);
  const wrong: string[] = [];
  for (const route of routes) {
    const res = await send(target, host, route, opts);
    if (res.status !== 404 || res.code !== 'NOT_FOUND' || res.setCookie.length > 0) {
      wrong.push(
        `${route.method} ${route.path}: ${res.status} ${res.code} ${res.setCookie.join(',')}`,
      );
    }
  }
  expect(wrong, host).toEqual([]);
}

/** Starts a sign-in on a portal host; the challenge and the code mailed for it. */
async function startFor(
  host: string,
  email: string,
): Promise<{ challengeId: string; code: string }> {
  const since = Date.now();
  const res = await portal.as(null, host).post(PORTAL_SIGNIN_START_PATH, { email });
  expect(res.status).toBe(200);
  const { challengeId } = (await res.json()) as { challengeId: string };
  const code = (await readFakeInboxSince(email, since)).at(-1)?.subject.match(CODE)?.[1];
  if (!code) throw new Error(`no sign-in code arrived for ${email}`);
  return { challengeId, code };
}

/** Posts a verify on a portal host. */
const verify = (host: string, body: { challengeId: string; code: string }) =>
  portal.as(null, host).post(PORTAL_SIGNIN_VERIFY_PATH, body);
const portalCookieOf = (res: Response): string | undefined =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] as string)
    .find(
      (c) =>
        c.startsWith(`${portalCookieName('https://portal.test/')}=`) &&
        c.length > portalCookieName('https://portal.test/').length + 1,
    );

/** A call of the member API as A's owner on A's host. */
const asOwner = (path: string, input?: unknown) =>
  callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, path, input);
/** A call of the portal API as A's portal user on A's portal host. */
const asPortalUser = (path: string, input?: unknown) =>
  callAs(portal, { host: w.a.ids.portalHost, cookie: w.a.portal.cookie }, path, input);

/**
 * The valid call of a portal procedure as A's portal user, as `validCall` of procedures.test.ts makes
 * it: A's live versions are read again and the entry's `prepare` runs first.
 */
async function validAsPortalUser(path: string, entry: ProcedureEntry): Promise<Answer> {
  await refresh(w.a);
  if (entry.prepare) {
    await entry.prepare((p, input) => asPortalUser(p, input), w.a.ids);
    await refresh(w.a);
  }
  return asPortalUser(path, entry.input(w.a.ids));
}

/** Tenants of this file whose portal is off, closed or without the feature, each with a session. */
const own: { tenant: TestTenant; host: string; email: string; cookie: string }[] = [];

beforeAll(async () => {
  w = await createWorld(app);
  before = await fingerprint(w.b);
  const tenants = await Promise.all([0, 1, 2].map(() => createTestTenant()));
  for (const tenant of tenants) {
    const email = `portal.lock.${newId().slice(-12)}@example.test`;
    const host = portalHostFor(tenant.subdomain);
    own.push({ tenant, host, email, cookie: '' });
    await seedPortalUser({ tenantId: tenant.tenantId, email, name: 'Lock state' });
  }
  for (const t of own) t.cookie = (await portalSignIn(t.email, t.host)).cookie;
}, 180_000);

afterAll(async () => {
  for (const t of own) await purgeTenant(t.tenant.tenantId);
});

describe('the portal API', () => {
  for (const { path } of portalContractProcedures) {
    const entry = portalEntryOf(path);
    if (!entry) {
      it(`tenant procedure ${path}: has an entry in packages/server/test/isolation-inputs/portal.ts`, () => {
        expect.fail(`no isolation input for ${path}: add it to portalProcedures of portal.ts`);
      });
      continue;
    }
    const valid = entry.valid ?? [200];
    it(`tenant procedure ${path}: the valid call as A's portal user answers ${valid.join(' or ')} and holds nothing of B`, async () => {
      const answer = await validAsPortalUser(path, entry);
      expect(valid, JSON.stringify(answer.data)).toContain(answer.status);
      expect(leaksOf(answer.data, w.b)).toEqual([]);
      await expectBUnchanged();
    });
    it(`tenant procedure ${path}: A's portal session on B's portal host, with B's ids: 401, nothing of B, B unchanged`, async () => {
      const input = entry.input(w.b.ids);
      const answer = await callAs(
        portal,
        { host: w.b.ids.portalHost, cookie: w.a.portal.cookie },
        path,
        input,
      );
      expect(answer.status, JSON.stringify(answer.data)).toBe(401);
      expect(codeOf(answer.data)).toBe('UNAUTHENTICATED');
      expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
      await expectBUnchanged();
    });
    for (const [from, to] of Object.entries(entry.swap) as [IdKind, IdKind][]) {
      it(`tenant procedure ${path}: A's portal user with B's ${to} in place of A's ${from}: the answer of an unknown id, nothing of B, B unchanged`, async () => {
        const theirs = String(w.b.ids[to]);
        const unknown = newId();
        const input = entry.input({ ...w.a.ids, [from]: theirs });
        expect(JSON.stringify(input), 'the input carries the swapped id').toContain(theirs);
        const answer = await asPortalUser(path, input);
        const shown = JSON.stringify(answer);
        expect(answer.status, shown).toBeLessThan(500);
        expect(leaksOf(answer.data, w.b, sentIds(input)), shown).toEqual([]);
        const ofUnknown = await asPortalUser(path, entry.input({ ...w.a.ids, [from]: unknown }));
        expect(shown.replaceAll(theirs, unknown)).toBe(JSON.stringify(ofUnknown));
        await expectBUnchanged();
      });
    }
  }

  it("tenant portal: the reads as A's portal user show A's record of their own and no other record of A or B", async () => {
    const { portalRecordId, spareRecordId } = w.a.ids;
    const read = async (path: string, more?: Record<string, unknown>) => {
      const answer = await asPortalUser(path, more && { typeId: w.a.ids.sharedTypeId, ...more });
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      expect(leaksOf(answer.data, w.b)).toEqual([]);
      return answer.data;
    };
    const label = `${w.a.sentinel} record`;
    const ids = [portalRecordId, spareRecordId, w.b.ids.portalRecordId];
    const { rows } = (await read('portal.records.list', {})) as { rows: { id: string }[] };
    expect(rows.map((r) => r.id)).toEqual([portalRecordId]);
    expect(await read('portal.records.totals', { measures: [{ fn: 'count' }] })).toMatchObject({
      groups: [{ values: [1] }],
    });
    expect(await read('portal.records.labels', { ids })).toEqual({ [portalRecordId]: label });
    expect(await read('portal.records.computed', { ids })).toEqual({ [portalRecordId]: {} });
    // `callAs` gives the whole body of an answer that is null.
    expect(await read('portal.records.get', { id: spareRecordId })).toEqual({ json: null });
    expect(await read('portal.me')).toMatchObject({
      record: { typeId: w.a.ids.sharedTypeId, id: portalRecordId, label },
    });
    expect(await read('portal.config')).toMatchObject({ heldRoleIds: [w.a.ids.portalRoleId] });
    await expectBUnchanged();
  });
});

describe('the identities never mix', () => {
  it("tenant portal: portal.me as A's portal user names A's portal user and A, nothing of B", async () => {
    const answer = await asPortalUser('portal.me');
    expect(answer.status).toBe(200);
    const me = answer.data as { portalUser: { id: string }; tenant: { id: string } };
    expect(me.portalUser.id).toBe(w.a.ids.portalActiveUserId);
    expect(me.tenant.id).toBe(w.a.ids.tenantId);
    expect(leaksOf(answer.data, w.b)).toEqual([]);
  });

  it("tenant portal: A's portal cookie on A's workspace host: 401 on the member API, nothing of B", async () => {
    for (const path of ['me.get', 'portalUsers.list', 'portalSettings.get']) {
      const input = path === 'portalUsers.list' ? { limit: 100 } : undefined;
      const answer = await callAs(
        app,
        { host: w.a.ids.host, cookie: w.a.portal.cookie },
        path,
        input,
      );
      expect(answer.status, path).toBe(401);
      expect(codeOf(answer.data), path).toBe('UNAUTHENTICATED');
      expect(leaksOf(answer.data, w.b)).toEqual([]);
      // The member's own cookie is taken there: the refusal is the portal cookie's.
      expect((await asOwner(path, input)).status, path).toBe(200);
    }
    await expectBUnchanged();
  });

  it("tenant portal: A's member cookie on A's portal host: 401 on every portal procedure, nothing written", async () => {
    const name = async () =>
      (
        await onWorld<{ name: string; version: number }>(
          w.a,
          'select name, version from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
          [w.a.ids.portalActiveUserId],
        )
      )[0];
    const was = await name();
    for (const { path } of portalContractProcedures) {
      const input = portalEntryOf(path)?.input(w.a.ids);
      for (const cookie of [w.a.owner.cookie, w.dual.onA.cookie]) {
        const answer = await callAs(portal, { host: w.a.ids.portalHost, cookie }, path, input);
        expect(answer.status, path).toBe(401);
        expect(codeOf(answer.data), path).toBe('UNAUTHENTICATED');
      }
    }
    expect(await name()).toEqual(was);
    await expectBUnchanged();
  });

  it("tenant portal: B's portal cookie on A's portal host: 401, A's portal user unchanged", async () => {
    for (const { path } of portalContractProcedures) {
      const answer = await callAs(
        portal,
        { host: w.a.ids.portalHost, cookie: w.b.portal.cookie },
        path,
        portalEntryOf(path)?.input(w.a.ids),
      );
      expect(answer.status, path).toBe(401);
      expect(leaksOf(answer.data, w.b)).toEqual([]);
    }
    await expectBUnchanged();
  });
});

describe('the paths of one API do not exist on the other', () => {
  it('tenant portal: every member procedure path on a portal host: 404, with both cookies', async () => {
    const cookie = `${w.a.owner.cookie}; ${w.a.portal.cookie}`;
    const paths = tenantProcedures.map((p) => p.path);
    expect(paths.length).toBeGreaterThan(100);
    const wrong: string[] = [];
    for (const path of paths) {
      const answer = await callAs(
        portal,
        { host: w.a.ids.portalHost, cookie },
        path,
        entryOf(path)?.input(w.a.ids) ?? {},
      );
      if (answer.status !== 404 || codeOf(answer.data) !== 'NOT_FOUND')
        wrong.push(`${path}: ${answer.status}`);
    }
    expect(wrong).toEqual([]);
    await expectBUnchanged();
  });

  it('tenant portal: every /api/auth/* path of the allow-list on a portal host: 404', async () => {
    const cookie = `${w.a.owner.cookie}; ${w.a.portal.cookie}`;
    expect(AUTH_ALLOWED.length).toBeGreaterThan(0);
    for (const allowed of AUTH_ALLOWED) {
      const [method, path] = allowed.split(' ') as ['GET' | 'POST', string];
      const res = await send(
        portal,
        w.a.ids.portalHost,
        { method, path: `${AUTH_BASE_PATH}${path}`, body: {} },
        { cookie },
      );
      expect(res.status, allowed).toBe(404);
      expect(res.setCookie, allowed).toEqual([]);
    }
    await expectBUnchanged();
  });

  it('tenant portal: every portal path on a workspace host: 404, with both cookies', async () => {
    const cookie = `${w.a.owner.cookie}; ${w.a.portal.cookie}`;
    for (const host of [w.a.ids.host, w.b.ids.host]) {
      for (const route of portalRoutes(w.a.portal.email)) {
        const res = await send(app, host, route, { cookie });
        expect(res.status, `${host} ${route.method} ${route.path}`).toBe(404);
        expect(res.text).not.toContain(w.b.sentinel);
      }
    }
    await expectBUnchanged();
  });
});

describe("portalUsers.* of A never reaches B's portal users or records", () => {
  const byId = procedureInputs.filter(
    ([path, entry]) => path.startsWith('portalUsers.') && entry.swap.portalUserId !== undefined,
  );
  it('tenant portal: the portalUsers procedures that name a portal user are in the registry', () => {
    expect(byId.map(([path]) => path).sort()).toEqual(
      [
        'portalUsers.disable',
        'portalUsers.enable',
        'portalUsers.remove',
        'portalUsers.resendInvitation',
        'portalUsers.resetSignIn',
        'portalUsers.sessionsEnd',
        'portalUsers.update',
      ].sort(),
    );
  });
  for (const [path, entry] of byId) {
    it(`tenant portal: ${path} in A with B's invited and B's active portal user id: NOT_FOUND, nothing of B`, async () => {
      for (const bId of [w.b.ids.portalUserId, w.b.ids.portalActiveUserId]) {
        await refresh(w.a);
        const input = entry.input({ ...w.a.ids, portalUserId: bId });
        expect(JSON.stringify(input)).toContain(bId);
        const answer = await asOwner(path, input);
        expect(answer.status, JSON.stringify(answer.data)).toBe(404);
        expect(codeOf(answer.data)).toBe('NOT_FOUND');
        expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
      }
      // B's active portal user is still signed in.
      const me = await callAs(
        portal,
        { host: w.b.ids.portalHost, cookie: w.b.portal.cookie },
        'portal.me',
      );
      expect(me.status).toBe(200);
      await expectBUnchanged();
    });
  }

  it("tenant portal: a link in A for B's record is unknown_record, with B's role not_portal_role, with B's page unknown_page; none is made", async () => {
    const entry = entryOf('portalLinks.create');
    if (!entry) throw new Error('no isolation input for portalLinks.create');
    const linksOfA = () =>
      onWorld(w.a, 'select id from tenant.portal_links where tenant_id = $1::uuid order by id');
    const had = await linksOfA();
    const { portalRecordId, portalRoleId, portalLinkPageId } = w.b.ids;
    for (const [swapped, issue] of [
      [{ portalRecordId }, { path: 'recordId', code: 'unknown_record' }],
      [{ portalRoleId }, { path: 'roleId', code: 'not_portal_role' }],
      [{ portalLinkPageId }, { path: 'pageId', code: 'unknown_page' }],
    ] as const) {
      const input = entry.input({ ...w.a.ids, ...swapped });
      expect(JSON.stringify(input)).toContain(Object.values(swapped)[0]);
      const answer = await asOwner('portalLinks.create', input);
      expect([answer.status, codeOf(answer.data)]).toEqual([422, 'VALIDATION']);
      expect((answer.data as { data?: unknown }).data).toEqual({ issues: [issue] });
      expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    }
    const typeId = w.a.ids.sharedTypeId;
    const options = await asOwner('portalLinks.options', { typeId, recordId: portalRecordId });
    expect([options.status, codeOf(options.data)]).toEqual([422, 'VALIDATION']);
    expect(await linksOfA()).toEqual(had);
    await expectBUnchanged();
  });

  it("tenant portal: A's owner lists and counts A's links only, whatever of B's is named, and ends none of B's", async () => {
    type Listed = { links: { id: string }[]; nextCursor: string | null };
    const listed = async (input: Record<string, unknown>) => {
      const answer = await asOwner('portalLinks.list', {
        includeEnded: true,
        limit: 100,
        ...input,
      });
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      expect(leaksOf(answer.data, w.b)).toEqual([]);
      return (answer.data as Listed).links.map((l) => l.id);
    };
    const ofA = await onWorld<{ id: string; live: boolean }>(
      w.a,
      `select id::text as id, revoked_at is null and expires_at > now() as live
         from tenant.portal_links where tenant_id = $1::uuid order by id desc`,
    );
    const ids = ofA.map((l) => l.id);
    expect(ids).toContain(w.a.ids.portalLinkId);
    expect(await listed({})).toEqual(ids);
    expect(await listed({ typeId: w.b.ids.sharedTypeId })).toEqual(ids);
    expect(await listed({ recordId: w.b.ids.portalRecordId })).toEqual([]);
    // B's link as the cursor stands for its place only.
    const cursor = w.b.ids.portalLinkId;
    expect(await listed({ cursor })).toEqual(ids.filter((id) => id < cursor));

    const status = await asOwner('limits.status');
    const { items } = status.data as { items: { key: string; used: number | null }[] };
    expect(items.find((i) => i.key === 'portal.links')?.used).toBe(
      ofA.filter((l) => l.live).length,
    );

    const answer = await asOwner('portalLinks.revoke', { id: cursor });
    expect([answer.status, codeOf(answer.data)]).toEqual([404, 'NOT_FOUND']);
    expect(leaksOf(answer.data, w.b, [cursor])).toEqual([]);
    expect(await revokedOf(w.b.ids.tenantId, [cursor])).toEqual([false]);
    await expectBUnchanged();
  });

  it('tenant portal: a member of A removed in A leaves the links the same person made in B', async () => {
    const tag = newId().slice(-10);
    const both = `links.both.${tag}@example.test`;
    const made: SeededTenant[] = [];
    try {
      for (const name of ['a', 'b']) {
        const users = [`links.${name}.${tag}@example.test`, both];
        const subdomain = `links${name}${tag}`;
        made.push(await seedTenant({ subdomain, plan: 'standard', users }));
      }
      const [a, b] = made as [SeededTenant, SeededTenant];
      const userId = a.users[both] as string;
      expect(b.users[both]).toBe(userId);
      const manager = newId();
      const role = {
        id: manager,
        kind: 'role',
        key: 'x_manager',
        rev: 1,
        body: { name: { en: 'Manager' }, grants: { manageMembers: true }, rules: {} },
      } as unknown as ConfigObject;
      const seedActor = { userId: null, staffId: null, requestId: 'portal-isolation' };
      const db = getTenantDb(a.tenantId);
      await commitVersion(db, seedActor, {
        source: 'provision',
        expectedVersion: null,
        pins: [],
        doc: { schemaVersion: 1, objects: [role] },
      });
      const owner = `links.a.${tag}@example.test`;
      await setUserRoles(db, seedActor, a.users[owner] as string, [manager]);
      const [inA, inB] = [await seedLink(a.tenantId, userId), await seedLink(b.tenantId, userId)];
      const { cookie } = await signInAs(owner, a.host);
      const res = await callAs(app, { host: a.host, cookie }, 'members.remove', { userId });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(await revokedOf(a.tenantId, [inA])).toEqual([true]);
      expect(await revokedOf(b.tenantId, [inB])).toEqual([false]);
    } finally {
      for (const t of made) await purgeTenant(t.tenantId);
    }
  });

  it("tenant portal: an invitation in A linking B's record: unknown_record, no portal user made", async () => {
    const entry = entryOf('portalUsers.invite');
    if (!entry) throw new Error('no isolation input for portalUsers.invite');
    const input = entry.input({ ...w.a.ids, recordId: w.b.ids.recordId }) as { email: string };
    expect(JSON.stringify(input)).toContain(w.b.ids.recordId);
    const answer = await asOwner('portalUsers.invite', input);
    expect(answer.status, JSON.stringify(answer.data)).toBe(422);
    expect(codeOf(answer.data)).toBe('VALIDATION');
    const issues = (answer.data as { data?: { issues?: { path: string; code: string }[] } }).data
      ?.issues;
    expect(issues).toContainEqual({ path: 'record', code: 'unknown_record' });
    expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    const made = await onWorld(
      w.a,
      'select 1 from tenant.portal_users where tenant_id = $1::uuid and email = $2',
      [input.email],
    );
    expect(made).toEqual([]);
    await expectBUnchanged();
  });
});

describe('a challenge never crosses tenants or users', () => {
  it("tenant portal: a challenge of B verified on A's portal host: CODE_INVALID, no session in either tenant", async () => {
    // B's own portal user asks for a code on B's portal host: a change of B by B.
    const { challengeId, code } = await startFor(w.b.ids.portalHost, w.b.portal.email);
    before = await fingerprint(w.b);
    const aSessions = await countOf(w.a, 'portal_sessions');
    const res = await verify(w.a.ids.portalHost, { challengeId, code });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe(CODE_INVALID);
    expect(portalCookieOf(res)).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(w.b.sentinel);
    expect(await countOf(w.a, 'portal_sessions')).toBe(aSessions);
    // B's code row is untouched (no attempt counted), and B has no new session.
    await expectBUnchanged();
    // The challenge was a real one: on B's own host it signs B's portal user in.
    const own = await verify(w.b.ids.portalHost, { challengeId, code });
    expect(own.status).toBe(200);
    expect(portalCookieOf(own)).toBeDefined();
    before = await fingerprint(w.b);
  });

  it('tenant portal: the challenge of user X never signs in user Y', async () => {
    const x = await addPortalUser(w.a, 'x');
    const y = await addPortalUser(w.a, 'y');
    const forX = await startFor(w.a.ids.portalHost, x.email);
    const forY = await startFor(w.a.ids.portalHost, y.email);
    // X's code on Y's challenge (another code in the one case in a million both are the same).
    const notYs =
      forX.code !== forY.code
        ? forX.code
        : String((Number(forX.code) + 1) % 1_000_000).padStart(6, '0');
    const wrong = await verify(w.a.ids.portalHost, { challengeId: forY.challengeId, code: notYs });
    expect(wrong.status).toBe(400);
    expect(portalCookieOf(wrong)).toBeUndefined();
    // X's challenge with X's code signs in X, and only X.
    const right = await verify(w.a.ids.portalHost, forX);
    expect(right.status).toBe(200);
    const cookie = portalCookieOf(right);
    expect(cookie).toBeDefined();
    const me = await callAs(
      portal,
      { host: w.a.ids.portalHost, cookie: cookie ?? null },
      'portal.me',
    );
    expect((me.data as { portalUser: { id: string } }).portalUser.id).toBe(x.id);
    expect(await countOf(w.a, 'portal_sessions', y.id)).toBe(0);
    const [row] = await onWorld<{ status: string }>(
      w.a,
      'select status from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      [y.id],
    );
    expect(row?.status).toBe('invited');
    await expectBUnchanged();
  });
});

describe('a portal user who loses access', () => {
  it("tenant portal: a disabled user's session: 401 at the next request (portalUsers.disable, and the row alone)", async () => {
    const byProcedure = await addPortalUser(w.a, 'disabled-by-call');
    const byRow = await addPortalUser(w.a, 'disabled-by-row');
    const sessions = [
      await portalSignIn(byProcedure.email, w.a.ids.portalHost),
      await portalSignIn(byRow.email, w.a.ids.portalHost),
    ];
    for (const s of sessions) {
      const me = await callAs(portal, { host: w.a.ids.portalHost, cookie: s.cookie }, 'portal.me');
      expect(me.status).toBe(200);
    }
    expect((await asOwner('portalUsers.disable', { id: byProcedure.id })).status).toBe(200);
    // The row alone: the session row stays, the read refuses a user who is not active.
    await onWorld(
      w.a,
      `update tenant.portal_users set status = 'disabled' where tenant_id = $1::uuid and id = $2::uuid`,
      [byRow.id],
    );
    expect(await countOf(w.a, 'portal_sessions', byProcedure.id)).toBe(0);
    expect(await countOf(w.a, 'portal_sessions', byRow.id)).toBe(1);
    for (const s of sessions) {
      for (const { path } of portalContractProcedures) {
        const input = path === 'portal.profileSet' ? { name: 'Still here' } : undefined;
        const answer = await callAs(
          portal,
          { host: w.a.ids.portalHost, cookie: s.cookie },
          path,
          input,
        );
        expect(answer.status, path).toBe(401);
        expect(codeOf(answer.data)).toBe('UNAUTHENTICATED');
      }
    }
    await expectBUnchanged();
  });
});

describe('a portal user is never a member (tenancy §6.7)', () => {
  it("tenant portal: members.setRoles and members.remove with a portal user's id: NOT_FOUND, no user_roles row", async () => {
    const ids = [w.a.ids.portalActiveUserId, w.a.ids.portalUserId, w.b.ids.portalActiveUserId];
    for (const userId of ids) {
      const setRoles = await asOwner('members.setRoles', { userId, roleIds: [w.a.ids.roleId] });
      expect(setRoles.status, JSON.stringify(setRoles.data)).toBe(404);
      expect(codeOf(setRoles.data)).toBe('NOT_FOUND');
      const remove = await asOwner('members.remove', { userId });
      expect(remove.status, JSON.stringify(remove.data)).toBe(404);
      expect(codeOf(remove.data)).toBe('NOT_FOUND');
      expect(leaksOf(remove.data, w.b, [userId])).toEqual([]);
    }
    for (const t of [w.a, w.b]) {
      const roles = await onWorld(
        t,
        'select user_id from tenant.user_roles where tenant_id = $1::uuid and user_id = any($2::uuid[])',
        [ids],
      );
      expect(roles).toEqual([]);
    }
    const members = await platformSql('select 1 from auth.member where user_id = any($1::uuid[])', [
      ids,
    ]);
    expect(members).toEqual([]);
    // The portal user is untouched: still signed in.
    expect((await asPortalUser('portal.me')).status).toBe(200);
    await expectBUnchanged();
  });
});

describe('a portal host that is off, closed, unknown or malformed answers 404 on every route', () => {
  it('tenant portal: a portal host of a tenant without the feature portal: 404 on every route, even with a session', async () => {
    const t = own[0];
    if (!t) throw new Error('no tenant of this file');
    // The session works while the feature is on (a fresh app: its tenant state is read now).
    const on = portalApp();
    expect((await callAs(on, { host: t.host, cookie: t.cookie }, 'portal.me')).status).toBe(200);
    await platformSql(
      `update platform.tenant_overrides set features = features || '{"portal": false}'::jsonb
        where tenant_id = $1::uuid`,
      [t.tenant.tenantId],
    );
    const since = Date.now();
    await expectEveryRoute404(portalApp(), t.host, t.email, { cookie: t.cookie });
    expect(await readFakeInboxSince(t.email, since)).toEqual([]);
  });

  it('tenant portal: a portal host of a tenant whose portal is off: 404 on every route, even with a session', async () => {
    const t = own[1];
    if (!t) throw new Error('no tenant of this file');
    await tsql(
      t.tenant.tenantId,
      t.tenant.target,
      'update tenant.portal_settings set enabled = false where tenant_id = $1::uuid',
      [t.tenant.tenantId],
    );
    dropPortalSettings(t.tenant.tenantId);
    const since = Date.now();
    await expectEveryRoute404(portalApp(), t.host, t.email, { cookie: t.cookie });
    expect(await readFakeInboxSince(t.email, since)).toEqual([]);
  });

  it('tenant portal: a portal host of a closed tenant: 404 on every route, even with a session', async () => {
    const t = own[2];
    if (!t) throw new Error('no tenant of this file');
    await platformSql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [t.tenant.tenantId],
    );
    const since = Date.now();
    await expectEveryRoute404(portalApp(), t.host, t.email, { cookie: t.cookie });
    expect(await readFakeInboxSince(t.email, since)).toEqual([]);
  });

  it('tenant portal: an unknown portal host: 404 on every route, with a session of A', async () => {
    await expectEveryRoute404(
      portal,
      `nobody-${newId().slice(-10)}.${portalDomain()}`,
      w.a.portal.email,
      {
        cookie: w.a.portal.cookie,
      },
    );
    await expectBUnchanged();
  });

  it('tenant portal: a portal host with two labels before the portal domain: 404 on every route', async () => {
    for (const host of [
      `x.${w.a.ids.subdomain}.${portalDomain()}`,
      `${w.b.ids.subdomain}.${w.a.ids.subdomain}.${portalDomain()}`,
      `${w.a.ids.subdomain}.portal.${w.a.ids.host}`,
    ]) {
      await expectEveryRoute404(portal, host, w.a.portal.email, { cookie: w.a.portal.cookie });
    }
    await expectBUnchanged();
  });

  it('tenant portal: __tenant and x-tenant are ignored when APP_ENV is production', async () => {
    const b = w.b.ids.subdomain;
    const naming = [
      { query: `__tenant=${b}` },
      { headers: { 'x-tenant': b } },
      { query: `__tenant=${b}`, headers: { 'x-tenant': b } },
    ];
    // Outside production the preview name moves A's portal host to B: its bootstrap is B's, and
    // A's cookie finds no session there. (B's cookie is refused on A's host with or without the
    // name since T20ES02: a portal session is read only on the host it was made on, tenancy §6.7.)
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('APP_ENV', 'development');
    const dev = portalApp();
    const bootstrap = { method: 'GET', path: BOOTSTRAP_PATH } as const;
    const previewBoot = await send(dev, w.a.ids.portalHost, bootstrap, { query: `__tenant=${b}` });
    expect(previewBoot.status).toBe(200);
    expect(JSON.parse(previewBoot.text)).toEqual(
      JSON.parse((await send(dev, w.b.ids.portalHost, bootstrap)).text),
    );
    expect(JSON.parse(previewBoot.text)).not.toEqual(
      JSON.parse((await send(dev, w.a.ids.portalHost, bootstrap)).text),
    );
    const preview = await callAs(
      dev,
      { host: w.a.ids.portalHost, cookie: w.a.portal.cookie, query: `__tenant=${b}` },
      'portal.me',
    );
    expect(preview.status).toBe(401);

    // Production as a deployment has it: the domain settings it refuses to serve without (a
    // tenant domain apart from the platform's), the workspaces where they are.
    const tenantDomainNow = tenantDomain();
    vi.stubEnv('DEPLOY_MODE', '');
    vi.stubEnv('TENANT_DOMAIN', tenantDomainNow);
    vi.stubEnv('APP_DOMAIN', `platform-k1.example`);
    vi.stubEnv('APP_ENV', 'production');
    const prod = portalApp();
    for (const name of naming) {
      // A's cookie on A's portal host naming B: A's portal user in A, nothing of B.
      const asA = await callAs(
        prod,
        { host: w.a.ids.portalHost, cookie: w.a.portal.cookie, ...name },
        'portal.me',
      );
      expect(asA.status).toBe(200);
      expect((asA.data as { tenant: { id: string } }).tenant.id).toBe(w.a.ids.tenantId);
      expect(leaksOf(asA.data, w.b)).toEqual([]);
      // B's cookie on A's portal host naming B: refused, as without the name.
      const asB = await callAs(
        prod,
        { host: w.a.ids.portalHost, cookie: w.b.portal.cookie, ...name },
        'portal.me',
      );
      expect(asB.status).toBe(401);
      expect(leaksOf(asB.data, w.b)).toEqual([]);
      // The bootstrap of A's portal host names A.
      const boot = await send(
        prod,
        w.a.ids.portalHost,
        { method: 'GET', path: BOOTSTRAP_PATH },
        name,
      );
      expect(boot.status).toBe(200);
      expect(boot.text).not.toContain(w.b.sentinel);
      // A host that is no tenant's stays nobody's.
      await expectEveryRoute404(
        prod,
        `nobody-${newId().slice(-10)}.${portalDomain()}`,
        w.b.portal.email,
        {
          cookie: w.b.portal.cookie,
          ...name,
        },
      );
    }
    await expectBUnchanged();
  });
});

describe('the start answers alike', () => {
  it('tenant portal: the start answer is identical for a known, an unknown and a disabled address, never before 800 ms', async () => {
    const known = await addPortalUser(w.a, 'floor-known');
    const disabled = await addPortalUser(w.a, 'floor-disabled', 'disabled');
    const unknown = `portal.floor-unknown.${newId().slice(-12)}@example.test`;
    // The production floor on the real clock (the default sleep of `createPortalApp`).
    const floored = portalApp({ startMinMs: PORTAL_START_MIN_MS });
    expect(PORTAL_START_MIN_MS).toBeGreaterThanOrEqual(800);
    const since = Date.now();
    const answers = await Promise.all(
      [known.email, unknown, disabled.email].map(async (email) => {
        const began = performance.now();
        const res = await floored
          .as(null, w.a.ids.portalHost)
          .post(PORTAL_SIGNIN_START_PATH, { email });
        const elapsed = performance.now() - began;
        const body = (await res.json()) as Record<string, unknown>;
        return {
          status: res.status,
          keys: Object.keys(body).sort(),
          id: String(body.challengeId),
          headers: [...res.headers.keys()].sort(),
          elapsed,
        };
      }),
    );
    for (const a of answers) {
      expect(a.status).toBe(200);
      expect(a.keys).toEqual(['challengeId']);
      expect(a.id).toMatch(UUID);
      expect(a.headers).toEqual(answers[0]?.headers);
      expect(a.elapsed).toBeGreaterThanOrEqual(PORTAL_START_MIN_MS);
    }
    expect(new Set(answers.map((a) => a.id)).size).toBe(3);
    // Only the known address got a code.
    expect(await readFakeInboxSince(known.email, since)).toHaveLength(1);
    expect(await readFakeInboxSince(unknown, since)).toEqual([]);
    expect(await readFakeInboxSince(disabled.email, since)).toEqual([]);
    expect(await countOf(w.a, 'portal_codes', disabled.id)).toBe(0);
    await expectBUnchanged();
  });
});

describe("B's rows of the portal tables never reach A", () => {
  /** The texts of 12 characters or more of a tenant's rows of a table (a JSON value as its text). */
  async function textsOf(t: Tenant, table: string): Promise<Set<string>> {
    const rows = await onWorld<Record<string, unknown>>(
      t,
      `select * from tenant.${table} where tenant_id = $1::uuid`,
    );
    expect(rows.length, `${t.sentinel} has rows of tenant.${table}`).toBeGreaterThan(0);
    const out = new Set<string>();
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        if (column === 'tenant_id') continue;
        const text =
          typeof value === 'string'
            ? value
            : value && typeof value === 'object' && !(value instanceof Date)
              ? JSON.stringify(value)
              : '';
        if (text.length >= 12) out.add(text);
      }
    }
    return out;
  }

  /** What of B's rows of a table would show in an answer: B's texts that no row of A's has. */
  async function markersOf(table: string): Promise<string[]> {
    const mine = await textsOf(w.a, table);
    return [...(await textsOf(w.b, table))].filter((text) => !mine.has(text));
  }

  /** The answers A's portal user and A's owner get from the portal API and the member reads of the portal tables. */
  async function answersToA(): Promise<[string, Answer][]> {
    const out: [string, Answer][] = [];
    for (const [path, entry] of portalProcedureList()) {
      out.push([path, await validAsPortalUser(path, entry)]);
    }
    const boot = await send(
      portal,
      w.a.ids.portalHost,
      { method: 'GET', path: BOOTSTRAP_PATH },
      { cookie: w.a.portal.cookie },
    );
    out.push(['bootstrap', { status: boot.status, data: JSON.parse(boot.text) as unknown }]);
    out.push(['portalSettings.get', await asOwner('portalSettings.get')]);
    for (const input of [
      { limit: 100 },
      { limit: 100, status: 'active' },
      { limit: 100, status: 'invited' },
      { limit: 100, search: w.b.sentinel },
      { limit: 100, search: w.b.portal.email },
      { limit: 100, search: 'portal' },
    ]) {
      out.push([
        `portalUsers.list ${JSON.stringify(input)}`,
        await asOwner('portalUsers.list', input),
      ]);
    }
    const record = { typeId: w.a.ids.sharedTypeId, recordId: w.a.ids.portalRecordId };
    out.push(['portalLinks.options', await asOwner('portalLinks.options', record)]);
    out.push(['portalLinks.list', await asOwner('portalLinks.list', { includeEnded: true })]);
    out.push(['limits.status', await asOwner('limits.status')]);
    return out;
  }
  const portalProcedureList = () =>
    portalContractProcedures.map(({ path }) => {
      const entry = portalEntryOf(path);
      if (!entry) throw new Error(`no isolation input for ${path}`);
      return [path, entry] as const;
    });

  /** No answer holds B's sentinel, an id of B alone or any marker. */
  function expectNoneOf(answers: [string, Answer][], markers: string[]): void {
    for (const [what, answer] of answers) {
      const text = JSON.stringify(answer.data);
      expect(leaksOf(answer.data, w.b), what).toEqual([]);
      expect(
        markers.filter((m) => text.includes(m)),
        what,
      ).toEqual([]);
    }
  }

  for (const table of PORTAL_TABLES) {
    it(`tenant portal: B's rows of tenant.${table} are invisible to A through every portal procedure and the member reads`, async () => {
      const markers = await markersOf(table);
      expect(markers.length).toBeGreaterThan(0);
      const answers = await answersToA();
      for (const [what, answer] of answers) {
        const valid = portalEntryOf(what)?.valid ?? [200];
        expect(valid, `${what}: ${JSON.stringify(answer.data)}`).toContain(answer.status);
      }
      expectNoneOf(answers, markers);
      // A search for B's sentinel or B's address finds no portal user.
      for (const [what, answer] of answers) {
        if (what.includes(w.b.sentinel) || what.includes(w.b.portal.email)) {
          expect((answer.data as { users: unknown[] }).users, what).toEqual([]);
        }
      }
      await expectBUnchanged();
    });
  }

  it("tenant portal: every member procedure of portalSettings, portalUsers and portalLinks as A, in registry order, answers nothing of B's portal rows", async () => {
    const markers = (await Promise.all(PORTAL_TABLES.map((t) => markersOf(t)))).flat();
    const entries = procedureInputs.filter(([path]) =>
      ['portalSettings', 'portalUsers', 'portalLinks'].includes(path.split('.')[0] as string),
    );
    expect(entries.length).toBe(15);
    const answers: [string, Answer][] = [];
    for (const [path, entry] of entries) {
      await refresh(w.a);
      if (entry.prepare) await entry.prepare((p, input) => asOwner(p, input), w.a.ids);
      const answer = await asOwner(path, entry.input(w.a.ids));
      expect(entry.valid ?? [200], `${path}: ${JSON.stringify(answer.data)}`).toContain(
        answer.status,
      );
      answers.push([path, answer]);
    }
    expectNoneOf(answers, markers);
    await expectBUnchanged();
  });
});

describe('a public link never crosses tenants and ends for good (T20D)', () => {
  /** A link of A's own for these cases: the world's one is revoked by the case of `portalLinks.*`. */
  let ofA: { id: string; token: string };
  const made: string[] = [];
  async function linkOfA(over: Parameters<typeof seedLink>[2] = {}) {
    const token = newPortalToken();
    const id = await seedLink(w.a.ids.tenantId, w.a.ids.ownerId, {
      typeId: w.a.ids.sharedTypeId,
      recordId: w.a.ids.portalRecordId,
      roleId: w.a.ids.portalRoleId,
      pageId: w.a.ids.portalLinkPageId,
      paramName: 'item',
      ...over,
      token,
    });
    made.push(id);
    return { id, token };
  }
  beforeAll(async () => {
    ofA = await linkOfA();
  });
  afterAll(async () => {
    await onWorld(
      w.a,
      'delete from tenant.portal_links where tenant_id = $1::uuid and id = any($2::uuid[])',
      [made],
    );
  });

  /** A call with a link's token on a portal host, and A's or B's cookie beside it. */
  const asLink = (
    token: string,
    path: string,
    opts: { on?: Tenant; cookie?: string; input?: unknown } = {},
  ) =>
    callAs(
      portal,
      {
        host: (opts.on ?? w.a).ids.portalHost,
        cookie: opts.cookie ?? null,
        headers: { [PORTAL_LINK_HEADER]: token },
      },
      path,
      opts.input,
    );
  const linkReadable = () =>
    portalContractProcedures.filter((p) => p.meta.access === 'session-or-link').map((p) => p.path);

  it("tenant portal: T20D: A's link token on B's portal host is NOT_FOUND", async () => {
    // The premise: on its own host each of the two links shows its own record (`portal.me`, since an
    // opening is counted in B's usage).
    const ofB = { id: w.b.ids.portalLinkId, token: w.b.portalLink.token };
    for (const [on, link] of [
      [w.a, ofA],
      [w.b, ofB],
    ] as const) {
      const { status, data } = await asLink(link.token, 'portal.me', { on });
      expect(status, JSON.stringify(data)).toBe(200);
      expect(data).toMatchObject({ link: { id: link.id }, record: { id: on.ids.portalRecordId } });
    }
    const unknown = await asLink('u'.repeat(43), 'portal.linkOpen', { on: w.b });
    for (const path of linkReadable()) {
      for (const cookie of [undefined, w.a.portal.cookie, w.b.portal.cookie]) {
        const answer = await asLink(ofA.token, path, {
          on: w.b,
          input: portalEntryOf(path)?.input(w.b.ids),
          ...(cookie === undefined ? {} : { cookie }),
        });
        expect(answer, path).toEqual(unknown);
      }
    }
    expect(unknown).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    await expectBUnchanged();
  });

  it("tenant portal: T20D: A's link names A's record only, also beside B's portal cookie", async () => {
    for (const cookie of [undefined, w.a.portal.cookie, w.b.portal.cookie]) {
      const more = cookie === undefined ? {} : { cookie };
      const me = await asLink(ofA.token, 'portal.me', more);
      expect(me.status).toBe(200);
      expect(me.data).toMatchObject({
        portalUser: null,
        link: { id: ofA.id },
        tenant: { id: w.a.ids.tenantId },
        record: { typeId: w.a.ids.sharedTypeId, id: w.a.ids.portalRecordId },
      });
      expect(leaksOf(me.data, w.b)).toEqual([]);
    }
    await expectBUnchanged();
  });

  it('tenant portal: T20D: an expired and a revoked link of A are NOT_FOUND on every procedure they could read', async () => {
    const expired = await linkOfA({ expiresAt: 'now()' });
    const revoked = await linkOfA({ revokedAt: 'now()' });
    // The control: the same row opens while it is neither.
    expect((await asLink(ofA.token, 'portal.linkOpen')).status).toBe(200);
    for (const path of linkReadable()) {
      for (const { token } of [expired, revoked]) {
        const answer = await asLink(token, path, {
          cookie: w.a.portal.cookie,
          input: portalEntryOf(path)?.input(w.a.ids),
        });
        expect([answer.status, codeOf(answer.data)], path).toEqual([404, 'NOT_FOUND']);
      }
    }
  });

  /** The answer without what differs each time a download is signed. */
  const steady = ({ status, data }: Answer) => {
    const { url, expiresAt, ...rest } = (data ?? {}) as { url?: string; expiresAt?: string };
    return url === undefined
      ? { status, data }
      : { status, data: { ...rest, signed: !!expiresAt } };
  };

  it('T20D attack: a link never shows another record of the type', async () => {
    const { sharedTypeId: typeId, spareRecordId, portalRecordId, nameFieldId } = w.a.ids;
    const { token } = await linkOfA();
    const other = (id: string): [string, Record<string, unknown>][] => {
      const root = { op: 'eq', left: { field: 'id' }, right: { value: id } };
      const file = { recordId: id, fieldId: w.a.ids.attachmentFieldId };
      return [
        ['portal.records.get', { id }],
        ['portal.records.list', { filter: { v: 1, root } }],
        [
          'portal.records.totals',
          {
            filter: { v: 1, root },
            groupBy: { field: nameFieldId },
            measures: [{ fn: 'count' }],
          },
        ],
        ['portal.records.labels', { ids: [id] }],
        ['portal.records.computed', { ids: [id] }],
        ['portal.files.info', file],
        ['portal.files.download', { ...file, fileId: w.a.ids.attachmentFileId }],
      ];
    };
    const ask = (path: string, input: Record<string, unknown>) =>
      asLink(token, path, { input: { typeId, ...input } });
    const [spare, never, own] = [other(spareRecordId), other(newId()), other(portalRecordId)];
    for (const [i, [path, input]] of spare.entries()) {
      const answer = await ask(path, input);
      expect(answer, path).toEqual(await ask(path, never[i]?.[1] ?? {}));
      expect(JSON.stringify(answer), path).not.toContain(spareRecordId);
      // The control: the same call about its own record finds it.
      expect(steady(await ask(path, own[i]?.[1] ?? {})), path).not.toEqual(steady(answer));
    }
    // Nor without a filter: the type holds more than the one record it shows.
    const { data } = await ask('portal.records.list', {});
    expect((data as { rows: { id: string }[] }).rows.map((row) => row.id)).toEqual([
      portalRecordId,
    ]);
    const held = await asOwner('records.list', { typeId });
    expect((held.data as { rows: { id: string }[] }).rows.map((row) => row.id)).toContain(
      spareRecordId,
    );
    await expectBUnchanged();
  });

  it("T20D attack: a link request with another portal user's cookie is answered as one without", async () => {
    // It shows the spare record, so what the portal user of either cookie sees is another one.
    const { token } = await linkOfA({ recordId: w.a.ids.spareRecordId });
    const { sharedTypeId: typeId, portalRecordId, spareRecordId } = w.a.ids;
    const ofUser = [w.a.portal.portalUserId, portalRecordId];
    for (const path of linkReadable()) {
      for (const ids of [w.a.ids, { ...w.a.ids, portalRecordId: spareRecordId }]) {
        const input = portalEntryOf(path)?.input(ids);
        const alone = steady(await asLink(token, path, { input }));
        for (const { cookie } of [w.a.portal, w.b.portal]) {
          expect(steady(await asLink(token, path, { input, cookie })), path).toEqual(alone);
        }
        for (const id of ofUser) expect(JSON.stringify(alone), path).not.toContain(id);
      }
    }
    // The control: the cookie alone reads the record of its portal user, and not the link's.
    const rows = async (answer: Promise<Answer>) =>
      ((await answer).data as { rows: { id: string }[] }).rows.map((row) => row.id);
    expect(await rows(asPortalUser('portal.records.list', { typeId }))).toEqual([portalRecordId]);
    const beside = asLink(token, 'portal.records.list', {
      input: { typeId },
      cookie: w.a.portal.cookie,
    });
    expect(await rows(beside)).toEqual([spareRecordId]);
    await expectBUnchanged();
  });

  it("T20D attack: every procedure a link reads, with B's ids: the answer of an unknown id, nothing of B, B unchanged", async () => {
    const { token } = await linkOfA();
    let swapped = 0;
    for (const path of linkReadable()) {
      const entry = portalEntryOf(path) as ProcedureEntry;
      const ask = (ids: typeof w.a.ids) => asLink(token, path, { input: entry.input(ids) });
      const valid = await ask(w.a.ids);
      expect(valid.status, path).toBe(200);
      expect(leaksOf(valid.data, w.b), path).toEqual([]);
      for (const [from, to] of Object.entries(entry.swap) as [IdKind, IdKind][]) {
        const [theirs, unknown] = [String(w.b.ids[to]), newId()];
        const answer = await ask({ ...w.a.ids, [from]: theirs });
        const shown = JSON.stringify(answer);
        expect(answer.status, shown).toBeLessThan(500);
        expect(
          leaksOf(answer.data, w.b, sentIds(entry.input({ ...w.a.ids, [from]: theirs }))),
        ).toEqual([]);
        const ofUnknown = await ask({ ...w.a.ids, [from]: unknown });
        expect(shown.replaceAll(theirs, unknown), `${path}, ${from}`).toBe(
          JSON.stringify(ofUnknown),
        );
        swapped += 1;
      }
      // All of B's ids at once.
      const all = await ask(w.b.ids);
      expect(leaksOf(all.data, w.b, sentIds(entry.input(w.b.ids))), path).toEqual([]);
    }
    expect(swapped).toBeGreaterThan(10);
    await expectBUnchanged();
  });

  it('tenant portal: T20D: every change procedure with a link is 401 and changes nothing, in A and in B', async () => {
    const changes = portalContractProcedures.filter((p) => p.meta.effect === 'change');
    expect(changes.map((p) => p.path)).toContain('portal.records.create');
    await refresh(w.a);
    const beforeA = await fingerprint(w.a);
    for (const { path, meta } of changes) {
      expect(meta.access, path).toBe('session');
      for (const [on, token] of [
        [w.a, ofA.token],
        [w.b, ofA.token],
        [w.b, w.b.portalLink.token],
      ] as const) {
        const answer = await asLink(token, path, {
          on,
          cookie: on.portal.cookie,
          input: portalEntryOf(path)?.input(on.ids),
        });
        expect([answer.status, codeOf(answer.data)], path).toEqual([401, 'UNAUTHENTICATED']);
      }
    }
    expect(changed(beforeA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    await expectBUnchanged();
  });
});

describe('the request buckets never cross tenants or kinds (T20C)', () => {
  /** A workspace with a member and a portal user of its own, both signed in, and one shared address. */
  interface Side {
    tenant: SeededTenant;
    portalHost: string;
    member: { userId: string; cookie: string; email: string };
    /** The portal user whose address the other tenant has too, and one of this tenant alone. */
    shared: { cookie: string; portalUserId: string };
    alone: { cookie: string; portalUserId: string; email: string };
  }
  const LIMITS = { 'limits.enforce': 1, 'rate.portal': 2, 'rate.user': 2, 'rate.key': 2 };
  const RATE_TENANT = 5;
  const tag = newId().slice(-10);
  const sharedEmail = `portal.both.${tag}@example.test`;
  let a: Side;
  let b: Side;

  async function side(name: string): Promise<Side> {
    const memberEmail = `member.${name}.${tag}@example.test`;
    const aloneEmail = `portal.${name}.${tag}@example.test`;
    const tenant = await seedTenant({
      subdomain: `rate${name}${tag}`,
      plan: 'standard',
      users: [memberEmail],
    });
    const portalHost = portalHostFor(tenant.subdomain);
    await seedPortalUser({ tenantId: tenant.tenantId, email: sharedEmail });
    await seedPortalUser({ tenantId: tenant.tenantId, email: aloneEmail });
    const member = await signInAs(memberEmail, tenant.host);
    const shared = await portalSignIn(sharedEmail, portalHost);
    const alone = await portalSignIn(aloneEmail, portalHost);
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify({ ...LIMITS, 'rate.tenant': RATE_TENANT })],
    );
    return {
      tenant,
      portalHost,
      member: { userId: member.userId, cookie: member.cookie, email: memberEmail },
      shared,
      alone: { ...alone, email: aloneEmail },
    };
  }

  beforeAll(async () => {
    // One after the other: both have a portal user with the same address, and the sign-in reads
    // the newest code sent to it.
    a = await side('a');
    b = await side('b');
  });
  afterAll(async () => {
    for (const s of [a, b]) if (s) await purgeTenant(s.tenant.tenantId);
  });

  /** The member API and the portal API on one store of their own, its clock standing still. */
  function apps() {
    const store = memoryRateStore({ now: () => 1_000_000 });
    const members = testApp({ rateStore: store });
    const portals = portalApp({ rateStore: store });
    const me = (s: Side, cookie: string) =>
      send(
        portals,
        s.portalHost,
        { method: 'POST', path: '/api/rpc/portal/me', body: {} },
        { cookie },
      );
    const member = (s: Side) =>
      send(
        members,
        s.tenant.host,
        { method: 'POST', path: '/api/rpc/me/get', body: {} },
        { cookie: s.member.cookie },
      );
    /** Fills a bucket of a tenant to its limit of 2; the next hit is refused. */
    const fill = (s: Side, subject: RateSubject) => {
      const key = rateKey(s.tenant.tenantId, subject);
      for (let i = 0; i < 2; i += 1) expect(store.hit(key, 2).ok, key).toBe(true);
      expect(store.hit(key, 2).ok, key).toBe(false);
    };
    return { store, portals, me, member, fill };
  }
  const scopeOf = (answer: RouteAnswer): unknown =>
    (JSON.parse(answer.text) as { json: { data?: { scope?: string } } }).json.data?.scope;

  it("T20C attack 1: A's portal traffic never draws on B's buckets", async () => {
    const { store, me, member } = apps();
    // A's portal user empties its own bucket (2), then the tenant's (5).
    const answers: RouteAnswer[] = [];
    for (let i = 0; i < RATE_TENANT + 1; i += 1) answers.push(await me(a, a.shared.cookie));
    expect(answers.map((x) => x.status)).toEqual([200, 200, 429, 429, 429, 429]);
    const refused = answers.slice(2);
    expect(refused.map(scopeOf)).toEqual(['portal', 'portal', 'portal', 'tenant']);
    // The control: A's other portal user and A's member meet the empty bucket of their tenant.
    expect(scopeOf(await me(a, a.alone.cookie))).toBe('tenant');
    expect(scopeOf(await member(a))).toBe('tenant');
    // No refusal names anything of B.
    const ofB = [
      b.tenant.tenantId,
      b.tenant.subdomain,
      b.shared.portalUserId,
      b.alone.portalUserId,
      b.alone.email,
      b.member.userId,
      b.member.email,
    ];
    for (const answer of refused) {
      for (const secret of ofB) expect(answer.text).not.toContain(secret);
    }
    // B's bucket was not touched, and B's people are answered: the portal user with the same
    // address, another one and a member.
    expect(store.peek(rateKey(b.tenant.tenantId), RATE_TENANT).remaining).toBe(RATE_TENANT);
    expect((await me(b, b.shared.cookie)).status).toBe(200);
    expect((await me(b, b.alone.cookie)).status).toBe(200);
    expect((await member(b)).status).toBe(200);
    // The control: only B's own three requests were drawn, and B's limits refuse too.
    expect(store.peek(rateKey(b.tenant.tenantId), RATE_TENANT).remaining).toBe(RATE_TENANT - 3);
    expect((await me(b, b.shared.cookie)).status).toBe(200);
    expect(scopeOf(await me(b, b.shared.cookie))).toBe('portal');
  });

  it("T20C attack 2: the bucket of a portal user or of a link never collides with a member's or a key's", async () => {
    const id = a.shared.portalUserId;
    const one = apps();
    // Every other bucket under the portal user's own id is full: a member's, a key's, a link's.
    one.fill(a, { kind: 'user', id });
    one.fill(a, { kind: 'key', id });
    one.fill(a, portalRateSubject({ kind: 'link', id }));
    expect((await one.me(a, a.shared.cookie)).status).toBe(200);
    // The control: its own bucket full refuses it.
    const own = apps();
    own.fill(a, portalRateSubject({ kind: 'user', id }));
    const refused = await own.me(a, a.shared.cookie);
    expect(refused.status).toBe(429);
    expect(scopeOf(refused)).toBe('portal');

    // The reverse: a portal user's, a link's and a key's bucket under the member's id are full.
    const memberId = a.member.userId;
    const two = apps();
    two.fill(a, portalRateSubject({ kind: 'user', id: memberId }));
    two.fill(a, portalRateSubject({ kind: 'link', id: memberId }));
    two.fill(a, { kind: 'key', id: memberId });
    expect((await two.member(a)).status).toBe(200);
    // The control: the member's own bucket full refuses the member.
    const ownMember = apps();
    ownMember.fill(a, { kind: 'user', id: memberId });
    const memberRefused = await ownMember.member(a);
    expect(memberRefused.status).toBe(429);
    expect(scopeOf(memberRefused)).toBe('user');
  });

  it("T20C attack 4: one id in both tenants, which is A's own id too, is a bucket for each of them", async () => {
    const id = a.tenant.tenantId;
    /** A signed-in portal user of a side with that id, planted with its session. */
    const planted = async (s: Side): Promise<string> => {
      const token = `${newId()}${newId()}`.replaceAll('-', '').slice(0, 43);
      await tsql(
        s.tenant.tenantId,
        WORLD_TARGET,
        `insert into tenant.portal_users (tenant_id, id, email, name, status, activated_at)
         values ($1::uuid, $2::uuid, $3, 'Same id', 'active', now())`,
        [s.tenant.tenantId, id, `portal.same.${tag}@example.test`],
      );
      await tsql(
        s.tenant.tenantId,
        WORLD_TARGET,
        `insert into tenant.portal_sessions
           (tenant_id, id, portal_user_id, token_hash, host, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, now() + interval '1 hour')`,
        [s.tenant.tenantId, newId(), id, portalTokenHash(token), s.portalHost],
      );
      return `${portalCookieName('https://portal.test/')}=${token}`;
    };
    const [ofA, ofB] = [await planted(a), await planted(b)];
    const { store, me, member } = apps();
    expect((await me(a, ofA)).status).toBe(200);
    expect((await me(a, ofA)).status).toBe(200);
    expect(scopeOf(await me(a, ofA))).toBe('portal');
    // The tenant's own bucket holds the three requests, not the user's two again.
    expect(store.peek(rateKey(id), RATE_TENANT).remaining).toBe(RATE_TENANT - 3);
    expect((await member(a)).status).toBe(200);
    // B's portal user with the same id has all of its own.
    expect((await me(b, ofB)).status).toBe(200);
    expect((await me(b, ofB)).status).toBe(200);
    expect(scopeOf(await me(b, ofB))).toBe('portal');
    // Two tenants, two portal users and one member.
    expect(store.size()).toBe(5);
  });

  it('T20C attack 5: a preview name charges the tenant it names and no other; in production it charges the host alone', async () => {
    const { store, portals } = apps();
    const left = (s: Side) => store.peek(rateKey(s.tenant.tenantId), RATE_TENANT).remaining;
    const boot = (naming: Parameters<typeof send>[3]) =>
      send(portals, a.portalHost, { method: 'GET', path: BOOTSTRAP_PATH }, naming);
    const names: Parameters<typeof send>[3][] = [
      { query: `__tenant=${b.tenant.subdomain}` },
      { headers: { 'x-tenant': b.tenant.subdomain.toUpperCase() } },
    ];
    const tenantDomainNow = tenantDomain();
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('APP_ENV', 'development');
    for (const name of names) expect((await boot(name)).status).toBe(200);
    expect([left(a), left(b)]).toEqual([RATE_TENANT, RATE_TENANT - 2]);
    vi.stubEnv('DEPLOY_MODE', '');
    vi.stubEnv('TENANT_DOMAIN', tenantDomainNow);
    vi.stubEnv('APP_DOMAIN', 'platform-k1.example');
    vi.stubEnv('APP_ENV', 'production');
    for (const name of names) expect((await boot(name)).status).toBe(200);
    expect([left(a), left(b)]).toEqual([RATE_TENANT - 2, RATE_TENANT - 2]);
    expect(store.size()).toBe(2);
  });

  it("T20C attack 6: B's cookie on A's host is a stranger's: it makes no bucket of B or of a portal user", async () => {
    const { store, me } = apps();
    for (const cookie of [b.shared.cookie, b.alone.cookie, b.member.cookie]) {
      const answer = await me(a, cookie);
      expect(answer.status).toBe(401);
      for (const secret of [b.tenant.tenantId, b.shared.portalUserId, b.alone.portalUserId]) {
        expect(answer.text).not.toContain(secret);
      }
    }
    // Only A's bucket, for A's three requests.
    expect(store.size()).toBe(1);
    expect(store.peek(rateKey(a.tenant.tenantId), RATE_TENANT).remaining).toBe(RATE_TENANT - 3);
    expect(store.peek(rateKey(b.tenant.tenantId), RATE_TENANT).remaining).toBe(RATE_TENANT);
    // The control: on B's own host the cookie is B's portal user, with a bucket.
    expect((await me(b, b.shared.cookie)).status).toBe(200);
    expect(store.size()).toBe(3);
  });
});

describe('the ceiling of portal users never crosses tenants (T20C)', () => {
  const made: string[] = [];
  /** A role of a tenant itself that may manage members. */
  const CEILING_MANAGER: ConfigObject = {
    id: '0190f300-0000-7000-8000-000000002023',
    kind: 'role',
    key: 'x_ceiling_manager',
    rev: 1,
    body: { name: { en: 'Manager' }, grants: { manageMembers: true }, rules: {} },
  };
  afterAll(async () => {
    for (const id of made) await purgeTenant(id);
  });

  /** A workspace that enforces its limits, with `users` portal users and its owner signed in. */
  async function workspace(name: string, users: number, limits: Record<string, number>) {
    const tag = newId().slice(-10);
    const ownerEmail = `ceiling.${name}.${tag}@example.test`;
    const tenant = await seedTenant({
      subdomain: `ceil${name}${tag}`,
      plan: 'standard',
      users: [ownerEmail],
    });
    made.push(tenant.tenantId);
    const db = getTenantDb(tenant.tenantId);
    const actor = { userId: null, staffId: null, requestId: 'portal-ceiling-seed' };
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 1, objects: [CEILING_MANAGER] },
    });
    await setUserRoles(db, actor, tenant.users[ownerEmail] as string, [CEILING_MANAGER.id]);
    const portalUsers: string[] = [];
    for (let i = 0; i < users; i += 1) {
      const email = `ceiling.${name}${i}.${tag}@example.test`;
      const { portalUserId } = await seedPortalUser({ tenantId: tenant.tenantId, email });
      portalUsers.push(portalUserId, email);
    }
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify({ 'limits.enforce': 1, 'email.external': 100, ...limits })],
    );
    const owner = await signInAs(ownerEmail, tenant.host);
    const who = { host: tenant.host, cookie: owner.cookie };
    /** What must never appear in another tenant's answer. */
    const secrets = [tenant.tenantId, tenant.subdomain, owner.userId, ownerEmail, ...portalUsers];
    return { tag, who, secrets };
  }

  it('T20C attack 3: a tenant at its ceiling of portal users changes nothing for another', async () => {
    const a = await workspace('a', 2, { 'portal.users': 2 });
    const b = await workspace('b', 7, {});
    const api = testApp();
    const invite = (s: typeof a) =>
      callAs(api, s.who, 'portalUsers.invite', {
        email: `ceiling.new.${newId().slice(-12)}@example.test`,
        name: 'Ceiling',
      });
    const itemsOf = async (s: typeof a) => {
      const res = await callAs(api, s.who, 'limits.status');
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { items } = res.data as { items: { key: string }[] };
      return {
        text: JSON.stringify(res.data),
        users: items.find((i) => i.key === 'portal.users'),
      };
    };

    const refused = await invite(a);
    expect(refused.status, JSON.stringify(refused.data)).toBe(402);
    // A's own numbers and nothing else: not B's 7, nor the 9 of both.
    expect((refused.data as { data: unknown }).data).toStrictEqual({
      key: 'portal.users',
      used: 2,
      limit: 2,
    });
    for (const secret of b.secrets) expect(JSON.stringify(refused.data)).not.toContain(secret);

    // B has more portal users than A's ceiling and invites, under its own.
    expect((await invite(b)).status).toBe(200);
    const ofA = await itemsOf(a);
    expect(ofA.users).toEqual({
      key: 'portal.users',
      used: 2,
      limit: 2,
      period: 'now',
      billedBeyond: false,
    });
    for (const secret of b.secrets) expect(ofA.text).not.toContain(secret);
    // The control: B's own status shows B's count and B's ceiling.
    expect((await itemsOf(b)).users).toEqual({
      key: 'portal.users',
      used: 8,
      limit: 1000,
      period: 'now',
      billedBeyond: false,
    });
    // A is still at its ceiling.
    expect((await invite(a)).status).toBe(402);
  });
});
