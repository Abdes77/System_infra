-- A closed workspace may be opened again until its data is deleted (track TUI08, closed workspace).
-- Additive; no function of an earlier migration changes.
--
-- 1. `tenants.removal_started_at`: when `tenants.delete` began to remove what belongs to the tenant. Its
--    files go first, then its rows, then its platform rows, in more than one transaction; one that fails
--    in between leaves a closed tenant with a part of its data. Set once the subscriptions are cancelled
--    and before anything is removed, never cleared: from then on `tenants.reopen` refuses, and only the
--    deletion can go on. Null for every tenant now: a deletion that failed before this release is not
--    known here.
-- 2. `closed_tenants_of(user)`: the closed workspaces a person is a member of, for `tenants.mine`: id,
--    name, since when and why, nothing else. The client role reads neither `platform.tenants` nor the
--    dates, and `resolve_host` and `billing_state` say `closed` without them.
--      * Members only, read from `auth.member` here: an invited person, a former member and a stranger
--        get no row, the same answer as for a workspace that does not exist.
--      * Closed is what the request path takes for closed: the status, or a card-less trial whose
--        read-only days are over and which the sweep has not stored yet (rule 3 of `billing_state`, the
--        only rule with a `close_at`); that one is closed since that moment.
--      * `trial_ended` or `closed`. `billing_advance` (0644) stores in `state_since` the moment the
--        read-only days ended, which lies before it closes the tenant; for a tenant staff closed it
--        stores `closed_at` itself. So the reason is what it was at the closing, whatever staff set
--        on the closed tenant afterwards. A failed payment never closes, so there is no third reason.
--
-- Security definer, `pg_temp` last in the search_path, every table and type named with its schema, no
-- dynamic SQL, executable by name only.

alter table platform.tenants add column removal_started_at timestamptz;

create function platform_api.closed_tenants_of(p_user_id pg_catalog.uuid)
returns table (
  tenant_id pg_catalog.uuid,
  name pg_catalog.text,
  closed_at pg_catalog.timestamptz,
  reason pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.id, t.name,
         case when t.status = 'closed' then t.closed_at else s.close_at end,
         case when t.status <> 'closed'
                or (b.state = 'closed' and b.trial_ends_at is not null and b.state_since < t.closed_at)
              then 'trial_ended' else 'closed' end
    from platform.tenants t
    left join platform.tenant_billing b on b.tenant_id = t.id
    cross join lateral platform_api.billing_state(t.id) s
   where t.id in (select m.organization_id from auth.member m where m.user_id = p_user_id)
     and s.state = 'closed'
   order by t.name, t.id
$fn$;

revoke all on function platform_api.closed_tenants_of(pg_catalog.uuid) from public;
grant execute on function platform_api.closed_tenants_of(pg_catalog.uuid) to erp_client, erp_admin;
