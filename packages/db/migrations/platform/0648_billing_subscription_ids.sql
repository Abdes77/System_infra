-- The subscriptions of a workspace, whatever Stripe customer they hang on (chain F repairs 24,
-- docs/DECISIONS.md). The non-payment clock is cleared only by proof that nothing is owed on any of
-- them, and until now no function named them all: the server asked Stripe for those of one customer.
--
-- Additive: one function. It answers the Stripe ids of the rows of `auth.subscription` that name
-- the tenant, in the order they were made (an id of ours is ordered by its time), at most `p_limit`
-- and never more than 100. No status, customer or amount: the server asks Stripe for the state.
create function platform_api.billing_subscription_ids(
  p_tenant_id pg_catalog.uuid,
  p_limit pg_catalog.int4
)
returns setof pg_catalog.text
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.stripe_subscription_id from auth.subscription s
   where s.reference_id = p_tenant_id and s.stripe_subscription_id is not null
   order by s.id
   limit least(greatest(coalesce(p_limit, 0), 0), 100)
$fn$;

revoke all on function
  platform_api.billing_subscription_ids(pg_catalog.uuid, pg_catalog.int4) from public;
grant execute on function
  platform_api.billing_subscription_ids(pg_catalog.uuid, pg_catalog.int4) to erp_client;
