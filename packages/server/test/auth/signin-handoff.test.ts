// The hand-off carries the sign-in (docs/design/part-05.md 2.9 and 4.6; docs/contracts/tenancy.md
// §6.3; step T05S05). `tenants.handoff` makes a hand-off only for a member or a person invited
// under their own verified address, only to a `host` of that tenant, and only when the tenant's
// policy and limits accept the calling session's sign-in (else `SIGNIN_REQUIRED`). The redeem
// route applies the same rule to what the hand-off carries, keeps the carried `methods` and
// `authenticated_at` in the new session, treats a hand-off without methods as an emailed code
// sign-in made when it was created, answers every refusal (the session hook's too) with a 4xx and
// no session, and redirects to `next` only when it is a safe path. Support hand-offs are
// unchanged. The clocks are moved by moving the session's (or the hand-off's) times back.
import { createHash, randomBytes } from 'node:crypto';
import type { SigninProof } from '@erp/db';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  authRouter,
  carriedSignin,
  createAuth,
  handoffRefusal,
  inviteMember,
} from '../../src/auth/index.ts';
import type { SigninPolicy } from '../../src/auth/signin-policy.ts';
import { DEFAULT_POLICY, LEGACY_POLICY } from '../../src/auth/signin-policy.ts';
import { safeNext } from '../../src/routes/handoff.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';
import { codeBox, cookieOf, post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const REDEEM = /^https:\/\/([^/]+)\/api\/handoff\/redeem\?token=([0-9a-f]{64})(&next=.*)?$/;

const box = codeBox();
const deps = {
  sendCode: box.sendCode,
  sendInvitation: async () => {},
  seatLimit: async () => 100,
  // The seam of T05S03b: these methods count as built for this instance only.
  builtMethods: ['passkey', 'totp'],
};
const auth = createAuth(deps);
const router = authRouter(auth);
const app = testApp({ auth });

afterEach(() => {
  vi.unstubAllEnvs();
});

interface Signed {
  cookie: string;
  userId: string;
  host: string;
}

/** Signs in by emailed code on a hostname through the app's router. */
async function signIn(host: string, email: string): Promise<Signed> {
  await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
  const res = await router.fetch(
    post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
  );
  expect(res.status, `sign-in of ${email} on ${host}`).toBe(200);
  const { user } = (await res.json()) as { user: { id: string } };
  return { cookie: cookieOf(res), userId: user.id, host };
}

let appHost = '';
/** A workspace whose owner is `owner` (or a new address). */
async function workspace(owner = `${unique('sho')}@example.test`): Promise<SeededTenant> {
  const t = await seedTenant({ subdomain: unique('sh'), plan: 'standard', users: [owner] });
  appHost ||= `app.${t.host.slice(t.subdomain.length + 1)}`;
  return t;
}

/** Feature keys on for the tenant through its override. */
async function features(tenantId: string, keys: string[]): Promise<void> {
  const on = Object.fromEntries(keys.map((k) => [k, true]));
  await sql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb`,
    [tenantId, JSON.stringify(on)],
  );
}

/** The tenant's policy row, written directly. */
async function policyRow(
  tenantId: string,
  row: {
    methods: string[];
    secondFactor?: 'optional' | 'required';
    idleMinutes?: number;
    rememberIdleDays?: number | null;
    absoluteHours?: number;
  },
): Promise<void> {
  const [found] = await sql('select database_id from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  await withConn('migrator', `tenant:${found?.database_id ?? 'main'}` as never, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, $2::text[], $3, $4, $5, $6)`,
      [
        tenantId,
        row.methods,
        row.secondFactor ?? 'optional',
        row.idleMinutes ?? 720,
        row.rememberIdleDays === undefined ? 30 : row.rememberIdleDays,
        row.absoluteHours ?? 2160,
      ],
    );
    await c.query('commit');
  });
}

/** An invitation of the tenant for `email`, written directly. */
async function invitation(
  tenantId: string,
  inviterId: string,
  email: string,
  opts: { status?: string; expiresAt?: string } = {},
): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', $4, coalesce($5::timestamptz, now() + interval '2 days'),
             $6::uuid)`,
    [id, tenantId, email, opts.status ?? 'pending', opts.expiresAt ?? null, inviterId],
  );
  return id;
}

const call = (session: Signed, input: unknown) =>
  app.as(session, appHost).call('tenants.handoff', input);

const tokenOf = (url: string): string => REDEEM.exec(url)?.[2] ?? '';
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The redeem URL `tenants.handoff` answered; fails the test on another answer. */
async function handoffUrl(session: Signed, input: Record<string, unknown>): Promise<string> {
  const res = await call(session, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const url = (res.data as { url: string }).url;
  expect(url).toMatch(REDEEM);
  return url;
}

const redeem = (url: string, host: string) => {
  const u = new URL(url);
  return app.as(null, host).get(u.pathname + u.search);
};

/** A hand-off made the new way, straight through the function; its redeem URL on `host`. */
async function carried(
  userId: string,
  tenant: SeededTenant,
  proof: SigninProof,
  next?: string,
): Promise<string> {
  const ticket = await platformApi('client').signin_handoff_create(userId, tenant.tenantId, proof);
  const tail = next === undefined ? '' : `&next=${encodeURIComponent(next)}`;
  return `https://${tenant.host}/api/handoff/redeem?token=${ticket.token}${tail}`;
}

async function handoffRow(token: string) {
  const [row] = await sql(
    `select methods, authenticated_at, remember, used_at is not null as used
       from platform.handoffs where token_hash = $1`,
    [sha256(token)],
  );
  return row as {
    methods: string[] | null;
    authenticated_at: Date | null;
    remember: boolean | null;
    used: boolean;
  };
}

const sessionsOn = async (userId: string, tenantId: string): Promise<number> =>
  Number(
    (
      await sql(
        'select count(*)::int as n from auth.session where user_id = $1::uuid and tenant_id = $2::uuid',
        [userId, tenantId],
      )
    )[0]?.n ?? 0,
  );

const handoffsOf = async (userId: string): Promise<number> =>
  Number(
    (
      await sql('select count(*)::int as n from platform.handoffs where user_id = $1::uuid', [
        userId,
      ])
    )[0]?.n ?? 0,
  );

/** The sign-in values of the session a redemption set as its cookie. */
async function sessionOf(res: Response) {
  const token = decodeURIComponent(cookieOf(res).split('=')[1] ?? '').split('.')[0] ?? '';
  const [row] = await sql(
    `select tenant_id::text as tenant, methods, authenticated_at, remember, absolute_expires_at
       from auth.session where token = $1`,
    [token],
  );
  return row as {
    tenant: string;
    methods: string[];
    authenticated_at: Date;
    remember: boolean;
    absolute_expires_at: Date;
  };
}

/** A refusal: 4xx, no cookie, the token spent, no session on the tenant. */
async function expectRefused(url: string, host: string, userId: string, tenantId: string) {
  const before = await sessionsOn(userId, tenantId);
  const res = await redeem(url, host);
  expect([Math.floor(res.status / 100), cookieOf(res)]).toEqual([4, '']);
  expect((await handoffRow(tokenOf(url))).used, 'the token is spent').toBe(true);
  expect(await sessionsOn(userId, tenantId)).toBe(before);
  const again = await redeem(url, host);
  expect([again.status, cookieOf(again)]).toEqual([404, '']);
  return res;
}

const proofAgo = (ms: number, methods = ['email-code'], remember = false): SigninProof => ({
  methods,
  authenticatedAt: new Date(Date.now() - ms),
  remember,
});

beforeAll(async () => {
  await workspace();
});

describe('the acceptance rule of design 2.9 (pure)', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const at = (ms: number, methods = ['email-code'], remember = false): SigninProof => ({
    methods,
    authenticatedAt: new Date(now.getTime() - ms),
    remember,
  });
  const policy = (p: Partial<SigninPolicy>): SigninPolicy => ({ ...DEFAULT_POLICY, ...p });

  it('a first factor the policy does not accept is refused with reason policy', () => {
    expect(handoffRefusal(policy({ methods: ['passkey'] }), at(0), now)).toBe('policy');
    expect(handoffRefusal(policy({ methods: ['passkey'] }), at(0, ['passkey']), now)).toBeNull();
    expect(handoffRefusal(LEGACY_POLICY, at(0, ['support']), now)).toBe('policy');
  });

  it('a required second factor that is missing is refused with reason second-factor', () => {
    const p = policy({ methods: ['email-code', 'passkey'], secondFactor: 'required' });
    expect(handoffRefusal(p, at(0), now)).toBe('second-factor');
    expect(handoffRefusal(p, at(0, ['email-code', 'totp']), now)).toBeNull();
    expect(handoffRefusal(p, at(0, ['passkey']), now)).toBeNull();
  });

  it('the idle limit of the carried choice: 12 hours, 30 days with "Stay signed in"', () => {
    const p = policy({ methods: ['email-code'] });
    expect(handoffRefusal(p, at(12 * HOUR - 1000), now)).toBeNull();
    expect(handoffRefusal(p, at(12 * HOUR + 1000), now)).toBe('policy');
    expect(handoffRefusal(p, at(12 * HOUR + 1000, ['email-code'], true), now)).toBeNull();
    expect(handoffRefusal(p, at(30 * DAY + 1000, ['email-code'], true), now)).toBe('policy');
    // Where the policy offers no "Stay signed in", the choice selects nothing.
    const noBox = policy({ rememberIdleSeconds: null });
    expect(handoffRefusal(noBox, at(13 * HOUR, ['email-code'], true), now)).toBe('policy');
  });

  it('the total limit counts from the sign-in, whatever the idle limit', () => {
    const p = policy({ methods: ['email-code'], idleSeconds: 30 * 86400, absoluteSeconds: 7200 });
    expect(handoffRefusal(p, at(2 * HOUR - 1000), now)).toBeNull();
    expect(handoffRefusal(p, at(2 * HOUR + 1000), now)).toBe('policy');
  });

  it('a sign-in time in the future is refused', () => {
    expect(handoffRefusal(policy({}), at(-10 * 60_000), now)).toBe('policy');
  });

  it('a hand-off without methods counts as an emailed code at expires_at minus 60 seconds', () => {
    const expiresAt = new Date('2026-12-18T12:01:00Z');
    expect(
      carriedSignin({ methods: null, authenticatedAt: null, remember: null, expiresAt }),
    ).toEqual({
      methods: ['email-code'],
      authenticatedAt: new Date('2026-12-18T12:00:00Z'),
      remember: false,
    });
    const made = new Date('2026-12-18T11:00:00Z');
    expect(
      carriedSignin({ methods: ['passkey'], authenticatedAt: made, remember: true, expiresAt }),
    ).toEqual({ methods: ['passkey'], authenticatedAt: made, remember: true });
    // Methods without a usable sign-in are not a legacy hand-off: nothing to accept.
    expect(
      carriedSignin({ methods: [], authenticatedAt: made, remember: false, expiresAt }),
    ).toBeNull();
    expect(
      carriedSignin({ methods: ['email-code'], authenticatedAt: null, remember: false, expiresAt }),
    ).toBeNull();
  });

  it('next: a path on this host only, else /', () => {
    expect(safeNext('/records/abc?view=1#top')).toBe('/records/abc?view=1#top');
    expect(safeNext(`/${'a'.repeat(511)}`)).toBe(`/${'a'.repeat(511)}`);
    for (const bad of [
      undefined,
      '',
      'records',
      '//evil.example',
      'https://evil.example',
      '/\\evil.example',
      '/a//b',
      '/a\u0000b',
      '/a\nb',
      '/a\u007fb',
      '/caf\u00e9',
      `/${'a'.repeat(512)}`,
      `/${'a'.repeat(599)}`,
    ]) {
      expect(safeNext(bad), JSON.stringify(bad)).toBe('/');
    }
  });
});

describe('tenants.handoff', () => {
  it('carries the calling session’s methods, sign-in time and choice; extra input fields change nothing', async () => {
    const t = await workspace();
    const owner = Object.keys(t.users)[0] as string;
    const onApp = await signIn(appHost, owner);
    const [platformSession] = await sql(
      `select methods, authenticated_at, remember from auth.session
        where user_id = $1::uuid and tenant_id is null order by created_at desc limit 1`,
      [onApp.userId],
    );
    const url = await handoffUrl(onApp, {
      tenantId: t.tenantId,
      methods: ['passkey', 'totp'],
      authenticatedAt: new Date(Date.now() + DAY).toISOString(),
      remember: true,
    });
    expect(REDEEM.exec(url)?.[1]).toBe(t.host);
    expect(REDEEM.exec(url)?.[3]).toBeUndefined();
    const row = await handoffRow(tokenOf(url));
    expect(row.methods).toEqual(platformSession?.methods);
    expect(row.methods).toEqual(['email-code']);
    expect(platformSession).toBeDefined();
    expect(row.authenticated_at?.getTime()).toBe(
      (platformSession as { authenticated_at: Date }).authenticated_at.getTime(),
    );
    expect(row.remember).toBe(platformSession?.remember);
    // Redeemed: the session keeps the carried sign-in; its total limit runs from it.
    const res = await redeem(url, t.host);
    expect([res.status, res.headers.get('location')]).toEqual([302, '/']);
    const made = await sessionOf(res);
    expect(made.tenant).toBe(t.tenantId);
    expect(made.methods).toEqual(['email-code']);
    expect(made.authenticated_at.getTime()).toBe(row.authenticated_at?.getTime());
    expect(made.absolute_expires_at.getTime()).toBe(
      (row.authenticated_at as Date).getTime() + 90 * DAY,
    );
  });

  it('host: the tenant’s own one is used; another tenant’s, an unknown or a malformed one is not found', async () => {
    const t = await workspace();
    const other = await workspace();
    const owner = Object.keys(t.users)[0] as string;
    const onApp = await signIn(appHost, owner);
    const url = await handoffUrl(onApp, { tenantId: t.tenantId, host: t.host.toUpperCase() });
    expect(REDEEM.exec(url)?.[1]).toBe(t.host);
    // The URL carries no port, whatever port the given host names.
    const ported = await handoffUrl(onApp, { tenantId: t.tenantId, host: `${t.host}:8443` });
    expect(REDEEM.exec(ported)?.[1]).toBe(t.host);
    const before = await handoffsOf(onApp.userId);
    for (const host of [
      other.host,
      `nobody-${unique('x')}.${t.host.slice(t.subdomain.length + 1)}`,
      `${t.host}/x`,
      `evil.example@${t.host}`,
      appHost,
    ]) {
      const res = await call(onApp, { tenantId: t.tenantId, host });
      expect(res.status, host).toBe(404);
    }
    expect(await handoffsOf(onApp.userId)).toBe(before);
  });

  it('next is passed on, encoded, and the redeem route follows it', async () => {
    const t = await workspace();
    const onApp = await signIn(appHost, Object.keys(t.users)[0] as string);
    const url = await handoffUrl(onApp, { tenantId: t.tenantId, next: '/records/a b?x=1&y=2' });
    expect(REDEEM.exec(url)?.[3]).toBe(`&next=${encodeURIComponent('/records/a b?x=1&y=2')}`);
    const res = await redeem(url, t.host);
    expect([res.status, res.headers.get('location')]).toEqual([302, '/records/a b?x=1&y=2']);
  });

  it('a policy that does not accept the session’s method: SIGNIN_REQUIRED (policy) and no hand-off', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
    const t = await workspace();
    await features(t.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(t.tenantId, { methods: ['passkey'] });
    const onApp = await signIn(appHost, Object.keys(t.users)[0] as string);
    const before = await handoffsOf(onApp.userId);
    const res = await call(onApp, { tenantId: t.tenantId });
    expect(res.status).toBe(403);
    expect(res.data).toMatchObject({
      code: 'SIGNIN_REQUIRED',
      data: { reason: 'policy', methods: ['passkey'], secondFactor: false },
    });
    expect(await handoffsOf(onApp.userId)).toBe(before);
  });

  it('a required second factor the session lacks: SIGNIN_REQUIRED (second-factor)', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'totp');
    const t = await workspace();
    await features(t.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(t.tenantId, { methods: ['email-code'], secondFactor: 'required' });
    const onApp = await signIn(appHost, Object.keys(t.users)[0] as string);
    const res = await call(onApp, { tenantId: t.tenantId });
    expect(res.status).toBe(403);
    expect(res.data).toMatchObject({
      code: 'SIGNIN_REQUIRED',
      data: {
        reason: 'second-factor',
        methods: ['email-code'],
        secondFactor: true,
        from: expect.any(String),
      },
    });
  });

  it('the clock: a sign-in older than the idle limit of its choice is refused before any link is made', async () => {
    const t = await workspace();
    await features(t.tenantId, ['signin.methods']);
    const onApp = await signIn(appHost, Object.keys(t.users)[0] as string);
    const move = (interval: string, remember: boolean) =>
      sql(
        `update auth.session set authenticated_at = now() - $2::interval, remember = $3
          where user_id = $1::uuid and tenant_id is null`,
        [onApp.userId, interval, remember],
      );
    await move('11 hours', false);
    expect((await call(onApp, { tenantId: t.tenantId })).status).toBe(200);
    await move('13 hours', false);
    const stale = await call(onApp, { tenantId: t.tenantId });
    expect([stale.status, (stale.data as { data?: { reason?: string } }).data?.reason]).toEqual([
      403,
      'policy',
    ]);
    // "Stay signed in" selects the 30-day idle limit.
    await move('13 hours', true);
    expect((await call(onApp, { tenantId: t.tenantId })).status).toBe(200);
    await move('31 days', true);
    expect((await call(onApp, { tenantId: t.tenantId })).status).toBe(403);
  });
});

describe('invited people', () => {
  it('an invited person with a verified address gets a hand-off; their session there can accept the invitation and nothing else', async () => {
    const t = await workspace();
    const ownerId = Object.values(t.users)[0] as string;
    const email = `${unique('shi')}@example.test`;
    const invitationId = await invitation(t.tenantId, ownerId, email.toUpperCase());
    const onApp = await signIn(appHost, email);
    const [user] = await sql('select email_verified from auth."user" where id = $1::uuid', [
      onApp.userId,
    ]);
    expect(user?.email_verified).toBe(true);
    // Not in `tenants.mine`, yet handed over.
    const mine = await app.as(onApp, appHost).call('tenants.mine');
    expect((mine.data as { tenants: unknown[] }).tenants).toEqual([]);
    const url = await handoffUrl(onApp, { tenantId: t.tenantId });
    expect(REDEEM.exec(url)?.[1]).toBe(t.host);
    const res = await redeem(url, t.host);
    expect(res.status).toBe(302);
    const cookie = cookieOf(res);
    expect((await sessionOf(res)).tenant).toBe(t.tenantId);
    // Nothing else: the procedures of the workspace are a member's.
    expect((await app.as({ cookie }, t.host).call('me.get')).status).toBe(403);
    const accept = await router.fetch(
      post(t.host, '/organization/accept-invitation', { invitationId }, cookie),
    );
    expect(accept.status).toBe(200);
    expect((await app.as({ cookie }, t.host).call('me.get')).status).toBe(200);
  });

  it('an address that is not verified, another address, an expired or accepted invitation: not found', async () => {
    const t = await workspace();
    const ownerId = Object.values(t.users)[0] as string;
    const cases: [string, (email: string, userId: string) => Promise<unknown>][] = [
      [
        'unverified',
        async (email, userId) => {
          await invitation(t.tenantId, ownerId, email);
          await sql('update auth."user" set email_verified = false where id = $1::uuid', [userId]);
        },
      ],
      [
        'another address',
        async () => invitation(t.tenantId, ownerId, `${unique('sho')}@example.test`),
      ],
      [
        'expired',
        async (email) =>
          invitation(t.tenantId, ownerId, email, {
            expiresAt: new Date(Date.now() - 1000).toISOString(),
          }),
      ],
      ['accepted', async (email) => invitation(t.tenantId, ownerId, email, { status: 'accepted' })],
      ['none', async () => {}],
    ];
    for (const [name, prepare] of cases) {
      const email = `${unique('shn')}@example.test`;
      const onApp = await signIn(appHost, email);
      await prepare(email, onApp.userId);
      const res = await call(onApp, { tenantId: t.tenantId });
      expect(res.status, name).toBe(404);
      expect(await handoffsOf(onApp.userId), name).toBe(0);
    }
  });

  it('an invitation that ends between the hand-off and the redemption: refused, token spent', async () => {
    const t = await workspace();
    const ownerId = Object.values(t.users)[0] as string;
    const email = `${unique('shx')}@example.test`;
    const invitationId = await invitation(t.tenantId, ownerId, email);
    const onApp = await signIn(appHost, email);
    const url = await handoffUrl(onApp, { tenantId: t.tenantId });
    await sql(`update auth.invitation set status = 'canceled' where id = $1::uuid`, [invitationId]);
    const res = await expectRefused(url, t.host, onApp.userId, t.tenantId);
    expect(res.status).toBe(403);
  });
});

describe('GET /api/handoff/redeem', () => {
  it('carried methods the policy refuses: 4xx, no cookie, no session, token spent', async () => {
    const t = await workspace();
    await features(t.tenantId, ['signin.methods']);
    const userId = Object.values(t.users)[0] as string;
    // The deployment is dormant: the tenant accepts the emailed code only.
    await expectRefused(
      await carried(userId, t, proofAgo(0, ['password'])),
      t.host,
      userId,
      t.tenantId,
    );
    const ok = await redeem(await carried(userId, t, proofAgo(0)), t.host);
    expect(ok.status).toBe(302);
  });

  it('the idle limit of the carried choice and the total limit, by moving the sign-in back', async () => {
    const t = await workspace();
    await features(t.tenantId, ['signin.methods']);
    const userId = Object.values(t.users)[0] as string;
    await expectRefused(await carried(userId, t, proofAgo(13 * HOUR)), t.host, userId, t.tenantId);
    const kept = await redeem(await carried(userId, t, proofAgo(11 * HOUR)), t.host);
    expect(kept.status).toBe(302);
    const remembered = proofAgo(13 * HOUR, ['email-code'], true);
    const stay = await redeem(await carried(userId, t, remembered), t.host);
    expect(stay.status).toBe(302);
    const made = await sessionOf(stay);
    expect(made.remember).toBe(true);
    expect(made.authenticated_at.getTime()).toBe(remembered.authenticatedAt.getTime());
    expect(made.absolute_expires_at.getTime()).toBe(
      remembered.authenticatedAt.getTime() + 90 * DAY,
    );
    await expectRefused(
      await carried(userId, t, proofAgo(31 * DAY, ['email-code'], true)),
      t.host,
      userId,
      t.tenantId,
    );

    // The total limit: a policy whose idle limit (a day) is longer than its total (2 hours).
    const short = await workspace();
    await features(short.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(short.tenantId, {
      methods: ['email-code'],
      idleMinutes: 1440,
      rememberIdleDays: null,
      absoluteHours: 2,
    });
    const shortUser = Object.values(short.users)[0] as string;
    await expectRefused(
      await carried(shortUser, short, proofAgo(3 * HOUR)),
      short.host,
      shortUser,
      short.tenantId,
    );
    expect((await redeem(await carried(shortUser, short, proofAgo(HOUR)), short.host)).status).toBe(
      302,
    );
  });

  it('a hand-off made by the old handoff_create redeems as an emailed-code sign-in made when it was created', async () => {
    const t = await workspace();
    const userId = Object.values(t.users)[0] as string;
    const ticket = await platformApi('client').handoff_create(userId, t.tenantId);
    const row = await handoffRow(ticket.token);
    expect([row.methods, row.authenticated_at, row.remember]).toEqual([null, null, null]);
    const res = await redeem(`https://${t.host}/api/handoff/redeem?token=${ticket.token}`, t.host);
    expect([res.status, res.headers.get('location')]).toEqual([302, '/']);
    const made = await sessionOf(res);
    expect(made.methods).toEqual(['email-code']);
    expect(made.authenticated_at.getTime()).toBe(new Date(ticket.expiresAt).getTime() - 60_000);

    // A legacy hand-off into a workspace that accepts only passkeys is refused.
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
    const strict = await workspace();
    await features(strict.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(strict.tenantId, { methods: ['passkey'] });
    const strictUser = Object.values(strict.users)[0] as string;
    const old = await platformApi('client').handoff_create(strictUser, strict.tenantId);
    await expectRefused(
      `https://${strict.host}/api/handoff/redeem?token=${old.token}`,
      strict.host,
      strictUser,
      strict.tenantId,
    );
  });

  it('a hand-off that carries an empty list of methods is refused, not taken as a fresh emailed code', async () => {
    const t = await workspace();
    const userId = Object.values(t.users)[0] as string;
    const url = await carried(userId, t, proofAgo(13 * HOUR, []));
    expect((await handoffRow(tokenOf(url))).methods).toEqual([]);
    const res = await expectRefused(url, t.host, userId, t.tenantId);
    expect(res.status).toBe(403);
  });

  it('the session hook’s refusal (a person with an authenticator) is a 4xx, never a 500', async () => {
    const t = await workspace();
    const userId = Object.values(t.users)[0] as string;
    const url = await carried(userId, t, proofAgo(0));
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [userId]);
    try {
      const res = await expectRefused(url, t.host, userId, t.tenantId);
      expect(res.status).toBe(403);
    } finally {
      await sql('update auth."user" set two_factor_enabled = false where id = $1::uuid', [userId]);
    }
  });

  it('the session hook’s refusal (a policy that excludes the carried method when the hook reads it) is a 4xx', async () => {
    const t = await workspace();
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
    // The route reads the policy first (no row: the emailed code passes); by the time the session
    // hook reads it, the workspace has a row that accepts only passkeys.
    let reads = 0;
    const racing = createAuth({
      ...deps,
      builtMethods: ['passkey'],
      tenantFeatures: async () => {
        reads += 1;
        if (reads === 2) await policyRow(t.tenantId, { methods: ['passkey'] });
        return ['signin.methods', 'signin.policy'];
      },
    });
    const racingApp = testApp({ auth: racing });
    const userId = Object.values(t.users)[0] as string;
    const url = await carried(userId, t, proofAgo(0));
    const before = await sessionsOn(userId, t.tenantId);
    const u = new URL(url);
    const res = await racingApp.as(null, t.host).get(u.pathname + u.search);
    expect([res.status, cookieOf(res)]).toEqual([403, '']);
    expect(reads).toBeGreaterThanOrEqual(2);
    expect((await handoffRow(tokenOf(url))).used).toBe(true);
    expect(await sessionsOn(userId, t.tenantId)).toBe(before);
  });

  it('next: followed when a safe path, else /', async () => {
    const t = await workspace();
    const userId = Object.values(t.users)[0] as string;
    const cases: [string, string][] = [
      ['/settings/sign-in', '/settings/sign-in'],
      ['//evil.example', '/'],
      ['https://evil.example', '/'],
      ['/\\evil.example', '/'],
      [`/${'a'.repeat(599)}`, '/'],
      ['/a\u0001b', '/'],
    ];
    for (const [next, location] of cases) {
      const res = await redeem(await carried(userId, t, proofAgo(0), next), t.host);
      expect([res.status, res.headers.get('location')], next).toEqual([302, location]);
    }
  });

  it('support hand-offs are unchanged: outside the policy, methods {support}, to / whatever next says', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
    const t = await workspace();
    await features(t.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(t.tenantId, { methods: ['passkey'] });
    const userId = Object.values(t.users)[0] as string;
    const token = randomBytes(32).toString('hex');
    await sql(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid, 'Test staff',
               now() + interval '60 seconds')`,
      [newId(), sha256(token), userId, t.tenantId, await supportStaffMember()],
    );
    const res = await app
      .as(null, t.host)
      .get(`/api/handoff/redeem?token=${token}&next=${encodeURIComponent('/elsewhere')}`);
    expect([res.status, res.headers.get('location')]).toEqual([302, '/']);
    const made = await sessionOf(res);
    expect(made.methods).toEqual(['support']);
  });
});

describe('an invited person and a workspace that accepts only passkeys (API level)', () => {
  it('signs in on the platform address, is handed over with a passkey sign-in and accepts the invitation there', async () => {
    const t = await workspace();
    const ownerEmail = Object.keys(t.users)[0] as string;
    const recipient = `${unique('shp')}@example.test`;
    // The owner invites while the workspace still has the legacy policy.
    const owner = await signIn(t.host, ownerEmail);
    const invited = await inviteMember(
      new Headers({ cookie: owner.cookie, host: t.host }),
      t.tenantId,
      recipient,
      [],
      auth,
    );
    // Then the workspace takes passkeys only.
    await features(t.tenantId, ['signin.methods', 'signin.policy']);
    await policyRow(t.tenantId, { methods: ['passkey'] });
    vi.stubEnv('SIGNIN_METHODS', 'passkey');

    // The person has no account: the emailed code on the platform address makes one.
    expect(await sql('select id from auth."user" where lower(email) = $1', [recipient])).toEqual(
      [],
    );
    const onApp = await signIn(appHost, recipient);
    // The workspace's own page refuses the emailed code.
    const onTenant = await router.fetch(
      post(t.host, '/email-otp/send-verification-otp', { email: recipient, type: 'sign-in' }),
    );
    expect(onTenant.status).toBe(404);
    // With the emailed code the hand-off says what is missing.
    const asked = await call(onApp, { tenantId: t.tenantId, host: t.host, next: '/welcome' });
    expect([asked.status, (asked.data as { data?: unknown }).data]).toEqual([
      403,
      // `from`: the sign-in the workspace's own sign-in page joins (SR-6).
      {
        reason: 'policy',
        methods: ['passkey'],
        secondFactor: false,
        from: expect.any(String),
      },
    ]);
    // A platform session whose methods hold the passkey (T05S09 proves it with a registration).
    await sql(
      `update auth.session set methods = '{passkey}' where user_id = $1::uuid and tenant_id is null`,
      [onApp.userId],
    );
    const url = await handoffUrl(onApp, { tenantId: t.tenantId, host: t.host, next: '/welcome' });
    const res = await redeem(url, t.host);
    expect([res.status, res.headers.get('location')]).toEqual([302, '/welcome']);
    const made = await sessionOf(res);
    expect([made.tenant, made.methods]).toEqual([t.tenantId, ['passkey']]);
    const cookie = cookieOf(res);
    expect((await app.as({ cookie }, t.host).call('me.get')).status).toBe(403);
    const accept = await router.fetch(
      post(t.host, '/organization/accept-invitation', { invitationId: invited.id }, cookie),
    );
    expect(accept.status).toBe(200);
    expect(
      await sql(
        'select id from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
        [t.tenantId, onApp.userId],
      ),
    ).toHaveLength(1);
    expect((await app.as({ cookie }, t.host).call('me.get')).status).toBe(200);
  });
});
