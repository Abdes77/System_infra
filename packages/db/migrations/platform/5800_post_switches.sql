-- Where posting on social networks is switched off (track TPO1, docs/design/part-58.md section 4,
-- D26): for all, for one network, or for one tenant. The owner's staff write the table directly
-- (erp_admin gets the table verbs through the default privileges of 0001). erp_client holds no
-- right on it and asks `platform_api.post_switch`, one yes or no. `tenant_id` has no foreign key
-- (as `platform.experiment_switches`): the deletion of a tenant removes its row
-- (packages/server-admin/src/lifecycle/delete.ts).
create table platform.post_switches (
  scope text primary key,
  tenant_id uuid,
  off boolean not null,
  reason text not null,
  set_by uuid not null,
  at timestamptz not null default now(),
  -- The closed list of networks (`NETWORKS`, packages/posts/src/rules.ts): a misspelled one would
  -- switch nothing while staff believe that it is off.
  constraint post_switches_scope_check check (
    scope in (
      'all', 'network:facebook', 'network:instagram', 'network:linkedin',
      'network:google_business', 'network:tiktok', 'network:x', 'network:youtube'
    )
    or scope ~ '^tenant:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  ),
  -- A row of one tenant that names another would go with the deletion of that other tenant, and the
  -- first would post again.
  constraint post_switches_tenant_check check (
    case when scope like 'tenant:%'
      then tenant_id is not null and scope = 'tenant:' || tenant_id::text
      else tenant_id is null
    end
  ),
  constraint post_switches_reason_len check (char_length(reason) between 3 and 500)
);

-- Whether posting is switched off (true: off) for this tenant on this network: never which switch,
-- why or by whom. It answers "off" when it cannot tell: for a null tenant, a null network and a
-- network outside the list. It trusts the caller with the tenant id (docs/contracts/tenancy.md §3).
create function platform_api.post_switch(p_tenant pg_catalog.uuid, p_network pg_catalog.text)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p_tenant is null
      or p_network is null
      or p_network not in (
        'facebook', 'instagram', 'linkedin', 'google_business', 'tiktok', 'x', 'youtube'
      )
      or exists (
        select 1 from platform.post_switches s
         where s.off
           and s.scope in ('all', 'network:' || p_network, 'tenant:' || p_tenant::pg_catalog.text)
      )
$fn$;

-- The client role only: the default privileges of 0001 gave erp_admin the function, and staff read
-- the table.
revoke all on function platform_api.post_switch(pg_catalog.uuid, pg_catalog.text)
  from public, erp_admin;
grant execute on function platform_api.post_switch(pg_catalog.uuid, pg_catalog.text) to erp_client;
