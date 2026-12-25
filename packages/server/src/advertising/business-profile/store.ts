// The row of `tenant.ads_business_profiles` (Q41.1542), read and changed. Nothing here makes a row:
// `refresh` alone does, so a run that goes on after a removal or the closing of a tenant brings
// nothing back.
import type { TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { tooOldAt } from './copies.ts';
import type { ProfileChange, ProfileRow } from './states.ts';

/** The row, and when somebody last signed in to its connection (null: nobody is signed in). */
export type StoredProfile = ProfileRow & { connectedAt: Date | null };

/** Rounded up to the millisecond a `Date` holds, so a time not earlier than it is never earlier. */
const CONNECTED_AT = `date_trunc('milliseconds', o.connected_at + interval '999 microseconds')`;

/** The tenant's row, in one query; null when there is none. */
export async function readProfile(db: TenantDb): Promise<StoredProfile | null> {
  const [row] = await db.read((tx) =>
    tx.query<StoredProfile & Record<string, unknown>>(
      `select p.tenant_id::text as "tenantId", p.connection_id::text as "connectionId",
              p.location_id as "locationId", p.state, p.candidates, p.more,
              p.listed_at as "listedAt", p.facts, p.read_at as "readAt",
              p.next_read_at as "nextReadAt", p.asked_at as "askedAt", p.tried_at as "triedAt",
              p.missing_at as "missingAt", p.error_code as "errorCode", p.version,
              p.created_at::text as "createdAt", ${CONNECTED_AT} as "connectedAt"
         from tenant.ads_business_profiles p
         left join tenant.integration_oauth o
           on o.tenant_id = p.tenant_id and o.connection_id = p.connection_id
        where p.tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return row ?? null;
}

/**
 * The row for whoever shows or uses it. The facts are there only in `ready`, and facts and candidates
 * only while they are younger than 28 days and not older than the sign-in (C5), whether or not a job
 * has run since. The state is the stored one: `ready` without facts means that there are none.
 */
export async function readFresh(db: TenantDb, now: Date): Promise<StoredProfile | null> {
  const row = await readProfile(db);
  if (row === null) return null;
  const { connectedAt } = row;
  const fresh = (at: Date | null): boolean =>
    at !== null && at > tooOldAt(now) && (connectedAt === null || at >= connectedAt);
  return {
    ...row,
    facts: row.state === 'ready' && fresh(row.readAt) ? row.facts : null,
    candidates: fresh(row.listedAt) ? row.candidates : null,
  };
}

const COLUMNS: Record<keyof ProfileChange, string> = {
  locationId: 'location_id = $::text',
  state: 'state = $::text',
  candidates: 'candidates = $::jsonb',
  more: 'more = $::boolean',
  listedAt: 'listed_at = $::timestamptz',
  facts: 'facts = $::jsonb',
  readAt: 'read_at = $::timestamptz',
  nextReadAt: 'next_read_at = $::timestamptz',
  triedAt: 'tried_at = $::timestamptz',
  missingAt: 'missing_at = $::timestamptz',
  errorCode: 'error_code = $::text',
};

const paramOf = (value: ProfileChange[keyof ProfileChange]) => {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
};

/**
 * The row as it was read: a row made anew after a removal starts at version 1 again, so its time
 * counts too; and nobody signed in to its connection since, whose list and facts would be others.
 */
const AS_READ = `p.tenant_id = $1::uuid and p.version = $2::int and p.created_at::text = $3::text
  and not exists (select 1 from tenant.integration_oauth o
                   where o.tenant_id = p.tenant_id and o.connection_id = p.connection_id
                     and ${CONNECTED_AT} <> coalesce($4::timestamptz, '-infinity'))`;
const asRead = (tx: TenantReadTx, row: StoredProfile) => [
  tx.tenantId,
  row.version,
  row.createdAt,
  row.connectedAt?.toISOString() ?? null,
];

/** Changes the row, only while it is as it was read; false: it is not, and nothing was written. */
export async function updateProfile(
  tx: TenantWriteTx,
  row: StoredProfile,
  change: ProfileChange,
): Promise<boolean> {
  const names = Object.keys(change) as (keyof ProfileChange)[];
  const set = names.map((name, i) => COLUMNS[name].replace('$', `$${i + 5}`));
  const changed = await tx.query(
    `update tenant.ads_business_profiles p
        set ${[...set, 'version = p.version + 1', 'updated_at = now()'].join(', ')}
      where ${AS_READ}
      returning 1`,
    [...asRead(tx, row), ...names.map((name) => paramOf(change[name]))],
  );
  return changed.length > 0;
}

/** Whether the row is as it was read. */
export async function profileStands(tx: TenantReadTx, row: StoredProfile): Promise<boolean> {
  const found = await tx.query(
    `select 1 from tenant.ads_business_profiles p where ${AS_READ}`,
    asRead(tx, row),
  );
  return found.length > 0;
}
