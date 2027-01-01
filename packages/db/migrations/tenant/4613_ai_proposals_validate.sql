-- The assistant (track TAS1): the rows of `tenant.ai_proposals` from before 4611 are checked against
-- the checks it added `not valid`. A file of its own, so a transaction of its own: `validate
-- constraint` reads every row but needs only `SHARE UPDATE EXCLUSIVE`, which lets reads and writes
-- go on. In 4611 the same statement would run under the `ACCESS EXCLUSIVE` of the changes above it.
alter table tenant.ai_proposals
  validate constraint ai_proposals_kind_check,
  validate constraint ai_proposals_state_check,
  validate constraint ai_proposals_decided_by_check,
  validate constraint ai_proposals_message_check,
  validate constraint ai_proposals_origin_check,
  validate constraint ai_proposals_action_check,
  validate constraint ai_proposals_action_only,
  validate constraint ai_proposals_procedure_len,
  validate constraint ai_proposals_input_size,
  validate constraint ai_proposals_depends_on_max,
  validate constraint ai_proposals_turn_key_check,
  validate constraint ai_proposals_turn_key_turn;
