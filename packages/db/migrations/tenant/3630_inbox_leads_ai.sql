-- Lead qualification and merging of the unified inbox (track TINB4, docs/design/part-36.md 13 L5
-- and L7, QINB.63). Additive: every new column has a default, so every existing row stays valid.
--
-- `tenant.inbox_settings.lead_binding`: the lead fields the assessment writes, resolved to field
-- ids; `tenant.inbox_settings.leads`: the qualification settings. Each is one JSON object checked
-- by its zod schema before it is written; the table only bounds its type and its size as text.
alter table tenant.inbox_settings
  add column lead_binding jsonb not null default '{}',
  add column leads jsonb not null default '{}',
  add constraint inbox_settings_lead_binding_object check (jsonb_typeof(lead_binding) = 'object'),
  add constraint inbox_settings_lead_binding_size check (octet_length(lead_binding::text) <= 8192),
  add constraint inbox_settings_leads_object check (jsonb_typeof(leads) = 'object'),
  add constraint inbox_settings_leads_size check (octet_length(leads::text) <= 16384);

-- The assessment state of a lead record (`lead_id`, of type `type_id`), one row per lead. No
-- foreign key, as every inbox table. Contract for every later step:
--   assessed_seq         the last assessment whose record write is confirmed; 0: none yet.
--   writing_seq          an assessment whose record write started and is not confirmed, always
--                        greater than `assessed_seq`; null: none. With it, and only with it:
--   command_id           the `commandId` of that write, made by newId() before the write, so a
--                        retry writes the record once;
--   pending_base_version the record version the write expects, passed as `expectedVersion`;
--   pending_values       the values of that write (field id -> value).
--   written_values       what the inbox last wrote to the record (field id -> value), and
--   written_version      the record's version after that write: a field whose value differs from it
--                        was edited by someone else.
--   assessment_hash      sha-256 (hex) of the last assessment, so the same one is not written again.
--   not_a_fit_code       the category the AI reply gave with `mark_not_a_fit`, kept as a
--                        disqualifying signal of the next assessment.
--   requested_at, last_run_at  when an assessment was last asked for and last ran: requests within
--                        60 seconds fold into one run.
--   error_code           why the last run failed; null when it did not.
-- `pending_values` and `written_values` are record data: read them only after the lead was read
-- through the record store, and never return them to a caller.
create table tenant.inbox_lead_assessments (
  tenant_id uuid not null,
  lead_id uuid not null,
  type_id uuid not null,
  assessed_seq int not null default 0,
  writing_seq int,
  command_id uuid,
  pending_values jsonb,
  pending_base_version int,
  written_values jsonb not null default '{}',
  written_version int,
  assessment_hash text,
  not_a_fit_code text,
  requested_at timestamptz,
  last_run_at timestamptz,
  error_code text,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, lead_id),
  constraint inbox_lead_assessments_assessed_seq_check check (assessed_seq >= 0),
  constraint inbox_lead_assessments_writing_seq_check
    check (writing_seq is null or writing_seq > assessed_seq),
  constraint inbox_lead_assessments_command_check
    check ((writing_seq is null) = (command_id is null)),
  constraint inbox_lead_assessments_base_version_check
    check ((writing_seq is null) = (pending_base_version is null)),
  constraint inbox_lead_assessments_pending_object
    check (pending_values is null or jsonb_typeof(pending_values) = 'object'),
  constraint inbox_lead_assessments_pending_size
    check (pending_values is null or octet_length(pending_values::text) <= 65536),
  constraint inbox_lead_assessments_written_object check (jsonb_typeof(written_values) = 'object'),
  constraint inbox_lead_assessments_written_size
    check (octet_length(written_values::text) <= 65536),
  constraint inbox_lead_assessments_hash_check check (assessment_hash ~ '^[0-9a-f]{64}$'),
  constraint inbox_lead_assessments_not_a_fit_check
    check (not_a_fit_code ~ '^[a-z][a-z_]{0,39}$'),
  constraint inbox_lead_assessments_error_check check (error_code ~ '^[a-z][a-z_]{0,39}$')
);
-- The sweep that finishes a write a crash left open.
create index inbox_lead_assessments_writing_idx on tenant.inbox_lead_assessments
  (tenant_id, updated_at) where writing_seq is not null;
select tenant_fn.protect('tenant.inbox_lead_assessments');

-- Two leads that may be one person, once per pair and reason. The pair is stored ordered
-- (`lead_id < other_lead_id`). `reason` says what they share and `key_kind` of which kind it is;
-- the key itself (an address, a number: personal data) is never stored here. Only
-- `shared_channel_key` (a key a channel verified on both sides) is merged without a member. A
-- merge keeps `keep_lead_id` and records its progress in `merge_cursor`, so a crash continues it.
create table tenant.inbox_merge_suggestions (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  lead_id uuid not null,
  other_lead_id uuid not null,
  reason text not null,
  key_kind text,
  state text not null default 'open',
  keep_lead_id uuid,
  merge_cursor jsonb not null default '{}',
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint inbox_merge_suggestions_pair_check check (lead_id < other_lead_id),
  constraint inbox_merge_suggestions_reason_check check (reason in ('shared_channel_key',
    'unverified_channel_key', 'conversation_key', 'member')),
  constraint inbox_merge_suggestions_key_kind_check check (key_kind in ('email', 'phone')),
  constraint inbox_merge_suggestions_key_kind_given
    check (key_kind is not null or reason = 'member'),
  constraint inbox_merge_suggestions_state_check
    check (state in ('open', 'merging', 'merged', 'dismissed')),
  constraint inbox_merge_suggestions_keep_check
    check (keep_lead_id is null or keep_lead_id in (lead_id, other_lead_id)),
  constraint inbox_merge_suggestions_keep_given
    check (keep_lead_id is not null or state not in ('merging', 'merged')),
  constraint inbox_merge_suggestions_cursor_object check (jsonb_typeof(merge_cursor) = 'object'),
  constraint inbox_merge_suggestions_cursor_size
    check (octet_length(merge_cursor::text) <= 16384)
);
create unique index inbox_merge_suggestions_pair_idx on tenant.inbox_merge_suggestions
  (tenant_id, lead_id, other_lead_id, reason);
create index inbox_merge_suggestions_state_idx on tenant.inbox_merge_suggestions
  (tenant_id, state, updated_at);
create index inbox_merge_suggestions_other_idx on tenant.inbox_merge_suggestions
  (tenant_id, other_lead_id);
select tenant_fn.protect('tenant.inbox_merge_suggestions');

-- An assessment is an AI turn of task `inbox.leads` (allowed since 3621) with outcome `assessed`.
-- The check holds every value of 3621 besides; existing rows are checked by `validate` without
-- blocking writes.
alter table tenant.inbox_ai_turns drop constraint inbox_ai_turns_outcome_check;
alter table tenant.inbox_ai_turns add constraint inbox_ai_turns_outcome_check
  check (outcome in ('replied', 'drafted', 'after_hours', 'handoff', 'ended', 'not_a_fit',
    'silent', 'limit', 'opted_out', 'failed', 'assessed'))
  not valid;
alter table tenant.inbox_ai_turns validate constraint inbox_ai_turns_outcome_check;
