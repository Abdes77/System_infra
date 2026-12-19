-- The trial without card at signup (docs/design/part-06.md 2.15, 3.3 block `0643`, 4.3 and 6;
-- track T06B, step T06BS07a, the database half of requirement Q6.37).
--
-- 1. `signup_mark_trial`: a started signup whose offer needs no card becomes a `trial` once its
--    address was proven (the six-digit code of `signup.verify`, T06BS07b), under the abuse rules:
--    one card-less trial per address ever (a prospect offer excepted), at most 3 card-less trials
--    from one network address in 24 hours, and the offer still active, in time and with uses
--    left. A refusal answers false and changes nothing; the server then goes on to Checkout.
-- 2. `provision_tenant` (newest body: 0642) accepts a `paid` or a `trial` signup. For a `trial`
--    it sets `tenant_billing.trial_ends_at` and `trial_offer_id` and fills the tenant id into the
--    signup's card-less `trial_uses` row; the card-offer branch of 0642 stays as it was.
-- 3. The funnel events `trial_started` and `trial_refused`: the check of `funnel_events` and
--    `funnel_track` (newest body: 0090) accept them.
--
-- Every function: security definer, `pg_temp` last in its search_path, every table and type
-- named with its schema, its grants repeated by name.

-- 1. A proven started signup with a card-less offer becomes a trial, once.
create or replace function platform_api.signup_mark_trial(
  p_signup_id pg_catalog.uuid,
  p_ip_hash pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_signup platform.signups;
  v_offer platform.trial_offers;
  v_email_hash pg_catalog.text;
  v_from_ip pg_catalog.int8;
begin
  -- The signup row first: of two concurrent calls the second waits and then sees `trial`.
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found or v_signup.status <> 'started' or v_signup.trial_offer_id is null then
    return false;
  end if;
  if p_ip_hash is null or p_ip_hash = '' then
    return false;
  end if;
  -- The offer row next: its `uses` are counted against `max_uses` one signup at a time.
  select * into v_offer from platform.trial_offers o
   where o.id = v_signup.trial_offer_id
     for update;
  if not found
     or v_offer.card_required
     or v_offer.status <> 'active'
     or (v_offer.valid_until is not null and v_offer.valid_until <= now())
     or (v_offer.max_uses is not null and v_offer.uses >= v_offer.max_uses) then
    return false;
  end if;
  v_email_hash := encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex');
  -- One address and one network address at a time, whatever the offer, so two signups of one
  -- address (or network address) through two offers cannot both pass the counts below.
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:email:' || v_email_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:ip:' || p_ip_hash, 0));
  if v_offer.scope <> 'prospect' and exists (
    select 1 from platform.trial_uses u
     where u.email_hash = v_email_hash and not u.card_required
  ) then
    return false;
  end if;
  select count(*) into v_from_ip from platform.trial_uses u
   where u.ip_hash = p_ip_hash
     and not u.card_required
     and u.created_at > now() - '24 hours'::pg_catalog.interval;
  if v_from_ip >= 3 then
    return false;
  end if;
  insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, tenant_id)
  values (gen_random_uuid(), v_offer.id, v_email_hash, p_ip_hash, false, null);
  update platform.trial_offers o set uses = o.uses + 1 where o.id = v_offer.id;
  update platform.signups s set status = 'trial' where s.id = p_signup_id;
  return true;
end;
$$;

revoke all on function platform_api.signup_mark_trial(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.signup_mark_trial(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- 2. Provisioning: 0642's body, for a `paid` or a `trial` signup.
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
  v_trial_offer pg_catalog.uuid;
  v_trial_days pg_catalog.int4;
  v_email_hash pg_catalog.text;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status not in ('paid', 'trial') then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if v_signup.status = 'trial' then
    -- A trial without card: its offer is the card-less one `signup_mark_trial` counted.
    select o.id, o.days into v_trial_offer, v_trial_days
      from platform.trial_offers o
     where o.id = v_signup.trial_offer_id and not o.card_required;
    if v_trial_offer is null then
      raise exception 'SIGNUP_NOT_PAID';
    end if;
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
  if v_signup.status = 'paid' then
    select o.id into v_card_offer
      from platform.trial_offers o
     where o.id = v_signup.trial_offer_id and o.card_required
       for update;
  end if;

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
  v_email_hash := encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex');
  if v_trial_offer is not null then
    insert into platform.tenant_billing
      (tenant_id, billing_user_id, trial_offer_id, trial_ends_at, updated_at)
    values (p_tenant_id, p_owner_user_id, v_trial_offer,
            now() + pg_catalog.make_interval(days => v_trial_days), now());
    -- The signup's card-less use: the newest of its offer and address without a tenant.
    update platform.trial_uses u set tenant_id = p_tenant_id
     where u.id = (select n.id from platform.trial_uses n
                    where n.offer_id = v_trial_offer
                      and n.email_hash = v_email_hash
                      and not n.card_required
                      and n.tenant_id is null
                    order by n.created_at desc, n.id desc
                    limit 1);
  else
    insert into platform.tenant_billing (tenant_id, billing_user_id, trial_offer_id, updated_at)
    values (p_tenant_id, p_owner_user_id, v_card_offer, now());
  end if;
  if v_card_offer is not null then
    insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, tenant_id)
    values (gen_random_uuid(), v_card_offer, v_email_hash, null, true, p_tenant_id);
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

-- 3. The funnel events of the trial without card (design 4.3).
alter table platform.funnel_events drop constraint funnel_events_event_check;
alter table platform.funnel_events
  add constraint funnel_events_event_check
  check (event in ('signup_started', 'payment_completed', 'workspace_first_opened',
                   'trial_started', 'trial_refused'));

create or replace function platform_api.funnel_track(
  p_signup_id pg_catalog.uuid, p_tenant_id pg_catalog.uuid, p_event pg_catalog.text
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_signup pg_catalog.uuid := p_signup_id;
  v_rows pg_catalog.int8;
begin
  if p_event is null
     or p_event not in ('signup_started', 'payment_completed', 'workspace_first_opened',
                        'trial_started', 'trial_refused') then
    raise exception 'UNKNOWN_EVENT';
  end if;
  if v_signup is null then
    select s.id into v_signup from platform.signups s where s.tenant_id = p_tenant_id limit 1;
    if v_signup is null then
      return false;
    end if;
  elsif not exists (select 1 from platform.signups s where s.id = v_signup) then
    return false;
  end if;
  insert into platform.funnel_events (id, signup_id, tenant_id, event, at)
  values (gen_random_uuid(), v_signup, p_tenant_id, p_event, now())
  on conflict (signup_id, event) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then
    return true;
  end if;
  if p_tenant_id is not null then
    update platform.funnel_events f set tenant_id = p_tenant_id
     where f.signup_id = v_signup and f.event = p_event and f.tenant_id is null;
  end if;
  return false;
end
$fn$;

revoke all on function platform_api.funnel_track(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;
grant execute on function platform_api.funnel_track(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
