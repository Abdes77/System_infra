-- erp:no-transaction
-- The places one person holds: `signup_offer_mine` (4242) and `signup_take_place` (4243).
create index concurrently if not exists signups_offer_held_user_idx on platform.signups (user_id)
  where offer_held_until is not null;
