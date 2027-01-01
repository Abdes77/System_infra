-- erp:no-transaction
-- The list of offers of staff (`staff.intakeProfiles.offers`): one state, oldest first, a page after
-- the last row of the one before. It reads one page by this index, not every offer ever made (up to
-- 1,000 a workspace). A file of its own, as 4032.
create index concurrently if not exists intake_profile_offers_state_idx
  on platform.intake_profile_offers (state, offered_at, id) where offered_by is not null;
