-- AI replies of the unified inbox (track TINB3, docs/design/part-36.md 4.3, QINB.40): one row per
-- AI turn on a conversation, the record of a model call made (and paid) and what came of it. It
-- holds no text of the conversation: `seq` is the thread's `message_seq` the turn answered,
-- `message_id` the outbound message it queued or drafted (null when none), `guard_codes` the bare
-- codes of the guard's findings (lower-case letters and underscores only, at most 40 each, so no
-- address, number, price or text can be stored there; a comma inside one element is refused, as
-- it would pass the joined pattern), `model` and `prompt_version` identifiers without spaces.
-- `conversation_id` is the conversation record's id; no foreign key, as every inbox table.
create table tenant.inbox_ai_turns (
  tenant_id uuid not null,
  id uuid not null,
  conversation_id uuid not null,
  seq int not null,
  task text not null,
  outcome text not null,
  tokens int not null default 0,
  model text,
  prompt_version text,
  guard_codes text[] not null default '{}',
  message_id uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint inbox_ai_turns_task_check check (task in ('inbox.reply', 'inbox.leads')),
  constraint inbox_ai_turns_outcome_check check (outcome in ('replied', 'drafted', 'after_hours',
    'handoff', 'ended', 'not_a_fit', 'silent', 'limit', 'opted_out', 'failed')),
  constraint inbox_ai_turns_tokens_check check (tokens >= 0),
  constraint inbox_ai_turns_seq_check check (seq >= 0),
  constraint inbox_ai_turns_guard_codes_check check (
    array_to_string(guard_codes, ',') ~ '^([a-z][a-z_]{0,39}(,|$))*$'
    and position(',' in array_to_string(guard_codes, '')) = 0
    and array_position(guard_codes, null) is null
    and not ('' = any (guard_codes))
    and cardinality(guard_codes) <= 64),
  constraint inbox_ai_turns_model_check
    check (model ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$'),
  constraint inbox_ai_turns_prompt_version_check
    check (prompt_version ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$')
);
create index inbox_ai_turns_conversation_idx on tenant.inbox_ai_turns
  (tenant_id, conversation_id, created_at desc);
select tenant_fn.protect('tenant.inbox_ai_turns');
