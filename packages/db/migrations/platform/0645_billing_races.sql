-- Two races of track T06B that the reviews of T06BS05, T06BS07a and T06BS08b found (step T06BS09b,
-- docs/DECISIONS.md, "T06B rescue of T06BS09"). Functions only: nothing is dropped or renamed.
--
-- 1. The sweep and a deleted tenant. `billing_advance` and `billing_notices_claim` (0644) call
--    `billing_state` for each candidate tenant inside one statement. `billing_state` was VOLATILE,
--    so each of its own queries took a fresh snapshot: a tenant that another transaction deleted
--    (staff `tenants.delete`, `tools/db/prune-test-tenants.mjs`) after the statement started was
--    still a candidate of the statement but no longer found by `billing_state`, which raised
--    `TENANT_NOT_FOUND` and failed the whole run. `billing_state` only reads, so it is marked
--    STABLE: its queries now read the snapshot of the statement that calls it, where the
--    candidate's `tenants` row exists, so it can no longer raise for a candidate. The rest is the
--    behaviour 0644 already has: `billing_advance` locks each row it changes `for update of b, t
--    skip locked`, which drops a row deleted since the snapshot (READ COMMITTED) and skips one
--    being deleted; `billing_notices_claim` takes no lock. Their bodies, columns, limits and rules
--    stay exactly as 0644 wrote them. What `billing_state` answers does not change.
-- 2. One attach per tenant. `attachTenantCheckout` (packages/server/src/billing/events.ts,
--    T06BS08b) checked "no other current subscription" and saved the subscription in separate
--    statements, so two paid Checkout sessions of one tenant completing at the same moment could
--    both be kept. `billing_subscription_attach` does the check and the save as one step per
--    tenant: a transaction lock on the tenant id (the advisory lock of `0643`'s pattern), then the
--    check, then `auth_subscription_save` (newest body: 0642), the same save as before.
--
-- Every function: security definer, `pg_temp` last in its search_path, every table, function and
-- type named with its schema, executable by `erp_client` and `erp_admin` by name only.

-- 1. Reads only: the snapshot of the calling statement (the candidate rows of the sweep included).
alter function platform_api.billing_state(pg_catalog.uuid) stable;

-- 2. The subscription row `p_row` (the jsonb of `auth_subscription_save`, `reference_id` the tenant
-- id) saved for a paid Checkout session of an existing tenant. Under a transaction lock on that
-- tenant id, so concurrent attaches of one tenant run one after the other and each sees what the
-- one before it saved: when a row with the same Stripe subscription id exists (the same session
-- attached again, or completed then async-paid) or the tenant has no current subscription
-- (`active`, `trialing`, `past_due`), the row goes through `auth_subscription_save` and its
-- answer is returned (a row of another tenant is still left alone there); otherwise nothing is
-- written and no row is returned (the server logs the session as ignored). A row without a
-- `reference_id`: nothing.
create or replace function platform_api.billing_subscription_attach(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_tenant pg_catalog.uuid;
  v_sub pg_catalog.text;
begin
  v_tenant := (p_row ->> 'reference_id')::pg_catalog.uuid;
  if v_tenant is null then
    return;
  end if;
  v_sub := p_row ->> 'stripe_subscription_id';
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('auth.subscription:attach:' || v_tenant::pg_catalog.text, 0));
  if not exists (select 1 from auth.subscription s where s.stripe_subscription_id = v_sub)
     and exists (select 1 from auth.subscription s
                  where s.reference_id = v_tenant
                    and s.status in ('active', 'trialing', 'past_due')) then
    return;
  end if;
  return query select r.r from platform_api.auth_subscription_save(p_row) as r(r);
end;
$$;

revoke all on function platform_api.billing_subscription_attach(pg_catalog.jsonb) from public;
grant execute on function platform_api.billing_subscription_attach(pg_catalog.jsonb)
  to erp_client, erp_admin;
