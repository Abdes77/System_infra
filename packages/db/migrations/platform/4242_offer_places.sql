-- The places of an offer that may be used so often only (track TOF3, step TOF3S03, requirement Q42.305).
-- Additive; it uses no table or function of 59xx and replaces none of them, so it runs before them on a
-- new database and after them on one that exists.
--
-- A use of an offer with a card is counted when the company is made, after the payment. Until then the
-- signup HOLDS A PLACE: from right before its payment page is made until 30 minutes after the longest time
-- a page can be paid. `signups.offer_held_until` says until when.
--   null             it never held one
--   to come          it holds one while it is `started`
--   past             it holds none any more; the time is never set back to null
--   `paid`           on a version with a card it holds one until its company is made, whatever the time
--                    says, and also when it held none before (the limit came later, or the signup is
--                    older than this file): its company will be counted. `provisioned` is counted in
--                    `uses`, in the same transaction
-- Only a signup on a version with a card holds a place: the company of any other uses up nothing
-- (`provision_tenant`, 3111).
-- Free places of a family = `max_uses` minus `uses` minus the places held, over all its versions. They
-- are counted under the lock of the family (10 in the order of locks of 4201) by whoever takes one:
-- `signup_set_offer`, `signup_mark_trial`, `tenant_take_offer`. `trial_offer_resolve` counts without the
-- lock: what it answers is asked for again.
-- The count is a statement of its own after the wait for the lock, so under read committed it sees what
-- the one before committed. A transaction that is repeatable read or serializable would count what was
-- true before it waited: it is answered that no place is free.
-- An offer without `max_uses`, and one without a card, holds nothing, and `signup_set_offer` takes no lock
-- for it.
-- One person holds one place of a family: `signup_offer_mine` names their other signups that hold one, and
-- `signup_offer_release` gives the place of one back. The server ends its payment page before.
--
-- Of the functions replaced here each has the body of 0642 or 4201 and only the count is new, but for
-- `signup_set_offer`. Every function: `pg_temp` last in its search_path, every table and type named with
-- its schema, executable by name only.

alter table platform.signups add column offer_held_until timestamptz;

comment on column platform.signups.offer_held_until is
  'Until when a started signup holds a place of its offer (4242); a paid one holds it until it is provisioned';

-- How long a place is held: a payment page lives at most 70 minutes (PAGE_LIFE_SECONDS and
-- PAGE_STEP_SECONDS in packages/server/src/billing/open-checkout.ts), and 30 more for what the payment
-- service tells us late.
create function platform.offer_hold_time()
returns pg_catalog.interval
language sql
immutable
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select '100 minutes'::pg_catalog.interval
$fn$;

revoke all on function platform.offer_hold_time() from public;

-- The free places of an offer over its versions, without those held by one signup or by the started
-- signups of one address (each null: nobody is left out; a paid place is nobody's to take over, so it
-- counts for its own address too). Null: the offer has no limit, or there is no such family. Below zero
-- where staff set the limit under what is taken. Zero in a transaction that is not read committed (see
-- the head of this file). One statement, so one moment: a signup that becomes `provisioned` is counted
-- as held or as used and never as both.
create function platform.offer_places_left(
  p_family pg_catalog.uuid,
  p_without_signup pg_catalog.uuid,
  p_without_email pg_catalog.text
) returns pg_catalog.int8
language sql
stable
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select case when current_setting('transaction_isolation') in ('read committed', 'read uncommitted')
              then f.max_uses - f.uses - (
                     select count(*)
                       from platform.trial_offers v
                       join platform.signups s on s.trial_offer_id = v.id
                      where v.family = p_family
                        and v.card_required
                        and (s.status = 'paid' or (s.status = 'started' and s.offer_held_until > now()))
                        and (p_without_signup is null or s.id <> p_without_signup)
                        and (p_without_email is null or s.status = 'paid'
                             or lower(s.email) <> lower(p_without_email)))
              else 0 end
    from platform.trial_offers f
   where f.family = p_family and f.max_uses is not null
   order by f.id
   limit 1
$fn$;

revoke all on function platform.offer_places_left(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;

-- The offer a new signup gets (body of 4201). The places that started signups of the address that asks
-- hold are left out, so that who starts again finds the offer.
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
     and o.offered
     and (o.valid_until is null or o.valid_until > now())
     and (o.max_uses is null or platform.offer_places_left(o.family, null, p_email) > 0)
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

-- The offer stored on a started signup (body of 0642). New: of an offer with a card and a limit it takes a
-- place, under the lock of the family. `OFFER_NOT_VALID` when none is left, or when the same person's
-- other signup holds one already: the server ends that one's page first and asks again. Any other offer
-- holds nothing, and a place the signup held before is given back.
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
  v_holds pg_catalog.bool;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status <> 'started' then
    raise exception 'SIGNUP_NOT_STARTED';
  end if;
  select * into v_offer from platform.trial_offers o where o.id = p_offer_id;
  v_holds := found and v_offer.card_required and v_offer.max_uses is not null;
  if v_holds then
    perform platform.trial_offer_family_lock(v_offer.family);
    -- Read again: whoever held the lock may have ended the offer or taken a place.
    select * into v_offer from platform.trial_offers o where o.id = p_offer_id;
  end if;
  if v_offer.id is null
     or v_offer.status <> 'active'
     or (v_offer.valid_until is not null and v_offer.valid_until <= now())
     or (v_offer.max_uses is not null
         and platform.offer_places_left(v_offer.family, p_signup_id, null) <= 0)
     or v_offer.plan_key <> v_signup.plan_key
     or (v_offer.scope = 'prospect' and v_offer.email <> lower(v_signup.email))
     or (v_holds and exists (
           select 1 from platform_api.signup_offer_mine(p_signup_id, p_offer_id))) then
    raise exception 'OFFER_NOT_VALID';
  end if;
  update platform.signups s
     set trial_offer_id = p_offer_id,
         offer_held_until = case when v_holds then now() + platform.offer_hold_time()
                                 when s.offer_held_until > now() then now()
                                 else s.offer_held_until end
   where s.id = p_signup_id;
  return query select * from platform.signups s where s.id = p_signup_id;
end;
$$;

revoke all on function platform_api.signup_set_offer(pg_catalog.uuid, pg_catalog.uuid) from public;
grant execute on function platform_api.signup_set_offer(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;

-- The other started signups of the person of this one that hold a place of this offer, whatever version,
-- the oldest first. Ids only, and only of the same person.
create function platform_api.signup_offer_mine(
  p_signup_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid
) returns setof pg_catalog.uuid
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.id
    from platform.signups mine
    join platform.signups s on s.user_id = mine.user_id and s.id <> mine.id
    join platform.trial_offers v on v.id = s.trial_offer_id
    join platform.trial_offers o on o.family = v.family
   where mine.id = p_signup_id
     and o.id = p_offer_id
     and s.status = 'started'
     and s.offer_held_until > now()
   order by s.created_at, s.id
$fn$;

revoke all on function platform_api.signup_offer_mine(pg_catalog.uuid, pg_catalog.uuid) from public;
grant execute on function platform_api.signup_offer_mine(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;

-- Gives the place of a started signup back. False, and nothing changes, for one that holds none or is not
-- `started`: who has paid keeps their place.
create function platform_api.signup_offer_release(p_signup_id pg_catalog.uuid)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.signups s set offer_held_until = now()
   where s.id = p_signup_id and s.status = 'started' and s.offer_held_until > now();
  return found;
end;
$fn$;

revoke all on function platform_api.signup_offer_release(pg_catalog.uuid) from public;
grant execute on function platform_api.signup_offer_release(pg_catalog.uuid) to erp_client, erp_admin;

-- A proven started signup with a card-less offer becomes a trial, once (body of 4201). The places that
-- payment pages hold count as taken.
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
  -- The family, then the offer's row: the uses of all versions are counted one signup at a time.
  perform platform.trial_offer_family_lock(o.family)
     from platform.trial_offers o where o.id = v_signup.trial_offer_id;
  select * into v_offer from platform.trial_offers o
   where o.id = v_signup.trial_offer_id
     for no key update;
  if not found
     or v_offer.card_required
     or v_offer.status <> 'active'
     or (v_offer.valid_until is not null and v_offer.valid_until <= now())
     or (v_offer.max_uses is not null
         and platform.offer_places_left(v_offer.family, p_signup_id, null) <= 0) then
    return false;
  end if;
  v_email_hash := encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex');
  -- One address and one network address at a time, whatever the offer, so two signups of one
  -- address (or network address) through two offers cannot both pass the counts below.
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:email:' || v_email_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:ip:' || p_ip_hash, 0));
  if v_offer.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_offer.family, null) >= v_offer.per_person then
      return false;
    end if;
  elsif v_offer.scope <> 'prospect' and exists (
    select 1 from platform.trial_uses u
     where u.email_hash = v_email_hash and not u.card_required and not u.no_end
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
  insert into platform.trial_uses
    (id, offer_id, email_hash, ip_hash, card_required, tenant_id, no_end)
  values (gen_random_uuid(), v_offer.id, v_email_hash, p_ip_hash, false, null, v_offer.days is null);
  update platform.trial_offers o set uses = o.uses + 1 where o.id = v_offer.id;
  update platform.signups s set status = 'trial' where s.id = p_signup_id;
  return true;
end;
$$;

revoke all on function platform_api.signup_mark_trial(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.signup_mark_trial(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- A company goes on with the next offer (body of 4201, where its refusals are listed). The places that
-- payment pages hold count as taken: `OFFER_CHANGED`.
create or replace function platform_api.tenant_take_offer(
  p_tenant_id pg_catalog.uuid,
  p_version_id pg_catalog.uuid
) returns pg_catalog.jsonb
language plpgsql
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
  v_plan_key pg_catalog.text;
  v_ends_at pg_catalog.timestamptz;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('auth.subscription:attach:' || p_tenant_id::pg_catalog.text, 0));
  select * into v_tenant from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- A statement after the two locks, so a payment that was just written is seen.
  if exists (select 1 from auth.subscription s
              where s.reference_id = p_tenant_id
                and s.status not in ('incomplete', 'incomplete_expired', 'paused')) then
    raise exception 'HAS_SUBSCRIPTION';
  end if;
  select * into v_billing from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  perform 1 from platform.tenant_overrides o where o.tenant_id = p_tenant_id for update;
  select * into v_present from platform.trial_offers o where o.id = v_billing.trial_offer_id;
  select s.state into v_state from platform_api.billing_state(p_tenant_id) s;
  if v_tenant.status <> 'active' or not coalesce(
       v_state = 'trialing'
       or (v_state = 'restricted'
           and v_billing.trial_ends_at is not null and v_billing.past_due_since is null)
       or (v_state = 'active' and not v_present.card_required and v_present.days is null), false) then
    raise exception 'NOT_OPEN';
  end if;
  if p_version_id = v_present.id then
    return jsonb_build_object('taken', false, 'planKey', v_tenant.plan_key, 'offerId', v_present.id);
  end if;
  select u.email_hash into v_email_hash from platform.trial_uses u
   where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1;
  if v_present.next_family is null or v_email_hash is null then
    raise exception 'NO_OFFER';
  end if;

  -- The plan's row comes before the family, so its key is read first and compared again below.
  select o.plan_key into v_plan_key from platform.trial_offers o
   where o.id = p_version_id and o.family = v_present.next_family;
  if not found then
    raise exception 'OFFER_CHANGED';
  end if;
  perform 1 from platform.plans p
    where p.key = v_plan_key and p.status = 'active' for key share;
  if not found then
    raise exception 'OFFER_CHANGED';
  end if;
  perform platform.trial_offer_family_lock(v_present.next_family);
  perform 1 from platform.trial_offers o
    where o.family = v_present.next_family order by o.id for no key update;
  select * into v_next from platform.trial_offers o
   where o.id = p_version_id and o.family = v_present.next_family;
  if not found
     or v_next.plan_key <> v_plan_key
     or not v_next.offered
     or v_next.status <> 'active'
     or (v_next.valid_until is not null and v_next.valid_until <= now())
     or (v_next.max_uses is not null
         and platform.offer_places_left(v_next.family, null, null) <= 0) then
    raise exception 'OFFER_CHANGED';
  end if;
  if v_next.card_required then
    raise exception 'OFFER_NEEDS_CARD';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:email:' || v_email_hash, 0));
  if v_next.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_next.family, p_tenant_id)
       >= v_next.per_person then
      raise exception 'ALREADY_USED';
    end if;
  elsif exists (
      select 1 from platform.trial_uses u
        join platform.trial_offers o on o.id = u.offer_id
       where u.tenant_id = p_tenant_id and o.family = v_next.family and not u.no_end)
     or (v_next.scope <> 'prospect' and exists (
      select 1 from platform.trial_uses u
       where u.email_hash = v_email_hash and not u.card_required and not u.no_end
         and u.tenant_id is distinct from p_tenant_id)) then
    raise exception 'ALREADY_USED';
  end if;

  -- Null without an end.
  v_ends_at := now() + pg_catalog.make_interval(days => v_next.days);
  insert into platform.trial_uses
    (id, offer_id, email_hash, ip_hash, card_required, tenant_id, no_end)
  values (gen_random_uuid(), v_next.id, v_email_hash, null, false, p_tenant_id, v_next.days is null);
  update platform.trial_offers o set uses = o.uses + 1 where o.id = v_next.id;
  -- The trigger `tenant_billing_offer_taken` clears a date to shut that is not after the new end.
  update platform.tenant_billing b
     set trial_offer_id = v_next.id, offer_taken_at = now(), updated_at = now()
   where b.tenant_id = p_tenant_id;
  -- Last: the triggers of these two take the lock of the token meter (0670).
  update platform.tenants t set plan_key = v_next.plan_key
   where t.id = p_tenant_id and t.plan_key <> v_next.plan_key;
  update platform.tenant_billing b set trial_ends_at = v_ends_at where b.tenant_id = p_tenant_id;
  return jsonb_build_object('taken', true, 'planKey', v_next.plan_key, 'offerId', v_next.id);
end;
$fn$;

revoke all on function platform_api.tenant_take_offer(pg_catalog.uuid, pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_take_offer(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
