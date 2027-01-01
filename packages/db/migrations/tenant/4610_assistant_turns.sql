-- One turn of the assistant (docs/design/part-46.md section 3, track TAS1): a message of a user and
-- what was done about it so far, worked on by one call at a time and kept for one day. `id` is made
-- by the browser and becomes the message id of the question. `conversation_id` is null for a new
-- conversation until the turn ends; no foreign key, the conversation may be removed before the
-- turn. `calls` holds what a tool was asked and an outcome (`read`, a proposal id or an error
-- code), never a result; `parts` and `grounds` hold ids. `permit` is null until it is asked for.
-- `lease_id` is the call that works on the turn until `lease_until`.
-- Columns the design's table does not have (docs/DECISIONS.md, track TAS1): `attempts` is raised
-- when a call takes the lease, `cut_steps` counts the steps cut off by time since the last finished
-- one, `grounds` and `grounds_overflow` are those of `ai_messages`, `yes_statement_hash` is the
-- sha-256 of the sentence that a "yes" confirms.
-- A cancelled turn keeps its text until its end is written, so no check ties `text` to `state`.
-- `parts` never holds the text of an answer: that goes straight into the message. `grounds` is
-- `{ type: [ids] }`; `strict` in its last check, because the lax form looks into the arrays and
-- would judge the ids. PostgreSQL tests the checks of a row in the order of their names, so the
-- one on the JSON type (`..._check`) comes before those that count and measure.
-- `expires_at` is one day after `created_at`; the second day allowed is room for two clocks.
-- One row is rewritten 6 to 10 times: the fill factor leaves room for that in its page.
create table tenant.assistant_turns (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  conversation_id uuid,
  state text not null,
  code text,
  text text not null,
  files uuid[] not null default '{}',
  typed jsonb,
  place jsonb,
  calls jsonb not null default '[]',
  parts jsonb not null default '[]',
  permit jsonb,
  yes_proposal_id uuid,
  yes_statement_hash text,
  grounds jsonb not null default '{}',
  grounds_overflow boolean not null default false,
  steps int not null default 0,
  tool_calls int not null default 0,
  saves int not null default 0,
  tokens int not null default 0,
  cost_micro_usd bigint not null default 0,
  attempts int not null default 0,
  cut_steps int not null default 0,
  access_digest text not null,
  lease_id uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  constraint assistant_turns_state_check
    check (state in ('working', 'done', 'stopped', 'cancelled', 'failed')),
  constraint assistant_turns_code_len check (char_length(code) <= 64),
  -- While working, the only code says that the first model declined and the fallback goes on.
  constraint assistant_turns_code_check
    check (state <> 'working' or code is null or code = 'declined'),
  constraint assistant_turns_text_len check (char_length(text) <= 8000),
  constraint assistant_turns_files_max check (cardinality(files) <= 5),
  constraint assistant_turns_typed_check check (jsonb_typeof(typed) = 'array'),
  constraint assistant_turns_typed_max
    check (jsonb_array_length(jsonb_path_query_array(typed, '$[*]')) <= 200),
  constraint assistant_turns_typed_size check (octet_length(typed::text) <= 16384),
  constraint assistant_turns_place_check check (jsonb_typeof(place) = 'object'),
  constraint assistant_turns_place_size check (octet_length(place::text) <= 1024),
  constraint assistant_turns_calls_check check (jsonb_typeof(calls) = 'array'),
  constraint assistant_turns_calls_size check (octet_length(calls::text) <= 262144),
  constraint assistant_turns_parts_check check (jsonb_typeof(parts) = 'array'),
  constraint assistant_turns_parts_size check (octet_length(parts::text) <= 262144),
  constraint assistant_turns_parts_text
    check (not jsonb_path_exists(parts, '$[*] ? (@.kind == "text")')),
  constraint assistant_turns_permit_check check (jsonb_typeof(permit) = 'object'),
  constraint assistant_turns_permit_size check (octet_length(permit::text) <= 32768),
  constraint assistant_turns_yes_pair
    check ((yes_statement_hash is null) = (yes_proposal_id is null)),
  constraint assistant_turns_yes_statement_hash_check
    check (yes_statement_hash ~ '^[0-9a-f]{64}$'),
  constraint assistant_turns_grounds_check check (jsonb_typeof(grounds) = 'object'),
  constraint assistant_turns_grounds_size check (octet_length(grounds::text) <= 65536),
  constraint assistant_turns_grounds_max
    check (jsonb_array_length(jsonb_path_query_array(grounds, '$.*[*]')) <= 200),
  constraint assistant_turns_grounds_values
    check (not jsonb_path_exists(grounds, 'strict $.* ? (@.type() != "array")')),
  constraint assistant_turns_access_digest_check check (access_digest ~ '^[0-9a-f]{64}$'),
  constraint assistant_turns_counts_check
    check (least(steps, tool_calls, saves, tokens, cost_micro_usd, attempts, cut_steps) >= 0),
  constraint assistant_turns_lease_check check ((lease_id is null) = (lease_until is null)),
  constraint assistant_turns_expires_max check (expires_at - created_at <= interval '2 days')
) with (fillfactor = 80);
-- These two and the primary key serve every query of the assistant: a user's turns and live leases
-- name `user_id`, the clean-up goes by `expires_at`. There is no other index: a query without
-- `user_id` or `id` reads all turns of the tenant. A turn's proposals are found by
-- `ai_proposals_turn_key` (4612), which begins with `(tenant_id, turn_id)`.
create index assistant_turns_user_idx
  on tenant.assistant_turns (tenant_id, user_id, created_at desc);
create index assistant_turns_expires_idx on tenant.assistant_turns (tenant_id, expires_at);
select tenant_fn.protect('tenant.assistant_turns');

-- The default privileges of 0001 give both app roles all four verbs. Staff get none, not even
-- `select`: a turn holds what a user typed, before it is part of a conversation. Nothing of theirs
-- needs it: the table is `transient` (packages/db/src/tenant-tables.ts), so the export of a tenant
-- leaves it out and a restore neither counts nor copies it; `purge_tenant` deletes as the owner.
revoke all on tenant.assistant_turns from erp_admin;
