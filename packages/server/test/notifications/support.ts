// Helpers of the notification suites: a tenant with notification features given by an override
// (the test plans have none of the three keys), rows read as the table owner, and changes that
// run a function inside one `commitChange`.
import { createHash, randomBytes } from 'node:crypto';
import { type Change, commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { PUSH_HOSTS } from '../../src/adapters/push.ts';
import { seedTenant } from '../../src/testing.ts';

export const ALL_FEATURES = [
  'notifications.inbox',
  'notifications.email',
  'notifications.push',
] as const;

export interface NotificationTenant {
  tenantId: string;
  ownerId: string;
}

const subdomain = (prefix: string) => `${prefix}${newId().replaceAll('-', '').slice(-10)}`;

/** A tenant on the plan `standard` with `features` switched on by one override row. */
export async function notificationTenant(
  features: readonly string[] = ALL_FEATURES,
): Promise<NotificationTenant> {
  const name = subdomain('ntf');
  const email = `owner.${name}@example.test`;
  const seeded = await seedTenant({ subdomain: name, plan: 'standard', users: [email] });
  if (features.length > 0) {
    const on = Object.fromEntries(features.map((k) => [k, true]));
    await withConn('migrator', 'platform', async (c) => {
      for (const key of features) {
        await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
          key,
        ]);
      }
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, $2::text::jsonb)
         on conflict (tenant_id) do update
           set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
        [seeded.tenantId, JSON.stringify(on)],
      );
    });
  }
  return { tenantId: seeded.tenantId, ownerId: seeded.users[email] as string };
}

/** Rows of a tenant table, read as the table owner. */
export async function rowsOf<R = Record<string, unknown>>(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('rollback');
    return rows as R[];
  });
}

/** A change of the system actor whose effect is `apply`. */
export function changeOf<T>(apply: (tx: TenantWriteTx) => Promise<T>): Change<T> {
  return {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'notificationtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'notificationtest.noise', payload: {} }],
  };
}

/** Runs `fn` in one committed change of `tenantId`. */
export const inChange = <T>(tenantId: string, fn: (tx: TenantWriteTx) => Promise<T>) =>
  commitChange(getTenantDb(tenantId), changeOf(fn));

/** Sets or clears the three VAPID variables. */
export function setVapid(on: boolean): void {
  if (on) {
    process.env.VAPID_PUBLIC_KEY = 'test-public-key';
    process.env.VAPID_PRIVATE_KEY = 'test-private-key';
    process.env.VAPID_SUBJECT = 'mailto:push@example.test';
  } else {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  }
}

/** What a stubbed push service sees of one push: the endpoint, the method and the body. */
export interface PushServiceCall {
  url: string;
  method: string;
  body: string | Uint8Array | null;
  headers: Readonly<Record<string, string>>;
}

/**
 * The real push services, stubbed behind the gate for outgoing calls (`setEgressForTests`): a push
 * without the fake folder goes through `egress()` with the policy of `PUSH_HOSTS`, and `answer`
 * gives the status each push service answers. `stopPushServices` removes the stub.
 */
export function stubPushServices(answer: (call: PushServiceCall) => number): void {
  setEgressForTests({
    check: () => ({ ok: true, host: '' }),
    request: async (req, policy) => {
      if (policy.hosts !== PUSH_HOSTS || (policy.maxRedirects ?? 0) !== 0) {
        throw new Error('stubPushServices: a push must use the policy of PUSH_HOSTS');
      }
      const url = new URL(req.url);
      const status = answer({
        url: req.url,
        method: req.method,
        body: req.body ?? null,
        headers: req.headers ?? {},
      });
      return {
        status,
        headers: {},
        body: new Uint8Array(),
        address: '192.0.2.1',
        ms: 1,
        call: { method: req.method, host: url.hostname, path: url.pathname },
      };
    },
  });
}

export function stopPushServices(): void {
  setEgressForTests(null);
}

/**
 * A support hand-off of a staff member for `userId` on the tenant, redeemed just now, as the staff
 * API's `support.start` and the redeem route leave it: a support session must name one (migration
 * 0122, T01AS23). Returns the hand-off id and the staff id, the arguments of
 * `createSupportSession`.
 */
export async function redeemedSupportHandoff(
  userId: string,
  tenantId: string,
): Promise<{ id: string; staffId: string }> {
  const handoff = { id: newId(), staffId: newId() };
  const hash = createHash('sha256').update(randomBytes(32).toString('hex')).digest('hex');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1::uuid, $2, 'support', $3::uuid, $4::uuid, $5::uuid,
               now() + interval '1 minute', now())`,
      [handoff.id, hash, userId, tenantId, handoff.staffId],
    ),
  );
  return handoff;
}
