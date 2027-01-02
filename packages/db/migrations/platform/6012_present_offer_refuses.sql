-- `tenant_present_offer` (4203) refuses a company that does not exist, every time (chain F, keeper 80).
-- Additive: one body is replaced; its name, arguments, owner, rights and every answer for a company that
-- exists are what they were. The file can run twice.
--
-- It left the refusal to `billing_state`, beside two inner joins. PostgreSQL may read the tables of inner joins
-- in any order: when it read `tenant_billing` first and found no row, `billing_state` was never called, and the
-- answer was null, as for a company without an offer. Which order it takes follows from its statistics, so
-- the same call answered one thing now and another later. Nothing of another company was ever told.
--
-- Now `billing_state` stands before left joins, as in `tenant_offer_kinds` (4201): its rows are kept whatever
-- the tables hold, so it is read in every order.
create or replace function platform_api.tenant_present_offer(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select case when o.id is not null then jsonb_build_object(
           'title', o.title,
           'description', o.description,
           'days', o.days,
           'recordTypes', to_jsonb(o.record_types)) end
    from platform_api.billing_state(p_tenant_id) s
    left join platform.tenant_billing b on b.tenant_id = p_tenant_id and s.trial_limits is not null
    left join platform.trial_offers o on o.id = b.trial_offer_id
$fn$;

revoke all on function platform_api.tenant_present_offer(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_present_offer(pg_catalog.uuid) to erp_client, erp_admin;
