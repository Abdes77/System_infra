-- The price a company was told of and does not pay yet, for its own `/billing`, and the day a higher price given
-- now could count from, for staff (track TOF3, step TOF3S08, requirement Q42.304). Stands on 4245 and 4246, whose
-- heads say what a row of `platform.tenant_prices` means. Additive; one function that writes nothing, and one
-- right.
--
-- `pg_temp` last in its search_path, every table and type named with its schema, executable by name only.

-- The price per user of the company's open row, in that mode, once the company was told by mail, while it is
-- still to come. No row:
--   * nothing was given, or it is not told, or it is over, applied, or of a plan the company left;
--   * it was given without a subscription: the company is shown it already as the price it would pay
--     (`tenant_held_price`), and the row that a purchase leaves open is told anew;
--   * its subscription is not the company's running one, or ends with its present period (no bill would have the
--     price), or already has this price;
--   * it could not be put on the subscription (`billing_price_refused` of 4246): open, or closed by a person, which
--     says that they saw it and not that Stripe takes the price. One that ended by itself ended with the row.
-- `not_before`: the day the mail named. Null: from the next bill, also when the present period began on or after
-- that day without the price, because the change was missed: then the next one is the first that can have it.
-- Never why it was given or by whom.
create function platform_api.tenant_price_next(
  p_tenant_id pg_catalog.uuid,
  p_livemode pg_catalog.bool
) returns table (
  amount_minor pg_catalog.int8,
  currency pg_catalog.text,
  "interval" pg_catalog.text,
  tax pg_catalog.text,
  not_before pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select l.amount_minor, l.currency, l."interval", l.tax,
         case when s.period_start >= p.not_before then null else p.not_before end
    from platform.tenant_prices p
    join platform.tenants t on t.id = p.tenant_id
    join platform.plan_prices l on l.id = p.price_id and l.plan_key = t.plan_key
    join auth.subscription s on s.stripe_subscription_id = p.stripe_subscription_id
                            and s.reference_id = t.id
   where p.tenant_id = p_tenant_id
     and p.applied_at is null and p.ended_at is null and p.told_at is not null
     and l.livemode = p_livemode
     and p.stripe_subscription_id = platform.tenant_subscription_now(t.id)
     and not coalesce(s.cancel_at_period_end, false)
     and not coalesce(s.cancel_at <= s.period_end, false)
     -- The price noted for its subscription: this one is on it already.
     and not exists (
       select 1 from platform.tenant_billing b
        where b.tenant_id = t.id and b.price_id = p.price_id)
     and not exists (
       select 1 from platform.alerts a
        where a.key = 'billing_price_refused:' || p.id::pg_catalog.text)
$fn$;

-- Staff read the rows themselves: the right that 0001 gives erp_admin on every function here is not needed.
revoke all on function platform_api.tenant_price_next(pg_catalog.uuid, pg_catalog.bool)
  from public, erp_admin;
grant execute on function platform_api.tenant_price_next(pg_catalog.uuid, pg_catalog.bool)
  to erp_client;

-- `tenants.price.get` says the day with the function the mail's day comes from, so that the rule stands once.
grant execute on function platform.tenant_price_day(pg_catalog.timestamptz) to erp_admin;
