-- erp:no-transaction
-- The assistant (track TAS1): the same change is proposed once in a turn. Null keys are distinct, so
-- a turn can have many failed rows. `tenant.ai_proposals` exists and holds rows, so the index is
-- built concurrently, outside a transaction, in a file of its own.
create unique index concurrently if not exists ai_proposals_turn_key
  on tenant.ai_proposals (tenant_id, turn_id, turn_key)
  where turn_id is not null;
