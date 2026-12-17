-- The billing state of a tenant, computed from dates and rules (docs/design/part-06.md 2.13, 2.14
-- and 3.3 block `0641`, track T06B, requirements Q6.30 and Q6.31). What a tenant may do never
-- depends on a job having run: `billing_state` reads the dates, the tenant's policy, its
-- subscription and its trial on every call, and `billing_stage` (T01A) becomes a call of it with
-- the same name, columns and stage names. The stored copy (`tenant_billing.state`) is kept in step
-- by `billing_advance` (migration 0644, T06BS02b); the last statement of this file fills it once.
-- Every function: security definer, `pg_temp` last in its search_path, every table and type
-- named with its schema, executable by `erp_client` and `erp_admin` by name only.

alter table platform.tenant_billing
  add column trial_ends_at timestamptz,
  add column trial_offer_id uuid references platform.trial_offers (id),
  add column state text not null default 'active',
  add column state_since timestamptz not null default now(),
  add constraint tenant_billing_state_check
    check (state in ('trialing', 'active', 'past_due', 'restricted', 'shut', 'closed'));

-- The state, the stage the request path follows, and the dates and rules behind them. The first
-- rule that fits decides:
--   1. the tenant is closed: `closed`, stage `shut`;
--   2. a payment is overdue (`past_due_since`): `past_due`, then `restricted`, then `shut` (T01A's
--      formulas; per-tenant day counts win over the policy's, `grace_until`/`shut_until` over
--      both); a failed payment never gives `closed`;
--   3. a card-less trial: `trial_ends_at` is set and the tenant never had a row in
--      `auth.subscription`, whatever its status, except one Stripe never got a first payment for
--      (`incomplete`, `incomplete_expired`, `paused`): `trialing` until the end, `restricted`
--      until `close_at` (`shut_until`, else the end plus the policy's `trial_readonly_days`), then
--      `closed`, stage `shut`. A trial that was paid and whose subscription ended is `active`;
--      a checkout that never paid leaves the trial ending as one without payment;
--   4. its newest live subscription is trialing: `trialing` until the subscription's trial end;
--   5. otherwise `active`.
-- The policy is the one named in the tenant's overrides, else its plan's, else `default`.
create or replace function platform_api.billing_state(p_tenant_id pg_catalog.uuid)
returns table (
  state pg_catalog.text,
  stage pg_catalog.text,
  trial_ends_at pg_catalog.timestamptz,
  restricted_at pg_catalog.timestamptz,
  shut_at pg_catalog.timestamptz,
  close_at pg_catalog.timestamptz,
  policy_key pg_catalog.text,
  reminder_days pg_catalog.int4[],
  readonly_features pg_catalog.text[],
  trial_features_off pg_catalog.text[],
  trial_limits pg_catalog.jsonb
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_now pg_catalog.timestamptz := now();
  v_status pg_catalog.text;
  v_wanted pg_catalog.text;
  v_policy pg_catalog.text;
  v_policy_grace pg_catalog.int4;
  v_policy_shut pg_catalog.int4;
  v_trial_readonly pg_catalog.int4;
  v_reminder pg_catalog.int4[];
  v_readonly pg_catalog.text[];
  v_grace_days pg_catalog.int4;
  v_shut_days pg_catalog.int4;
  v_grace_until pg_catalog.timestamptz;
  v_shut_until pg_catalog.timestamptz;
  v_since pg_catalog.timestamptz;
  v_trial_ends pg_catalog.timestamptz;
  v_offer pg_catalog.uuid;
  v_ever_subscribed pg_catalog.bool;
  v_sub_status pg_catalog.text;
  v_sub_trial_end pg_catalog.timestamptz;
  v_features_off pg_catalog.text[];
  v_limits pg_catalog.jsonb;
  v_state pg_catalog.text;
  v_stage pg_catalog.text;
  v_trial_out pg_catalog.timestamptz;
  v_restricted pg_catalog.timestamptz;
  v_shut pg_catalog.timestamptz;
  v_close pg_catalog.timestamptz;
begin
  select t.status, coalesce(o.billing_policy, pl.billing_policy, 'default'),
         o.grace_days, o.shut_days, o.grace_until, o.shut_until,
         b.past_due_since, b.trial_ends_at, b.trial_offer_id
    into v_status, v_wanted, v_grace_days, v_shut_days, v_grace_until, v_shut_until,
         v_since, v_trial_ends, v_offer
    from platform.tenants t
    left join platform.plans pl on pl.key = t.plan_key
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_billing b on b.tenant_id = t.id
   where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;

  -- The named policy, else `default`; without either row the defaults of 0640's columns.
  select bp.key, bp.grace_days, bp.shut_days, bp.trial_readonly_days, bp.reminder_days,
         bp.readonly_features
    into v_policy, v_policy_grace, v_policy_shut, v_trial_readonly, v_reminder, v_readonly
    from platform.billing_policy bp
   where bp.key = v_wanted or bp.key = 'default'
   order by (bp.key = v_wanted) desc
   limit 1;
  if not found then
    v_policy := 'default';
    v_policy_grace := 14;
    v_policy_shut := 30;
    v_trial_readonly := 30;
    v_reminder := '{0,3,7,12}'::pg_catalog.int4[];
    v_readonly := null;
  end if;

  -- A subscription row ends the card-less trial's rule unless its first payment never came.
  v_ever_subscribed := exists (
    select 1 from auth.subscription s
     where s.reference_id = p_tenant_id
       and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  select s.status, s.trial_end
    into v_sub_status, v_sub_trial_end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.status in ('active', 'trialing', 'past_due')
   order by coalesce(s.period_start, s.trial_start) desc nulls last, s.id desc
   limit 1;

  if v_status = 'closed' then
    v_state := 'closed';
    v_stage := 'shut';
  elsif v_since is not null then
    v_grace_days := coalesce(v_grace_days, v_policy_grace);
    v_shut_days := coalesce(v_shut_days, v_policy_shut);
    v_restricted := coalesce(v_grace_until,
                             v_since + v_grace_days * '1 day'::pg_catalog.interval);
    v_shut := coalesce(v_shut_until,
                       v_restricted + greatest(v_shut_days - v_grace_days, 0)
                                      * '1 day'::pg_catalog.interval);
    if v_now < v_restricted then
      v_state := 'past_due';
    elsif v_now < v_shut then
      v_state := 'restricted';
    else
      v_state := 'shut';
    end if;
    v_stage := v_state;
  elsif v_trial_ends is not null and not v_ever_subscribed then
    v_trial_out := v_trial_ends;
    v_restricted := v_trial_ends;
    v_close := coalesce(v_shut_until,
                        v_trial_ends + v_trial_readonly * '1 day'::pg_catalog.interval);
    v_shut := v_close;
    if v_now < v_trial_ends then
      v_state := 'trialing';
      v_stage := 'ok';
    elsif v_now < v_close then
      v_state := 'restricted';
      v_stage := 'restricted';
    else
      v_state := 'closed';
      v_stage := 'shut';
    end if;
  elsif v_sub_status = 'trialing' then
    v_state := 'trialing';
    v_stage := 'ok';
    v_trial_out := v_sub_trial_end;
  else
    v_state := 'active';
    v_stage := 'ok';
  end if;

  if v_state = 'trialing' and v_offer is not null then
    select f.features_off, f.limits
      into v_features_off, v_limits
      from platform.trial_offers f
     where f.id = v_offer;
  end if;

  return query select v_state, v_stage, v_trial_out, v_restricted, v_shut, v_close, v_policy,
                      v_reminder, v_readonly, v_features_off, v_limits;
end;
$$;

revoke all on function platform_api.billing_state(pg_catalog.uuid) from public;
grant execute on function platform_api.billing_state(pg_catalog.uuid) to erp_client, erp_admin;

-- T01A's stage: same name, columns and stage names, now computed by `billing_state`.
create or replace function platform_api.billing_stage(p_tenant_id pg_catalog.uuid)
returns table (
  stage pg_catalog.text,
  restricted_at pg_catalog.timestamptz,
  shut_at pg_catalog.timestamptz
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select s.stage, s.restricted_at, s.shut_at from platform_api.billing_state(p_tenant_id) s
$$;

revoke all on function platform_api.billing_stage(pg_catalog.uuid) from public;
grant execute on function platform_api.billing_stage(pg_catalog.uuid) to erp_client, erp_admin;

-- The plan of a tenant follows the price of its subscription (design 2.16): the webhook and
-- `billing.change` call this. A retired plan still exists, so a tenant on it can follow it.
create or replace function platform_api.tenant_set_plan(
  p_tenant_id pg_catalog.uuid,
  p_plan_key pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
begin
  if not exists (select 1 from platform.plans p where p.key = p_plan_key) then
    raise exception 'UNKNOWN_PLAN';
  end if;
  update platform.tenants t set plan_key = p_plan_key where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
end;
$$;

revoke all on function platform_api.tenant_set_plan(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.tenant_set_plan(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- The plans a visitor or a tenant may choose: active and public, with their features (sorted)
-- and limits; ordered by `sort`, then key. Plan data only: no tenant is read.
create or replace function platform_api.plans_public()
returns table (
  key pg_catalog.text,
  name pg_catalog.text,
  description pg_catalog.jsonb,
  seat_min pg_catalog.int4,
  seat_max pg_catalog.int4,
  sort pg_catalog.int4,
  features pg_catalog.text[],
  limits pg_catalog.jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select p.key, p.name, p.description, p.seat_min, p.seat_max, p.sort,
         array(select pf.feature_key from platform.plan_features pf
                where pf.plan_key = p.key order by pf.feature_key),
         p.limits
    from platform.plans p
   where p.status = 'active' and p.public
   order by p.sort, p.key
$$;

revoke all on function platform_api.plans_public() from public;
grant execute on function platform_api.plans_public() to erp_client, erp_admin;

-- Existing tenants: the stored copy takes the computed state, so a tenant past its grace is
-- stored `restricted` or `shut`, exactly the stage T01A already gives it, and no tenant changes
-- stage. `state_since` is when the state began where the dates say it (the start of the overdue
-- payment, `restricted_at`, `shut_at`, the closing), never later than now; else now. The notices
-- for the past are inserted as sent by migration 0644 (T06BS02b).
update platform.tenant_billing b
   set (state, state_since) = (
     select s.state,
            least(now(), coalesce(
              case s.state
                when 'past_due' then b.past_due_since
                when 'restricted' then s.restricted_at
                when 'shut' then s.shut_at
                when 'closed' then coalesce(s.close_at, (
                  select t.closed_at from platform.tenants t where t.id = b.tenant_id))
              end,
              now()))
       from platform_api.billing_state(b.tenant_id) s
   );
