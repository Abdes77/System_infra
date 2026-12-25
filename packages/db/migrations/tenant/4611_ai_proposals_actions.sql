-- The assistant's proposals can hold any action (docs/design/part-46.md section 3, track TAS1). A
-- row of the new kind `action` names a procedure and its input. `turn_id` is the turn of
-- `tenant.assistant_turns` that made the proposal: no foreign key, the turn goes after a day and the
-- proposal stays with its conversation. A save of a first message happens before its conversation
-- exists, so `conversation_id` and `message_seq` may be null until the turn ends. `depends_on` are
-- the proposals to confirm before this one; `decided_by` says what confirmed it: a press, the
-- user's words or the switch. `turn_key` is a hash of what is proposed, unique in its turn (4612);
-- a failed row gives its key up (null), so the same change can be proposed again.
-- The columns get constant defaults or none, so no row is rewritten, and every old row is valid.
-- As in 3612 and 3723 the checks are added `not valid` and then validated. All is one transaction,
-- which keeps the table locked from its first statement to its end, the reading of the rows by
-- `validate` included.
alter table tenant.ai_proposals
  add column procedure text,
  add column input jsonb,
  add column turn_id uuid,
  add column depends_on uuid[] not null default '{}',
  add column decided_by text,
  add column turn_key text,
  alter column conversation_id drop not null,
  alter column message_seq drop not null;

alter table tenant.ai_proposals
  drop constraint ai_proposals_kind_check,
  drop constraint ai_proposals_state_check;
alter table tenant.ai_proposals
  add constraint ai_proposals_kind_check
    check (kind in ('create', 'update', 'workflow', 'action')) not valid,
  add constraint ai_proposals_state_check
    check (state in
      ('proposed', 'running', 'confirmed', 'dismissed', 'failed', 'expired', 'unknown')) not valid,
  add constraint ai_proposals_decided_by_check
    check (decided_by in ('user', 'words', 'switch')) not valid,
  add constraint ai_proposals_message_check
    check ((conversation_id is null) = (message_seq is null)) not valid,
  add constraint ai_proposals_origin_check
    check (conversation_id is not null or turn_id is not null) not valid,
  add constraint ai_proposals_action_check
    check ((kind = 'action') = (procedure is not null) and (kind = 'action') = (input is not null))
    not valid;
alter table tenant.ai_proposals
  validate constraint ai_proposals_kind_check,
  validate constraint ai_proposals_state_check,
  validate constraint ai_proposals_decided_by_check,
  validate constraint ai_proposals_message_check,
  validate constraint ai_proposals_origin_check,
  validate constraint ai_proposals_action_check;
