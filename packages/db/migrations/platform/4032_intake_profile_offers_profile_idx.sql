-- erp:no-transaction
-- A withdrawal reads the offers behind a profile while it holds the lock of the whole shelf
-- (`platform_api.intake_profile_withdraw`, 4030): by this index, not by reading every offer. A file
-- of its own, because an index on a table that exists is built outside a transaction. `if not exists`
-- is what the migrator looks for: it then drops an index whose build broke off and builds it again.
create index concurrently if not exists intake_profile_offers_profile_idx
  on platform.intake_profile_offers (profile_id) where profile_id is not null;
