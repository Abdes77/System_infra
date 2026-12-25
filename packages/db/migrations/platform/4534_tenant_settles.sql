-- A closed workspace settles its payments until its deletion began to remove rows (TWS9-F1,
-- autobuild/specs/TWS9F1/SPEC.md Q45.913, Q45.914). erp_client may not read
-- `platform.tenant_operations`; it asks through these two functions, which answer one yes or no,
-- and ids: nothing of the deletion itself (docs/HOWTO.md, "How to add a definer function").
--
-- "Began" is the condition of `removalBegunSql` (packages/server-admin/src/lifecycle/operations.ts):
-- a deletion that was not cancelled and carries the mark of its line, or, one of a release before
-- the mark, whose phase or count of files says so. It holds when that deletion failed too: the
-- tenant's database takes no write any more. The test that holds the two together:
-- packages/server-admin/test/lifecycle/settles.test.ts.

-- Whether rows of the tenant may still be written: it exists, and no deletion of it began to remove
-- them. Its status is the caller's question (`tenant_runtime`), asked before: a tenant opened again
-- between the two answers true here. Unknown or null: false.
create function platform_api.tenant_settles(p_tenant_id pg_catalog.uuid)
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
          and (o.cursor->>'removalStartedAt' is not null
               or o.cursor->>'phase' in ('purge', 'platform')
               or o.cursor->>'filesRemoved' is not null))
$fn$;

-- The closed tenants of one database for which `tenant_settles` is true, as `database_tenants`
-- (3022) names the active ones: ids greater than `p_after`, ascending, at most `p_lim`;
-- `INVALID_LIMIT` outside 1 to 1000 and for null. For the schedules of jobs that settle.
create function platform_api.settling_tenants(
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
            and (o.cursor->>'removalStartedAt' is not null
                 or o.cursor->>'phase' in ('purge', 'platform')
                 or o.cursor->>'filesRemoved' is not null))
     order by t.id
     limit p_lim;
end
$fn$;

revoke all on function platform_api.tenant_settles(pg_catalog.uuid) from public;
revoke all on function
  platform_api.settling_tenants(pg_catalog.text, pg_catalog.uuid, pg_catalog.int4) from public;
grant execute on function platform_api.tenant_settles(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function
  platform_api.settling_tenants(pg_catalog.text, pg_catalog.uuid, pg_catalog.int4)
  to erp_client, erp_admin;
