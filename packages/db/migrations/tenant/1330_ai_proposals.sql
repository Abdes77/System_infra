-- The assistant's proposals (docs/design/part-13.md §3, track T13B): one action the assistant
-- suggests in a conversation (create a record, update a record, start a workflow), kept with a
-- command id fixed at the proposal, so confirming it twice does it once. Nothing is done until
-- the user of the conversation (`user_id`) confirms. `values` holds only fields that person may
-- write. `state = 'proposed'` with `decided_at` set means "confirm was pressed and the command
-- may be running" (T13BS03A). `expired` is worked out from `expires_at` when a proposal is read
-- and is never written. Written by the client API; staff only read.
-- Every constraint has a name: a later migration replaces the checks of kind and state, so no
-- check here ties columns to a kind.
create table tenant.ai_proposals (
  tenant_id uuid not null,
  id uuid not null,
  conversation_id uuid not null,
  message_seq int not null,
  user_id uuid not null,
  kind text not null,
  type_id uuid,
  record_id uuid,
  expected_version int,
  values jsonb,
  workflow_id uuid,
  workflow_record_id uuid,
  command_id uuid not null,
  state text not null default 'proposed',
  result jsonb,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  constraint ai_proposals_command_key unique (tenant_id, command_id),
  constraint ai_proposals_conversation_fkey
    foreign key (tenant_id, conversation_id)
    references tenant.ai_conversations (tenant_id, id) on delete cascade,
  constraint ai_proposals_kind_check check (kind in ('create', 'update', 'workflow')),
  constraint ai_proposals_state_check
    check (state in ('proposed', 'confirmed', 'dismissed', 'failed', 'expired'))
);
create index ai_proposals_conversation_idx on tenant.ai_proposals (tenant_id, conversation_id);
select tenant_fn.protect('tenant.ai_proposals');

-- The default privileges of 0001 give both app roles all four verbs. Staff never write a
-- proposal; they only read (as for the conversations, 1320).
revoke insert, update, delete on tenant.ai_proposals from erp_admin;
