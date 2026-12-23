-- Trial offers at signup, and the trial with card (docs/design/part-06.md 2.15 and 3.3 block
-- `0642`, track T06B, step T06BS06, requirements Q6.36 and the card part of Q6.38).
--
-- 1. `trial_offer_resolve`: the offer a signup gets, in this order: the campaign of the code, the
--    prospect offer of the address, the plan's offer. No row: no trial.
-- 2. `signup_set_offer`: stores the offer on a started signup after checking it again. It takes the
--    place of the design's change of `signup_create`'s signature (docs/DECISIONS.md, "T06B plan"),
--    so `signup_create`, `signup_create_staff` and `platform.signup_insert` stay as they are.
-- 3. `provision_tenant` (newest body: 0126), still for a `paid` signup only: when the signup's
--    offer needs a card it also sets `tenant_billing.trial_offer_id`, writes the `trial_uses` row
--    and adds 1 to the offer's `uses`, once (a provisioned signup returns before, as today). A
--    card-less offer on a paid signup (a refused trial that went on as a paid one) uses up nothing.
-- 4. `auth_subscription_save` (newest body: 0126): `trial_start` and `trial_end` become writable,
--    so rule 4 of `billing_state` reads Stripe's trial end; a call that does not name one keeps the
--    stored value. Nothing else changes: `plan` is still not updated on conflict.
--
-- Every function: security definer, `pg_temp` last in its search_path, every table and type
-- named with its schema, its grants repeated by name.

-- 1. The first active offer, not past `valid_until`, with uses left, for the plan.
create or replace function platform_api.trial_offer_resolve(
  p_plan_key pg_catalog.text,
  p_code pg_catalog.text,
  p_email pg_catalog.text
) returns table (
  id pg_catalog.uuid,
  days pg_catalog.int4,
  card_required pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select o.id, o.days, o.card_required
    from platform.trial_offers o
   where o.plan_key = p_plan_key
     and o.status = 'active'
     and (o.valid_until is null or o.valid_until > now())
     and (o.max_uses is null or o.uses < o.max_uses)
     and ((o.scope = 'campaign' and p_code is not null and o.code = lower(p_code))
          or (o.scope = 'prospect' and o.email = lower(p_email))
          or o.scope = 'plan')
   order by case o.scope when 'campaign' then 0 when 'prospect' then 1 else 2 end,
            o.created_at desc, o.id
   limit 1
$$;

revoke all on function platform_api.trial_offer_resolve(pg_catalog.text, pg_catalog.text, pg_catalog.text)
  from public;
grant execute on function platform_api.trial_offer_resolve(pg_catalog.text, pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;

-- 2. The offer of a started signup, checked again: active, in time, uses left, for the signup's
--    plan and, for a prospect offer, for the signup's address.
create or replace function platform_api.signup_set_offer(
  p_signup_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid
) returns setof platform.signups
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_signup platform.signups;
  v_offer platform.trial_offers;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status <> 'started' then
    raise exception 'SIGNUP_NOT_STARTED';
  end if;
  select * into v_offer from platform.trial_offers o where o.id = p_offer_id;
  if not found
     or v_offer.status <> 'active'
     or (v_offer.valid_until is not null and v_offer.valid_until <= now())
     or (v_offer.max_uses is not null and v_offer.uses >= v_offer.max_uses)
     or v_offer.plan_key <> v_signup.plan_key
     or (v_offer.scope = 'prospect' and v_offer.email <> lower(v_signup.email)) then
    raise exception 'OFFER_NOT_VALID';
  end if;
  update platform.signups s set trial_offer_id = p_offer_id where s.id = p_signup_id;
  return query select * from platform.signups s where s.id = p_signup_id;
end;
$$;

revoke all on function platform_api.signup_set_offer(pg_catalog.uuid, pg_catalog.uuid) from public;
grant execute on function platform_api.signup_set_offer(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;

-- 3. Provisioning: 0126's body, plus the card offer of the signup.
create or replace function platform_api.provision_tenant(
  p_signup_id pg_catalog.uuid,
  p_tenant_id pg_catalog.uuid,
  p_owner_user_id pg_catalog.uuid,
  p_hostname pg_catalog.text
) returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_signup platform.signups;
  v_region pg_catalog.text;
  v_constraint pg_catalog.text;
  v_card_offer pg_catalog.uuid;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status <> 'paid' then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if platform.subdomain_reserved(v_signup.subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = v_signup.subdomain) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_hostname is null or p_hostname <> lower(p_hostname)
     or left(p_hostname, length(v_signup.subdomain) + 1) <> v_signup.subdomain || '.' then
    raise exception 'INVALID_HOSTNAME';
  end if;

  -- Only an offer that needs a card is a trial of a paid signup (Stripe's trial period); a
  -- card-less offer on a paid signup is a refused trial that went on as a paid one.
  select o.id into v_card_offer
    from platform.trial_offers o
   where o.id = v_signup.trial_offer_id and o.card_required
     for update;

  select d.region into v_region from platform.databases d where d.id = 'main';
  begin
    insert into platform.tenants
      (id, name, subdomain, status, region, database_id, plan_key, created_at)
    values
      (p_tenant_id, v_signup.company_name, v_signup.subdomain, 'active', v_region, 'main',
       v_signup.plan_key, now());
    insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
    values (p_hostname, p_tenant_id, 'subdomain', 'active', now());
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'tenants_pkey' then
      raise;
    end if;
    raise exception 'SUBDOMAIN_TAKEN';
  end;
  insert into platform.tenant_billing (tenant_id, billing_user_id, trial_offer_id, updated_at)
  values (p_tenant_id, p_owner_user_id, v_card_offer, now());
  if v_card_offer is not null then
    insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, tenant_id)
    values (gen_random_uuid(), v_card_offer,
            encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex'), null, true,
            p_tenant_id);
    update platform.trial_offers o set uses = o.uses + 1 where o.id = v_card_offer;
  end if;
  update platform.signups s set status = 'provisioned', tenant_id = p_tenant_id
   where s.id = p_signup_id;
  update platform.funnel_events f set tenant_id = p_tenant_id
   where f.signup_id = p_signup_id and f.tenant_id is null;
  return p_tenant_id;
end;
$$;

revoke all on function platform_api.provision_tenant(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;
grant execute on function platform_api.provision_tenant(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- 4. The upsert of a Stripe subscription: 0126's body, plus `trial_start` and `trial_end`.
create or replace function platform_api.auth_subscription_save(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $$
declare
  v_column pg_catalog.text;
  v_saved pg_catalog.jsonb;
  v_reference pg_catalog.uuid;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'plan', 'reference_id', 'stripe_subscription_id',
                         'stripe_customer_id', 'status', 'seats', 'period_start', 'period_end',
                         'trial_start', 'trial_end',
                         'cancel_at_period_end', 'canceled_at', 'ended_at', 'billing_interval'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  if p_row is null or coalesce(p_row ->> 'stripe_subscription_id', '') in ('', '%') then
    return;
  end if;
  insert into auth.subscription as s
    (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats,
     period_start, period_end, trial_start, trial_end, cancel_at_period_end, canceled_at,
     ended_at, billing_interval)
  select r.id, r.plan, r.reference_id, r.stripe_subscription_id, r.stripe_customer_id,
         coalesce(r.status, 'incomplete'), r.seats, r.period_start, r.period_end,
         r.trial_start, r.trial_end,
         coalesce(r.cancel_at_period_end, false), r.canceled_at, r.ended_at, r.billing_interval
    from jsonb_populate_record(null::auth.subscription, p_row) r
  on conflict (stripe_subscription_id) do update set
    stripe_customer_id = coalesce(excluded.stripe_customer_id, s.stripe_customer_id),
    status = excluded.status,
    seats = excluded.seats,
    period_start = excluded.period_start,
    period_end = excluded.period_end,
    -- Named in the call: Stripe's value (null included); not named: the stored one stays.
    trial_start = case when p_row ? 'trial_start' then excluded.trial_start else s.trial_start end,
    trial_end = case when p_row ? 'trial_end' then excluded.trial_end else s.trial_end end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    canceled_at = excluded.canceled_at,
    ended_at = excluded.ended_at,
    billing_interval = excluded.billing_interval
  where s.reference_id = excluded.reference_id
  returning to_jsonb(s), s.reference_id into v_saved, v_reference;
  if v_saved is null then
    return;
  end if;
  if coalesce(p_row ->> 'stripe_customer_id', '') <> '' then
    update auth.organization as o set stripe_customer_id = p_row ->> 'stripe_customer_id'
     where o.id = v_reference and o.stripe_customer_id is null;
  end if;
  return next v_saved;
end;
$$;

revoke all on function platform_api.auth_subscription_save(pg_catalog.jsonb) from public;
grant execute on function platform_api.auth_subscription_save(pg_catalog.jsonb)
  to erp_client, erp_admin;
