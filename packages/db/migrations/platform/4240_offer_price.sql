-- An offer with a price of its own (track TOF3, step TOF3S04, requirement Q42.303). Additive; it uses no
-- table or function of 59xx and replaces none of them, so it runs before them on a new database and after
-- them on one that exists.
--
-- `trial_offers.price_id`: the line of `plan_prices` (4220) that whoever comes by this version is shown,
-- stores and pays. Null: the plan's price in use, as before. The line need not be in use, and one that
-- goes out of use stays the offer's. It is part of what a version gives: another price is a new version.
-- Only a draft, which nobody was given, may still get another one (as 4202 of TOF1S06b has it for every
-- other column of a draft). That a version never becomes a draft again is the rule of 4202.
--
-- Two functions are new and one is replaced (`tenant_held_price`, body of 4220). `signup_set_price` keeps
-- its rule, only a line in use: what stores an offer's line is a function that is told the offer.
-- Every function: `pg_temp` last in its search_path, every table and type named with its schema,
-- executable by name only. No lock is taken on a line: its amount, plan and mode never change, and
-- whether it is in use does not matter here.

alter table platform.trial_offers add column price_id uuid references platform.plan_prices (id);

comment on column platform.trial_offers.price_id is
  'The price of this version; null: the plan''s price in use (4240). Changed only on a draft';

-- The line is finished at Stripe and of the offer's plan, and a version keeps the price it was made with.
-- A row that is a draft before and after the statement may get another price, none, or its first one;
-- on every other row that is refused, also in the statement that publishes a draft or would make a row a
-- draft again. The refusal is the one of 4202: a `check_violation` with the message OFFER_VERSION_FIXED
-- and the column as its detail. The trigger runs before that of 4202, by its name, and on an update only
-- when the statement names one of its two columns: the count of uses never starts it.
create function platform.trial_offer_price_guard()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
begin
  if tg_op = 'UPDATE'
     and new.price_id is distinct from old.price_id
     and not (old.status = 'draft' and new.status = 'draft') then
    raise exception 'OFFER_VERSION_FIXED' using errcode = 'check_violation', detail = 'price_id';
  end if;
  -- Of a version that is not a draft nothing else may change either, which 4202 says by the column.
  if new.price_id is null or (tg_op = 'UPDATE' and old.status <> 'draft') then
    return new;
  end if;
  select * into v_line from platform.plan_prices l where l.id = new.price_id;
  -- No such line: the foreign key says so.
  if found and v_line.plan_key <> new.plan_key then
    raise exception 'OFFER_PRICE_PLAN';
  end if;
  if found and v_line.stripe_price_id is null then
    raise exception 'OFFER_PRICE_NOT_READY';
  end if;
  return new;
end
$fn$;

revoke all on function platform.trial_offer_price_guard() from public;

create trigger trial_offers_price_guard
  before insert or update of price_id, plan_key on platform.trial_offers
  for each row execute function platform.trial_offer_price_guard();

-- The line of a version, offered or not, also of one that has ended: what `plan_price_get` says of it.
-- No row: the version has no price of its own, is a draft, or there is none.
create function platform_api.offer_price(p_offer_id pg_catalog.uuid)
returns table (
  id pg_catalog.uuid,
  plan_key pg_catalog.text,
  seller pg_catalog.text,
  seller_name pg_catalog.text,
  livemode pg_catalog.bool,
  currency pg_catalog.text,
  amount_minor pg_catalog.int8,
  "interval" pg_catalog.text,
  tax pg_catalog.text,
  stripe_price_id pg_catalog.text,
  in_use pg_catalog.bool,
  used_from pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select g.*
    from platform.trial_offers o
    cross join lateral platform_api.plan_price_get(o.price_id) g
   where o.id = p_offer_id and o.status <> 'draft'
$fn$;

revoke all on function platform_api.offer_price(pg_catalog.uuid) from public;
grant execute on function platform_api.offer_price(pg_catalog.uuid) to erp_client, erp_admin;

-- Stores the price of an offer on a started signup, because this version names it, in use or not. True:
-- the signup has this price, now or since before. False, and nothing is written: the signup has another
-- one, is not `started` or is of another plan; the version names another price or none, is not active, is
-- out of time, or is for another address. The offer itself is stored by `signup_set_offer`, which decides
-- about a place and is not told here: its caller gives both the same version, and charges nothing to a
-- signup that got the price and then not the offer.
create function platform_api.signup_set_offer_price(
  p_signup_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid,
  p_price_id pg_catalog.uuid
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_signup platform.signups;
  v_offer platform.trial_offers;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for no key update;
  if not found or v_signup.status <> 'started' then
    return false;
  end if;
  select * into v_offer from platform.trial_offers o
   where o.id = p_offer_id and o.price_id = p_price_id;
  if not found
     or v_offer.status <> 'active'
     or (v_offer.valid_until is not null and v_offer.valid_until <= now())
     or v_offer.plan_key <> v_signup.plan_key
     or (v_offer.scope = 'prospect' and v_offer.email <> lower(v_signup.email)) then
    return false;
  end if;
  if v_signup.price_id is not null then
    return v_signup.price_id = p_price_id;
  end if;
  update platform.signups s set price_id = p_price_id where s.id = p_signup_id;
  return true;
end;
$fn$;

revoke all on function platform_api.signup_set_offer_price(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid) from public;
grant execute on function platform_api.signup_set_offer_price(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid) to erp_client, erp_admin;

-- The price a company holds that never had a subscription (body of 4220), only of its present plan and of
-- this mode. New, the first that fits:
--   1. the company went on with its present offer (`tenant_take_offer`, which alone writes
--      `offer_taken_at`, together with the offer), and that version names a price;
--   2. as before, the price of the signup it came from, in use or not; but not when that is the own price
--      of the signup's version and the company is not on that version any more: the price of an offer ends
--      with the offer. Then there is none, and the plan's price in use holds.
-- "That version", not "that offer": a company is on another version only by `tenant_take_offer`, and what
-- that one names is rule 1. A company that left its offer and comes back to a newer version without a
-- price pays the plan's price, as everybody who takes that version, and not the price of the version it
-- left. What the signup stored decides in rule 2, not what its offer names.
create or replace function platform_api.tenant_held_price(
  p_tenant_id pg_catalog.uuid,
  p_livemode pg_catalog.bool
) returns table (
  id pg_catalog.uuid,
  plan_key pg_catalog.text,
  seller pg_catalog.text,
  seller_name pg_catalog.text,
  livemode pg_catalog.bool,
  currency pg_catalog.text,
  amount_minor pg_catalog.int8,
  "interval" pg_catalog.text,
  tax pg_catalog.text,
  stripe_price_id pg_catalog.text,
  in_use pg_catalog.bool,
  used_from pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select g.*
    from platform.tenants t
    cross join lateral (
      select 1 as rule, o.price_id, null::pg_catalog.timestamptz as made, null::pg_catalog.uuid as signup
        from platform.tenant_billing b
        join platform.trial_offers o on o.id = b.trial_offer_id
       where b.tenant_id = t.id and b.offer_taken_at is not null and o.price_id is not null
      union all
      select 2, u.price_id, u.created_at, u.id
        from platform.signups u
        left join platform.trial_offers came on came.id = u.trial_offer_id
        left join platform.tenant_billing b on b.tenant_id = t.id
       where u.tenant_id = t.id
         and (came.price_id is distinct from u.price_id
              or b.trial_offer_id is not distinct from came.id)
    ) held
    cross join lateral platform_api.plan_price_get(held.price_id) g
   where t.id = p_tenant_id
     and g.plan_key = t.plan_key
     and g.livemode = p_livemode
     and not exists (
       select 1 from auth.subscription s
        where s.reference_id = p_tenant_id
          and s.status not in ('incomplete', 'incomplete_expired', 'paused'))
   order by held.rule, held.made desc, held.signup desc
   limit 1
$fn$;

revoke all on function platform_api.tenant_held_price(pg_catalog.uuid, pg_catalog.bool) from public;
grant execute on function platform_api.tenant_held_price(pg_catalog.uuid, pg_catalog.bool)
  to erp_client, erp_admin;
