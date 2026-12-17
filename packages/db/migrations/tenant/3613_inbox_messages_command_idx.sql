-- erp:no-transaction
-- Serves the lookup of an outbound message by its create command id (`earlierOf` in
-- packages/server/src/inbox/outbound.ts; step TINB2S15a, autobuild/SPEC.md "Must-close points
-- handed over by TINB", item 6).
create index concurrently if not exists inbox_messages_command_idx
  on tenant.inbox_messages (tenant_id, command_id) where direction = 'out';
