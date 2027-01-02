-- erp:no-transaction
-- The places held from one client address: `signup_take_place` (4243).
create index concurrently if not exists signups_offer_held_ip_idx on platform.signups (offer_held_ip)
  where offer_held_ip is not null;
