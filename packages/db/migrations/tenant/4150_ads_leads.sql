-- Leads of the advertising platforms (track TADI): the receipt of each lead, whose Page or account
-- it comes from, the forms it can stand in, and where each read is. No foreign keys: ids of an
-- account, a record or a type are our ids and are looked up in this tenant's own rows. A tenant
-- restore keeps all four tables (restore kind `keep`): a rewind would bring a deleted person back
-- or read a lead twice.

-- One row per lead ever received. `scope_id` is the platform's id of the Page at Meta and of the
-- account elsewhere; `account_id` is our id of the account that read it. `submission_key` is part
-- of the key because LinkedIn gives a lead id again when a person sends the same form again: there
-- it is the instant of the submission in milliseconds, '' at the others. It has no default, so
-- that a writer who forgets it is refused instead of dropping a person. `fields_box` holds the
-- answers and `left_box` those that are not in the record, both sealed with the secret box. Fifty
-- fields of 200 and 2,000 characters of four bytes are about 590 KiB sealed, so their limit is
-- 1 MiB. `person_keys` are hashes; `matched` is true when a record that existed was found.
create table tenant.ads_lead_receipts (
  tenant_id uuid not null,
  id uuid not null,
  platform text not null,
  scope_id text not null,
  account_id uuid not null,
  form_id text not null,
  external_lead_id text not null,
  submission_key text not null,
  platform_at timestamptz not null,
  seen_at timestamptz not null,
  external_ids jsonb not null default '{}',
  click_id text,
  state text not null default 'new',
  wait_reason text,
  fields_box jsonb,
  left_box jsonb,
  person_keys text[],
  type_id uuid,
  record_id uuid,
  command_id uuid,
  matched boolean,
  attempts smallint not null default 0,
  error_code text,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_lead_receipts_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_lead_receipts_scope_id_len check (char_length(scope_id) between 1 and 500),
  constraint ads_lead_receipts_form_id_len check (char_length(form_id) <= 500),
  constraint ads_lead_receipts_external_lead_id_len
    check (char_length(external_lead_id) between 1 and 200),
  constraint ads_lead_receipts_submission_key_len check (char_length(submission_key) <= 40),
  constraint ads_lead_receipts_external_ids_check
    check (jsonb_typeof(external_ids) = 'object' and octet_length(external_ids::text) <= 65536),
  constraint ads_lead_receipts_click_id_len check (char_length(click_id) <= 1000),
  constraint ads_lead_receipts_state_check
    check (state in ('new', 'writing', 'done', 'waiting', 'test', 'refused', 'expired')),
  constraint ads_lead_receipts_wait_reason_check check (wait_reason ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_lead_receipts_fields_box_check
    check (jsonb_typeof(fields_box) = 'object' and octet_length(fields_box::text) <= 1048576),
  constraint ads_lead_receipts_left_box_check
    check (jsonb_typeof(left_box) = 'object' and octet_length(left_box::text) <= 1048576),
  constraint ads_lead_receipts_person_keys_check
    check (cardinality(person_keys) <= 10 and octet_length(person_keys::text) <= 4096),
  constraint ads_lead_receipts_attempts_check check (attempts >= 0),
  constraint ads_lead_receipts_error_code_check check (error_code ~ '^[a-z][a-z0-9_]{0,59}$')
);
create unique index ads_lead_receipts_lead_idx on tenant.ads_lead_receipts
  (tenant_id, platform, scope_id, external_lead_id, submission_key);
create index ads_lead_receipts_state_idx on tenant.ads_lead_receipts (tenant_id, state, seen_at);
create index ads_lead_receipts_record_idx on tenant.ads_lead_receipts
  (tenant_id, type_id, record_id);
select tenant_fn.protect('tenant.ads_lead_receipts');

-- One row per Page (Meta) or account (the others) whose leads are read. `account_id` is our id of
-- the account that reads it, null while none does; `held_from` the instant since when this tenant
-- holds it. `chain_from`, `chain_until` and `missing_since` are the proofs of a Page a connected
-- account reads. `expected` holds at most 1,000 lead ids with the instant of their bell;
-- `structure_asked_at` and `alarmed` (code to instant) keep "at most once an hour".
-- `forms_listed_at` is when the platform's list of forms was last read to its end, null: never. It
-- stands here and not at a form, because a scope without a form is listed every 6 hours too.
create table tenant.ads_lead_scopes (
  tenant_id uuid not null,
  platform text not null,
  scope_id text not null,
  account_id uuid,
  held_from timestamptz,
  chain_from timestamptz,
  chain_until timestamptz,
  missing_since timestamptz,
  subscribed_at timestamptz,
  forms_listed_at timestamptz,
  belled_at timestamptz,
  missed_bell_at timestamptz,
  expected jsonb not null default '[]',
  structure_asked_at timestamptz,
  alarmed jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, platform, scope_id),
  constraint ads_lead_scopes_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_lead_scopes_scope_id_len check (char_length(scope_id) between 1 and 500),
  constraint ads_lead_scopes_expected_check
    check (jsonb_typeof(expected) = 'array' and octet_length(expected::text) <= 131072),
  constraint ads_lead_scopes_alarmed_check
    check (jsonb_typeof(alarmed) = 'object' and octet_length(alarmed::text) <= 4096)
);
select tenant_fn.protect('tenant.ads_lead_scopes');

-- The lead forms. `external_id` is the platform's id, null until a form we make has one; `marker`
-- and `plan_key` belong to a form this tenant's own plan makes (`ours`). Leads are taken only from
-- a form with `reading`; `confirmed_by` and `confirmed_at` say who said so and when, `not_taken`
-- how many leads were left at the platform. `hook_hash` is the SHA-256 (hexadecimal) of the key in
-- the form's web address, `hook_box` that key and the form's own, sealed with the secret box.
create table tenant.ads_lead_forms (
  tenant_id uuid not null,
  id uuid not null,
  platform text not null,
  scope_id text not null,
  account_id uuid not null,
  external_id text,
  name text not null default '',
  marker text,
  plan_key text,
  ours boolean not null default false,
  active boolean not null default true,
  reading boolean not null default false,
  confirmed_by uuid,
  confirmed_at timestamptz,
  not_taken integer not null default 0,
  hook_hash text,
  hook_box jsonb,
  belled_at timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_lead_forms_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_lead_forms_scope_id_len check (char_length(scope_id) between 1 and 500),
  constraint ads_lead_forms_external_id_len check (char_length(external_id) between 1 and 500),
  constraint ads_lead_forms_name_len check (char_length(name) <= 200),
  constraint ads_lead_forms_marker_len check (char_length(marker) between 1 and 200),
  constraint ads_lead_forms_plan_key_len check (char_length(plan_key) between 1 and 200),
  constraint ads_lead_forms_not_taken_check check (not_taken >= 0),
  constraint ads_lead_forms_hook_hash_check check (hook_hash ~ '^[0-9a-f]{64}$'),
  constraint ads_lead_forms_hook_box_check
    check (jsonb_typeof(hook_box) = 'object' and octet_length(hook_box::text) <= 65536)
);
create unique index ads_lead_forms_external_idx on tenant.ads_lead_forms
  (tenant_id, platform, external_id) where external_id is not null;
create unique index ads_lead_forms_marker_idx on tenant.ads_lead_forms
  (tenant_id, account_id, marker) where marker is not null;
select tenant_fn.protect('tenant.ads_lead_forms');

-- Where each read is. `form_id` is the platform's id of the form, '' where one read covers the
-- whole scope. `last_complete_at` is where the next read begins: the instant the last complete
-- read began, or `held_back_at`, the earliest lead that waits for a newer proof; `last_full_at` is
-- that instant itself. `hold_since` is the hold the read began with, compared after every answer.
-- `skipped` lists the ranges that could not be read (at most 100), `narrow` is the state of going
-- round a bad lead, which takes many runs. A cursor is the platform's own text and part of a web
-- address, so it may be as long as the longest address we send.
create table tenant.ads_lead_reads (
  tenant_id uuid not null,
  platform text not null,
  scope_id text not null,
  form_id text not null,
  from_at timestamptz,
  to_at timestamptz,
  asked_at timestamptz,
  cursor text,
  hold_since timestamptz,
  lease_until timestamptz,
  wait_until timestamptz,
  next_at timestamptz,
  last_complete_at timestamptz,
  last_full_at timestamptz,
  deep_at timestamptz,
  held_back_at timestamptz,
  skipped jsonb not null default '[]',
  narrow jsonb,
  failures integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, platform, scope_id, form_id),
  constraint ads_lead_reads_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_lead_reads_scope_id_len check (char_length(scope_id) between 1 and 500),
  constraint ads_lead_reads_form_id_len check (char_length(form_id) <= 500),
  constraint ads_lead_reads_cursor_len check (char_length(cursor) <= 16384),
  constraint ads_lead_reads_skipped_check
    check (jsonb_typeof(skipped) = 'array' and octet_length(skipped::text) <= 131072),
  constraint ads_lead_reads_narrow_check
    check (jsonb_typeof(narrow) = 'object' and octet_length(narrow::text) <= 4096),
  constraint ads_lead_reads_failures_check check (failures >= 0),
  constraint ads_lead_reads_last_error_check check (last_error ~ '^[a-z][a-z0-9_]{0,59}$')
);
select tenant_fn.protect('tenant.ads_lead_reads');
