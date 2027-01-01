-- How many places one person, and one client address, may hold at once without having paid (track TOF3,
-- step TOF3S03b, requirement Q42.305). Additive; it needs 4242 and replaces nothing.
--
-- `signup_take_place` is `signup_set_offer` (4242) for a signup that asks from a client address: it takes the
-- place, then counts. Over a limit it raises `OFFER_HOLDS_LIMIT`, and the place is not taken, because the
-- statement is one transaction. Only holds of `started` signups that still run count: who pays frees theirs.
-- An office shares an address, so its limit is well above the one of a person; without an address (local runs)
-- only the person is counted.
-- Locks: the signup's row, then the person, then the address, then the family (10 in the order of locks of
-- 4201). The two in the middle are taken here alone, and nobody who holds a family waits for them.
-- `signup_place_lost` is asked right before a payment page is made: a page lives longer than what is left of
-- the place, or the place was given back, or the signup is closed.
-- `signup_offer_close` closes a signup whose place the same person takes over with another one: no page is made
-- for it from then on, and its place counts as held until it is given back (`signup_offer_release`, 4242). So the
-- page is ended while the place is still held, and wherever that stops, no page is without its place.
-- `offer_held_ip` is the keyed hash that `trial_uses.ip_hash` holds too, never an address.

alter table platform.signups add column offer_held_ip text;
alter table platform.signups add column offer_hold_closed boolean not null default false;

comment on column platform.signups.offer_held_ip is
  'The keyed hash of the client address that took the place of `offer_held_until` (4243)';
comment on column platform.signups.offer_hold_closed is
  'No payment page is made for this signup any more; its place counts until `offer_held_until` (4243)';

create function platform.offer_holds_per_person() returns pg_catalog.int8
language sql immutable security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$ select 3::pg_catalog.int8 $fn$;

create function platform.offer_holds_per_address() returns pg_catalog.int8
language sql immutable security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$ select 10::pg_catalog.int8 $fn$;

revoke all on function platform.offer_holds_per_person() from public;
revoke all on function platform.offer_holds_per_address() from public;

create function platform_api.signup_take_place(
  p_signup_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid,
  p_ip_hash pg_catalog.text
) returns setof platform.signups
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_signup platform.signups;
  v_limited pg_catalog.bool;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  select o.card_required and o.max_uses is not null into v_limited
    from platform.trial_offers o where o.id = p_offer_id;
  if v_signup.id is not null and v_limited then
    perform pg_advisory_xact_lock(
      hashtextextended('platform.offer_holds:person:' || v_signup.user_id::pg_catalog.text, 0));
    perform pg_advisory_xact_lock(hashtextextended('platform.offer_holds:address:' || p_ip_hash, 0));
  end if;
  -- It answers every refusal of its own first, also for a signup that is none.
  perform platform_api.signup_set_offer(p_signup_id, p_offer_id);
  -- Whether a place is held stands in the row now: a limit may have come or gone since it was read above.
  select * into v_signup from platform.signups s where s.id = p_signup_id;
  if v_signup.offer_held_until > now() then
    if (select count(*) from platform.signups s
         where s.user_id = v_signup.user_id and s.status = 'started' and s.offer_held_until > now())
       > platform.offer_holds_per_person()
       or (select count(*) from platform.signups s
            where s.offer_held_ip = p_ip_hash and s.id <> p_signup_id
              and s.status = 'started' and s.offer_held_until > now())
          >= platform.offer_holds_per_address() then
      raise exception 'OFFER_HOLDS_LIMIT';
    end if;
    update platform.signups s set offer_held_ip = p_ip_hash, offer_hold_closed = false
     where s.id = p_signup_id;
  end if;
  return query select * from platform.signups s where s.id = p_signup_id;
end;
$fn$;

revoke all on function platform_api.signup_take_place(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.signup_take_place(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text) to erp_client, erp_admin;

-- No payment page is made any more for a started signup that holds a place; it goes on holding it. False, and
-- nothing changes, for one that holds none or is not `started`: no page is made for either.
create function platform_api.signup_offer_close(p_signup_id pg_catalog.uuid)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.signups s set offer_hold_closed = true
   where s.id = p_signup_id and s.status = 'started' and s.offer_held_until > now();
  return found;
end;
$fn$;

revoke all on function platform_api.signup_offer_close(pg_catalog.uuid) from public;
grant execute on function platform_api.signup_offer_close(pg_catalog.uuid) to erp_client, erp_admin;

-- Whether a signup had a place and has it no longer for as long as a page made now can be paid (at most 70
-- minutes: what 4242 holds without its 30 more), or is closed. False for one that never held any, and for an
-- unknown one.
create function platform_api.signup_place_lost(p_signup_id pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from platform.signups s
     where s.id = p_signup_id and s.status = 'started'
       and (s.offer_hold_closed
            or s.offer_held_until
               < now() + platform.offer_hold_time() - '30 minutes'::pg_catalog.interval))
$fn$;

revoke all on function platform_api.signup_place_lost(pg_catalog.uuid) from public;
grant execute on function platform_api.signup_place_lost(pg_catalog.uuid) to erp_client, erp_admin;
