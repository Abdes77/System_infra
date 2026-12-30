// What advertising keeps, and for how long (Q41.1119): figures, changes and the days of the
// platforms' fees 25 months, readings 90 days, a plan with its versions 25 months after its end. This
// is the only file that deletes from a `tenant.ads_*` table, and `erp_client` the only app role that
// may.
//
// - The spending of a day goes into `spent_archived_minor` in the transaction that deletes it, so
//   "everything ever spent" never shrinks.
// - A deleted change frees its key, and what is wanted once more would be sent once more. So only a
//   change that ended goes; an applied create stays until its object is `removed` in the mirror, and
//   every change of a plan stays until the plan has ended.
// - `updated_at` is never earlier than the end of a change or a plan: by it a row goes late, never
//   early.
//
// No statement here looks something up per row with a join or a correlated subquery: what it needs is
// read once, into an array or a hashed `in (select ...)`. Right after a large import the statistics
// still say that a table is empty, and PostgreSQL would then read it again for each row.
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';
import { accountsIn, commitUnless, lockAccounts, NoChange } from '../accounts/rows.ts';
import { localDayOf } from './clock.ts';
import { lockSettings } from './settings.ts';

/** How long figures, changes and ended plans are kept. */
export const KEEP_MONTHS = 25;
const KEEP_READS_DAYS = 90;
/** The most rows of one transaction. A single plan with more versions than this goes whole. */
const SLICE = 1_000;

type Cleared = Record<'figures' | 'feeDays' | 'changes' | 'reads' | 'plans' | 'versions', number>;

/**
 * Deletes one slice of what is too old, in one transaction. `more`: there may be more, call it again;
 * a caller may stop between two calls. Nothing is written when nothing is old.
 */
export async function clearOld(
  db: TenantDb,
  actor: Actor,
  { now }: { now: string },
): Promise<{ more: boolean }> {
  const today = localDayOf(now, 'UTC');
  const { more } = await commitUnless<{ more: boolean; cleared: Cleared }, { more: false }>(db, {
    actor,
    action: 'advertising.keep',
    object: { kind: 'advertising.keep', id: db.tenantId },
    // A worker has nobody to ask.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // No plan starts again and no change is set back meanwhile.
      await lockSettings(tx);
      let left = SLICE;
      const figures = await clearFigures(tx, today, left);
      left -= figures;
      const feeDays = await clearFeeDays(tx, today, left);
      left -= feeDays;
      const changes = await clearChanges(tx, today, left);
      left -= changes;
      const reads = await clearReads(tx, today, left);
      left -= reads;
      const plans = await clearPlans(tx, today, left);
      const cleared = {
        figures,
        feeDays,
        changes,
        reads,
        plans: plans.plans,
        versions: plans.versions,
      };
      if (Object.values(cleared).every((n) => n === 0) && !plans.more) {
        throw new NoChange({ more: false });
      }
      return { more: plans.more || left - plans.plans - plans.versions <= 0, cleared };
    },
    audit: ({ cleared }) => cleared,
    events: () => [{ topic: 'advertising.keep.changed', payload: {} }],
  });
  return { more };
}

/** The first moment that is kept, in UTC; `day` and `months` are the placeholders. */
const keptFrom = (day: string, months: string) =>
  `(${day}::date - make_interval(months => ${months}::integer)) at time zone 'UTC'`;

/** The first day that is kept, as a date: with the timestamp of the subtraction no index is searched. */
const FIRST_KEPT_DAY = '($2::date - make_interval(months => $3::integer))::date';

/**
 * The oldest days first and in a day the level `account` last. So whichever rows a slice ends with,
 * a campaign's row finds the account's row of its day, when there is one, and is then not counted.
 *
 * The first statement looks for the day the slice ends with, and the second reads no later day. The
 * first takes the days in the order of `ads_figures_day_idx` and stops at the last row it needs, or,
 * while the statistics say nothing, reads the old rows once and keeps no more of them than a slice. So
 * the first cleaning of a large backlog gets on. Its bound is a date and not the timestamp that the
 * subtraction gives: under row security the index is not searched with that, and a tenant with nothing
 * old would have every row read.
 *
 * The slice is computed once and its rows are deleted by their place in the table (`ctid`). A place
 * stays right because whoever writes figures holds the lock on their account, taken here before the
 * statement reads them.
 */
async function clearFigures(tx: TenantWriteTx, today: string, limit: number): Promise<number> {
  // A row without an account has no archive and stays.
  const [found] = await tx.query<{ last: string | null }>(
    `select max(day)::text as last from (
       select f.day from tenant.ads_figures f
        where f.tenant_id = $1::uuid
          and f.day < ${FIRST_KEPT_DAY}
          and (f.account_id in (
                select a.id from tenant.ads_accounts a where a.tenant_id = $1::uuid)) is true
        order by f.day limit $4::integer) slice`,
    [tx.tenantId, today, KEEP_MONTHS, limit],
  );
  const last = found?.last ?? null;
  if (last === null) return 0;
  // The lock that a page of figures takes first (`storePage`).
  const all = (await accountsIn(tx)).map(({ id }) => id);
  await lockAccounts(tx, all);
  const [row] = await tx.query<{ n: number }>(
    `with old as materialized (
       select f.ctid as place, f.account_id, f.spend_minor,
              f.level = 'account' or (f.level = 'campaign' and not
                bool_or(f.level = 'account') over (partition by f.day, f.account_id)) as counts
         from tenant.ads_figures f
        where f.tenant_id = $1::uuid and f.day <= $2::date and f.account_id = any($3::uuid[])
        order by f.day, f.account_id, f.level = 'account', f.level, f.external_id
        limit $4::integer
     ), gone as (
       delete from tenant.ads_figures f
        where f.tenant_id = $1::uuid and f.ctid = any(array(select place from old))
        returning 1
     ), sums as materialized (
       select array_agg(account_id) as ids, array_agg(spent) as spent
         from (select account_id, sum(spend_minor)::bigint as spent
                 from old where counts group by account_id) s
        where spent > 0
     ), archived as (
       update tenant.ads_accounts
          set spent_archived_minor = spent_archived_minor + ((select spent from sums))[
                array_position((select ids from sums), id)], updated_at = now()
        where tenant_id = $1::uuid and id = any((select ids from sums)::uuid[])
     )
     select count(*)::integer as n from gone`,
    [tx.tenantId, last, all, limit],
  );
  return row?.n ?? 0;
}

/**
 * The days of the platforms' fees, of accounts that exist, as the figures. What they cost us stands in no
 * archive. By place in the table, too: who writes a day holds the lock on its account.
 */
async function clearFeeDays(tx: TenantWriteTx, today: string, limit: number): Promise<number> {
  const all = (await accountsIn(tx)).map(({ id }) => id);
  const old = `f.tenant_id = $1::uuid and f.account_id = any($4::uuid[]) and f.day < ${FIRST_KEPT_DAY}`;
  const params = [tx.tenantId, today, KEEP_MONTHS, all];
  const [found] = await tx.query<{ any: boolean }>(
    `select exists (select 1 from tenant.ads_platform_fee_days f where ${old}) as any`,
    params,
  );
  if (found?.any !== true) return 0;
  await lockAccounts(tx, all);
  const rows = await tx.query(
    `delete from tenant.ads_platform_fee_days where tenant_id = $1::uuid and ctid = any(array(
       select f.ctid from tenant.ads_platform_fee_days f where ${old}
        order by f.day, f.account_id, f.country limit $5::integer))
      returning 1`,
    [...params, limit],
  );
  return rows.length;
}

/**
 * Whether the object of a create is gone, and every other one of that name with it. Keywords are made
 * many at once and have no id here: they are gone with their ad group. Not in the mirror is not known.
 * The list of removed objects leaves keywords out: nothing asks for them, and they are the most by far.
 */
const OBJECT_GONE = `(case when c.action->>'kind' = 'create_keywords'
  then (c.account_id, c.plan_id, c.action->>'parentKey') in (
    select o.account_id, o.plan_id, o.plan_key from tenant.ads_objects o
     where o.tenant_id = $1::uuid and o.kind = 'ad_group'
     group by o.account_id, o.plan_id, o.plan_key having bool_and(o.status = 'removed'))
  else (c.account_id, c.action->>'kind', c.external_id) in (
    select o.account_id, 'create_' || o.kind, o.external_id from tenant.ads_objects o
     where o.tenant_id = $1::uuid and o.status = 'removed' and o.kind <> 'keyword') end) is true`;

async function clearChanges(tx: TenantWriteTx, today: string, limit: number): Promise<number> {
  const rows = await tx.query(
    `delete from tenant.ads_changes where tenant_id = $1::uuid and id = any(array(
       select c.id from tenant.ads_changes c
        where c.tenant_id = $1::uuid and c.updated_at < ${keptFrom('$2', '$3')}
          and c.state in ('applied', 'failed', 'refused', 'cancelled') and not c.partial
          and (c.plan_id is null or c.plan_id not in (
            select p.id from tenant.ads_plans p
             where p.tenant_id = $1::uuid and p.status <> 'ended'))
          and (c.state <> 'applied' or coalesce(c.action->>'kind', '') not like 'create%'
               or ${OBJECT_GONE})
        order by c.id limit $4::integer for update of c))
      returning 1`,
    [tx.tenantId, today, KEEP_MONTHS, limit],
  );
  return rows.length;
}

async function clearReads(tx: TenantWriteTx, today: string, limit: number): Promise<number> {
  // By place, as above: a row that a worker moves meanwhile is young again and stays.
  const rows = await tx.query(
    `delete from tenant.ads_reads where tenant_id = $1::uuid and ctid = any(array(
       select ctid from tenant.ads_reads
        where tenant_id = $1::uuid
          and updated_at < ($2::date - $3::integer)::timestamp at time zone 'UTC'
        order by account_id, kind limit $4::integer for update))
      returning 1`,
    [tx.tenantId, today, KEEP_READS_DAYS, limit],
  );
  return rows.length;
}

/** Whole plans, each with all its versions; `more`: one was left because the slice is full. */
async function clearPlans(
  tx: TenantWriteTx,
  today: string,
  limit: number,
): Promise<{ plans: number; versions: number; more: boolean }> {
  const found = await tx.query<{ id: string }>(
    `select p.id from tenant.ads_plans p
      where p.tenant_id = $1::uuid and p.status = 'ended'
        and p.updated_at < ${keptFrom('$2', '$3')}
      order by p.id limit $4::integer for update`,
    [tx.tenantId, today, KEEP_MONTHS, SLICE],
  );
  if (found.length === 0) return { plans: 0, versions: 0, more: false };
  const counted = await tx.query<{ id: string; versions: number }>(
    `select plan_id as id, count(*)::integer as versions from tenant.ads_plan_versions
      where tenant_id = $1::uuid and plan_id = any($2::uuid[]) group by plan_id`,
    [tx.tenantId, found.map(({ id }) => id)],
  );
  const versionsOf = new Map(counted.map((row) => [row.id, row.versions]));
  const ids: string[] = [];
  let left = limit;
  for (const { id } of found) {
    const versions = versionsOf.get(id) ?? 0;
    // One plan larger than a slice goes in a slice of its own.
    if (1 + versions > left && left < SLICE) break;
    ids.push(id);
    left -= 1 + versions;
  }
  const more = ids.length < found.length;
  if (ids.length === 0) return { plans: 0, versions: 0, more };
  const versions = await tx.query(
    `delete from tenant.ads_plan_versions
      where tenant_id = $1::uuid and plan_id = any($2::uuid[]) returning 1`,
    [tx.tenantId, ids],
  );
  await tx.query(
    'delete from tenant.ads_plans where tenant_id = $1::uuid and id = any($2::uuid[])',
    [tx.tenantId, ids],
  );
  return { plans: ids.length, versions: versions.length, more };
}
