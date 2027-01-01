-- Prices as lines (track TOF2, step TOF2S02; docs/design/part-42.md 3.1; Q42.201 to Q42.203).
-- Additive; it replaces nothing. It runs before 59xx on a new database and uses nothing of it.
--
-- 1. `sellers` and `plan_prices`: every price of a plan is a line. Its amount never changes, no line
--    is ever removed, and at most one per plan, seller, mode, currency and interval is in use. The
--    database refuses it, to the owner of the table too.
-- 2. `plans.sale_currency`, `signups.price_id`, `tenant_billing.price_id`.
-- 3. For staff (erp_admin alone): `plan_price_add`, `_ready`, `_use`, `_stop`, `_hold_started`. None
--    commits: each lives and dies with the transaction of its caller.
-- 4. For the client and staff: what reads a line, and what notes one. No answer says who made a line.
--
-- Locks are taken in one order: the plan, then lines, then signups.
-- Every function: `pg_temp` last in its search_path, every table and type named with its schema, no
-- dynamic SQL, executable by name only.

create table platform.sellers (
  key text primary key,
  name text not null,
  country text not null,
  active boolean not null default true,
  constraint sellers_key_check check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint sellers_name_check check (char_length(name) between 1 and 200),
  constraint sellers_country_check check (country ~ '^[A-Z]{2}$')
);
insert into platform.sellers (key, name, country) values ('us', 'Vanyre Group LLC', 'US');

create table platform.plan_prices (
  id uuid primary key,
  plan_key text not null references platform.plans (key),
  seller text not null default 'us' references platform.sellers (key),
  -- True: a price of Stripe's live mode.
  livemode boolean not null,
  currency text not null,
  -- Per user and interval, in the minor units of @erp/money; an exact number in TypeScript.
  amount_minor bigint not null,
  interval text not null,
  tax text not null default 'exclusive',
  -- Null while the price is being made at Stripe.
  stripe_price_id text unique,
  in_use boolean not null default false,
  -- Null: taken over from Stripe.
  created_by uuid,
  created_at timestamptz not null default now(),
  -- Since when it is, or last was, in use; null: it never was.
  used_from timestamptz,
  used_until timestamptz,
  constraint plan_prices_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint plan_prices_amount_check check (amount_minor between 1 and 9007199254740991),
  constraint plan_prices_interval_check check (interval in ('month', 'year')),
  constraint plan_prices_tax_check check (tax in ('exclusive', 'inclusive')),
  constraint plan_prices_stripe_check check (stripe_price_id ~ '^[!-~]{1,255}$'),
  constraint plan_prices_in_use_check check (
    not in_use or (stripe_price_id is not null and used_from is not null and used_until is null)
  )
);
create unique index plan_prices_in_use_key
  on platform.plan_prices (plan_key, seller, livemode, currency, interval) where in_use;
create index plan_prices_plan_idx on platform.plan_prices (plan_key, livemode);

-- The default privileges of 0001 gave erp_admin every verb. Staff write only through the functions.
revoke insert, update, delete, truncate on platform.sellers, platform.plan_prices from erp_admin;

create function platform.plan_prices_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'a price is a record: no line is removed'
      using errcode = 'restrict_violation';
  end if;
  if new.id is distinct from old.id
     or new.plan_key is distinct from old.plan_key
     or new.seller is distinct from old.seller
     or new.livemode is distinct from old.livemode
     or new.currency is distinct from old.currency
     or new.amount_minor is distinct from old.amount_minor
     or new.interval is distinct from old.interval
     or new.tax is distinct from old.tax
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or (old.stripe_price_id is not null
         and new.stripe_price_id is distinct from old.stripe_price_id)
     -- That a line was once in use is never forgotten: `everInUse` reads it.
     or (old.used_from is not null and new.used_from is null)
  then
    raise exception 'price % is a record: what it says cannot be changed', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$fn$;
revoke all on function platform.plan_prices_guard() from public;
create trigger plan_prices_guard before update or delete on platform.plan_prices
  for each row execute function platform.plan_prices_guard();
create trigger plan_prices_guard_truncate before truncate on platform.plan_prices
  for each statement execute function platform.plan_prices_guard();

-- The currency a visitor is shown when a plan has several.
alter table platform.plans
  add column sale_currency text
    constraint plans_sale_currency_check check (sale_currency ~ '^[A-Z]{3}$');
-- The price a signup was shown and pays.
alter table platform.signups add column price_id uuid references platform.plan_prices (id);
-- A copy for staff's lists: it never decides a charge.
alter table platform.tenant_billing add column price_id uuid references platform.plan_prices (id);

-- ---------- staff ----------

-- The one rule of `plans.sale_currency`: it stays while a line of it is in use in this mode; else it
-- is that of the line in use in this mode since the longest; none in use: it stays. The caller holds
-- the lock on the plan.
create function platform.plan_sale_currency_follow(
  p_plan_key pg_catalog.text,
  p_livemode pg_catalog.bool
) returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_currency pg_catalog.text;
begin
  if exists (
    select 1
      from platform.plans p
      join platform.plan_prices l on l.plan_key = p.key and l.currency = p.sale_currency
     where p.key = p_plan_key and l.livemode = p_livemode and l.in_use
  ) then
    return;
  end if;
  select l.currency into v_currency
    from platform.plan_prices l
   where l.plan_key = p_plan_key and l.livemode = p_livemode and l.in_use
   order by l.used_from, l.id
   limit 1;
  if v_currency is not null then
    update platform.plans p set sale_currency = v_currency where p.key = p_plan_key;
  end if;
end;
$fn$;
revoke all on function platform.plan_sale_currency_follow(pg_catalog.text, pg_catalog.bool)
  from public;

-- Writes a line, not in use and not ready. The same id and content again: the same line, also when
-- another member of staff asks (who made it stays the first). Other content: PRICE_EXISTS.
create function platform_api.plan_price_add(
  p_id pg_catalog.uuid,
  p_plan_key pg_catalog.text,
  p_seller pg_catalog.text,
  p_livemode pg_catalog.bool,
  p_currency pg_catalog.text,
  p_amount_minor pg_catalog.int8,
  p_interval pg_catalog.text,
  p_tax pg_catalog.text,
  p_created_by pg_catalog.uuid
) returns setof platform.plan_prices
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
begin
  insert into platform.plan_prices as l
    (id, plan_key, seller, livemode, currency, amount_minor, "interval", tax, created_by)
  values
    (p_id, p_plan_key, p_seller, p_livemode, p_currency, p_amount_minor, p_interval, p_tax,
     p_created_by)
  on conflict (id) do nothing;
  select * into v_line from platform.plan_prices l where l.id = p_id;
  if v_line.plan_key is distinct from p_plan_key
     or v_line.seller is distinct from p_seller
     or v_line.livemode is distinct from p_livemode
     or v_line.currency is distinct from p_currency
     or v_line.amount_minor is distinct from p_amount_minor
     or v_line.interval is distinct from p_interval
     or v_line.tax is distinct from p_tax then
    raise exception 'PRICE_EXISTS';
  end if;
  return next v_line;
end;
$fn$;

-- Sets the Stripe id, once. The same again changes nothing; another one, or one that another line
-- has: PRICE_EXISTS.
create function platform_api.plan_price_ready(
  p_id pg_catalog.uuid,
  p_stripe_price_id pg_catalog.text
) returns setof platform.plan_prices
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
begin
  if p_stripe_price_id is null then
    raise exception 'PRICE_NOT_READY';
  end if;
  select * into v_line from platform.plan_prices l where l.id = p_id for update;
  if not found then
    raise exception 'PRICE_NOT_FOUND';
  end if;
  if v_line.stripe_price_id <> p_stripe_price_id then
    raise exception 'PRICE_EXISTS';
  end if;
  if v_line.stripe_price_id is null then
    begin
      update platform.plan_prices l set stripe_price_id = p_stripe_price_id where l.id = p_id;
    exception when unique_violation then
      raise exception 'PRICE_EXISTS';
    end;
  end if;
  return query select * from platform.plan_prices l where l.id = p_id;
end;
$fn$;

-- Puts a line in use and takes the one before it out, under a lock on the plan: of two calls at once
-- the second waits, then sees what the first did. The lock holds up no signup (their foreign key takes
-- `key share`). The time is read under the lock, so that it follows the order of the calls.
create function platform_api.plan_price_use(p_id pg_catalog.uuid)
returns setof platform.plan_prices
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
  v_now pg_catalog.timestamptz;
begin
  perform 1 from platform.plans p
   where p.key = (select l.plan_key from platform.plan_prices l where l.id = p_id)
     for no key update;
  if not found then
    raise exception 'PRICE_NOT_FOUND';
  end if;
  select * into v_line from platform.plan_prices l where l.id = p_id for no key update;
  if v_line.stripe_price_id is null then
    raise exception 'PRICE_NOT_READY';
  end if;
  if not v_line.in_use then
    v_now := clock_timestamp();
    update platform.plan_prices l set in_use = false, used_until = v_now
     where l.plan_key = v_line.plan_key
       and l.seller = v_line.seller
       and l.livemode = v_line.livemode
       and l.currency = v_line.currency
       and l.interval = v_line.interval
       and l.in_use;
    update platform.plan_prices l set in_use = true, used_from = v_now, used_until = null
     where l.id = p_id;
    perform platform.plan_sale_currency_follow(v_line.plan_key, v_line.livemode);
  end if;
  return query select * from platform.plan_prices l where l.id = p_id;
end;
$fn$;

-- Takes a line out of use and puts none in. A line that is not in use stays as it is.
create function platform_api.plan_price_stop(p_id pg_catalog.uuid)
returns setof platform.plan_prices
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
begin
  perform 1 from platform.plans p
   where p.key = (select l.plan_key from platform.plan_prices l where l.id = p_id)
     for no key update;
  if not found then
    raise exception 'PRICE_NOT_FOUND';
  end if;
  select * into v_line from platform.plan_prices l where l.id = p_id for no key update;
  if v_line.in_use then
    update platform.plan_prices l set in_use = false, used_until = clock_timestamp()
     where l.id = p_id;
    perform platform.plan_sale_currency_follow(v_line.plan_key, v_line.livemode);
  end if;
  return query select * from platform.plan_prices l where l.id = p_id;
end;
$fn$;

-- Gives a line in use to every signup of its plan that has none and whose company, if there is one
-- already, never subscribed (the condition of `v_ever_subscribed` in 0641): a trial begun before the
-- first line keeps the price it was shown. Answers how many got it.
create function platform_api.plan_price_hold_started(p_id pg_catalog.uuid)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
  v_count pg_catalog.int4;
begin
  select * into v_line from platform.plan_prices l where l.id = p_id for share;
  if not found then
    raise exception 'PRICE_NOT_FOUND';
  end if;
  if not v_line.in_use then
    raise exception 'PRICE_NOT_IN_USE';
  end if;
  -- The rows first, so that the next statement, with a snapshot of its own, sees the company and the
  -- subscription of a signup it had to wait for.
  perform 1 from platform.signups s
   where s.plan_key = v_line.plan_key and s.price_id is null
     and not exists (
       select 1 from auth.subscription b
        where b.reference_id = s.tenant_id
          and b.status not in ('incomplete', 'incomplete_expired', 'paused'))
   order by s.id
     for no key update of s;
  update platform.signups s set price_id = p_id
   where s.plan_key = v_line.plan_key and s.price_id is null
     and not exists (
       select 1 from auth.subscription b
        where b.reference_id = s.tenant_id
          and b.status not in ('incomplete', 'incomplete_expired', 'paused'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

-- ---------- the client ----------

-- One line by its id, in use or not. Never who made it.
create function platform_api.plan_price_get(p_id pg_catalog.uuid)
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
  select l.id, l.plan_key, l.seller, s.name, l.livemode, l.currency, l.amount_minor, l.interval,
         l.tax, l.stripe_price_id, l.in_use, l.used_from
    from platform.plan_prices l
    join platform.sellers s on s.key = l.seller
   where l.id = p_id
$fn$;

create function platform_api.plan_price_by_stripe(p_stripe_price_id pg_catalog.text)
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
  select g.* from platform_api.plan_price_get(
    (select l.id from platform.plan_prices l where l.stripe_price_id = p_stripe_price_id)) g
$fn$;

-- Always one row at least: whether a line of the plan was ever in use in this mode, the plan's
-- currency, and beside them each line in use (null columns: none). A line that was only made does not
-- count, and is not answered.
create function platform_api.plan_prices_in_use(
  p_plan_key pg_catalog.text,
  p_livemode pg_catalog.bool
) returns table (
  ever_in_use pg_catalog.bool,
  sale_currency pg_catalog.text,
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
  select exists (select 1 from platform.plan_prices u
                  where u.plan_key = p_plan_key and u.livemode = p_livemode
                    and u.used_from is not null),
         (select p.sale_currency from platform.plans p where p.key = p_plan_key),
         g.*
    from (select 1) one
    left join (platform.plan_prices l cross join lateral platform_api.plan_price_get(l.id) g)
      on l.plan_key = p_plan_key and l.livemode = p_livemode and l.in_use
   order by g.currency, g.interval, g.seller
$fn$;

-- Stores the price on a started signup of the line's plan while the line is in use. True: the signup
-- has this price, now or since before. The line is read first and `for share`: a `plan_price_use` at
-- that moment is seen before or after, never in between.
create function platform_api.signup_set_price(
  p_signup_id pg_catalog.uuid,
  p_price_id pg_catalog.uuid
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_line platform.plan_prices;
  v_signup platform.signups;
begin
  select * into v_line from platform.plan_prices l where l.id = p_price_id for share;
  if not found then
    return false;
  end if;
  select * into v_signup from platform.signups s where s.id = p_signup_id for no key update;
  if not found then
    return false;
  end if;
  if v_signup.price_id is not null then
    return v_signup.price_id = p_price_id;
  end if;
  if v_signup.status <> 'started' or v_signup.plan_key <> v_line.plan_key or not v_line.in_use then
    return false;
  end if;
  update platform.signups s set price_id = p_price_id where s.id = p_signup_id;
  return true;
end;
$fn$;

-- The line of the signup the company came from, in use or not: while the company never had a
-- subscription (`v_ever_subscribed` in 0641), and only of its present plan and of this mode.
create function platform_api.tenant_held_price(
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
    join platform.signups u on u.tenant_id = t.id
    cross join lateral platform_api.plan_price_get(u.price_id) g
   where t.id = p_tenant_id
     and g.plan_key = t.plan_key
     and g.livemode = p_livemode
     and not exists (
       select 1 from auth.subscription s
        where s.reference_id = p_tenant_id
          and s.status not in ('incomplete', 'incomplete_expired', 'paused'))
   order by u.created_at desc, u.id desc
   limit 1
$fn$;

-- Keeps the copy for staff's lists. TENANT_NOT_FOUND, PRICE_NOT_FOUND.
create function platform_api.tenant_price_note(
  p_tenant_id pg_catalog.uuid,
  p_price_id pg_catalog.uuid
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if not exists (select 1 from platform.tenants t where t.id = p_tenant_id) then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_price_id is not null
     and not exists (select 1 from platform.plan_prices l where l.id = p_price_id) then
    raise exception 'PRICE_NOT_FOUND';
  end if;
  insert into platform.tenant_billing as b (tenant_id, price_id)
  values (p_tenant_id, p_price_id)
  on conflict (tenant_id) do update
     set price_id = excluded.price_id, updated_at = now()
   where b.price_id is distinct from excluded.price_id;
end;
$fn$;

-- Opens the alert that the price at Stripe is not what the line says, or brings the open one up to
-- date: one open per line. The plan's key and one of three reasons, no amount.
create function platform_api.billing_price_differs(
  p_price_id pg_catalog.uuid,
  p_reason pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_plan_key pg_catalog.text;
begin
  if p_reason is null or p_reason not in ('archived', 'differs', 'missing') then
    raise exception 'INVALID_PRICE_REASON';
  end if;
  select l.plan_key into v_plan_key from platform.plan_prices l where l.id = p_price_id;
  if not found then
    raise exception 'PRICE_NOT_FOUND';
  end if;
  insert into platform.alerts
    (id, key, rule, severity, code, subject_kind, subject_id, params)
  values
    (gen_random_uuid(), 'billing_price_differs:' || p_price_id::pg_catalog.text,
     'billing_price_differs', 'critical', 'billing_price_differs', 'platform',
     p_price_id::pg_catalog.text,
     jsonb_build_object('planKey', v_plan_key, 'reason', p_reason))
  on conflict (key) where resolved_at is null do update
     set params = excluded.params, last_seen_at = now();
end;
$fn$;

-- ---------- who may call ----------

revoke all on function platform_api.plan_price_add(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool, pg_catalog.text,
  pg_catalog.int8, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) from public;
revoke all on function platform_api.plan_price_ready(pg_catalog.uuid, pg_catalog.text) from public;
revoke all on function platform_api.plan_price_use(pg_catalog.uuid) from public;
revoke all on function platform_api.plan_price_stop(pg_catalog.uuid) from public;
revoke all on function platform_api.plan_price_hold_started(pg_catalog.uuid) from public;
revoke all on function platform_api.plan_price_get(pg_catalog.uuid) from public;
revoke all on function platform_api.plan_price_by_stripe(pg_catalog.text) from public;
revoke all on function platform_api.plan_prices_in_use(pg_catalog.text, pg_catalog.bool) from public;
revoke all on function platform_api.signup_set_price(pg_catalog.uuid, pg_catalog.uuid) from public;
revoke all on function platform_api.tenant_held_price(pg_catalog.uuid, pg_catalog.bool) from public;
revoke all on function platform_api.tenant_price_note(pg_catalog.uuid, pg_catalog.uuid) from public;
revoke all on function platform_api.billing_price_differs(pg_catalog.uuid, pg_catalog.text)
  from public;

grant execute on function platform_api.plan_price_add(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool, pg_catalog.text,
  pg_catalog.int8, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) to erp_admin;
grant execute on function platform_api.plan_price_ready(pg_catalog.uuid, pg_catalog.text)
  to erp_admin;
grant execute on function platform_api.plan_price_use(pg_catalog.uuid) to erp_admin;
grant execute on function platform_api.plan_price_stop(pg_catalog.uuid) to erp_admin;
grant execute on function platform_api.plan_price_hold_started(pg_catalog.uuid) to erp_admin;

grant execute on function platform_api.plan_price_get(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.plan_price_by_stripe(pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.plan_prices_in_use(pg_catalog.text, pg_catalog.bool)
  to erp_client, erp_admin;
grant execute on function platform_api.signup_set_price(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_held_price(pg_catalog.uuid, pg_catalog.bool)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_note(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.billing_price_differs(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
