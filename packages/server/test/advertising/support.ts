// A tenant with advertising accounts and their routes, for the tests of `accounts/` and later ones.
// Rows are written through the same write path as the code; what no role of the app may do (move a
// stored time back, read an event) as the migrator. The database is shared by all test files, so a
// case never uses a fixed id of a platform: `externalId()` stands for the number an attack case names.
import { randomInt } from 'node:crypto';
import {
  type Actor,
  type AdsRouteKind,
  type JsonObject,
  platformApi,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  type AccountStatus,
  type AdsAccountRow,
  readAccount,
} from '../../src/advertising/accounts/rows.ts';
import type { AdsPlatform } from '../../src/advertising/wire.ts';
import { inTx, tenant as newTenant, purgeAll as purgeTenants } from './limits/setup.ts';

export { audits, inTx, NOBODY, putBudget, refusal } from './limits/setup.ts';

export const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'test' };

const made: string[] = [];

/** A new tenant with nothing of advertising. */
export async function tenant(): Promise<TenantDb> {
  const db = await newTenant();
  made.push(db.tenantId);
  return db;
}

/** For the `afterAll` of each file: the tenants' rows and their routes. */
export async function purgeAll(): Promise<void> {
  const ids = made.splice(0);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.ads_routes where tenant_id = any($1::uuid[])', [ids]),
  );
  await purgeTenants();
}

/** An account's number at a platform that no other test uses. */
export const externalId = (): string => `${randomInt(1, 10)}${randomInt(1e13, 1e14)}`;

export const fromNow = (ms: number): string => new Date(Date.now() + ms).toISOString();
export const now = (): string => fromNow(0);
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const DAY = 24 * 60 * MINUTE;

export interface AccountOptions {
  id?: string;
  platform?: AdsPlatform;
  origin?: 'managed' | 'connected';
  /** A new one when left out. */
  externalId?: string | null;
  identityId?: string | null;
  status?: AccountStatus;
  currency?: string;
  /** False: without the routes of the account and of its identity. A closed account gets none. */
  routes?: boolean;
}

/** Writes an account, connected, active and at Google unless said, and claims its routes. */
export async function putAccount(
  db: TenantDb,
  over: AccountOptions = {},
): Promise<AdsAccountRow & { externalId: string }> {
  const { id = newId(), platform = 'google', origin = 'connected', status = 'active' } = over;
  const external = over.externalId === undefined ? externalId() : over.externalId;
  const identity = over.identityId ?? null;
  await inTx(db, (tx) =>
    tx.query(
      `insert into tenant.ads_accounts (tenant_id, id, origin, connection_id, platform, external_id,
                                        identity_id, currency, time_zone, status, closed_at, usable)
       values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7, $8, 'UTC', $9::text,
               case when $9::text = 'closed' then now() end, true)`,
      [
        tx.tenantId,
        id,
        origin,
        origin === 'managed' ? null : newId(),
        platform,
        external,
        identity,
        over.currency ?? 'USD',
        status,
      ],
    ),
  );
  if (status !== 'closed' && over.routes !== false) {
    if (external !== null) await claim(db, { platform, kind: 'account', externalId: external }, id);
    if (identity !== null) await claim(db, { platform, kind: 'page', externalId: identity }, id);
  }
  return (await readAccount(db, id)) as AdsAccountRow & { externalId: string };
}

export interface RouteKey {
  platform: AdsPlatform;
  kind: AdsRouteKind;
  externalId: string;
}

/** Claims a route past the code of `accounts/`; answers what the function said. */
export const claim = (db: TenantDb, key: RouteKey, accountId = newId(), claimId = newId()) =>
  platformApi().ads_route_put(
    key.platform,
    key.kind,
    key.externalId,
    db.tenantId,
    accountId,
    claimId,
    now(),
  );

export interface StoredRoute {
  tenantId: string;
  accountId: string;
  claimId: string;
  released: boolean;
  kept: boolean;
}

/** The row of a route, a released one too; null when there is none. */
export async function routeOf(key: RouteKey): Promise<StoredRoute | null> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select tenant_id as "tenantId", account_id as "accountId", claim_id as "claimId",
              released_at is not null as released, kept_closed as kept
         from platform.ads_routes where platform = $1 and kind = $2 and external_id = $3`,
      [key.platform, key.kind, key.externalId],
    ),
  );
  return (row as unknown as StoredRoute) ?? null;
}

/** Moves every stored time of the tenant's routes back, as if all had happened that long ago. */
export async function routesBack(db: TenantDb, ms: number): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.ads_routes
          set claimed_at = claimed_at - $2::bigint * interval '1 ms',
              held_since = held_since - $2::bigint * interval '1 ms',
              released_at = released_at - $2::bigint * interval '1 ms',
              created_at = created_at - $2::bigint * interval '1 ms'
        where tenant_id = $1::uuid`,
      [db.tenantId, ms],
    ),
  );
}

/** The payloads of the tenant's events of one topic, from whichever table the database writes. */
export async function eventsOf(db: TenantDb, topic: string): Promise<JsonObject[]> {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const of = (table: string) =>
      `select id, payload from tenant.${table} where tenant_id = $1::uuid and topic = $2`;
    return c.query(`${of('outbox')} union all ${of('outbox_v2')} order by id`, [
      db.tenantId,
      topic,
    ]);
  });
  return rows.map((row) => row.payload as JsonObject);
}

/** Resolves when `open` is called. */
export function gate(): { wait: Promise<void>; open: () => void } {
  let open = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}
