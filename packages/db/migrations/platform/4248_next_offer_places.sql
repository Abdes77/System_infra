-- The next offer a company is shown counts the places that are held (track TOF3, joined with TOF1S09b).
--
-- `tenant_next_offer` (4203) says what `tenant_take_offer` would give, and that function counts the places
-- held by open payment pages and by paid signups since 4242. Here the first one counts them as well, by
-- the same function, so that no company is shown an offer whose last place is held and then refused it.
-- The body is the one of 4203 with that one condition changed; name, arguments, answer and grants are as
-- they were. Whoever changes a rule in one of the two changes it in the other.

create or replace function platform_api.tenant_next_offer(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant platform.tenants;
  v_billing platform.tenant_billing;
  v_present platform.trial_offers;
  v_next platform.trial_offers;
  v_state pg_catalog.text;
  v_email_hash pg_catalog.text;
begin
  select * into v_tenant from platform.tenants t where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if exists (select 1 from auth.subscription s
              where s.reference_id = p_tenant_id
                and s.status not in ('incomplete', 'incomplete_expired', 'paused')) then
    return null;
  end if;
  select * into v_billing from platform.tenant_billing b where b.tenant_id = p_tenant_id;
  select * into v_present from platform.trial_offers o where o.id = v_billing.trial_offer_id;
  if v_present.next_family is null then
    return null;
  end if;
  select s.state into v_state from platform_api.billing_state(p_tenant_id) s;
  if v_tenant.status <> 'active' or not coalesce(
       v_state = 'trialing'
       or (v_state = 'restricted'
           and v_billing.trial_ends_at is not null and v_billing.past_due_since is null)
       or (v_state = 'active' and not v_present.card_required and v_present.days is null), false) then
    return null;
  end if;
  select u.email_hash into v_email_hash from platform.trial_uses u
   where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1;
  if v_email_hash is null then
    return null;
  end if;

  -- An offer that follows itself is the one the company is on: nothing to take.
  select * into v_next from platform.trial_offers o
   where o.family = v_present.next_family and o.offered and o.status = 'active'
     and o.id <> v_present.id and not o.card_required
     and (o.valid_until is null or o.valid_until > now())
     and (o.max_uses is null or platform.offer_places_left(o.family, null, null) > 0)
     and exists (select 1 from platform.plans p where p.key = o.plan_key and p.status = 'active');
  if not found then
    return null;
  end if;
  if v_next.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_next.family, p_tenant_id)
       >= v_next.per_person then
      return null;
    end if;
  elsif exists (
      select 1 from platform.trial_uses u
        join platform.trial_offers o on o.id = u.offer_id
       where u.tenant_id = p_tenant_id and o.family = v_next.family and not u.no_end)
     or (v_next.scope <> 'prospect' and exists (
      select 1 from platform.trial_uses u
       where u.email_hash = v_email_hash and not u.card_required and not u.no_end
         and u.tenant_id is distinct from p_tenant_id)) then
    return null;
  end if;

  return (
    select jsonb_build_object(
             'id', v_next.id,
             'planKey', v_next.plan_key,
             'title', v_next.title,
             'description', v_next.description,
             'days', v_next.days,
             'recordTypes', to_jsonb(v_next.record_types),
             'featuresOff', to_jsonb(v_next.features_off),
             'limits', v_next.limits,
             'features', (
               select coalesce(jsonb_agg(k.key order by k.key collate "C"), jsonb_build_array())
                 from (select pf.feature_key as key
                         from platform.plan_features pf
                        where pf.plan_key = p.key
                          and coalesce(g.features -> pf.feature_key, 'null'::pg_catalog.jsonb)
                              <> 'false'::pg_catalog.jsonb
                       union
                       select e.key
                         from jsonb_each(coalesce(g.features, jsonb_build_object())) e
                        where e.value = 'true'::pg_catalog.jsonb) k),
             'planLimits', coalesce(p.limits, jsonb_build_object())
                           || coalesce(g.limits, jsonb_build_object()))
      from platform.plans p
      left join platform.tenant_overrides g on g.tenant_id = p_tenant_id
     where p.key = v_next.plan_key);
end;
$fn$;

revoke all on function platform_api.tenant_next_offer(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_next_offer(pg_catalog.uuid) to erp_client, erp_admin;
