-- Another price of its plan for one company (track TOF3, step TOF3S06, requirement Q42.304). Additive; it
-- uses no table or function of 59xx and replaces none of them, so it runs before them on a new database and
-- after them on one that exists.
--
-- `platform.tenant_prices`: one row per price staff gave a company. A row is OPEN until it is applied or
-- ended, and a company has at most one open row. What was given (the company, the line, the price before,
-- the reason, by whom and when) never changes, and a row goes only with its company. The row is of one of
-- two kinds, by `stripe_subscription_id`:
--   null       the company had no subscription that runs: it is shown this price and would pay it from then
--              on (`tenant_held_price`), also a company that was a customer before
--   not null   it was given for this subscription: nothing is charged differently by the row. What a
--              company pays is the price on its subscription until that is changed at Stripe, not before
--              the company was told and `not_before` has come (the next step, TOF3S07). When the
--              subscription is over the row is over, also before anybody noted it
-- A company that buys its plan at another price than the one given, because its payment page was older than
-- the row, keeps the right to the price given: the row gets that subscription's id, once, and is from then
-- on of the second kind (`tenant_price_note`).
-- A row ends as
--   replaced            staff gave another price
--   taken_back          staff gave the price the company holds anyway
--   plan_changed        the company left the plan of the line: by a purchase, by an offer it went on with, or
--                       by staff. Noted by the change itself (`tenant_prices_plan_left`), so that a company
--                       that comes back to the plan gets the price of now and is never due for this one
--   subscription_over   the subscription it was given for is over
--
-- No amount is stored here: a row names a line of 4220, whose amount never changes. Locks: the company's
-- row, then this table, then `tenant_billing` (packages/server-admin/src/tenant-lock.ts). Whoever writes a
-- row of this table holds the company's row, so the change of a plan, which comes to this table last of all,
-- never waits here.
-- Every function: `pg_temp` last in its search_path, every table and type named with its schema, executable
-- by name only. Those of schema `platform` run with the rights of their caller; erp_client may call none.

create table platform.tenant_prices (
  id uuid primary key,
  tenant_id uuid not null references platform.tenants (id),
  price_id uuid not null references platform.plan_prices (id),
  -- The line the company held before; null: a price that is no line of ours, or none.
  was_price_id uuid references platform.plan_prices (id),
  stripe_subscription_id text,
  reason text not null,
  given_by uuid not null,
  given_at timestamptz not null default now(),
  -- From when it may be put on the subscription; null: nothing has to be waited for.
  not_before timestamptz,
  -- When the company was told by mail.
  told_at timestamptz,
  -- When the company was seen to pay it.
  applied_at timestamptz,
  ended_at timestamptz,
  ended_why text,
  constraint tenant_prices_reason_check check (char_length(reason) between 1 and 500),
  constraint tenant_prices_why_check check (
    ended_why in ('replaced', 'taken_back', 'plan_changed', 'subscription_over')
  ),
  constraint tenant_prices_ended_check check ((ended_at is null) = (ended_why is null)),
  constraint tenant_prices_over_check check (applied_at is null or ended_at is null)
);
create unique index tenant_prices_open_key
  on platform.tenant_prices (tenant_id) where applied_at is null and ended_at is null;
create index tenant_prices_tenant_idx on platform.tenant_prices (tenant_id, given_at);

-- The default privileges of 0001 gave erp_admin every verb. Staff insert a row and end one; told and
-- applied are written by functions.
revoke insert, update, delete, truncate on platform.tenant_prices from erp_admin;
grant insert, delete on platform.tenant_prices to erp_admin;
grant update (ended_at, ended_why) on platform.tenant_prices to erp_admin;

-- ---------- helpers ----------

-- How long before a higher price a company is told. The only place that says so.
create function platform.tenant_price_notice()
returns pg_catalog.interval
language sql
immutable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select '14 days'::pg_catalog.interval
$fn$;

-- From when this line may take the place of a price per user that is paid now (`p_amount` in the minor
-- units of the line; null: it cannot be said). Null: at once, because it is not higher. What cannot be
-- compared counts as higher: another currency or interval, an amount nobody can say, and tax that comes on
-- top where it did not, or may not have, before.
create function platform.tenant_price_not_before(
  p_price_id pg_catalog.uuid,
  p_amount pg_catalog.int8,
  p_currency pg_catalog.text,
  p_interval pg_catalog.text,
  p_tax pg_catalog.text
) returns pg_catalog.timestamptz
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select case when exists (
           select 1 from platform.plan_prices l
            where l.id = p_price_id
              and l.amount_minor <= p_amount
              and l.currency = p_currency
              and l."interval" = p_interval
              and (l.tax = 'inclusive' or p_tax = 'exclusive')
         ) then null else now() + platform.tenant_price_notice() end
$fn$;

-- The company's subscription that runs, by its Stripe id; null: none. The newest when there are two, as
-- `auth_subscription_seats` (0107) takes it.
create function platform.tenant_subscription_now(p_tenant_id pg_catalog.uuid)
returns pg_catalog.text
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.stripe_subscription_id from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.status in ('active', 'trialing', 'past_due')
     and s.stripe_subscription_id is not null
   order by s.period_start desc nulls last, s.id
   limit 1
$fn$;

-- Whether a row given for this subscription is over with it. Not while it is only unpaid: a debt that is
-- paid makes it run again, unless another one runs by then. False for a row given without one.
create function platform.tenant_price_over(
  p_tenant_id pg_catalog.uuid,
  p_subscription_id pg_catalog.text
) returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p_subscription_id is not null
     and not exists (
       select 1 from auth.subscription s
        where s.stripe_subscription_id = p_subscription_id
          and s.reference_id = p_tenant_id
          and (s.status in ('active', 'trialing', 'past_due')
               or (s.status not in ('canceled', 'incomplete_expired')
                   and platform.tenant_subscription_now(p_tenant_id) is null)))
$fn$;

-- ---------- what the table refuses ----------

-- A new row: nothing is done with it yet; its line is finished and of the company's present plan; it names
-- the company's own subscription that runs, and says so when one runs.
create function platform.tenant_prices_new()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
begin
  if new.told_at is not null or new.applied_at is not null or new.ended_at is not null then
    raise exception 'TENANT_PRICE_NEW';
  end if;
  select * into v_line from platform.plan_prices l where l.id = new.price_id;
  -- No such line: the foreign key says so.
  if found and v_line.plan_key is distinct from
       (select t.plan_key from platform.tenants t where t.id = new.tenant_id) then
    raise exception 'TENANT_PRICE_PLAN';
  end if;
  if found and v_line.stripe_price_id is null then
    raise exception 'TENANT_PRICE_NOT_READY';
  end if;
  if (new.stripe_subscription_id is null
        and platform.tenant_subscription_now(new.tenant_id) is not null)
     or (new.stripe_subscription_id is not null
        and not exists (
          select 1 from auth.subscription s
           where s.stripe_subscription_id = new.stripe_subscription_id
             and s.reference_id = new.tenant_id
             and s.status in ('active', 'trialing', 'past_due'))) then
    raise exception 'TENANT_PRICE_SUBSCRIPTION';
  end if;
  return new;
end
$fn$;

create trigger tenant_prices_new before insert on platform.tenant_prices
  for each row execute function platform.tenant_prices_new();

-- What was given never changes, and a row that is over stays as it ended. Two columns are written once:
-- the subscription of a row given without one, and when the company was told, also on a row that ended while
-- the mail was on its way. What a company was told of a price that counts from the day it buys is not true
-- of a subscription: the statement that writes the subscription may take `told_at` back.
create function platform.tenant_prices_guard()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_over pg_catalog.bool := old.applied_at is not null or old.ended_at is not null;
  v_bought pg_catalog.bool := old.stripe_subscription_id is null
                              and new.stripe_subscription_id is not null;
begin
  if new.id is distinct from old.id
     or new.tenant_id is distinct from old.tenant_id
     or new.price_id is distinct from old.price_id
     or new.was_price_id is distinct from old.was_price_id
     or new.reason is distinct from old.reason
     or new.given_by is distinct from old.given_by
     or new.given_at is distinct from old.given_at
     or (new.stripe_subscription_id is distinct from old.stripe_subscription_id and not v_bought)
     or (old.told_at is not null and new.told_at is distinct from old.told_at
         and not (v_bought and new.told_at is null))
     or (v_over and (v_bought
                     or new.not_before is distinct from old.not_before
                     or new.applied_at is distinct from old.applied_at
                     or new.ended_at is distinct from old.ended_at
                     or new.ended_why is distinct from old.ended_why))
  then
    raise exception 'the price % given to a company is a record: what it says cannot be changed', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$fn$;

create trigger tenant_prices_guard before update on platform.tenant_prices
  for each row execute function platform.tenant_prices_guard();

-- The company is on another plan than the line of its open row: the row is over, in the same transaction and
-- whoever changed the plan. One whose subscription is over was over before.
create function platform.tenant_prices_plan_left()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.tenant_prices p
     set ended_at = now(),
         ended_why = case when platform.tenant_price_over(new.id, p.stripe_subscription_id)
                          then 'subscription_over' else 'plan_changed' end
   where p.tenant_id = new.id and p.applied_at is null and p.ended_at is null
     and not exists (select 1 from platform.plan_prices l
                      where l.id = p.price_id and l.plan_key = new.plan_key);
  return null;
end
$fn$;

create trigger tenant_prices_plan_left after update of plan_key on platform.tenants
  for each row when (old.plan_key is distinct from new.plan_key)
  execute function platform.tenant_prices_plan_left();

-- A row goes only with its company: looked at when the transaction ends, by when the deletion of a company
-- has removed it too. A truncate is right only when it took the companies as well.
create function platform.tenant_prices_kept()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- `old` is null of a truncate.
  if exists (select 1 from platform.tenants t where tg_op = 'TRUNCATE' or t.id = old.tenant_id) then
    raise exception 'a price given to a company is a record: it goes only with the company'
      using errcode = 'restrict_violation';
  end if;
  return null;
end
$fn$;

create constraint trigger tenant_prices_kept after delete on platform.tenant_prices
  deferrable initially deferred
  for each row execute function platform.tenant_prices_kept();
create trigger tenant_prices_kept_truncate after truncate on platform.tenant_prices
  for each statement execute function platform.tenant_prices_kept();

-- ---------- which price ----------

-- The line a company holds without a subscription that runs, only of its present plan and of this mode, and
-- where it comes from. The first that fits:
--   1. `given`: the open row above that was given without a subscription, also for a company that was a
--      customer before;
--   2. and 3., only for one that never had a subscription, as 4240 has them: the price of the version of an
--      offer it went on with, else the one its signup stored. `offer` is said of both when the price is the
--      own one of that version, else `signup`.
-- The one rule: `tenant_held_price` answers the line of it, and the staff's page says the origin.
create function platform.tenant_held_line(
  p_tenant_id pg_catalog.uuid,
  p_livemode pg_catalog.bool
) returns table (held_by pg_catalog.text, price_id pg_catalog.uuid)
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select held.by_what, held.price_id
    from platform.tenants t
    cross join lateral (
      select 1 as rule, 'given' as by_what, p.price_id,
             null::pg_catalog.timestamptz as made, null::pg_catalog.uuid as signup
        from platform.tenant_prices p
       where p.tenant_id = t.id and p.stripe_subscription_id is null
         and p.applied_at is null and p.ended_at is null
      union all
      select 2, 'offer', o.price_id, null, null
        from platform.tenant_billing b
        join platform.trial_offers o on o.id = b.trial_offer_id
       where b.tenant_id = t.id and b.offer_taken_at is not null and o.price_id is not null
      union all
      select 3, case when came.price_id = u.price_id then 'offer' else 'signup' end,
             u.price_id, u.created_at, u.id
        from platform.signups u
        left join platform.trial_offers came on came.id = u.trial_offer_id
        left join platform.tenant_billing b on b.tenant_id = t.id
       where u.tenant_id = t.id
         and (came.price_id is distinct from u.price_id
              or b.trial_offer_id is not distinct from came.id)
    ) held
    join platform.plan_prices l on l.id = held.price_id
   where t.id = p_tenant_id
     and l.plan_key = t.plan_key
     and l.livemode = p_livemode
     and not exists (
       select 1 from auth.subscription s
        where s.reference_id = p_tenant_id
          and case when held.rule = 1 then s.status in ('active', 'trialing', 'past_due')
                   else s.status not in ('incomplete', 'incomplete_expired', 'paused') end)
   order by held.rule, held.made desc, held.signup desc
   limit 1
$fn$;

-- Body of 4240, whose rule is now `tenant_held_line` with the price given before it. The answer is a price
-- line as before: never that it was given, why, or by whom.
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
    from platform.tenant_held_line(p_tenant_id, p_livemode) h
    cross join lateral platform_api.plan_price_get(h.price_id) g
$fn$;

-- Body of 4220, and before it what the price a company now pays means for the open row. It is called after a
-- subscription that runs was saved. Under the lock on the company, so that staff who give a price at that
-- moment are seen before or after. The row
--   ends       when its subscription is over (a change of the plan ended it before: `tenant_prices_plan_left`);
--   applies    when this is its own price and the subscription it was given for runs, or any does for a row
--              given without one;
--   stays, and is from now on given for the subscription that runs, when it was given without one and the
--              company pays another price: counted from now, and to be told (again).
-- Else nothing: an older note, or one while no subscription runs, decides nothing.
-- TENANT_NOT_FOUND, PRICE_NOT_FOUND.
create or replace function platform_api.tenant_price_note(
  p_tenant_id pg_catalog.uuid,
  p_price_id pg_catalog.uuid
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_paid platform.plan_prices;
  v_given platform.tenant_prices;
  v_runs pg_catalog.text;
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_price_id is not null then
    select * into v_paid from platform.plan_prices l where l.id = p_price_id;
    if not found then
      raise exception 'PRICE_NOT_FOUND';
    end if;
  end if;
  select * into v_given from platform.tenant_prices p
   where p.tenant_id = p_tenant_id and p.applied_at is null and p.ended_at is null
     for update;
  if found then
    v_runs := platform.tenant_subscription_now(p_tenant_id);
    if platform.tenant_price_over(p_tenant_id, v_given.stripe_subscription_id) then
      update platform.tenant_prices p set ended_at = now(), ended_why = 'subscription_over'
       where p.id = v_given.id;
    elsif v_runs is null or v_runs <> coalesce(v_given.stripe_subscription_id, v_runs) then
      null;
    elsif p_price_id = v_given.price_id then
      update platform.tenant_prices p set applied_at = now() where p.id = v_given.id;
    elsif v_given.stripe_subscription_id is null then
      update platform.tenant_prices p
         set stripe_subscription_id = v_runs,
             told_at = null,
             not_before = platform.tenant_price_not_before(
               p.price_id, v_paid.amount_minor, v_paid.currency, v_paid."interval", v_paid.tax)
       where p.id = v_given.id;
    end if;
  end if;
  insert into platform.tenant_billing as b (tenant_id, price_id)
  values (p_tenant_id, p_price_id)
  on conflict (tenant_id) do update
     set price_id = excluded.price_id, updated_at = now()
   where b.price_id is distinct from excluded.price_id;
end;
$fn$;

-- ---------- who may call ----------

revoke all on function platform.tenant_price_notice() from public;
revoke all on function platform.tenant_price_not_before(
  pg_catalog.uuid, pg_catalog.int8, pg_catalog.text, pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform.tenant_subscription_now(pg_catalog.uuid) from public;
revoke all on function platform.tenant_price_over(pg_catalog.uuid, pg_catalog.text) from public;
revoke all on function platform.tenant_held_line(pg_catalog.uuid, pg_catalog.bool) from public;
revoke all on function platform.tenant_prices_new() from public;
revoke all on function platform.tenant_prices_guard() from public;
revoke all on function platform.tenant_prices_plan_left() from public;
revoke all on function platform.tenant_prices_kept() from public;
revoke all on function platform_api.tenant_held_price(pg_catalog.uuid, pg_catalog.bool) from public;
revoke all on function platform_api.tenant_price_note(pg_catalog.uuid, pg_catalog.uuid) from public;

grant execute on function platform.tenant_price_notice() to erp_admin;
grant execute on function platform.tenant_price_not_before(
  pg_catalog.uuid, pg_catalog.int8, pg_catalog.text, pg_catalog.text, pg_catalog.text) to erp_admin;
grant execute on function platform.tenant_subscription_now(pg_catalog.uuid) to erp_admin;
grant execute on function platform.tenant_price_over(pg_catalog.uuid, pg_catalog.text) to erp_admin;
grant execute on function platform.tenant_held_line(pg_catalog.uuid, pg_catalog.bool) to erp_admin;
grant execute on function platform_api.tenant_held_price(pg_catalog.uuid, pg_catalog.bool)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_note(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
