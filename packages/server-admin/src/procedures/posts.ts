// `posts.*` of the staff API (track TPO1, docs/design/part-58.md section 10): the switches that stop
// posting for everybody, for one network or for one company, and the ceiling of what posting may cost
// the owner's company. Staff read and write the tables of the migrations 5800, 5804 and 5806 directly;
// the functions beside them are the client role's alone. A change and its `platform.staff_audit` row
// are one transaction.
//
// Every refusal comes before anything is written, and a `CONFLICT` always says why: `other_staff`
// (another one's session than of the person who typed), `stale` (another `rev`) or `month_over`.
import {
  type PostCost,
  type PostsStatus,
  postCostPurposeSchema,
  postNetworkSchema,
} from '@erp/api-contract-admin';
import { authDb, type PostCostPurpose, type PostNetworkKey, type SqlRunner } from '@erp/db';
import { staffNames } from '../auth/names.ts';
import { lockTenant } from '../tenant-lock.ts';
import { type AdminContext, impl } from './base.ts';
import { idIssues } from './fleet.ts';
import { cleanReason } from './overrides.ts';
import { conflict, type Issue, refuse } from './plans.ts';

const NETWORKS: readonly PostNetworkKey[] = postNetworkSchema.options;
const PURPOSES: readonly PostCostPurpose[] = postCostPurposeSchema.options;
const CORE = 'posts.core';
const featureOf = (network: PostNetworkKey) => `posts.${network}`;

const REASON_MIN = 3;
const REASON_MAX = 500;
const NETWORK_SCOPE = 'network:';
const TENANT_SCOPE = 'tenant:';
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;

const iso = (value: unknown): string => new Date(value as string | Date).toISOString();
/** An int8 or a sum arrives as text; the checks of the tables keep it a whole number of JavaScript. */
const amount = (value: unknown): number => Number(value);
const amountOrNull = (value: unknown): number | null => (value === null ? null : amount(value));

/** Refuses a change nobody signed (`VALIDATION`), then one another staff member typed. */
function refuseTyped(
  errors: unknown,
  { staff }: AdminContext,
  staffId: string | undefined,
  issues: Issue[],
): void {
  const unsigned = staffId === undefined ? [{ path: 'staffId', code: 'required' }] : [];
  refuse(errors, [...issues, ...unsigned]);
  if (staffId !== staff.staffId) conflict(errors, 'other_staff');
}

// ---- the switches ----

/** The scope of a switch as it is stored, with the company it names; null when it is none. */
function scopeOf(given: string): { scope: string; tenantId: string | null } | null {
  if (given === 'all') return { scope: given, tenantId: null };
  if (given.startsWith(NETWORK_SCOPE)) {
    const network = given.slice(NETWORK_SCOPE.length);
    return NETWORKS.some((n) => n === network) ? { scope: given, tenantId: null } : null;
  }
  if (!given.startsWith(TENANT_SCOPE)) return null;
  const tenantId = given.slice(TENANT_SCOPE.length).toLowerCase();
  return idIssues(tenantId, 'scope').length > 0
    ? null
    : { scope: `${TENANT_SCOPE}${tenantId}`, tenantId };
}

/** The reason as it is stored, and what is wrong with its length in characters, as the table counts. */
function reasonOf(given: string): { reason: string; issues: Issue[] } {
  const reason = cleanReason(given);
  const length = [...reason].length;
  const fits = length >= REASON_MIN && length <= REASON_MAX;
  return { reason, issues: fits ? [] : [{ path: 'reason', code: 'length' }] };
}

export const postsSwitch = impl.posts.switch.handler(async ({ input, errors, context }) => {
  const { reason, issues } = reasonOf(input.reason);
  const found = scopeOf(input.scope);
  refuseTyped(errors, context, input.staffId, [
    ...(found ? [] : [{ path: 'scope', code: 'format' }]),
    ...issues,
  ]);
  const { scope, tenantId } = found as NonNullable<typeof found>;
  return authDb('admin').transaction(async (tx) => {
    // The deletion of the company takes its switch away after its row: it waits, or there is none.
    if (tenantId !== null && !(await lockTenant(tx, tenantId, 'no key update'))) {
      throw errors.NOT_FOUND();
    }
    const [row] = await tx.query<{ set_by: string; at: Date }>(
      `insert into platform.post_switches (scope, tenant_id, off, reason, set_by, at)
       values ($1, $2::uuid, $3, $4, $5::uuid, clock_timestamp())
       on conflict (scope) do update
          set off = excluded.off, reason = excluded.reason, set_by = excluded.set_by,
              at = clock_timestamp()
       returning set_by::text as set_by, at`,
      [scope, tenantId, input.off, reason, context.staff.staffId],
    );
    if (!row) throw new Error('posts.switch: the row was not written');
    // The reason whole: the summary of the input cuts a long text.
    await context.audit.record(tx, { target: `post_switch:${scope}`, detail: { reason } });
    return { scope, tenantId, off: input.off, reason, setBy: row.set_by, at: iso(row.at) };
  });
});

// ---- the page ----

async function switchesInForce(): Promise<PostsStatus['switches']> {
  const rows = await authDb('admin').query<{
    scope: string;
    tenant_id: string | null;
    tenant_name: string | null;
    reason: string;
    set_by: string;
    at: Date;
  }>(
    `select s.scope, s.tenant_id::text as tenant_id, t.name as tenant_name, s.reason,
            s.set_by::text as set_by, s.at
       from platform.post_switches s
       left join platform.tenants t on t.id = s.tenant_id
      where s.off
      order by s.scope <> 'all', s.tenant_id is not null, s.at desc, s.scope`,
  );
  const names = await staffNames(rows.map((r) => r.set_by));
  return rows.map((r) => ({
    scope: r.scope,
    tenantId: r.tenant_id,
    tenantName: r.tenant_name,
    reason: r.reason,
    setBy: r.set_by,
    setByName: names.get(r.set_by) ?? null,
    at: iso(r.at),
  }));
}

/**
 * For how many companies that are not closed `posts.core` is on, alone and with each other key; by
 * key. What is on is said as `platform_api.tenant_runtime` says it: a feature of the plan that staff
 * did not take, or one that staff gave.
 */
async function tenantsByFeature(): Promise<Map<string, number>> {
  const rows = await authDb('admin').query<{ key: string; n: number }>(
    `with granted as materialized (
       select t.id, k.key
         from platform.tenants t
        cross join unnest($1::text[]) as k (key)
         left join platform.tenant_overrides o on o.tenant_id = t.id
         left join platform.plan_features f on f.plan_key = t.plan_key and f.feature_key = k.key
        where t.status = 'active'
          and case coalesce(o.features -> k.key, 'null'::jsonb)
                when 'true'::jsonb then true
                when 'false'::jsonb then false
                else f.feature_key is not null
              end
     )
     select g.key, count(*)::int as n
       from granted g
       join granted core on core.id = g.id and core.key = $2
      group by g.key`,
    [[CORE, ...NETWORKS.map(featureOf)], CORE],
  );
  return new Map(rows.map((r) => [r.key, r.n]));
}

async function networksKnown(): Promise<Map<string, { configured: boolean; at: Date }>> {
  const rows = await authDb('admin').query<{ network: string; configured: boolean; at: Date }>(
    'select network, configured, at from platform.post_networks',
  );
  return new Map(rows.map((r) => [r.network, r]));
}

/** The first day of the month now, in UTC: `platform.post_month` (5804), which nobody may call. */
const MONTH_NOW = `date_trunc('month', clock_timestamp() at time zone 'UTC')::date`;

/**
 * Both purposes in the month now, in one statement, so that what is used and what of it is not settled
 * belong together. Without a row of this month nothing is used, and ceiling and `rev` are those of the
 * newest earlier row, which the first change or reservation carries on.
 */
async function costsNow(): Promise<PostsStatus['costs']> {
  const rows = await authDb('admin').query(
    `with now as materialized (select ${MONTH_NOW} as month)
     select p.purpose, to_char(n.month, 'YYYY-MM') as month, l.ceiling_micro_usd as ceiling,
            coalesce(l.rev, 0) as rev,
            case when l.month = n.month then l.used_micro_usd else 0 end as used,
            case when l.month = n.month then (
              select coalesce(sum(c.reserved_micro_usd), 0) from platform.post_costs c
               where c.purpose = p.purpose and c.month = n.month and c.cost_micro_usd is null
            ) else 0 end as unsettled
       from now n
      cross join unnest($1::text[]) with ordinality as p (purpose, place)
       left join lateral (
         select * from platform.post_cost_limits o
          where o.purpose = p.purpose and o.month <= n.month
          order by o.month desc limit 1
       ) l on true
      order by p.place`,
    [PURPOSES],
  );
  return rows.map((r) => ({
    purpose: r.purpose as PostCostPurpose,
    month: r.month as string,
    ceilingMicroUsd: amountOrNull(r.ceiling),
    usedMicroUsd: amount(r.used),
    unsettledMicroUsd: amount(r.unsettled),
    rev: amount(r.rev),
  }));
}

export const postsStatus = impl.posts.status.handler(async () => {
  const [switches, tenants, known, costs] = await Promise.all([
    switchesInForce(),
    tenantsByFeature(),
    networksKnown(),
    costsNow(),
  ]);
  return {
    switches,
    tenants: tenants.get(CORE) ?? 0,
    networks: NETWORKS.map((network) => {
      const said = known.get(network);
      return {
        network,
        configured: said?.configured ?? null,
        configuredAt: said ? iso(said.at) : null,
        tenants: tenants.get(featureOf(network)) ?? 0,
      };
    }),
    costs,
  };
});

// ---- the ceiling ----

async function monthNow(tx: SqlRunner): Promise<string> {
  const [row] = await tx.query<{ month: string }>(`select ${MONTH_NOW}::text as month`);
  return row?.month as string;
}

/**
 * Sets the ceiling of `month` (its first day) in the transaction `tx`, or says why not; the caller's
 * transaction must then end without a trace. `before` is the ceiling it replaced.
 *
 * The lock of the purpose is the one every reservation takes (5804), so nobody reserves while the
 * ceiling changes, and a new month cannot copy the old one meanwhile. No lock on an id and no row of
 * `platform.post_costs`. The month is asked before its row is made and again after the last wait.
 */
async function setCeiling(
  tx: SqlRunner,
  change: { purpose: PostCostPurpose; month: string; ceiling: number | null; rev: number },
  staffId: string,
): Promise<{ cost: PostCost; before: number | null } | 'month_over' | 'stale'> {
  const { purpose, month, ceiling, rev } = change;
  // Every request that costs waits for this lock: a process that is killed in between gives it back.
  await tx.query(`set local idle_in_transaction_session_timeout = '5s'`);
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('platform.post_costs:' || $1::text, 0))`,
    [purpose],
  );
  if ((await monthNow(tx)) !== month) return 'month_over';
  const key = [purpose, month];
  // As `post_cost_begin` makes it.
  await tx.query(
    `insert into platform.post_cost_limits
       (purpose, month, ceiling_micro_usd, used_micro_usd, rev, set_by, at)
     select l.purpose, $2::date, l.ceiling_micro_usd, 0, l.rev, l.set_by, l.at
       from platform.post_cost_limits l
      where l.purpose = $1 and l.month < $2::date
      order by l.month desc
      limit 1
     on conflict (purpose, month) do nothing`,
    key,
  );
  const [row] = await tx.query(
    `select ceiling_micro_usd as ceiling, rev from platform.post_cost_limits
      where purpose = $1 and month = $2::date for update`,
    key,
  );
  if ((await monthNow(tx)) !== month) return 'month_over';
  if ((row ? amount(row.rev) : 0) !== rev) return 'stale';
  // Without a row there was never a ceiling: this one begins at `rev` 1.
  const [stored] = await tx.query(
    row
      ? `update platform.post_cost_limits
            set ceiling_micro_usd = $3::bigint, rev = rev + 1, set_by = $4::uuid,
                at = clock_timestamp()
          where purpose = $1 and month = $2::date
          returning used_micro_usd as used, rev`
      : `insert into platform.post_cost_limits (purpose, month, ceiling_micro_usd, set_by)
         values ($1, $2::date, $3::bigint, $4::uuid)
         on conflict (purpose, month) do nothing
         returning used_micro_usd as used, rev`,
    [...key, ceiling, staffId],
  );
  if (!stored) return 'stale';
  return {
    before: row ? amountOrNull(row.ceiling) : null,
    cost: {
      purpose,
      month: month.slice(0, 7),
      ceilingMicroUsd: ceiling,
      usedMicroUsd: amount(stored.used),
      rev: amount(stored.rev),
    },
  };
}

export const postsCostsSet = impl.posts.costs.set.handler(async ({ input, errors, context }) => {
  const { purpose, month, ceilingMicroUsd, rev } = input;
  refuseTyped(
    errors,
    context,
    input.staffId,
    MONTH.test(month) ? [] : [{ path: 'month', code: 'format' }],
  );
  return authDb('admin').transaction(async (tx) => {
    const set = await setCeiling(
      tx,
      { purpose, month: `${month}-01`, ceiling: ceilingMicroUsd, rev },
      context.staff.staffId,
    );
    // Thrown inside the transaction, which takes back a row it made.
    if (typeof set === 'string') conflict(errors, set);
    await context.audit.record(tx, {
      target: `post_costs:${purpose}`,
      detail: { previousCeilingMicroUsd: set.before },
    });
    return set.cost;
  });
});
