-- A repair of 4030 by the independent review (TIMPL1S06): `platform_api.intake_profile_offer` also
-- refuses the 1,001st offer a workspace ever made. An offer that was withdrawn or rejected leaves a
-- row without text, which must stay (the same offer, sent again, is not taken), so a workspace that
-- offers and withdraws in a loop would fill the shared table for ever. Everything else is as in
-- 4030, whose comment says why each check comes where it does. Remembered withdrawals have their own
-- limit in `intake_profile_withdraw`.
create or replace function platform_api.intake_profile_offer(
  p_tenant_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid,
  p_offered_by pg_catalog.uuid,
  p_signatures pg_catalog.text[],
  p_body pg_catalog.jsonb,
  p_unfamiliar pg_catalog.text[]
)
returns pg_catalog.void
language plpgsql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_made pg_catalog.int8;
  v_open pg_catalog.int8;
begin
  if p_tenant_id is null or p_offer_id is null or p_offered_by is null or p_body is null
     or not platform.intake_signatures_ok(p_signatures)
     or not platform.intake_headers_ok(p_unfamiliar)
     or jsonb_typeof(p_body) <> 'object'
     or octet_length(p_body::pg_catalog.text) > 65536 then
    raise exception 'INVALID_OFFER';
  end if;
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if exists (select 1 from platform.intake_profile_offers o where o.id = p_offer_id) then
    return;
  end if;
  select count(*), count(*) filter (where o.state = 'offered') into v_made, v_open
    from platform.intake_profile_offers o
   where o.tenant_id = p_tenant_id and o.offered_by is not null;
  if v_open >= 50 or v_made >= 1000 then
    raise exception 'TOO_MANY_OFFERS';
  end if;
  insert into platform.intake_profile_offers
    (id, tenant_id, offered_by, offered_at, state, signatures, body, unfamiliar)
  values
    (p_offer_id, p_tenant_id, p_offered_by, now(), 'offered', p_signatures, p_body, p_unfamiliar)
  on conflict (id) do nothing;
end
$fn$;

revoke all on function platform_api.intake_profile_offer(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text[], pg_catalog.jsonb,
  pg_catalog.text[]) from public;
grant execute on function platform_api.intake_profile_offer(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text[], pg_catalog.jsonb,
  pg_catalog.text[]) to erp_client, erp_admin;
