-- One subscription per workspace (track TUI08, step TUI08S12a; the design is the head comment of
-- packages/server/src/billing/open-checkout.ts). Additive.
--
-- 1. `tenant_billing` remembers the one Checkout session whose address was handed out to the
--    workspace (its Stripe id, never its address), a hash of what it was made for, and a version
--    that every change of it raises. `billing_checkout_session` reads them;
--    `billing_checkout_store` changes them only from the version the caller read, in one
--    statement, so of two requests at once one wins and no lock is held while Stripe is asked.
-- 2. The trace of a second paid subscription is an alert of the platform (`platform.alerts`, 1110;
--    rule and code `billing_duplicate`), which staff already list and acknowledge (`alerts.list`).
--    It names ids only. `billing_duplicate_open` writes it, once per subscription, before Stripe is
--    asked to cancel; `billing_duplicate_settle` says how it ended. It has no foreign key: it
--    outlives a deleted tenant, whose second subscription may still be charging.
--
-- Every function: security definer, `pg_temp` last in its search_path, every table, function and
-- type named with its schema, executable by `erp_client` and `erp_admin` by name only.

alter table platform.tenant_billing
  add column checkout_session_id text,
  add column checkout_terms text,
  add column checkout_version int4 not null default 0,
  add constraint tenant_billing_checkout_check check (
    (checkout_session_id is null) = (checkout_terms is null)
    and (checkout_session_id is null or checkout_session_id ~ '^[A-Za-z0-9_-]{1,255}$')
    and (checkout_terms is null or checkout_terms ~ '^[0-9a-f]{64}$')
  );

-- The workspace's stored session; always one row (version 0 and no session when nothing is stored).
create function platform_api.billing_checkout_session(p_tenant_id pg_catalog.uuid)
returns table (
  session_id pg_catalog.text,
  terms pg_catalog.text,
  version pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select b.checkout_session_id, b.checkout_terms, coalesce(b.checkout_version, 0)
    from (select 1) one
    left join platform.tenant_billing b on b.tenant_id = p_tenant_id
$fn$;

-- Stores the workspace's session (or, with null and null, forgets it) and raises the version, only
-- while the version is still `p_version`: true when it did. A session is never stored for a tenant
-- that has a current subscription (`active`, `trialing`, `past_due`). An unknown tenant: the
-- foreign key refuses it.
create function platform_api.billing_checkout_store(
  p_tenant_id pg_catalog.uuid,
  p_version pg_catalog.int4,
  p_session_id pg_catalog.text,
  p_terms pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_session_id is not null and exists (
    select 1 from auth.subscription s
     where s.reference_id = p_tenant_id
       and s.status in ('active', 'trialing', 'past_due')
  ) then
    return false;
  end if;
  update platform.tenant_billing b
     set checkout_session_id = p_session_id,
         checkout_terms = p_terms,
         checkout_version = b.checkout_version + 1
   where b.tenant_id = p_tenant_id and b.checkout_version = p_version;
  if found then
    return true;
  end if;
  if p_version <> 0 then
    return false;
  end if;
  -- A tenant without a billing row yet; when it has one, its version moved on.
  insert into platform.tenant_billing
    (tenant_id, checkout_session_id, checkout_terms, checkout_version)
  values (p_tenant_id, p_session_id, p_terms, 1)
  on conflict (tenant_id) do nothing;
  return found;
end;
$fn$;

-- A paid subscription the tenant does not keep: answers the Stripe id of the current subscription
-- it keeps and the state of the trace, and opens the trace (`not_cancelled_yet`) when there is
-- none. No row, and nothing written, when it is no second subscription: the subscription has a row
-- in `auth.subscription` (it is the one kept, or another tenant's) or the tenant has no current
-- one. Under the lock of `billing_subscription_attach` (0645), so an attach of the same tenant is
-- finished before this looks.
create function platform_api.billing_duplicate_open(
  p_tenant_id pg_catalog.uuid,
  p_subscription_id pg_catalog.text,
  p_invoice_id pg_catalog.text
) returns table (
  kept_subscription_id pg_catalog.text,
  trace_state pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_kept pg_catalog.text;
  v_key pg_catalog.text;
  v_state pg_catalog.text;
begin
  if p_subscription_id is null or p_subscription_id !~ '^[A-Za-z0-9_-]{1,64}$' then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('auth.subscription:attach:' || p_tenant_id::pg_catalog.text, 0));
  if exists (select 1 from auth.subscription s
              where s.stripe_subscription_id = p_subscription_id) then
    return;
  end if;
  select s.stripe_subscription_id into v_kept
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.status in ('active', 'trialing', 'past_due')
     and s.stripe_subscription_id is not null
   order by coalesce(s.period_start, s.trial_start) desc nulls last, s.id desc
   limit 1;
  if v_kept is null then
    return;
  end if;
  v_key := 'billing_duplicate:' || p_subscription_id;
  select a.params ->> 'state' into v_state
    from platform.alerts a
   where a.key = v_key
   order by a.first_seen_at desc
   limit 1;
  if v_state is null or v_state = 'kept' then
    v_state := 'not_cancelled_yet';
    insert into platform.alerts
      (id, key, rule, severity, code, subject_kind, subject_id, params)
    values
      (gen_random_uuid(), v_key, 'billing_duplicate', 'critical', 'billing_duplicate', 'tenant',
       p_tenant_id::pg_catalog.text,
       jsonb_build_object(
         'tenantId', p_tenant_id,
         'keptSubscriptionId', v_kept,
         'duplicateSubscriptionId', p_subscription_id,
         'invoiceId', case when p_invoice_id ~ '^[A-Za-z0-9_-]{1,64}$' then p_invoice_id
                           else 'none' end,
         'state', v_state));
  end if;
  return query select v_kept, v_state;
end;
$fn$;

-- How a trace that says `not_cancelled_yet` ended: `cancelled` (it stays open as a warning until
-- staff refunded by hand) or `kept` (the other subscription had ended, so this one was attached
-- after all: resolved). True when this call changed it.
create function platform_api.billing_duplicate_settle(
  p_subscription_id pg_catalog.text,
  p_state pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_state is null or p_state not in ('cancelled', 'kept') then
    return false;
  end if;
  update platform.alerts a
     set params = a.params || jsonb_build_object('state', p_state),
         severity = 'warning',
         last_seen_at = now(),
         resolved_at = case when p_state = 'kept' then now() end
   where a.key = 'billing_duplicate:' || p_subscription_id
     and a.rule = 'billing_duplicate'
     and a.resolved_at is null
     and a.params ->> 'state' = 'not_cancelled_yet';
  return found;
end;
$fn$;

revoke all on function platform_api.billing_checkout_session(pg_catalog.uuid) from public;
revoke all on function platform_api.billing_checkout_store(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.billing_duplicate_open(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.billing_duplicate_settle(pg_catalog.text, pg_catalog.text)
  from public;
grant execute on function platform_api.billing_checkout_session(pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.billing_checkout_store(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.billing_duplicate_open(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.billing_duplicate_settle(pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
