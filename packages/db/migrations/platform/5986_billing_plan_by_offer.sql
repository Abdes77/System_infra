-- The plan an offer opens at signup (track TUI08, step TUI08S14). Additive; it replaces nothing.
--
-- A visitor may choose a plan of `plans_public` (active and public). Any other plan is sold at signup
-- only with an offer staff made for that very plan and that person: a campaign code, or a prospect
-- offer for the address. The client role reads no plan, so these two functions answer what the check
-- (packages/server/src/billing/sale.ts) needs of such a plan: its key and its seat bounds.
--
-- 1. `plan_by_offer`: the ACTIVE plan of that key with an active offer for it, in time and with uses
--    left, bound to the given code or to the given address, compared as `trial_offer_resolve` (0642)
--    does. An offer for the whole plan opens nothing: it names nobody, so it would let in whoever
--    guesses the key. No row, and nothing says why: an unknown plan, a retired one, a wrong, ended,
--    late or used-up code and an offer of another plan are the same.
-- 2. `signup_plan_by_offer`: the ACTIVE plan of a signup that stored such an offer
--    (`signup_set_offer`), while that offer is still valid as in 1: no row once it ended, ran out of
--    time or places, is another plan's or another address's, or once the plan is retired.
--
-- Both: security definer, `pg_temp` last in the search_path, every table and type named with its
-- schema, no dynamic SQL, executable by name only.

create function platform_api.plan_by_offer(
  p_plan_key pg_catalog.text,
  p_code pg_catalog.text,
  p_email pg_catalog.text
) returns table (
  key pg_catalog.text,
  seat_min pg_catalog.int4,
  seat_max pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.key, p.seat_min, p.seat_max
    from platform.plans p
   where p.key = p_plan_key
     and p.status = 'active'
     and exists (
       select 1
         from platform.trial_offers o
        where o.plan_key = p.key
          and o.status = 'active'
          and (o.valid_until is null or o.valid_until > now())
          and (o.max_uses is null or o.uses < o.max_uses)
          and (
            (o.scope = 'campaign' and o.code = lower(p_code))
            -- Prospect offers: without this one line only a code opens a plan.
            or (o.scope = 'prospect' and o.email = lower(p_email))
          ))
$fn$;

create function platform_api.signup_plan_by_offer(p_signup_id pg_catalog.uuid)
returns table (
  key pg_catalog.text,
  seat_min pg_catalog.int4,
  seat_max pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.key, p.seat_min, p.seat_max
    from platform.signups s
    join platform.plans p on p.key = s.plan_key and p.status = 'active'
    join platform.trial_offers o
      on o.id = s.trial_offer_id
     and o.plan_key = s.plan_key
     and o.status = 'active'
     and (o.valid_until is null or o.valid_until > now())
     and (o.max_uses is null or o.uses < o.max_uses)
     and (o.scope = 'campaign' or (o.scope = 'prospect' and o.email = lower(s.email)))
   where s.id = p_signup_id
$fn$;

revoke all on function platform_api.plan_by_offer(pg_catalog.text, pg_catalog.text, pg_catalog.text)
  from public;
revoke all on function platform_api.signup_plan_by_offer(pg_catalog.uuid) from public;
grant execute on function platform_api.plan_by_offer(pg_catalog.text, pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.signup_plan_by_offer(pg_catalog.uuid) to erp_client, erp_admin;
