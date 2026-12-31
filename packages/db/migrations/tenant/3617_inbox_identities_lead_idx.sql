-- erp:no-transaction
-- Serves the reads of everyone on one lead (track TINB2, review repair F-1: whether a proven person
-- is on it, `packages/server/src/inbox/lead-scope.ts`; a lead's hold, `handoff/locks.ts`), which
-- read every identity of the tenant before.
create index concurrently if not exists inbox_identities_lead_idx
  on tenant.inbox_identities (tenant_id, lead_id) where lead_id is not null;
