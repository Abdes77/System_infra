-- Going on with the next offer (track TOF1, step TOF1S09b, docs/design/part-42.md 4.3, requirement
-- Q42.109). Additive: three reads, and nothing of before is replaced.
--
-- `tenant_next_offer` says which offer a company could go on with now, by the rules of
-- `tenant_take_offer` (4201), one after the other and in its order, so that what a page shows is what the
-- function gives. Whoever changes a rule in one changes it in the other;
-- packages/db/test/platform/next-offer.test.ts asks both for every refusal. Two things they do not decide:
-- how many people are in the company, which the caller counts for both, and whether a payment is on its
-- way, which only the payment service knows. It takes no lock: the answer may be old when it is used, and
-- `tenant_take_offer` decides again.
--
-- `tenant_offer_change` says how the company came to its present offer when it went on with one, for the
-- row of the audit log that is written after the change stands.
--
-- `tenant_present_offer` says what the offer in force is called and which kinds it is limited to.
--
-- All are security definer with `pg_temp` last in the search_path, name every table with its schema, and
-- are executable by name only.

-- Null when there is none, or none that may be taken. Otherwise:
--   id, planKey, title, description, days (null: no end), recordTypes (null: all)
--   featuresOff, limits  what the offer leaves out and its own limits, as they are stored
--   features, planLimits the features and limits of its plan with what staff gave this company, put
--                        together as `tenant_runtime` does; the offer is not yet laid over them
create function platform_api.tenant_next_offer(p_tenant_id pg_catalog.uuid)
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
     and (o.max_uses is null or o.uses < o.max_uses)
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

-- Null when the company has the offer it signed up with, or none. Otherwise:
--   offerId, planKey  the version it went on with, and the plan of that version
--   at                when, in the words of the database, the same in every answer
--   beforeOfferId, beforePlanKey  the version it was on before, and the plan of that one
create function platform_api.tenant_offer_change(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
           'offerId', o.id,
           'planKey', o.plan_key,
           'at', to_jsonb(b.offer_taken_at at time zone 'UTC'),
           'beforeOfferId', w.id,
           'beforePlanKey', w.plan_key)
    from platform.tenant_billing b
    join platform.trial_offers o on o.id = b.trial_offer_id
    left join lateral (
      select f.id, f.plan_key
        from platform.trial_uses u
        join platform.trial_offers f on f.id = u.offer_id
       where u.tenant_id = b.tenant_id and u.created_at < b.offer_taken_at
       order by u.created_at desc, u.id desc
       limit 1) w on true
   where b.tenant_id = p_tenant_id and b.offer_taken_at is not null
$fn$;

revoke all on function platform_api.tenant_offer_change(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_offer_change(pg_catalog.uuid) to erp_client, erp_admin;

-- What the offer in force is called, for the page of the company: null when none is in force, by the same
-- reading as `tenant_offer_kinds` (4201). Otherwise:
--   title, description  language maps, null when staff wrote none
--   days                null: it has no end
--   recordTypes         null: all
create function platform_api.tenant_present_offer(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
           'title', o.title,
           'description', o.description,
           'days', o.days,
           'recordTypes', to_jsonb(o.record_types))
    from platform_api.billing_state(p_tenant_id) s
    join platform.tenant_billing b on b.tenant_id = p_tenant_id and s.trial_limits is not null
    join platform.trial_offers o on o.id = b.trial_offer_id
$fn$;

revoke all on function platform_api.tenant_present_offer(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_present_offer(pg_catalog.uuid) to erp_client, erp_admin;
