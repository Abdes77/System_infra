-- The assistant's proposals can hold any action (docs/design/part-46.md section 3, track TAS1). A
-- row of the new kind `action` names a procedure and its input. `turn_id` is the turn of
-- `tenant.assistant_turns` that made the proposal: no foreign key, the turn goes after a day and the
-- proposal stays with its conversation. A save of a first message happens before its conversation
-- exists, so `conversation_id` and `message_seq` may be null until the turn ends. `depends_on` are
-- the proposals to confirm before this one; `decided_by` says what confirmed it: a press, the
-- user's words or the switch. `turn_key` is a hash of what is proposed, unique in its turn (4612);
-- a failed row gives its key up (null), so the same change can be proposed again. An `action` has a
-- procedure and an input and none of the columns of the other kinds.
-- Every statement here takes `ACCESS EXCLUSIVE`, kept to the end of the file's one transaction. So
-- none reads the rows: the columns get constant defaults or none, which rewrites nothing, and the
-- checks are added `not valid`: they hold for every row written from now on. That the rows of
-- before are valid too is checked by 4613, in a transaction of its own with a lock that lets reads
-- and writes go on.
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
    not valid,
  add constraint ai_proposals_action_only
    check (kind <> 'action' or num_nonnulls(
      type_id, record_id, expected_version, "values", workflow_id, workflow_record_id) = 0)
    not valid,
  add constraint ai_proposals_procedure_len check (char_length(procedure) <= 200) not valid,
  add constraint ai_proposals_input_size check (octet_length(input::text) <= 262144) not valid,
  add constraint ai_proposals_depends_on_max check (cardinality(depends_on) <= 20) not valid,
  add constraint ai_proposals_turn_key_check check (turn_key ~ '^[0-9a-f]{64}$') not valid,
  add constraint ai_proposals_turn_key_turn
    check (turn_key is null or turn_id is not null) not valid;
