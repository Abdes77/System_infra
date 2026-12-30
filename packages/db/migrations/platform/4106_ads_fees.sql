-- The advertising fee of a plan (track TADY, autobuild/SPEC.md Q41.502), in basis points of the
-- advertising budget. A plan without a row has no fee set, which is not the same as a fee of 0.
-- Staff write the table through erp_admin (the default privileges of 0001); erp_client holds no
-- privilege on it and reads one plan's fee through `platform_api.ads_fee_of`. It writes no staff
-- permission: 3901 and 4101 wrote `advertising.read`, and `owner` holds `advertising.money` by
-- definition. Running the file twice changes nothing.
create table if not exists platform.ads_fees (
  plan_key text not null references platform.plans (key),
  fee_bp int not null,
  set_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_key),
  constraint ads_fees_fee_bp_check check (fee_bp between 0 and 10000)
);

-- The fee of one plan; null when none is set or the plan is unknown. Platform data of no tenant,
-- read by the plan key the server takes from the tenant runtime it holds.
create or replace function platform_api.ads_fee_of(p_plan_key pg_catalog.text)
returns pg_catalog.int4
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select f.fee_bp from platform.ads_fees f where f.plan_key = p_plan_key
$fn$;

revoke all on function platform_api.ads_fee_of(pg_catalog.text) from public;
grant execute on function platform_api.ads_fee_of(pg_catalog.text) to erp_client, erp_admin;
