-- An older subscription whose end Stripe refused is seen by staff and asked for again (track TUI26, step
-- TUI26S03a; autobuild/SPEC.md, decision D17). Additive; it replaces no function.
--
-- Who cancels while an older `unpaid` subscription holds a debt has two ends asked for: that of the
-- subscription that runs, and after its last day that of the older one, so that whoever pays the debt later is
-- not charged anew every month (packages/server/src/billing/cancel.ts, step 5). The second one is a wish:
-- noted here before Stripe is asked for either, and gone once it is settled. While Stripe refuses it or gives no answer it
-- stays, the sweep asks again once a day (packages/server/src/billing/end-wish.ts), and staff see one alert.
--
-- A wish stands while all of this is so, by our own rows:
--   the subscription is `unpaid`, and a debt clock runs (else it was paid, or is over);
--   no subscription of the workspace goes on without an end (else the cancellation was taken back, or a new
--   plan was bought, and the end of the older one would make its debt disappear beside one that is paid).
-- One that stands no more is deleted and its alert closed, but for one: while a request may still be at Stripe
-- (`under_way`: its answer was lost, or its process died) and the workspace goes on, the wish stays without
-- an alert until Stripe was looked at, and an end that came of it after all was taken back. So one noted before
-- the subscription that runs was cancelled outlives a press whose answer was lost: it stands once our row knows.
--
-- The debt itself, its clock and access are not touched here: they are what 5990 and 5993 say.
--
-- Stripe ids and times only, of no tenant by name, as `billing_end_checks`: the tenant is that of the
-- subscription, and one that was deleted leaves a wish without a subscription, which the next sweep deletes.
--
-- Locks: the wish, then its alert. No other row is locked, so nothing here waits for the order of 5990.

create table platform.billing_end_wishes (
  stripe_subscription_id text primary key,
  -- The last paid day the customer cancelled to: the subscription is never ended before it.
  last_day timestamptz not null,
  -- When Stripe was last asked for it, or the wish was last handed out.
  tried_at timestamptz not null default now(),
  -- A request may have reached Stripe whose outcome is not known.
  under_way boolean not null default true
);

-- Whether the wish for that subscription stands (`stands`), or its workspace goes on (`goes_on`), as the top of
-- this file has it; whether our row names an end (`has_end`); its workspace, and that workspace's last day.
create function platform.billing_end_wish_state(p_stripe_subscription_id pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid,
  stands pg_catalog.bool,
  goes_on pg_catalog.bool,
  has_end pg_catalog.bool,
  last_day pg_catalog.timestamptz
)
language sql
stable
rows 1
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.id,
         s.status = 'unpaid' and b.past_due_since is not null and not (e.running and not e.planned),
         s.status = 'unpaid' and b.past_due_since is not null and e.running and not e.planned,
         coalesce(s.cancel_at_period_end, false) or s.cancel_at is not null,
         e.last_day
    from auth.subscription s
    join platform.tenants t on t.id = s.reference_id
    left join platform.tenant_billing b on b.tenant_id = t.id
   cross join lateral platform.subscription_end(t.id) e
   where s.stripe_subscription_id = p_stripe_subscription_id
$fn$;

create function platform.billing_end_refused_close(p_stripe_subscription_id pg_catalog.text)
returns pg_catalog.void
language sql
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.alerts a set resolved_at = now()
   where a.key = 'billing_end_refused:' || p_stripe_subscription_id and a.resolved_at is null
$fn$;

-- Closes what stands no more: of one workspace, or of all (null).
create function platform.billing_end_wishes_close(p_tenant_id pg_catalog.uuid)
returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_id pg_catalog.text;
  v_under_way pg_catalog.bool;
  v_stands pg_catalog.bool;
  v_goes_on pg_catalog.bool;
begin
  for v_id in
    select w.stripe_subscription_id
      from platform.billing_end_wishes w
      left join lateral platform.billing_end_wish_state(w.stripe_subscription_id) x on true
     where not coalesce(x.stands, false)
       and (p_tenant_id is null or x.tenant_id = p_tenant_id)
     order by w.stripe_subscription_id
  loop
    select w.under_way into v_under_way
      from platform.billing_end_wishes w
     where w.stripe_subscription_id = v_id for update;
    continue when not found;
    -- Looked at again under its lock: it may have been cancelled anew meanwhile.
    v_stands := false;
    v_goes_on := false;
    select x.stands, x.goes_on into v_stands, v_goes_on
      from platform.billing_end_wish_state(v_id) x;
    continue when v_stands;
    if not (v_under_way and coalesce(v_goes_on, false)) then
      delete from platform.billing_end_wishes w where w.stripe_subscription_id = v_id;
    end if;
    perform platform.billing_end_refused_close(v_id);
  end loop;
end;
$fn$;

revoke all on function platform.billing_end_wish_state(pg_catalog.text) from public;
revoke all on function platform.billing_end_refused_close(pg_catalog.text) from public;
revoke all on function platform.billing_end_wishes_close(pg_catalog.uuid) from public;

-- That subscription of the workspace is to end after `p_last_day`: noted. True when the wish stands, so that
-- Stripe may be asked for it now; the sweep leaves it alone for a day. False while the workspace goes on: it is
-- noted all the same, and looked at after 10 minutes (the top of this file). False, and nothing written, when it
-- is not the workspace's, or is not `unpaid` with a debt.
create function platform_api.billing_end_wish(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_last_day pg_catalog.timestamptz
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_stands pg_catalog.bool;
begin
  select x.stands into v_stands
    from platform.billing_end_wish_state(p_stripe_subscription_id) x
   where x.tenant_id = p_tenant_id and (x.stands or x.goes_on) and p_last_day is not null;
  if not found then
    return false;
  end if;
  insert into platform.billing_end_wishes as w (stripe_subscription_id, last_day)
  values (p_stripe_subscription_id, p_last_day)
  on conflict on constraint billing_end_wishes_pkey do update
    set last_day = excluded.last_day, tried_at = now(), under_way = true;
  return v_stands;
end;
$fn$;

-- Stripe did not do it. `p_reason`: `refused`, it answered no, so nothing is under way; `no_answer`, so it may
-- have done it all the same. Staff see it: one alert for a subscription, brought up to date while it is open.
-- One that a person closed is not opened again for the same reason. `p_code`: Stripe's code, never its text.
-- True when an open alert says it. False without a wish, or when it stands no more.
create function platform_api.billing_end_wish_failed(
  p_stripe_subscription_id pg_catalog.text,
  p_reason pg_catalog.text,
  p_code pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_key pg_catalog.text := 'billing_end_refused:' || p_stripe_subscription_id;
  v_tenant pg_catalog.uuid;
  v_params pg_catalog.jsonb;
begin
  if p_reason is null or p_reason not in ('refused', 'no_answer') then
    raise exception 'INVALID_REASON';
  end if;
  update platform.billing_end_wishes w set under_way = p_reason = 'no_answer'
   where w.stripe_subscription_id = p_stripe_subscription_id;
  if not found then
    return false;
  end if;
  select x.tenant_id into v_tenant
    from platform.billing_end_wish_state(p_stripe_subscription_id) x where x.stands;
  if not found then
    return false;
  end if;
  v_params := jsonb_build_object(
    'tenantId', v_tenant,
    'subscriptionId', p_stripe_subscription_id,
    'reason', p_reason,
    'code', case when p_code ~ '^[A-Za-z0-9_.-]{1,64}$' then p_code else 'none' end);
  -- (Its lock: whoever closes it at this moment is waited for, and the next statement sees it closed.)
  perform 1 from platform.alerts a where a.key = v_key and a.resolved_at is null for update;
  if not found and exists (
    select 1 from platform.alerts a
     where a.key = v_key and a.params ->> 'resolvedBy' = 'staff' and a.params ->> 'reason' = p_reason
  ) then
    return false;
  end if;
  insert into platform.alerts as a
    (id, key, rule, severity, code, subject_kind, subject_id, params)
  values
    (gen_random_uuid(), v_key, 'billing_end_refused', 'warning', 'billing_end_refused', 'tenant',
     v_tenant::pg_catalog.text, v_params)
  on conflict (key) where resolved_at is null do update
     set params = excluded.params, last_seen_at = now()
   where a.rule = excluded.rule;
  return found;
end;
$fn$;

-- What Stripe has now is known. `p_has_end`: whether that subscription has an end there; null: it is over, or was
-- paid, so there is nothing more to wish. The wish is gone and its alert closed, true, unless the two do not
-- fit: an end beside a workspace that goes on (it was taken back meanwhile) is looked at again, and none where
-- one is wished for is asked for again. True too when there was no wish.
create function platform_api.billing_end_wish_settled(
  p_stripe_subscription_id pg_catalog.text,
  p_has_end pg_catalog.bool
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_stands pg_catalog.bool;
  v_goes_on pg_catalog.bool;
begin
  perform 1 from platform.billing_end_wishes w
    where w.stripe_subscription_id = p_stripe_subscription_id for update;
  if not found then
    return true;
  end if;
  select x.stands, x.goes_on into v_stands, v_goes_on
    from platform.billing_end_wish_state(p_stripe_subscription_id) x;
  if (p_has_end and v_goes_on) or (not p_has_end and v_stands) then
    update platform.billing_end_wishes w
       set under_way = p_has_end,
           tried_at = case when p_has_end then w.tried_at else '-infinity' end
     where w.stripe_subscription_id = p_stripe_subscription_id;
    return false;
  end if;
  delete from platform.billing_end_wishes w where w.stripe_subscription_id = p_stripe_subscription_id;
  perform platform.billing_end_refused_close(p_stripe_subscription_id);
  return true;
end;
$fn$;

-- The customer took the cancellation back: what the workspace wished stands no more.
create function platform_api.billing_end_wishes_dropped(p_tenant_id pg_catalog.uuid)
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select platform.billing_end_wishes_close(p_tenant_id)
$fn$;

-- First every wish that stands no more is closed. Then at most `p_limit` of tenants `p_region` serves, the
-- longest not tried first, with what is to be done (`todo`):
--   `record`   our row has the end by now, and nobody finished it: 10 minutes after the last try;
--   `look`     its workspace goes on, and a request may have reached Stripe: an end that came of it is taken
--              back; 10 minutes after the last try;
--   `ask`      Stripe is asked for the end again: a day after the last try.
-- Handing one out counts as the try. Of two callers at once each gets others.
create function platform_api.billing_end_wishes_take(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  stripe_subscription_id pg_catalog.text,
  last_day pg_catalog.timestamptz,
  todo pg_catalog.text,
  tried_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_regions pg_catalog.text[] := platform.billing_regions_of(p_region);
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  if p_limit = 0 then
    return;
  end if;
  perform platform.billing_end_wishes_close(null);
  return query
  with due as (
    select w.stripe_subscription_id as sub, w.tried_at as tried, x.tenant_id as tenant,
           greatest(w.last_day, x.last_day) as day,
           case when x.goes_on then 'look' when x.has_end then 'record' else 'ask' end as what
      from platform.billing_end_wishes w
     cross join lateral platform.billing_end_wish_state(w.stripe_subscription_id) x
      join platform.tenants t on t.id = x.tenant_id
     where t.region = any (v_regions)
       and (x.stands or x.goes_on)
       and w.tried_at <= now() - case when x.goes_on or x.has_end then '10 minutes'
                                      else '24 hours' end::pg_catalog.interval
     order by w.tried_at, w.stripe_subscription_id
     limit p_limit
       for update of w skip locked
  ),
  taken as (
    update platform.billing_end_wishes w
       set tried_at = now(), under_way = w.under_way or d.what = 'ask'
      from due d
     where w.stripe_subscription_id = d.sub
    returning w.stripe_subscription_id as sub, w.tried_at as at
  )
  select d.tenant, d.sub, d.day, d.what, k.at
    from due d join taken k on k.sub = d.sub
   order by d.tried, d.sub;
end;
$fn$;

revoke all on function platform_api.billing_end_wish(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz) from public;
revoke all on function platform_api.billing_end_wish_failed(
  pg_catalog.text, pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform_api.billing_end_wish_settled(pg_catalog.text, pg_catalog.bool) from public;
revoke all on function platform_api.billing_end_wishes_dropped(pg_catalog.uuid) from public;
revoke all on function platform_api.billing_end_wishes_take(pg_catalog.text, pg_catalog.int4) from public;
grant execute on function platform_api.billing_end_wish(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz) to erp_client, erp_admin;
grant execute on function platform_api.billing_end_wish_failed(
  pg_catalog.text, pg_catalog.text, pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.billing_end_wish_settled(pg_catalog.text, pg_catalog.bool)
  to erp_client, erp_admin;
grant execute on function platform_api.billing_end_wishes_dropped(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.billing_end_wishes_take(pg_catalog.text, pg_catalog.int4)
  to erp_client, erp_admin;
