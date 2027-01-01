// Portal sessions and sign-out (T20AS09, docs/design/part-20.md 2.7, 4.2): the cookie's flags on
// `https` and on a plain-`http` localhost portal, `Max-Age` only with "stay signed in" and the
// tenant's `remember_days`, the token's entropy and that only its hash is stored, `expires_at` from
// the settings, the cut `user_agent`, `readPortalSession` as one read without a write, the sessions
// it refuses, the expired sessions deleted at the next sign-in, the sign-out, and `portalSignIn`.
// Tenants of this file only; rows are read and planted as the migrator.
import { createHash } from 'node:crypto';
import {
  AUDIT_LOG_SOURCE,
  getTenantDb,
  OUTBOX_SOURCE,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { portalDomain } from '../../src/portal/domain.ts';
import {
  expirePortalCookie,
  isLocalPlainHttp,
  portalCookieName,
  readPortalSession,
  setPortalCookie,
} from '../../src/portal/session.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';

const VERIFY = '/api/portal/signin/verify';
const SIGNOUT = '/api/portal/signout';
const RIGHT = '246810';
const DAY_S = 86_400;

const tenants: TestTenant[] = [];
let plain: TestTenant;
let custom: TestTenant;
let noRemember: TestTenant;
let other: TestTenant;

async function tsql<R extends Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<R>(text, params);
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

const hostOf = (t: TestTenant): string => `${t.subdomain}.${portalDomain()}`;
let n = 0;
const address = (tag: string): string => `session-${tag}-${++n}-${newId().slice(-8)}@example.test`;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const app = portalApp();

/** A code row of a user planted as the migrator; its hash expects `RIGHT`. */
async function plant(t: TestTenant, portalUserId: string): Promise<string> {
  const id = newId();
  await tsql(
    t,
    `insert into tenant.portal_codes (tenant_id, id, portal_user_id, code_hash, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, now() + interval '10 minutes')`,
    [t.tenantId, id, portalUserId, sha256(`${id}:${RIGHT}`)],
  );
  return id;
}

/** Signs a user in through the verify route with a planted code. */
async function signIn(
  t: TestTenant,
  portalUserId: string,
  opts: { remember?: boolean; userAgent?: string } = {},
): Promise<{ res: Response; setCookie: string; token: string }> {
  const challengeId = await plant(t, portalUserId);
  const res = await app.fetch(
    new Request(`https://${hostOf(t)}${VERIFY}`, {
      method: 'POST',
      headers: {
        origin: `https://${hostOf(t)}`,
        'content-type': 'application/json',
        ...(opts.userAgent === undefined ? {} : { 'user-agent': opts.userAgent }),
      },
      body: JSON.stringify({
        challengeId,
        code: RIGHT,
        ...(opts.remember === undefined ? {} : { remember: opts.remember }),
      }),
    }),
  );
  expect(res.status).toBe(200);
  const [setCookie] = res.headers.getSetCookie() as [string];
  const token = (setCookie.split(';')[0] as string).slice(
    portalCookieName('https://portal.test/').length + 1,
  );
  return { res, setCookie, token };
}

type SessionRow = {
  id: string;
  token_hash: string;
  host: string;
  remember: boolean;
  user_agent: string | null;
  lasts: number;
  whole: string;
};
const sessionsOf = (t: TestTenant, portalUserId: string) =>
  tsql<SessionRow>(
    t,
    `select id::text, token_hash, host, remember, user_agent,
            extract(epoch from expires_at - created_at)::int as lasts, row_to_json(s)::text as whole
       from tenant.portal_sessions s
      where tenant_id = $1::uuid and portal_user_id = $2::uuid order by created_at, id`,
    [t.tenantId, portalUserId],
  );

const audits = (t: TestTenant) =>
  tsql<{ action: string; object_id: string; detail: unknown }>(
    t,
    `select action, object_id::text, detail from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and action like 'portal.%' order by at`,
    [t.tenantId],
  );
const outbox = (t: TestTenant) =>
  tsql<{ topic: string; payload: unknown }>(
    t,
    `select topic, payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and topic like 'portal.%' order by created_at`,
    [t.tenantId],
  );

/** A `TenantDb` that counts its reads and statements; it has no write path. */
function counting(db: TenantDb): { db: TenantDb; reads: () => number; statements: string[] } {
  let reads = 0;
  const statements: string[] = [];
  return {
    db: {
      tenantId: db.tenantId,
      read: (fn) => {
        reads += 1;
        return db.read((tx) => {
          const wrapped: TenantReadTx = {
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text, params) => {
              statements.push(text);
              return tx.query(text, params);
            },
          };
          return fn(wrapped);
        });
      },
    },
    reads: () => reads,
    statements,
  };
}

async function user(t: TestTenant, tag: string): Promise<{ portalUserId: string; email: string }> {
  const email = address(tag);
  const { portalUserId } = await seedPortalUser({ tenantId: t.tenantId, email });
  return { portalUserId, email };
}

beforeAll(async () => {
  [plain, custom, noRemember, other] = await Promise.all(
    Array.from({ length: 4 }, () => createTestTenant()),
  );
  tenants.push(plain, custom, noRemember, other);
  await Promise.all(
    tenants.map((t) => seedPortalUser({ tenantId: t.tenantId, email: address('seed') })),
  );
  await tsql(
    custom,
    `update tenant.portal_settings set session_hours = 3, remember_days = 7
      where tenant_id = $1::uuid`,
    [custom.tenantId],
  );
  await tsql(
    noRemember,
    `update tenant.portal_settings set remember_days = null where tenant_id = $1::uuid`,
    [noRemember.tenantId],
  );
});

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('portal sessions', () => {
  it('session: the cookie on https is host-only, HttpOnly, SameSite=Lax, Path=/, Secure, without Max-Age', async () => {
    const { portalUserId } = await user(plain, 'https');
    const { res, setCookie } = await signIn(plain, portalUserId);
    expect(res.headers.getSetCookie()).toHaveLength(1);
    const parts = setCookie.split('; ');
    expect(parts[0]).toMatch(/^__Host-erp_portal=[A-Za-z0-9_-]{43}$/);
    expect(parts.slice(1).sort()).toEqual(['HttpOnly', 'Path=/', 'SameSite=Lax', 'Secure']);
  });

  it('session: on http://acme.portal.localhost the cookie has no Secure; elsewhere it has', async () => {
    const probe = new Hono();
    probe.get('/set', (c) => {
      setPortalCookie(c, 'a'.repeat(43), null);
      return c.text('');
    });
    probe.get('/clear', (c) => {
      expirePortalCookie(c);
      return c.text('');
    });
    const flags = async (url: string) => {
      const [cookie] = (await probe.fetch(new Request(url))).headers.getSetCookie() as [string];
      return cookie.split('; ').slice(1).sort();
    };
    for (const base of [
      'http://acme.portal.localhost',
      'http://localhost:3102',
      'http://acme.portal.localhost:3102',
    ]) {
      expect(isLocalPlainHttp(`${base}/set`)).toBe(true);
      expect(await flags(`${base}/set`)).toEqual(['HttpOnly', 'Path=/', 'SameSite=Lax']);
    }
    for (const base of [
      'https://acme.portal.localhost',
      'http://acme.portal.example.test',
      'http://localhost.example.test',
      'https://acme.portal.example.test',
    ]) {
      expect(isLocalPlainHttp(`${base}/set`)).toBe(false);
      expect(await flags(`${base}/set`)).toEqual(['HttpOnly', 'Path=/', 'SameSite=Lax', 'Secure']);
    }
    const cleared = await flags('http://acme.portal.localhost/clear');
    expect(cleared).toContain('Max-Age=0');
    expect(cleared).toContain('HttpOnly');
    expect(cleared).not.toContain('Secure');
    expect(cleared.some((f) => f.toLowerCase().startsWith('domain'))).toBe(false);
  });

  it('session: Max-Age only with "stay signed in" and remember_days', async () => {
    const a = await user(plain, 'remember');
    const remembered = await signIn(plain, a.portalUserId, { remember: true });
    expect(remembered.setCookie.split('; ')).toContain(`Max-Age=${30 * DAY_S}`);
    const [row] = await sessionsOf(plain, a.portalUserId);
    expect(row?.remember).toBe(true);
    expect(row?.lasts).toBe(30 * DAY_S);

    const b = await user(plain, 'no-remember');
    const browser = await signIn(plain, b.portalUserId, { remember: false });
    expect(browser.setCookie).not.toMatch(/max-age|expires/i);
    expect((await sessionsOf(plain, b.portalUserId))[0]?.remember).toBe(false);

    const c = await user(noRemember, 'not-offered');
    const refused = await signIn(noRemember, c.portalUserId, { remember: true });
    expect(refused.setCookie).not.toMatch(/max-age|expires/i);
    const [notOffered] = await sessionsOf(noRemember, c.portalUserId);
    expect(notOffered?.remember).toBe(false);
    expect(notOffered?.lasts).toBe(12 * 3600);
  });

  it('session: the token is 43 base64url characters and only its hash is stored', async () => {
    const { portalUserId } = await user(plain, 'token');
    const { token } = await signIn(plain, portalUserId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    const [row] = (await sessionsOf(plain, portalUserId)) as [SessionRow];
    expect(row.token_hash).toBe(sha256(token));
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.whole).not.toContain(token);
    const second = await signIn(plain, portalUserId);
    expect(second.token).not.toBe(token);
  });

  it('session: expires_at follows session_hours, or remember_days with "stay signed in"', async () => {
    const a = await user(custom, 'hours');
    await signIn(custom, a.portalUserId);
    expect((await sessionsOf(custom, a.portalUserId))[0]?.lasts).toBe(3 * 3600);
    const b = await user(custom, 'days');
    const { setCookie } = await signIn(custom, b.portalUserId, { remember: true });
    expect((await sessionsOf(custom, b.portalUserId))[0]?.lasts).toBe(7 * DAY_S);
    expect(setCookie.split('; ')).toContain(`Max-Age=${7 * DAY_S}`);
    const c = await user(plain, 'default-hours');
    await signIn(plain, c.portalUserId);
    expect((await sessionsOf(plain, c.portalUserId))[0]?.lasts).toBe(12 * 3600);
  });

  it("session: the row keeps the request's host and a user_agent cut to 300 characters", async () => {
    const a = await user(plain, 'agent');
    await signIn(plain, a.portalUserId, { userAgent: `Mozilla/5.0 ${'x'.repeat(500)}` });
    const [row] = await sessionsOf(plain, a.portalUserId);
    expect(row?.user_agent).toHaveLength(300);
    expect(row?.user_agent?.startsWith('Mozilla/5.0 x')).toBe(true);
    expect(row?.host).toBe(hostOf(plain));
    const b = await user(plain, 'no-agent');
    await signIn(plain, b.portalUserId);
    expect((await sessionsOf(plain, b.portalUserId))[0]?.user_agent).toBeNull();
  });

  it('session: readPortalSession makes one query and no write; a malformed value makes none', async () => {
    const { portalUserId, email } = await user(plain, 'read');
    const { token } = await signIn(plain, portalUserId);
    const auditsBefore = (await audits(plain)).length;
    const probe = counting(getTenantDb(plain.tenantId));
    const found = await readPortalSession(probe.db, token);
    expect(probe.reads()).toBe(1);
    expect(probe.statements).toHaveLength(1);
    expect(probe.statements[0]?.trim().toLowerCase().startsWith('select')).toBe(true);
    const [row] = (await sessionsOf(plain, portalUserId)) as [SessionRow];
    expect(found).toEqual({
      id: portalUserId,
      name: 'Portal user',
      email,
      status: 'active',
      recordTypeId: null,
      recordId: null,
      roleIds: [],
      version: 2,
      sessionId: row.id,
      expiresAt: expect.any(Date),
    });
    expect(found?.expiresAt.getTime() ?? 0).toBeGreaterThan(Date.now());
    expect((await audits(plain)).length).toBe(auditsBefore);

    const idle = counting(getTenantDb(plain.tenantId));
    for (const bad of [
      undefined,
      null,
      '',
      'x',
      `${token}=`,
      token.slice(1),
      `${token}a`,
      `${token.slice(0, 42)}+`,
    ]) {
      expect(await readPortalSession(idle.db, bad)).toBeNull();
    }
    expect(idle.reads()).toBe(0);
    // A well-formed token nobody holds: one read, null.
    expect(await readPortalSession(idle.db, 'A'.repeat(43))).toBeNull();
    expect(idle.reads()).toBe(1);
  });

  it("session: expired, disabled and another tenant's sessions give null", async () => {
    const expired = await user(plain, 'expired');
    const e = await signIn(plain, expired.portalUserId);
    await tsql(
      plain,
      `update tenant.portal_sessions set created_at = now() - interval '2 days',
              expires_at = now() - interval '1 second'
        where tenant_id = $1::uuid and portal_user_id = $2::uuid`,
      [plain.tenantId, expired.portalUserId],
    );
    expect(await readPortalSession(getTenantDb(plain.tenantId), e.token)).toBeNull();

    const disabled = await user(plain, 'disabled');
    const d = await signIn(plain, disabled.portalUserId);
    expect(await readPortalSession(getTenantDb(plain.tenantId), d.token)).not.toBeNull();
    await tsql(
      plain,
      `update tenant.portal_users set status = 'disabled' where tenant_id = $1::uuid and id = $2::uuid`,
      [plain.tenantId, disabled.portalUserId],
    );
    expect(await readPortalSession(getTenantDb(plain.tenantId), d.token)).toBeNull();

    const mine = await user(plain, 'cross');
    const m = await signIn(plain, mine.portalUserId);
    expect(await readPortalSession(getTenantDb(other.tenantId), m.token)).toBeNull();
    expect(await readPortalSession(getTenantDb(plain.tenantId), m.token)).not.toBeNull();
  });

  it("session: a user's expired sessions are deleted at the next sign-in, nobody else's", async () => {
    const a = await user(plain, 'sweep');
    const b = await user(plain, 'sweep-other');
    await signIn(plain, a.portalUserId);
    await signIn(plain, b.portalUserId);
    await tsql(
      plain,
      `update tenant.portal_sessions set created_at = now() - interval '2 days',
              expires_at = now() - interval '1 hour'
        where tenant_id = $1::uuid and portal_user_id = any($2::uuid[])`,
      [plain.tenantId, [a.portalUserId, b.portalUserId]],
    );
    const [old] = (await sessionsOf(plain, a.portalUserId)) as [SessionRow];
    const live = await signIn(plain, a.portalUserId);
    const rows = await sessionsOf(plain, a.portalUserId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(old.id);
    expect(rows[0]?.token_hash).toBe(sha256(live.token));
    expect(await sessionsOf(plain, b.portalUserId)).toHaveLength(1);
  });

  it('session: sign-out deletes the row in one change and clears the cookie', async () => {
    const { portalUserId } = await user(plain, 'signout');
    const { token } = await signIn(plain, portalUserId);
    const keep = await signIn(plain, portalUserId);
    const cookie = `${portalCookieName('https://portal.test/')}=${token}`;
    const res = await app.as({ cookie }, hostOf(plain)).post(SIGNOUT, {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [cleared] = res.headers.getSetCookie() as [string];
    expect(cleared).toMatch(/^__Host-erp_portal=;/);
    expect(cleared.split('; ')).toContain('Max-Age=0');
    expect(cleared.split('; ')).toContain('HttpOnly');
    expect(cleared.split('; ')).toContain('Secure');
    const rows = await sessionsOf(plain, portalUserId);
    expect(rows.map((r) => r.token_hash)).toEqual([sha256(keep.token)]);
    expect(await readPortalSession(getTenantDb(plain.tenantId), token)).toBeNull();
    const ended = (await audits(plain)).filter(
      (a) => a.object_id === portalUserId && a.action === 'portal.signout',
    );
    expect(ended.map((a) => a.detail)).toEqual([{ portalUserId }]);
    // A portal request's own id (T20AS15, design 5.4).
    const ids = await tsql<{ request_id: string }>(
      plain,
      `select request_id from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'portal.signout' and object_id = $2`,
      [plain.tenantId, portalUserId],
    );
    expect(ids).toEqual([{ request_id: expect.stringMatching(/^p-[0-9a-f-]{36}$/) }]);
    const events = (await outbox(plain)).filter(
      (e) =>
        e.topic === 'portal.session.ended' &&
        (e.payload as { portalUserId?: string }).portalUserId === portalUserId,
    );
    expect(events.map((e) => e.payload)).toEqual([{ portalUserId }]);

    // Again with the ended cookie, with a bogus one and with none: 200, cleared, nothing written.
    const before = { audits: (await audits(plain)).length, outbox: (await outbox(plain)).length };
    for (const session of [
      { cookie },
      { cookie: `${portalCookieName('https://portal.test/')}=nonsense` },
      null,
    ]) {
      const again = await app.as(session, hostOf(plain)).post(SIGNOUT, {});
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual({ ok: true });
      expect(again.headers.getSetCookie()[0]).toMatch(/^__Host-erp_portal=;.*Max-Age=0/);
    }
    expect({ audits: (await audits(plain)).length, outbox: (await outbox(plain)).length }).toEqual(
      before,
    );
    expect(await sessionsOf(plain, portalUserId)).toHaveLength(1);
  });

  it("session: a sign-out on another tenant's host leaves the session alone", async () => {
    const { portalUserId } = await user(plain, 'signout-cross');
    const { token } = await signIn(plain, portalUserId);
    const res = await app
      .as({ cookie: `${portalCookieName('https://portal.test/')}=${token}` }, hostOf(other))
      .post(SIGNOUT, {});
    expect(res.status).toBe(200);
    expect(await sessionsOf(plain, portalUserId)).toHaveLength(1);
  });

  it('session: portalSignIn signs in through the start and verify routes', async () => {
    const { portalUserId, email } = await user(plain, 'helper');
    const session = await portalSignIn(email, hostOf(plain));
    expect(session.portalUserId).toBe(portalUserId);
    expect(session.cookie).toMatch(/^__Host-erp_portal=[A-Za-z0-9_-]{43}$/);
    const token = session.cookie.slice(portalCookieName('https://portal.test/').length + 1);
    expect((await readPortalSession(getTenantDb(plain.tenantId), token))?.id).toBe(portalUserId);
    const rows = await sessionsOf(plain, portalUserId);
    expect(rows.map((r) => r.token_hash)).toEqual([sha256(token)]);
  });

  it('session: no audit detail or outbox payload holds an address', async () => {
    for (const t of tenants) {
      expect(JSON.stringify(await audits(t))).not.toContain('@');
      expect(JSON.stringify(await outbox(t))).not.toContain('@');
    }
  });
});
