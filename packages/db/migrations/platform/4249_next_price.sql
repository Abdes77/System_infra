-- The price a company was told of and does not pay yet, for its own `/billing` (track TOF3, step TOF3S08,
-- requirement Q42.304). Stands on 4245 and 4246, whose heads say what a row of `platform.tenant_prices`
-- means. Additive; one function that writes nothing.
--
-- `pg_temp` last in its search_path, every table and type named with its schema, executable by name only.

-- The price per user of the company's open row, in that mode, once the company was told by mail, while it is
-- still to come. No row:
--   * nothing was given, or it is not told, or it is over, applied, or of a plan the company left;
--   * given for a subscription: that one is not the company's running one, or ends with its present period
--     (no bill would have the price), or already has this price;
--   * given without one: the company has one by now.
-- `for_subscription`: false of a price that counts from the day the company buys. `not_before`: the day the
-- mail named; null: from the next bill, or from that day of buying. Never why it was given or by whom.
create function platform_api.tenant_price_next(
  p_tenant_id pg_catalog.uuid,
  p_livemode pg_catalog.bool
) returns table (
  amount_minor pg_catalog.int8,
  currency pg_catalog.text,
  "interval" pg_catalog.text,
  tax pg_catalog.text,
  for_subscription pg_catalog.bool,
  not_before pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select l.amount_minor, l.currency, l."interval", l.tax,
         p.stripe_subscription_id is not null, p.not_before
    from platform.tenant_prices p
    join platform.tenants t on t.id = p.tenant_id
    join platform.plan_prices l on l.id = p.price_id and l.plan_key = t.plan_key
   where p.tenant_id = p_tenant_id
     and p.applied_at is null and p.ended_at is null and p.told_at is not null
     and l.livemode = p_livemode
     and case when p.stripe_subscription_id is null
              then platform.tenant_subscription_now(t.id) is null
              else p.stripe_subscription_id = platform.tenant_subscription_now(t.id)
                   and exists (
                     select 1 from auth.subscription s
                      where s.stripe_subscription_id = p.stripe_subscription_id
                        and s.reference_id = t.id
                        and s.status in ('active', 'trialing', 'past_due')
                        and not coalesce(s.cancel_at_period_end, false)
                        and not coalesce(s.cancel_at <= s.period_end, false))
                   -- The price noted for its subscription: this one is on it already.
                   and not exists (
                     select 1 from platform.tenant_billing b
                      where b.tenant_id = t.id and b.price_id = p.price_id)
         end
$fn$;

revoke all on function platform_api.tenant_price_next(pg_catalog.uuid, pg_catalog.bool) from public;
grant execute on function platform_api.tenant_price_next(pg_catalog.uuid, pg_catalog.bool)
  to erp_client, erp_admin;
