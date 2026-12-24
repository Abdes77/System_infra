// The sign-in check comes before the limits on `/api/rpc` (T06C merge of main (T05),
// docs/DECISIONS.md; T05S14a F1): a session whose sign-in methods were switched off is absent, so
// it answers 401 `UNAUTHENTICATED` before the procedure stage answers the front door's outcome,
// counts any `over.*` and charges any request bucket. An emailed-code session of the same tenant
// (never switched off) is the control: it is charged, refused and counted as before. Reversing the
// order in `middleware/rpc.ts` (any limit before the sign-in check) fails each case.
import type { UsageItem } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import type { FrontDoor } from '../../src/limits/front-door.ts';
import { type MemoryRateStore, memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { post as authPost, codeBox, cookieOf, unique } from '../auth/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const PASSWORD = 'correct horse battery staple';

/** A tenant with `signin.methods` on and these limits, with an owner and a member. */
async function tenantWith(limits: Record<string, number>) {
  const owner = `${unique('sbl-owner')}@example.test`;
  const member = `${unique('sbl-member')}@example.test`;
  const tenant = await seedTenant({
    subdomain: unique('sbl'),
    plan: 'standard',
    users: [owner, member],
  });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, $2::jsonb, $3::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb,
             limits = platform.tenant_overrides.limits || $3::jsonb`,
      [tenant.tenantId, JSON.stringify({ 'signin.methods': true }), JSON.stringify(limits)],
    ),
  );
  return { tenant, owner, member };
}

/**
 * A client instance with `password` built (the release's: no `tenantFeatures` of its own, so the
 * cut reads the features `rpc.ts` read), a password session of the owner and an emailed-code
 * session of the member, both on the tenant's host. `SIGNIN_METHODS` is `password` meanwhile.
 */
async function sessions(host: string, owner: string, member: string) {
  vi.stubEnv('SIGNIN_METHODS', 'password');
  const box = codeBox();
  const auth = createAuth({
    builtMethods: ['password'],
    sendCode: box.sendCode,
    sendNotice: async () => {},
  });
  const router = authRouter(auth);
  const ok = async (req: Request): Promise<Response> => {
    const res = await router.fetch(req);
    expect(res.status, await res.clone().text()).toBe(200);
    return res;
  };
  await findOrCreateUser(owner, auth);
  await ok(authPost(host, '/email-otp/request-password-reset', { email: owner }));
  await afterAnswerDone();
  await ok(
    authPost(host, '/email-otp/reset-password', {
      email: owner,
      otp: box.codes.get(owner),
      password: PASSWORD,
    }),
  );
  const password = cookieOf(
    await ok(authPost(host, '/sign-in/email', { email: owner, password: PASSWORD })),
  );
  await ok(authPost(host, '/email-otp/send-verification-otp', { email: member, type: 'sign-in' }));
  const code = cookieOf(
    await ok(authPost(host, '/sign-in/email-otp', { email: member, otp: box.codes.get(member) })),
  );
  return { auth, password, code };
}

const meGet = (host: string, cookie: string): Request =>
  new Request(`https://${host}/api/rpc/me/get`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', cookie },
    body: '{}',
  });

const codeOf = async (res: Response): Promise<string | undefined> =>
  ((await res.json()) as { json?: { code?: string } }).json?.code;

/** The buckets the requests of the tenant touched (`peek` counts nothing). */
const buckets = (store: MemoryRateStore, tenantId: string, userId: string) => ({
  tenant: store.peek(rateKey(tenantId), 2).remaining,
  user: store.peek(rateKey(tenantId, { kind: 'user', id: userId }), 5).remaining,
});

describe('the sign-in check before the limits (T06C merge of main (T05))', () => {
  it('enforce: a switched-off session answers 401 and charges no bucket, before an empty tenant bucket', async () => {
    const { tenant, owner, member } = await tenantWith({
      'rate.tenant': 2,
      'rate.user': 5,
      'limits.enforce': 1,
    });
    const s = await sessions(tenant.host, owner, member);
    const store = memoryRateStore();
    const app = testApp({ auth: s.auth, rateStore: store });
    // Password leaves the deployment: the password session is switched off.
    vi.stubEnv('SIGNIN_METHODS', '');
    for (let i = 0; i < 3; i += 1) {
      const res = await app.fetch(meGet(tenant.host, s.password));
      expect(res.status).toBe(401);
      expect(await codeOf(res)).toBe('UNAUTHENTICATED');
      expect(res.headers.get('RateLimit-Limit')).toBeNull();
    }
    // No bucket was made, let alone charged.
    expect(store.size()).toBe(0);
    // The control is charged as before: two requests empty the tenant bucket, the third is refused.
    const ownerId = tenant.users[owner] as string;
    const memberId = tenant.users[member] as string;
    expect((await app.fetch(meGet(tenant.host, s.code))).status).toBe(200);
    expect((await app.fetch(meGet(tenant.host, s.code))).status).toBe(200);
    expect(buckets(store, tenant.tenantId, memberId)).toEqual({ tenant: 0, user: 3 });
    const refused = await app.fetch(meGet(tenant.host, s.code));
    expect(refused.status).toBe(429);
    expect(await codeOf(refused)).toBe('RATE_LIMITED');
    // With the tenant bucket empty, the switched-off session still answers 401, not 429.
    const late = await app.fetch(meGet(tenant.host, s.password));
    expect(late.status).toBe(401);
    expect(await codeOf(late)).toBe('UNAUTHENTICATED');
    expect(buckets(store, tenant.tenantId, ownerId).user).toBe(5);
    // Switched on again, the session is charged like any other (the tenant bucket is empty).
    vi.stubEnv('SIGNIN_METHODS', 'password');
    expect((await app.fetch(meGet(tenant.host, s.password))).status).toBe(429);
  });

  it('a switched-off session answers 401, not the 429 TENANT_BUSY of the front door', async () => {
    const { tenant, owner, member } = await tenantWith({ 'limits.enforce': 1 });
    const s = await sessions(tenant.host, owner, member);
    const busy: FrontDoor = {
      enter: async () => ({ ok: false, retryAfterSeconds: 1 }),
      inFlight: () => 0,
      waiting: () => 0,
    };
    const app = testApp({ auth: s.auth, frontDoor: busy });
    vi.stubEnv('SIGNIN_METHODS', '');
    const off = await app.fetch(meGet(tenant.host, s.password));
    expect(off.status).toBe(401);
    expect(await codeOf(off)).toBe('UNAUTHENTICATED');
    expect(off.headers.get('Retry-After')).toBeNull();
    // The control waited its whole wait: 429 TENANT_BUSY.
    const control = await app.fetch(meGet(tenant.host, s.code));
    expect(control.status).toBe(429);
    expect(await codeOf(control)).toBe('TENANT_BUSY');
  });

  it('observe: a switched-off session adds no over.* to the usage, the control does', async () => {
    const { tenant, owner, member } = await tenantWith({ 'rate.tenant': 1, 'limits.enforce': 0 });
    const s = await sessions(tenant.host, owner, member);
    // A front door that always finds the tenant's full `db.concurrent` taken (observe).
    const full: FrontDoor = {
      enter: async () => ({ ok: true, place: { release() {} }, over: true }),
      inFlight: () => 0,
      waiting: () => 0,
    };
    const batches: UsageItem[][] = [];
    const store = memoryRateStore();
    const app = testApp({
      auth: s.auth,
      frontDoor: full,
      rateStore: store,
      usage: async (batch) => void batches.push(batch),
    });
    const overOf = () =>
      batches
        .flat()
        .filter((item) => item.tenantId === tenant.tenantId && item.metric.startsWith('over.'))
        .map((item) => item.metric)
        .sort();
    vi.stubEnv('SIGNIN_METHODS', '');
    expect((await app.fetch(meGet(tenant.host, s.password))).status).toBe(401);
    expect((await app.fetch(meGet(tenant.host, s.password))).status).toBe(401);
    expect(overOf()).toEqual([]);
    expect(store.size()).toBe(0);
    // The control: each request counts `over.db.concurrent`, the second also `over.rate.tenant`.
    expect((await app.fetch(meGet(tenant.host, s.code))).status).toBe(200);
    expect((await app.fetch(meGet(tenant.host, s.code))).status).toBe(200);
    expect(overOf()).toEqual(['over.db.concurrent', 'over.db.concurrent', 'over.rate.tenant']);
  });

  // Independent review of the merge (autobuild/reports/T06CmergeT05.review.md): the session is now
  // looked up before the tenant bucket, so pin that only a switched-off session of the host's own
  // tenant skips the charge. No cookie, a forged cookie and another tenant's session are all
  // charged before their 401 and answer 429 alike once the bucket is empty; the other tenant's
  // bucket is never touched, and the answer names nothing of it.
  it('enforce: no cookie, a forged cookie and another tenant session are charged before the 401', async () => {
    const a = await tenantWith({ 'rate.tenant': 3, 'limits.enforce': 1 });
    const b = await tenantWith({ 'limits.enforce': 1 });
    const sb = await sessions(b.tenant.host, b.owner, b.member);
    const store = memoryRateStore();
    const app = testApp({ auth: sb.auth, rateStore: store });
    const name = sb.code.split('=')[0] as string;
    const forged = `${name}=${'x'.repeat(32)}.${'y'.repeat(43)}`;
    const cookies = ['', forged, sb.code];
    const remaining: (string | null)[] = [];
    for (const cookie of cookies) {
      const res = await app.fetch(meGet(a.tenant.host, cookie));
      expect(res.status, cookie).toBe(401);
      expect(await codeOf(res)).toBe('UNAUTHENTICATED');
      remaining.push(res.headers.get('RateLimit-Remaining'));
    }
    // Each was charged to tenant A's bucket, in turn.
    expect(remaining).toEqual(['2', '1', '0']);
    for (const cookie of cookies) {
      const res = await app.fetch(meGet(a.tenant.host, cookie));
      expect(res.status, cookie).toBe(429);
      const body = (await res.json()) as { json: { code: string; data: { scope: string } } };
      expect(body.json.code).toBe('RATE_LIMITED');
      expect(body.json.data.scope).toBe('tenant');
      expect(JSON.stringify(body)).not.toContain(b.tenant.tenantId);
    }
    // Only tenant A's bucket exists: tenant B's session made no bucket of B or of its user.
    expect(store.size()).toBe(1);
    expect(store.peek(rateKey(a.tenant.tenantId), 3).remaining).toBe(0);
  });
});
