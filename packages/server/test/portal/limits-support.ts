// Helpers of the portal's limit tests (track T20C): a tenant with an enabled portal, its signed-in
// portal users and limits of its own, and requests that show the whole answer. Not a test file.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { RateStore } from '../../src/limits/rate.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalSignIn, seedPortalUser } from '../../src/testing.ts';

const tenants: string[] = [];
/** Purges every tenant `portalWith` made (call it in `afterAll`). */
export async function purgePortals(): Promise<void> {
  for (const id of tenants.splice(0)) await purgeTenant(id);
}

/** Limits laid over the plan's; write them before the first request of a new app. */
export async function setLimits(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

export interface SignedInPortalUser {
  id: string;
  email: string;
  cookie: string;
}
export interface PortalFixture {
  tenantId: string;
  /** The tenant's portal host. */
  host: string;
  users: SignedInPortalUser[];
}

/**
 * A tenant with a portal and `users` signed-in portal users, then these limits (after the
 * sign-ins, which run under the defaults).
 */
export async function portalWith(
  limits: Record<string, number>,
  users = 1,
): Promise<PortalFixture> {
  const tenant = await createTestTenant();
  tenants.push(tenant.tenantId);
  const host = portalHostFor(tenant.subdomain);
  const made: SignedInPortalUser[] = [];
  for (let i = 0; i < users; i += 1) {
    const email = `visitor-${newId().slice(-12)}@portal-limits.test`;
    await seedPortalUser({ tenantId: tenant.tenantId, email, name: `Visitor ${i}` });
    const session = await portalSignIn(email, host);
    made.push({ id: session.portalUserId, email, cookie: session.cookie });
  }
  await setLimits(tenant.tenantId, limits);
  return { tenantId: tenant.tenantId, host, users: made };
}

/** A request of a portal host: a GET, or a POST when `body` is given (a string is sent as it is). */
export function portalRequest(
  host: string,
  path: string,
  opts: { cookie?: string | undefined; body?: unknown; headers?: Record<string, string> } = {},
): Request {
  const post = opts.body !== undefined;
  return new Request(`https://${host}${path}`, {
    method: post ? 'POST' : 'GET',
    headers: {
      origin: `https://${host}`,
      ...(post ? { 'content-type': 'application/json' } : {}),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...opts.headers,
    },
    ...(post
      ? { body: typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body) }
      : {}),
  });
}

/** A call of a portal procedure (`portal.me`). */
export const portalCall = (
  host: string,
  procedure: string,
  cookie?: string,
  input?: unknown,
): Request =>
  portalRequest(host, `/api/rpc/${procedure.replaceAll('.', '/')}`, {
    cookie,
    body: input === undefined ? {} : { json: input },
  });

/** The three headers of a charged answer; all null on one that was charged to nobody. */
export const rateHeaders = (res: Response) => ({
  limit: res.headers.get('RateLimit-Limit'),
  remaining: res.headers.get('RateLimit-Remaining'),
  reset: res.headers.get('RateLimit-Reset'),
});
export const NO_RATE_HEADERS = { limit: null, remaining: null, reset: null };

/** The code and data of an error answer in the shape of the oRPC protocol. */
export const errorOf = async (res: Response): Promise<{ code?: string; data?: unknown }> => {
  const { json } = (await res.json()) as { json: { code?: string; data?: unknown } };
  return { code: json.code, data: json.data };
};

/** A clock that only a test moves. */
export function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    set: (ms: number) => {
      t = start + ms;
    },
    add: (ms: number) => {
      t += ms;
    },
  };
}

/**
 * A bucket that never moves: what is left of it, a header of every answer, is the same for each
 * request, so whole answers can be compared (the bucket is charged before a body is read).
 */
export const STILL_RATE_STORE: RateStore = {
  hit: (_key, perMinute) => ({
    ok: true,
    limit: perMinute,
    remaining: perMinute,
    resetSeconds: 0,
  }),
  peek: (_key, perMinute) => ({ limit: perMinute, remaining: perMinute, resetSeconds: 0 }),
};

/**
 * `STILL_RATE_STORE` and the keys it was charged for. Two buckets with one limit give the same
 * headers, so a case that means one bucket compares `hits` with its key (`rateKey`).
 */
export function stillBuckets(): { store: RateStore; hits: string[] } {
  const hits: string[] = [];
  return {
    hits,
    store: {
      hit: (key, perMinute, cost) => {
        hits.push(key);
        return STILL_RATE_STORE.hit(key, perMinute, cost);
      },
      peek: STILL_RATE_STORE.peek,
    },
  };
}

/** One transaction of the tenant that holds its database place until `release()`. */
export async function holdPlace(tenantId: string): Promise<{ release: () => Promise<void> }> {
  let release: () => void = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  let begun: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const done = getTenantDb(tenantId).read(async () => {
    begun();
    await until;
  });
  await started;
  return {
    release: async () => {
      release();
      await done;
    },
  };
}
