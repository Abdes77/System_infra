-- Scripts (track T19A, docs/design/part-19.md 2.10 and 3.1): the two functions through which the
-- tenant side reads what it needs of a script. Neither selects `source` or `compiled`, so no code
-- leaves the platform this way. erp_client holds no privilege on the `platform.script*` tables
-- (migration 1900) and reaches them only through these functions (docs/HOWTO.md, "How to add a
-- definer function": pg_temp last, every type schema-qualified, granted by name). Both trust the
-- caller with the tenant id (docs/contracts/tenancy.md §3): the server always passes the host's
-- tenant (design section 5 case 9).
--
-- The version members are those of the script's `active` version only (null when it has none).
-- `deployed_as` names the sandbox copy of that version, and only while a deployment of it is live
-- (`removed_at is null`). `blocked` is the tenant's script switch; `killed` the script's own stop.

-- The run target of one script of the tenant: by id when `p_script_id` is not null, else by key.
-- Another tenant's script, an unknown one, or neither id nor key: no row.
create function platform_api.script_run_target(
  p_tenant_id pg_catalog.uuid,
  p_script_id pg_catalog.uuid,
  p_key pg_catalog.text
)
returns table (
  script_id pg_catalog.uuid,
  key pg_catalog.text,
  name pg_catalog.text,
  version_id pg_catalog.uuid,
  number pg_catalog.int4,
  deployed_as pg_catalog.text,
  role_id pg_catalog.uuid,
  role_key pg_catalog.text,
  role_hash pg_catalog.text,
  connections pg_catalog.jsonb,
  limits pg_catalog.jsonb,
  killed pg_catalog.bool,
  blocked pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.id, s.key, s.name,
         v.id, v.number,
         case
           when v.id is not null and exists (
             select 1 from platform.script_deployments d
              where d.version_id = v.id and d.tenant_id = s.tenant_id and d.removed_at is null
           )
           then 'erp-s-' || replace(v.id::pg_catalog.text, '-', '')
         end,
         v.role_id, v.role_key, v.role_hash, v.connections, v.limits,
         s.killed_at is not null,
         coalesce(p.blocked, false)
    from platform.scripts s
    left join lateral (
      select x.id, x.number, x.role_id, x.role_key, x.role_hash, x.connections, x.limits
        from platform.script_versions x
       where x.script_id = s.id and x.tenant_id = s.tenant_id and x.state = 'active'
       order by x.number desc
       limit 1
    ) v on true
    left join platform.script_tenant_policy p on p.tenant_id = s.tenant_id
   where s.tenant_id = p_tenant_id
     and case when p_script_id is not null then s.id = p_script_id else s.key = p_key end
$fn$;

-- Every script of the tenant that has or had an active version (`activated_at` set), by key.
-- `hosts` are the `host` members of the active version's connections, in their order.
create function platform_api.scripts_of_tenant(p_tenant_id pg_catalog.uuid)
returns table (
  key pg_catalog.text,
  name pg_catalog.text,
  purpose pg_catalog.text,
  role_key pg_catalog.text,
  hosts pg_catalog.text[],
  number pg_catalog.int4,
  approval pg_catalog.text,
  activated_at pg_catalog.timestamptz,
  killed pg_catalog.bool,
  blocked pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.key, s.name, s.purpose, v.role_key,
         array(
           select (v.connections -> i) ->> 'host'
             from generate_series(
                    0,
                    case when jsonb_typeof(v.connections) = 'array'
                         then jsonb_array_length(v.connections) else 0 end - 1
                  ) i
            where (v.connections -> i) ->> 'host' is not null
            order by i
         ),
         v.number, v.approval, v.activated_at,
         s.killed_at is not null,
         coalesce(p.blocked, false)
    from platform.scripts s
    left join lateral (
      select x.number, x.role_key, x.connections, x.approval, x.activated_at
        from platform.script_versions x
       where x.script_id = s.id and x.tenant_id = s.tenant_id and x.state = 'active'
       order by x.number desc
       limit 1
    ) v on true
    left join platform.script_tenant_policy p on p.tenant_id = s.tenant_id
   where s.tenant_id = p_tenant_id
     and exists (
       select 1 from platform.script_versions o
        where o.script_id = s.id and o.tenant_id = s.tenant_id
          and (o.state = 'active' or o.activated_at is not null)
     )
   order by s.key
$fn$;

revoke all on function platform_api.script_run_target(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text
) from public;
revoke all on function platform_api.scripts_of_tenant(pg_catalog.uuid) from public;
grant execute on function platform_api.script_run_target(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.scripts_of_tenant(pg_catalog.uuid) to erp_client, erp_admin;
