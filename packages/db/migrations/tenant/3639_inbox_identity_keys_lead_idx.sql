-- erp:no-transaction
-- Serves the reads of the keys of one lead (track TINB4, review of TINB4S09): whether the key of a
-- suggested pair counts on both sides (`unprovenPairSql` of
-- `packages/server/src/inbox/leads/match.ts`, asked for every suggestion of the list) and the steps of
-- a merge (`leads/merge.ts`), which read every key of the table before.
create index concurrently if not exists inbox_identity_keys_lead_idx
  on tenant.inbox_identity_keys (tenant_id, lead_id) where lead_id is not null;
