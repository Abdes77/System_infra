-- The read-only stage (docs/design/part-01.md 2.5 and 3.1, item 1.8, decision 019,
-- docs/REQUIREMENTS.md section 9). A workspace whose payment failed is first `past_due`, then
-- `restricted` (it reads, searches and exports but changes nothing), then `shut`. The API enforces
-- the stage in one place (packages/server/src/middleware/rpc.ts). `platform_api.tenant_runtime`
-- and its `locked` column are not touched.

-- Staff overrides of the shut date: `shut_days` after the start of the overdue payment (a
-- constant default, so no table rewrite), or `shut_until` directly.
alter table platform.tenant_overrides
  add column shut_days integer not null default 30,
  add column shut_until timestamptz;

-- The stage of one tenant and its two dates:
--   restricted_at = coalesce(grace_until, past_due_since + grace_days days)
--   shut_at       = coalesce(shut_until, restricted_at + greatest(shut_days - grace_days, 0) days)
-- with the defaults 14 and 30 for a tenant without overrides. `ok` without `past_due_since` (both
-- dates null), `past_due` before `restricted_at`, `restricted` before `shut_at`, then `shut`. The
-- days are added as `interval '1 day'`, the way `tenant_runtime` computes today's lock, so
-- `restricted_at` is that lock date. `TENANT_NOT_FOUND` for an unknown tenant. It reveals only
-- the stage and the two dates (docs/design/part-01.md section 5). `pg_temp` comes last in the
-- search_path, so no temporary object of the caller can shadow a name (see 0120).
create function platform_api.billing_stage(p_tenant_id uuid)
returns table (stage text, restricted_at timestamptz, shut_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_since timestamptz;
  v_grace_days integer;
  v_grace_until timestamptz;
  v_shut_days integer;
  v_shut_until timestamptz;
  v_restricted timestamptz;
  v_shut timestamptz;
begin
  select b.past_due_since, coalesce(o.grace_days, 14), o.grace_until,
         coalesce(o.shut_days, 30), o.shut_until
    into v_since, v_grace_days, v_grace_until, v_shut_days, v_shut_until
    from platform.tenants t
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_billing b on b.tenant_id = t.id
   where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if v_since is null then
    return query select 'ok'::text, null::timestamptz, null::timestamptz;
    return;
  end if;
  v_restricted := coalesce(v_grace_until, v_since + v_grace_days * interval '1 day');
  v_shut := coalesce(v_shut_until,
                     v_restricted + greatest(v_shut_days - v_grace_days, 0) * interval '1 day');
  return query select
    case when now() < v_restricted then 'past_due'
         when now() < v_shut then 'restricted'
         else 'shut' end,
    v_restricted,
    v_shut;
end
$fn$;

-- erp_admin holds EXECUTE through the default privileges of 0001; both roles are named here.
grant execute on function platform_api.billing_stage(uuid) to erp_client, erp_admin;
