-- A deletion that waits for the names at the hosting has begun to remove (track TUI26; the phase `names` of the
-- keeper's repairs 19). Additive: it replaces the newest bodies of `platform_api.tenant_settles`,
-- `platform_api.settling_tenants` (4534) and `platform.billing_deletion_begun` (5991); those files stay as they are,
-- and so do the grants.
--
-- The three named the phases that come after the removal: `purge` and `platform`. In `names`, between the two, the
-- rows are gone as well. By `filesRemoved`, which every deletion past its line has, it counted already; by its
-- phase alone it did not, and a payment could be settled, or a mail sent, for a workspace whose data is gone. Now
-- they name the phases before the removal, as `PHASES_BEFORE_REMOVAL` does
-- (packages/server-admin/src/lifecycle/operations.ts): every other phase counts as begun, also one of a later release.
-- No phase at all says nothing. What the mark `removalStartedAt` means stays: it counts for the mails, and not for
-- the payments, since the deletion may still take it back.
-- The test that holds them together: packages/server-admin/test/lifecycle/settles.test.ts.

create or replace function platform_api.tenant_settles(p_tenant_id pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (select 1 from platform.tenants t where t.id = p_tenant_id)
     and not exists (
       select 1 from platform.tenant_operations o
        where o.tenant_id = p_tenant_id and o.kind = 'delete' and o.state <> 'cancelled'
          and (o.cursor->>'phase' not in ('check', 'retain', 'documents', 'objects')
               or o.cursor->>'filesRemoved' is not null))
$fn$;

create or replace function platform_api.settling_tenants(
  p_database_id pg_catalog.text,
  p_after pg_catalog.uuid,
  p_lim pg_catalog.int4
) returns setof pg_catalog.uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_lim is null or p_lim < 1 or p_lim > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
    select t.id from platform.tenants t
     where t.database_id = p_database_id
       and t.status = 'closed'
       and t.id > coalesce(p_after, '00000000-0000-0000-0000-000000000000'::pg_catalog.uuid)
       and not exists (
         select 1 from platform.tenant_operations o
          where o.tenant_id = t.id and o.kind = 'delete' and o.state <> 'cancelled'
            and (o.cursor->>'phase' not in ('check', 'retain', 'documents', 'objects')
                 or o.cursor->>'filesRemoved' is not null))
     order by t.id
     limit p_lim;
end
$fn$;

create or replace function platform.billing_deletion_begun(p_tenant_id pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from platform.tenant_operations o
     where o.tenant_id = p_tenant_id
       and coalesce(o.kind = 'delete' and o.state <> 'cancelled'
             and (o.cursor->>'removalStartedAt' is not null
                  or o.cursor->>'phase' not in ('check', 'retain', 'documents', 'objects')
                  or o.cursor->>'filesRemoved' is not null), false))
$fn$;
