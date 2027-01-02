-- What a company could go on with after a cancellation made now (track TOF3, step TOF3S11; requirement Q42.306).
-- Additive. `tenant_next_offer` (6190) names an offer once a subscription is cancelled. Whoever is asked "End the
-- subscription?" reads of it before they confirm, so there is a second question here: `tenant_offer_after_end`.
--
-- The rules stay in one place: the body of `tenant_next_offer` goes on as `platform.tenant_offer_told`, with one word
-- more (`p_if_cancelled`), and both functions ask it. `tenant_next_offer` answers what it answered, which
-- packages/db/test/platform/offer-after-end.test.ts compares with the body of 6190. WHOEVER CHANGES THE RULES OF
-- WHAT IS TOLD from here on replaces `platform.tenant_offer_told`, beside `tenant_take_offer`.
--
-- It promises nothing: an offer can be ended, used up or changed before that day, and the company can owe something
-- by then. It only leaves out what is known now: an offer that runs out before the day access would end, a debt.

-- `p_if_cancelled` false: what the company can go on with now, or from the day on that stands. True: what it could go
-- on with if its subscription were cancelled now, `from` being the day its access would then end; null unless a
-- subscription runs on. Runs with the rights of who asks, and nobody asks but the two functions below.
create function platform.tenant_offer_told(p_tenant_id pg_catalog.uuid, p_if_cancelled pg_catalog.bool)
returns pg_catalog.jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant platform.tenants;
  v_billing platform.tenant_billing;
  v_present platform.trial_offers;
  v_next platform.trial_offers;
  v_state pg_catalog.text;
  v_email_hash pg_catalog.text;
  v_after_plan pg_catalog.bool;
  v_family pg_catalog.uuid;
  v_from pg_catalog.timestamptz;
begin
  select * into v_tenant from platform.tenants t where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  v_after_plan := exists (select 1 from auth.subscription s
                           where s.reference_id = p_tenant_id
                             and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  if p_if_cancelled and not v_after_plan then
    return null;
  end if;
  if v_after_plan then
    -- First what most answer: their plan names none.
    select p.next_family into v_family from platform.plans p where p.key = v_tenant.plan_key;
    if v_family is null or v_tenant.status <> 'active' then
      return null;
    end if;
  end if;
  select * into v_billing from platform.tenant_billing b where b.tenant_id = p_tenant_id;
  select * into v_present from platform.trial_offers o where o.id = v_billing.trial_offer_id;
  if not v_after_plan then
    v_family := v_present.next_family;
  end if;
  if v_family is null then
    return null;
  end if;
  select s.state into v_state from platform_api.billing_state(p_tenant_id) s;
  if v_after_plan then
    if v_billing.past_due_since is not null or platform.billing_deletion_begun(p_tenant_id) then
      return null;
    end if;
    if p_if_cancelled then
      -- The day access would end, which a date of staff may put after the last paid day. (Null while none runs on:
      -- cancelled already, or over; and while it would stay open without a day.)
      select nullif(s.open_until, 'infinity') into v_from
        from platform_api.workspace_end(p_tenant_id) e
       cross join platform.subscription_end(p_tenant_id) s
       where e.would_end_at is not null;
      if v_from is null then
        return null;
      end if;
    elsif v_state is distinct from 'shut' then
      -- (Null for one on an offer after its plan, for one that runs on, and while no day is known.)
      select e.open_until into v_from
        from platform_api.workspace_end(p_tenant_id) e
       where e.ends_at is not null or e.ended_at is not null;
      if v_from is null then
        return null;
      end if;
    end if;
    v_email_hash := platform.company_email_hash(p_tenant_id);
  else
    if v_tenant.status <> 'active' or not coalesce(
         v_state = 'trialing'
         or (v_state = 'restricted'
             and v_billing.trial_ends_at is not null and v_billing.past_due_since is null)
         or (v_state = 'active' and not v_present.card_required and v_present.days is null), false) then
      return null;
    end if;
    select u.email_hash into v_email_hash from platform.trial_uses u
     where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1;
  end if;
  if v_email_hash is null then
    return null;
  end if;

  -- An offer that follows itself is the one the company is on: nothing to take. (Not after a plan: it is on none.)
  select * into v_next from platform.trial_offers o
   where o.family = v_family and o.offered and o.status = 'active'
     and (v_after_plan or o.id <> v_present.id) and not o.card_required
     and not (v_after_plan and o.days is not null)
     -- (Still good on the day it can be taken from, which is told with it and may have passed already.)
     and (o.valid_until is null or o.valid_until > greatest(v_from, now()))
     -- (One company counts once per family, as in `tenant_take_offer`.)
     and (o.max_uses is null
          or exists (select 1 from platform.trial_uses u join platform.trial_offers f on f.id = u.offer_id
                      where u.tenant_id = p_tenant_id and f.family = o.family)
          or platform.offer_places_left(o.family, null, null) > 0)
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
           || case when v_from is null then jsonb_build_object()
                   else jsonb_build_object('from',
                     to_char(v_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) end
      from platform.plans p
      left join platform.tenant_overrides g on g.tenant_id = p_tenant_id
     where p.key = v_next.plan_key);
end;
$fn$;
revoke all on function platform.tenant_offer_told(pg_catalog.uuid, pg_catalog.bool) from public;

-- As before (6190): what `tenant_take_offer` would give a company now, or null.
create or replace function platform_api.tenant_next_offer(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select platform.tenant_offer_told(p_tenant_id, false);
$fn$;

-- What the company could go on with if it cancelled now, by the same rules and in the same shape, or null.
create function platform_api.tenant_offer_after_end(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select platform.tenant_offer_told(p_tenant_id, true);
$fn$;
revoke all on function platform_api.tenant_offer_after_end(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_offer_after_end(pg_catalog.uuid) to erp_client, erp_admin;

-- The token meter is noted when a company goes on with an offer, while its rows are locked. The database sometimes
-- expects a hundred thousand rows of that statement where there is one, and then compiles it first (`jit`), which
-- took 1 to 3 seconds. It answers the same without. WHOEVER REPLACES THE FUNCTION keeps this setting.
alter function platform.meter_note(pg_catalog.uuid[]) set jit = off;
