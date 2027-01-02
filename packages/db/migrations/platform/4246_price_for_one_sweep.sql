-- The company is told of another price, then pays it from a next period on (track TOF3, step TOF3S07,
-- requirement Q42.304). Stands on 4245, whose head says what a row of `platform.tenant_prices` means.
-- Additive; it uses no table or function of 59xx and replaces none of them, so it runs before them on a new
-- database and after them on one that exists.
--
-- What the billing sweep (packages/server/src/billing/price-grant.ts) and the job that mails
-- (packages/server/src/jobs/billing-price-notice.ts) ask and note here. The order of one row:
--   due        handed out (`tenant_prices_due`), at most once in 60 minutes, whether the caller comes to it or not;
--   telling    `tenant_price_telling`, right before the mail: from when the price may count, by what is paid now;
--   told       `tenant_price_told`, after every mail: `told_at`, and `not_before` counted from it again;
--   may change `tenant_price_may_change`, right before Stripe is asked: the one place that says yes;
--   applied    `tenant_price_applied`, after the subscription was read at Stripe and has this price.
-- `tenant_price_note` names a price and no subscription, so of two side by side it may speak of the other one.
-- It applies a row no more: it has the row looked at. So a price that was promised is never taken for paid
-- because of another subscription.
-- A row that was told and then replaced or taken back: one more mail, unless a newer price is told instead
-- (`back_told_at`).
-- A company that was told of a price "from your next bill" and is billed at the one of before all the same: staff
-- hear of it (`billed_before` of `tenant_price_missed`), whatever becomes of the row after that bill. While the
-- row is open, by who looks at its subscription; taken back or replaced, by `tenants.price.give`, which has just
-- read Stripe; ended by a change of the plan or with its subscription, by one look of the sweep (todo `billed`).
--
-- Of a day the mail can name: `not_before` is the first midnight in UTC that is 14 days or more after the mail,
-- so that "the first period that begins on or after that day" is exactly what is charged.
--
-- Locks as in 4245: whoever writes a row holds the row of its company, and reads the row again under it. Then
-- come `platform.alerts`, last. `tenant_prices_due` waits for no company: one that is locked is left out.
-- Every function of `platform_api` here takes the company beside the row: a row of another one is none.

alter table platform.tenant_prices
  -- When it was last handed out; null: not since something new became known of it.
  add column claimed_at timestamptz,
  -- When this price was seen to be paid, by a note that names no subscription: it is looked at.
  add column noted_at timestamptz,
  -- When `tenant_price_may_change` last said yes: Stripe is asked right after it. What arrives of a change that
  -- was on its way while staff ended the row is put back; a price that came another way is not.
  add column sent_at timestamptz,
  -- When the company was told that the price it was told of does not come, or it turned out that it stays on
  -- the subscription all the same, so that there is nothing to tell. Of a row that ended by a change of the plan
  -- or with its subscription, of which nobody is told anything: when it was looked at what was billed (`billed`).
  add column back_told_at timestamptz;

-- ---------- helpers ----------

-- So long before the end of a period a higher price may be put on the subscription, at the earliest.
create function platform.tenant_price_window()
returns pg_catalog.interval
language sql
immutable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select '48 hours'::pg_catalog.interval
$fn$;

-- The first midnight in UTC at or after that time; null of null.
create function platform.tenant_price_day(p_at pg_catalog.timestamptz)
returns pg_catalog.timestamptz
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select case when d.day = p_at then d.day else d.day + '24 hours'::pg_catalog.interval end
    from (select date_trunc('day', p_at, 'UTC') as day) d
$fn$;

-- That row of that company under the lock of 4245; no row (all null) when there is none.
create function platform.tenant_price_locked(p_tenant_id pg_catalog.uuid, p_id pg_catalog.uuid)
returns platform.tenant_prices
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  select p.* into v_row from platform.tenant_prices p
   where p.id = p_id and p.tenant_id = p_tenant_id for update;
  return v_row;
end
$fn$;

-- What is to be done about a row now, by our own rows; null: nothing.
--   `over`   its subscription is over, and nobody noted it: the row is to end
--   `tell`   the company has no subscription that runs and was not told
--   `look`   its subscription is to be read at Stripe: the company was not told, or may pay the price from now
--            on, or seems to pay it; or the row names none though one runs
--   `back`   what the company was told does not come, and it was not told that
--   `billed` it was told of a price from its next bill on, and the row ended by a change of the plan or with its
--            subscription: whether a bill came at the price of before until then is to be seen at Stripe, once
-- A subscription that ends with its present period, or is unpaid, is left alone: the row waits. But for the first
-- two days of a period that began after such a mail: `look`, until staff have the alert that it was billed so.
create function platform.tenant_price_todo(p_id pg_catalog.uuid)
returns pg_catalog.text
language plpgsql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
  v_sub auth.subscription;
  v_runs pg_catalog.text;
  v_fits pg_catalog.bool;
begin
  select p.* into v_row from platform.tenant_prices p where p.id = p_id;
  if not found or v_row.applied_at is not null then
    return null;
  end if;
  if v_row.ended_why in ('plan_changed', 'subscription_over') then
    return case when v_row.told_at is not null and v_row.not_before is null and v_row.back_told_at is null
                     and v_row.stripe_subscription_id is not null
                then 'billed' end;
  end if;
  select t.status <> 'closed' and l.plan_key = t.plan_key into v_fits
    from platform.tenants t
    join platform.plan_prices l on l.id = v_row.price_id
   where t.id = v_row.tenant_id;
  if not coalesce(v_fits, false) then
    return null;
  end if;
  v_runs := platform.tenant_subscription_now(v_row.tenant_id);
  select s.* into v_sub from auth.subscription s
   where s.stripe_subscription_id = v_row.stripe_subscription_id
     and s.reference_id = v_row.tenant_id
     and s.status in ('active', 'trialing', 'past_due');

  if v_row.ended_at is not null then
    -- (A change that was on its way when staff took the price back has arrived by then.)
    if v_row.ended_why in ('replaced', 'taken_back')
       and v_row.told_at is not null and v_row.back_told_at is null
       and v_row.ended_at <= now() - '5 minutes'::pg_catalog.interval
       and (v_sub.id is not null or (v_row.stripe_subscription_id is null and v_runs is null))
       and not exists (
         select 1 from platform.tenant_prices n
          where n.tenant_id = v_row.tenant_id
            and (n.given_at, n.id) > (v_row.given_at, v_row.id)
            and (n.ended_at is null or n.told_at is not null)) then
      return 'back';
    end if;
    return null;
  end if;

  if platform.tenant_price_over(v_row.tenant_id, v_row.stripe_subscription_id) then
    return 'over';
  end if;
  if v_row.stripe_subscription_id is null then
    return case when v_runs is not null then 'look' when v_row.told_at is null then 'tell' end;
  end if;
  if v_sub.id is null then
    return null;
  end if;
  if v_row.noted_at is not null then
    return 'look';
  end if;
  if v_sub.cancel_at_period_end or v_sub.cancel_at <= v_sub.period_end then
    return case when v_row.told_at < v_sub.period_start and v_row.not_before is null
                     and v_sub.period_start > now() - '2 days'::pg_catalog.interval
                     and not exists (
                       select 1 from platform.alerts a
                        where a.key = 'billing_price_refused:billed_before:' || v_row.id::pg_catalog.text)
                then 'look' end;
  end if;
  if v_row.told_at is null or v_row.not_before is null then
    return 'look';
  end if;
  return case when v_sub.period_end >= v_row.not_before
                   and v_sub.period_end > now()
                   and v_sub.period_end <= now() + platform.tenant_price_window()
              then 'look' end;
end
$fn$;

-- The alerts of a row end with what they say: that the company was not told, once it was; that Stripe did not
-- take the price, once it is applied or over, or what holds instead is there and was told. Those of the rows
-- before it end with it too: a newer price that was told speaks for them, and one that is applied takes the
-- place of whatever was left on the subscription. Two things are for a person to close: that a price stayed
-- which was taken back (`taken_back_late`), and that a bill came at the price of before (`billed_before`, an
-- alert with a key of its own, which is none of these).
create function platform.tenant_prices_settled()
returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_told pg_catalog.bool := old.told_at is null and new.told_at is not null;
  v_applied pg_catalog.bool := old.applied_at is null and new.applied_at is not null;
begin
  update platform.alerts a set resolved_at = now()
   where a.resolved_at is null
     and a.key in (
       select kind.rule || ':' || p.id::pg_catalog.text
         from platform.tenant_prices p
        cross join (values ('billing_price_untold'), ('billing_price_refused')) kind (rule)
        where p.tenant_id = new.tenant_id
          and case when p.id = new.id then kind.rule = 'billing_price_untold' or not v_told
                   else (p.given_at, p.id) < (new.given_at, new.id)
                        and (v_applied or (v_told and kind.rule = 'billing_price_untold')) end)
     and not (a.rule = 'billing_price_refused' and a.params ->> 'code' = 'taken_back_late');
  return null;
end
$fn$;

create trigger tenant_prices_settled after update on platform.tenant_prices
  for each row
  when ((old.told_at is null and new.told_at is not null)
        or (old.back_told_at is null and new.back_told_at is not null)
        or (old.applied_at is null and new.applied_at is not null)
        or (old.ended_at is null and new.ended_at is not null))
  execute function platform.tenant_prices_settled();

-- ---------- the sweep ----------

-- At most `p_limit` rows of companies that `p_region` serves that something is to be done about, the longest not
-- handed out first. Each counts as handed out now and is not again for 60 minutes. One that is over is ended
-- here and not handed out. `stripe_subscription_id`: the one to be read, also for a row that names none yet.
-- INVALID_LIMIT.
create function platform_api.tenant_prices_due(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  id pg_catalog.uuid,
  todo pg_catalog.text,
  stripe_subscription_id pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_regions pg_catalog.text[];
  v_row platform.tenant_prices;
  v_todo pg_catalog.text;
  v_handed pg_catalog.int4 := 0;
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  select array_agg(k.id) into v_regions
    from (select r.id from platform.regions r union select p_region) k
   where platform.serving_region(k.id) = p_region;
  for v_row in
    select p.* from platform.tenant_prices p
      join platform.tenants t on t.id = p.tenant_id
     where p.applied_at is null and p.back_told_at is null
       and (p.ended_at is null or p.told_at is not null)
       and (p.claimed_at is null or p.claimed_at <= now() - '60 minutes'::pg_catalog.interval)
       and t.status <> 'closed' and t.region = any (v_regions)
     order by p.claimed_at nulls first, p.given_at, p.id
  loop
    exit when v_handed >= p_limit;
    continue when platform.tenant_price_todo(v_row.id) is null;
    perform 1 from platform.tenants t where t.id = v_row.tenant_id for no key update skip locked;
    continue when not found;
    -- Under the lock: another one may have been handed it, or have done it, meanwhile.
    select p.* into v_row from platform.tenant_prices p
     where p.id = v_row.id
       and (p.claimed_at is null or p.claimed_at <= now() - '60 minutes'::pg_catalog.interval)
       for update;
    continue when not found;
    v_todo := platform.tenant_price_todo(v_row.id);
    if v_todo = 'over' then
      update platform.tenant_prices p set ended_at = now(), ended_why = 'subscription_over'
       where p.id = v_row.id;
    elsif v_todo is not null then
      update platform.tenant_prices p set claimed_at = now() where p.id = v_row.id;
      tenant_id := v_row.tenant_id;
      id := v_row.id;
      todo := v_todo;
      stripe_subscription_id := coalesce(
        v_row.stripe_subscription_id, platform.tenant_subscription_now(v_row.tenant_id));
      return next;
      v_handed := v_handed + 1;
    end if;
  end loop;
end
$fn$;

-- A row as it is now: what it is for, and how far it is. Never why it was given or by whom.
--   runs_subscription_id   the company's subscription that runs, by our rows; null: none
--   ended_at               null also of one that is over and nobody noted it
--   ended_why              also `subscription_over` of that one
--   back_due               the company is to be told now that it does not come
--   was_not_higher         the line held before is one of ours and not higher than this one
--   replaces_told_at       when the company was told of an earlier price that did not come, if it was not told
--                          of another one since
--   on_its_way             it ended within 5 minutes of the last yes of `tenant_price_may_change`: a change to it
--                          can have arrived after that. Later it cannot, and what had arrived before staff saw
--                          as the price held. Not once the company was told, or needs not be (`back_told_at`)
create function platform_api.tenant_price_get(p_tenant_id pg_catalog.uuid, p_id pg_catalog.uuid)
returns table (
  stripe_subscription_id pg_catalog.text,
  runs_subscription_id pg_catalog.text,
  price_id pg_catalog.uuid,
  was_price_id pg_catalog.uuid,
  was_not_higher pg_catalog.bool,
  not_before pg_catalog.timestamptz,
  told_at pg_catalog.timestamptz,
  applied pg_catalog.bool,
  ended_at pg_catalog.timestamptz,
  ended_why pg_catalog.text,
  back_due pg_catalog.bool,
  replaces_told_at pg_catalog.timestamptz,
  on_its_way pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.stripe_subscription_id,
         platform.tenant_subscription_now(p.tenant_id),
         p.price_id,
         p.was_price_id,
         p.was_price_id is not null and platform.tenant_price_not_before(
           p.was_price_id, l.amount_minor, l.currency, l."interval", l.tax) is null,
         p.not_before,
         p.told_at,
         p.applied_at is not null,
         p.ended_at,
         case when p.applied_at is null and p.ended_at is null
                   and platform.tenant_price_over(p.tenant_id, p.stripe_subscription_id)
              then 'subscription_over' else p.ended_why end,
         coalesce(platform.tenant_price_todo(p.id) = 'back', false),
         (select case when e.ended_why in ('replaced', 'taken_back') and e.back_told_at is null
                      then e.told_at end
            from platform.tenant_prices e
            join platform.plan_prices o on o.id = e.price_id and o.plan_key = l.plan_key
           where e.tenant_id = p.tenant_id
             and (e.given_at, e.id) < (p.given_at, p.id)
             and (e.told_at is not null or e.applied_at is not null)
           order by e.given_at desc, e.id desc
           limit 1),
         coalesce(p.back_told_at is null
                  and p.ended_at <= p.sent_at + '5 minutes'::pg_catalog.interval, false)
    from platform.tenant_prices p
    join platform.plan_prices l on l.id = p.price_id
   where p.id = p_id and p.tenant_id = p_tenant_id
$fn$;

-- Right before the company is told, by the subscription the mail speaks of (null: it has none) and the price per
-- user that is paid on it, as Stripe says it (`p_amount` null: it cannot be said). No row: nothing is to be told,
-- because the price is not open any more, was told, or is meant for another subscription by now. Else from when
-- the price may count, which is stored; null: from the next bill on, because it is not higher, or, without a
-- subscription, from the day the company buys.
create function platform_api.tenant_price_telling(
  p_tenant_id pg_catalog.uuid,
  p_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_amount pg_catalog.int8,
  p_currency pg_catalog.text,
  p_interval pg_catalog.text,
  p_tax pg_catalog.text
) returns table (not_before pg_catalog.timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
begin
  v_row := platform.tenant_price_locked(p_tenant_id, p_id);
  if v_row.id is null or v_row.applied_at is not null or v_row.ended_at is not null
     or v_row.told_at is not null
     or v_row.stripe_subscription_id is distinct from p_stripe_subscription_id
     or platform.tenant_price_over(p_tenant_id, p_stripe_subscription_id)
     or (p_stripe_subscription_id is null
         and platform.tenant_subscription_now(p_tenant_id) is not null) then
    return;
  end if;
  not_before := case when p_stripe_subscription_id is not null then
    platform.tenant_price_day(platform.tenant_price_not_before(
      v_row.price_id, p_amount, p_currency, p_interval, p_tax)) end;
  update platform.tenant_prices p set not_before = tenant_price_telling.not_before where p.id = p_id;
  return next;
end
$fn$;

-- The company was told by mail what the row says for that subscription (null: for none). From now on the days
-- before a higher price are counted again. Also of a row that ended while the mail was on its way. False, and
-- nothing written, when it is meant for another subscription by now, or was told before.
create function platform_api.tenant_price_told(
  p_tenant_id pg_catalog.uuid,
  p_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
begin
  v_row := platform.tenant_price_locked(p_tenant_id, p_id);
  if v_row.id is null or v_row.told_at is not null
     or v_row.stripe_subscription_id is distinct from p_stripe_subscription_id then
    return false;
  end if;
  update platform.tenant_prices p
     set told_at = now(),
         -- What follows is looked at by the next sweep.
         claimed_at = null,
         not_before = case when p.ended_at is null and p.applied_at is null and p.not_before is not null
           then greatest(p.not_before, platform.tenant_price_day(now() + platform.tenant_price_notice()))
           else p.not_before end
   where p.id = p_id;
  return true;
end
$fn$;

-- The company was told that the price it was told of does not come, or needs not be told since it stays (see the
-- column). False when that was not to be told.
create function platform_api.tenant_price_back_told(p_tenant_id pg_catalog.uuid, p_id pg_catalog.uuid)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
begin
  v_row := platform.tenant_price_locked(p_tenant_id, p_id);
  if v_row.id is null or v_row.ended_at is null or v_row.told_at is null
     or v_row.back_told_at is not null then
    return false;
  end if;
  update platform.tenant_prices p set back_told_at = now() where p.id = p_id;
  return true;
end
$fn$;

-- Whether that subscription may be changed to the price now. What is paid on it (`p_amount` to `p_tax`) and the
-- end of its present period are what Stripe says at this moment.
--   `yes`          the company was told, and the price is not higher; or it is, was told as a higher one, and
--                  the period ends within 48 hours and not before the day that was told. Not in the last 5
--                  minutes, in which the next period could have begun when Stripe does it
--   `wait`         a higher price whose time has not come
--   `untold`       the company was not told
--   `unannounced`  it is higher than what is paid now, and was told as one that is not
--   `gone`         the row is over, or meant for another subscription
-- A yes is noted (`sent_at`): the change is on its way from now on.
create function platform_api.tenant_price_may_change(
  p_tenant_id pg_catalog.uuid,
  p_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_amount pg_catalog.int8,
  p_currency pg_catalog.text,
  p_interval pg_catalog.text,
  p_tax pg_catalog.text,
  p_period_end pg_catalog.timestamptz
) returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
begin
  v_row := platform.tenant_price_locked(p_tenant_id, p_id);
  if v_row.id is null or v_row.applied_at is not null or v_row.ended_at is not null
     or p_stripe_subscription_id is null
     or v_row.stripe_subscription_id is distinct from p_stripe_subscription_id then
    return 'gone';
  end if;
  if v_row.told_at is null then
    return 'untold';
  end if;
  if platform.tenant_price_not_before(
       v_row.price_id, p_amount, p_currency, p_interval, p_tax) is not null then
    if v_row.not_before is null then
      return 'unannounced';
    end if;
    if (p_period_end >= v_row.not_before
        and p_period_end > now() + '5 minutes'::pg_catalog.interval
        and p_period_end <= now() + platform.tenant_price_window()) is not true then
      return 'wait';
    end if;
  end if;
  update platform.tenant_prices p set sent_at = now() where p.id = p_id;
  return 'yes';
end
$fn$;

-- That subscription was read at Stripe and has the price: the row is done. False when it was over by then, or is
-- meant for another subscription.
create function platform_api.tenant_price_applied(
  p_tenant_id pg_catalog.uuid,
  p_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
begin
  v_row := platform.tenant_price_locked(p_tenant_id, p_id);
  if v_row.id is null or v_row.applied_at is not null or v_row.ended_at is not null
     or p_stripe_subscription_id is null
     or v_row.stripe_subscription_id is distinct from p_stripe_subscription_id then
    return false;
  end if;
  update platform.tenant_prices p set applied_at = now() where p.id = p_id;
  return true;
end
$fn$;

-- It did not come to pass this time; the row stays as it is and is handed out again. Staff see it: one alert for
-- a row and kind, brought up to date while it is open. `p_code`:
--   `nobody`, `mail_failed`   the company was not told: `billing_price_untold`
--   anything else             the price is not on the subscription, or one that was taken back is: the alert
--                             `billing_price_refused`, with Stripe's code or one of ours; never a text.
--                             `billed_before` is an alert of its own beside it: what Stripe says next does not
--                             take its place, and staff are mailed of both
-- One that a person closed is not opened again for the same code. True when an open alert says it.
create function platform_api.tenant_price_missed(
  p_tenant_id pg_catalog.uuid,
  p_id pg_catalog.uuid,
  p_code pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.tenant_prices;
  v_code pg_catalog.text := case when p_code ~ '^[A-Za-z0-9_.-]{1,64}$' then p_code else 'none' end;
  v_untold pg_catalog.bool := v_code in ('nobody', 'mail_failed');
  v_rule pg_catalog.text := case when v_untold then 'billing_price_untold' else 'billing_price_refused' end;
  v_key pg_catalog.text := v_rule
    || case when v_code = 'billed_before' then ':billed_before:' else ':' end || p_id::pg_catalog.text;
begin
  v_row := platform.tenant_price_locked(p_tenant_id, p_id);
  if v_row.id is null or v_row.applied_at is not null
     or (v_untold and v_row.ended_at is null and v_row.told_at is not null)
     -- (One that is over: only while the company is still to be told that it does not come.)
     or (v_row.ended_at is not null and (v_row.told_at is null or v_row.back_told_at is not null)) then
    return false;
  end if;
  -- (Its lock: whoever closes it at this moment is waited for, and the next statement sees it closed.)
  perform 1 from platform.alerts a where a.key = v_key and a.resolved_at is null for update;
  if not found and exists (
    select 1 from platform.alerts a
     where a.key = v_key and a.params ->> 'resolvedBy' = 'staff' and a.params ->> 'code' = v_code
  ) then
    return false;
  end if;
  insert into platform.alerts as a
    (id, key, rule, severity, code, subject_kind, subject_id, params)
  values
    (gen_random_uuid(), v_key, v_rule, 'warning', v_rule, 'tenant', p_tenant_id::pg_catalog.text,
     jsonb_build_object('tenantId', p_tenant_id, 'code', v_code))
  on conflict (key) where resolved_at is null do update
     set params = excluded.params, last_seen_at = now()
   where a.rule = excluded.rule;
  return found;
end
$fn$;

-- Body of 4245 but for the price that is its own. That used to apply the row; now the row is looked at, since the
-- note does not say on which subscription the price was seen (the top of this file). The row
--   ends       when its subscription is over (a change of the plan ended it before: `tenant_prices_plan_left`);
--   stays, and is from now on given for the subscription that runs, when it was given without one: counted from
--              now, and to be told (again) unless this is the price it pays;
--   is looked at by the next sweep, when this is its own price and it has a subscription.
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
    elsif v_given.stripe_subscription_id is null then
      if v_runs is not null then
        update platform.tenant_prices p
           set stripe_subscription_id = v_runs,
               told_at = null,
               claimed_at = null,
               not_before = platform.tenant_price_not_before(
                 p.price_id, v_paid.amount_minor, v_paid.currency, v_paid."interval", v_paid.tax)
         where p.id = v_given.id;
      end if;
    elsif p_price_id = v_given.price_id and v_given.noted_at is null then
      update platform.tenant_prices p set noted_at = now(), claimed_at = null where p.id = v_given.id;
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

revoke all on function platform.tenant_price_window() from public;
revoke all on function platform.tenant_price_day(pg_catalog.timestamptz) from public;
revoke all on function platform.tenant_price_locked(pg_catalog.uuid, pg_catalog.uuid) from public;
revoke all on function platform.tenant_price_todo(pg_catalog.uuid) from public;
revoke all on function platform.tenant_prices_settled() from public;
revoke all on function platform_api.tenant_prices_due(pg_catalog.text, pg_catalog.int4) from public;
revoke all on function platform_api.tenant_price_get(pg_catalog.uuid, pg_catalog.uuid) from public;
revoke all on function platform_api.tenant_price_telling(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.int8, pg_catalog.text, pg_catalog.text,
  pg_catalog.text) from public;
revoke all on function platform_api.tenant_price_told(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.tenant_price_back_told(pg_catalog.uuid, pg_catalog.uuid) from public;
revoke all on function platform_api.tenant_price_may_change(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.int8, pg_catalog.text, pg_catalog.text,
  pg_catalog.text, pg_catalog.timestamptz) from public;
revoke all on function platform_api.tenant_price_applied(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.tenant_price_missed(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.tenant_price_note(pg_catalog.uuid, pg_catalog.uuid) from public;

grant execute on function platform_api.tenant_prices_due(pg_catalog.text, pg_catalog.int4)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_get(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_telling(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.int8, pg_catalog.text, pg_catalog.text,
  pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_told(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_back_told(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_may_change(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.int8, pg_catalog.text, pg_catalog.text,
  pg_catalog.text, pg_catalog.timestamptz) to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_applied(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_missed(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.tenant_price_note(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
