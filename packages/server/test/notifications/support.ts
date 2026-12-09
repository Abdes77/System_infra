// Helpers of the notification suites: a tenant with notification features given by an override
// (the test plans have none of the three keys), rows read as the table owner, and changes that
// run a function inside one `commitChange`.
import { type Change, commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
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
