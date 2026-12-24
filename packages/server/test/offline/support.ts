// Helpers of the offline suites (track T21B): the feature `offline.use` for one tenant through
// `platform.tenant_overrides`, calls as the browser sends them (with extra headers, for a
// preview), the tenant's own rows read as staff, and device rows seeded as `migrator` inside the
// tenant.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { heldConn } from '../../../db/test/held-conn.ts';
import type { TestApp } from '../../src/testing.ts';
import type { Workspace } from '../procedures/support.ts';

export const OFFLINE_FEATURE = 'offline.use';
/** The device copy, which offline use needs since T21C (design 2.4: reason `device_memory`). */
export const DEVICE_COPY_FEATURE = 'device.copy';

/**
 * Gives one tenant the features of offline use through its overrides: `offline.use` and the
 * device copy `device.copy` (both off in every plan); `keys` names fewer for a case without one.
 */
export async function grantOffline(
  tenantId: string,
  keys: readonly string[] = [OFFLINE_FEATURE, DEVICE_COPY_FEATURE],
): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, jsonb_build_object($2::text, true))
         on conflict (tenant_id) do update
           set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb)
                          || jsonb_build_object($2::text, true)`,
        [tenantId, key],
      );
    }
  });
}

export interface RpcAnswer<T = unknown> {
  status: number;
  data: T;
}

/** A call as the browser sends it, with `extra` headers (the preview header, say). */
export async function rpc<T = unknown>(
  app: TestApp,
  session: { cookie: string } | null,
  host: string,
  procedure: string,
  input?: unknown,
  extra: Record<string, string> = {},
): Promise<RpcAnswer<T>> {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(session ? { cookie: session.cookie } : {}),
        ...extra,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json as T };
}

/** Kept open between the reads of `tenantRows`, which the isolation suite repeats around each call. */
const staff = heldConn('admin', 'tenant');

/** Rows of the tenant's own tables, read as staff inside the tenant's context. */
export function tenantRows<T = Record<string, unknown>>(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return staff.run(async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as T[];
  });
}

/** Runs statements as `migrator` inside the tenant's context, in one transaction. */
export function asMigrator(
  tenantId: string,
  run: (query: (sql: string, params?: unknown[]) => Promise<unknown[]>) => Promise<void>,
): Promise<void> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await run((sql, params = []) => c.query(sql, params) as Promise<unknown[]>);
    await c.query('commit');
  });
}

/** Enrols a device row for `userId` (active unless `revokedReason` is given); answers its id. */
export async function seedDevice(
  w: Workspace,
  userId: string,
  revokedReason: 'user' | 'admin' | null = null,
): Promise<string> {
  const id = newId();
  await asMigrator(w.tenantId, async (query) => {
    await query(
      `insert into tenant.offline_devices
         (tenant_id, id, user_id, label, revoked_at, revoked_by, revoked_reason)
       values ($1, $2, $3, 'Test device',
               case when $4::text is null then null else now() - interval '1 hour' end,
               case when $4::text is null then null else $3::uuid end, $4::text)`,
      [w.tenantId, id, userId, revokedReason],
    );
  });
  return id;
}

/** The offline audit rows of the tenant, oldest first. */
export const offlineAudits = (tenantId: string) =>
  tenantRows<{ action: string; detail: unknown; actor_user_id: string | null; at: Date }>(
    tenantId,
    `select action, detail, actor_user_id, at from tenant.audit_log
      where action like 'offline.%' order by at, id`,
  );

/** The offline events of the tenant, oldest first. */
export const offlineEvents = (tenantId: string) =>
  tenantRows<{ topic: string; payload: unknown }>(
    tenantId,
    `select topic, payload from tenant.outbox where topic like 'offline.%'
      order by created_at, id`,
  );
