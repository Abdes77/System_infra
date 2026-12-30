-- A payment that is not what our signup bought makes no workspace, and staff hear of it; and a payment
-- of one subscription does not settle the debt of another (track TUI08, step TUI08S12c, second reading;
-- `applySignupCheckout` and `nothingOwed` in packages/server/src/billing/events.ts). Additive.
--
-- 1. `billing_unmatched_open`: a paid Checkout session the webhook refused, as an alert that staff close
--    by hand (`CLOSED_BY_PERSON` in packages/server-admin/src/fleet/alerts.ts). Its key is the session,
--    not the signup: a proper payment of the same signup must not close it (`billing_unprovisioned` of
--    5981 would). The signup may be unknown, and there may be no tenant (`billing_unattached` of 5980
--    needs one).
-- 2. `billing_current_subscriptions`: the subscriptions a tenant runs on, which may be several (one that
--    staff made at Stripe beside the one bought).
--
-- Every function: `pg_temp` last in its search_path, every table, function and type named with its
-- schema, security definer, executable by `erp_client` and `erp_admin`.

-- Opens the alert, or brings an open one up to date. False: staff closed it for this reason, so nothing
-- was written (the trigger below). Raises for a session id or a reason that is none: a payment nobody
-- hears of would be worse than an event that fails and comes again. Ids and a reason only; what the
-- buyer can write (`client_reference_id`) comes here as a uuid or not at all.
create function platform_api.billing_unmatched_open(
  p_session_id pg_catalog.text,
  p_signup_id pg_catalog.uuid,
  p_subscription_id pg_catalog.text,
  p_invoice_id pg_catalog.text,
  p_reason pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_session_id is null or p_session_id !~ '^[A-Za-z0-9_-]{1,255}$'
     or p_reason is null
     or p_reason not in
        ('other_reference', 'unknown_signup', 'other_subscription', 'other_purchase') then
    raise exception 'INVALID_UNMATCHED_PAYMENT';
  end if;
  insert into platform.alerts as a
    (id, key, rule, severity, code, subject_kind, subject_id, params)
  values
    (gen_random_uuid(), 'billing_unmatched:' || p_session_id, 'billing_unmatched', 'critical',
     'billing_unmatched', 'platform', p_signup_id::pg_catalog.text,
     jsonb_build_object(
       'sessionId', p_session_id,
       'signupId', coalesce(p_signup_id::pg_catalog.text, 'none'),
       'subscriptionId', case when p_subscription_id ~ '^[A-Za-z0-9_-]{1,64}$'
                              then p_subscription_id else 'none' end,
       'invoiceId', case when p_invoice_id ~ '^[A-Za-z0-9_-]{1,64}$' then p_invoice_id
                         else 'none' end,
       'reason', p_reason))
  on conflict (key) where resolved_at is null do update
     set params = excluded.params, last_seen_at = now()
   where a.rule = excluded.rule;
  return found;
end;
$fn$;

-- As `alerts_billing_settled` (5982): what a person closed is not opened again by the same event.
create trigger alerts_billing_unmatched_settled
  before insert on platform.alerts
  for each row when (new.rule = 'billing_unmatched')
  execute function platform.billing_alert_settled();

-- The Stripe ids of the tenant's current subscriptions and of their customers.
create function platform_api.billing_current_subscriptions(p_tenant_id pg_catalog.uuid)
returns table (
  subscription_id pg_catalog.text,
  customer_id pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.stripe_subscription_id, s.stripe_customer_id
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.status in ('active', 'trialing', 'past_due')
     and s.stripe_subscription_id is not null
   order by s.stripe_subscription_id
$fn$;

revoke all on function platform_api.billing_unmatched_open(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.billing_current_subscriptions(pg_catalog.uuid) from public;
grant execute on function platform_api.billing_unmatched_open(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.billing_current_subscriptions(pg_catalog.uuid)
  to erp_client, erp_admin;
