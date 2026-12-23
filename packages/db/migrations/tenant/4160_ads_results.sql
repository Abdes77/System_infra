-- Advertising results (track TADC, design part 41): sales that came from an advertisement, told
-- back to the platform the person clicked at. Nine tables, all kept by a tenant restore: a restore
-- must not send a result again, nor bring an erased person or a taken-back consent back.
-- No table has a foreign key: ids are looked up in this tenant's rows by the code. Every clock but
-- `created_at` and `updated_at` is given by the writer.

-- One result of one sale: a sale has one row of each kind for ever.
-- - `event_key`: the row's own random key, sent to the platform; it says nothing about the person.
-- - `type_id`, `record_id`: the sale. `record_id` is null only once the sale itself was deleted;
--   `sale_hash` (SHA-256 of tenant, type and record id) then takes its place, so that the same
--   sale, brought back by a restore, gets no second result.
-- - `person_ref`: the id of the oldest lead matched; `origin_id`: the id of the origin row the
--   result belongs to, `origin_at` its instant; `denied_by`: the id of the origin row that said no.
-- - `account_id`, `campaign_id`, `ad_group_id`, `ad_id`: our ids of the account, the campaign, the
--   ad group and the advertisement, copied from the origin. An origin can have none of them.
-- - `won_at`: the instant of the result, of either kind; `made_up`: a `qualified` row made
--   together with its `won` for a sale whose history never was qualified.
-- - `value_minor`, `currency`: as in the record, which may be below zero; `sent_value_minor`,
--   `sent_currency`: as handed over, so that a second try sends the same.
-- - `target_id`: our id of the row in `ads_result_targets`; `sent_external_id`: the platform's id
--   of the account it went to; `sent_with`: names only (which click id, lead id yes or no, hashes
--   yes or no, consent, country rule).
-- - `ready_at`: the next instant the row is looked at, null at an end. `attempt` counts sends,
--   `looks` counts waits that are no attempt. `claim_id`: the claim that holds the row.
-- - `first_sent_at`: the first claim, never moved. `maybe_taken`: when the oldest send began whose
--   fate is not known; null: nothing is in question.
-- - `correction`: a later amount for a row that stays `sent` (its own state, value, times and
--   number); it is found, counted and healed by the three `correction_` columns.
-- - `counts`: it is a customer today; only a `won` row. `error`: class, code and field as the
--   platform names them, never a message.
create table tenant.ads_results (
  tenant_id uuid not null,
  id uuid not null,
  event_key text not null,
  type_id uuid not null,
  record_id uuid,
  sale_hash text,
  person_ref uuid,
  origin_id uuid,
  origin_at timestamptz not null,
  platform text not null,
  account_id uuid,
  campaign_id uuid,
  ad_group_id uuid,
  ad_id uuid,
  kind text not null,
  made_up boolean not null default false,
  won_at timestamptz not null,
  value_minor bigint,
  currency text,
  sent_value_minor bigint,
  sent_currency text,
  target_id uuid,
  state text not null,
  reason text,
  denied_by uuid,
  ready_at timestamptz,
  attempt smallint not null default 0,
  looks smallint not null default 0,
  claim_id uuid,
  sending_at timestamptz,
  first_sent_at timestamptz,
  maybe_taken timestamptz,
  sent_at timestamptz,
  sent_with jsonb,
  sent_external_id text,
  batch_size smallint,
  correction jsonb,
  correction_at timestamptz,
  correction_attempt smallint not null default 0,
  correction_sending_at timestamptz,
  counts boolean not null default false,
  erased_at timestamptz,
  error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_results_event_key_key unique (tenant_id, event_key),
  -- Nulls are distinct: rows without a record id are held apart by `sale_hash` below.
  constraint ads_results_sale_key unique (tenant_id, type_id, record_id, kind),
  constraint ads_results_event_key_len check (char_length(event_key) between 1 and 100),
  constraint ads_results_sale_hash_check check (sale_hash ~ '^[0-9a-f]{64}$'),
  constraint ads_results_sale_hash_alone check (sale_hash is null or record_id is null),
  constraint ads_results_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin')),
  constraint ads_results_kind_check check (kind in ('qualified', 'won')),
  constraint ads_results_state_check check (
    state in ('waiting', 'ready', 'sending', 'sent', 'doubt', 'unsure', 'refused', 'skipped')
  ),
  constraint ads_results_reason_check check (reason ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_results_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_results_sent_currency_check check (sent_currency ~ '^[A-Z]{3}$'),
  constraint ads_results_sent_value_check check (sent_value_minor >= 0),
  constraint ads_results_attempt_check check (attempt >= 0),
  constraint ads_results_looks_check check (looks >= 0),
  constraint ads_results_correction_attempt_check check (correction_attempt >= 0),
  constraint ads_results_batch_size_check check (batch_size between 1 and 1000),
  constraint ads_results_sent_external_id_len check (char_length(sent_external_id) between 1 and 500),
  constraint ads_results_sent_with_check
    check (jsonb_typeof(sent_with) = 'object' and octet_length(sent_with::text) <= 4096),
  constraint ads_results_correction_check
    check (jsonb_typeof(correction) = 'object' and octet_length(correction::text) <= 4096),
  constraint ads_results_error_check
    check (jsonb_typeof(error) = 'object' and octet_length(error::text) <= 4096),
  constraint ads_results_counts_won check (not counts or kind = 'won'),
  constraint ads_results_sending_claimed check (
    state <> 'sending'
    or (sending_at is not null and claim_id is not null and target_id is not null)
  ),
  constraint ads_results_correction_claimed check (
    correction_sending_at is null or (correction is not null and claim_id is not null)
  ),
  constraint ads_results_maybe_taken_place check (
    maybe_taken is null
    or (first_sent_at is not null and target_id is not null and sent_external_id is not null)
  ),
  constraint ads_results_erased_person check (
    erased_at is null or (person_ref is null and origin_id is null and denied_by is null)
  )
);
create unique index ads_results_sale_hash_idx on tenant.ads_results (tenant_id, sale_hash, kind)
  where sale_hash is not null;
create index ads_results_due_idx on tenant.ads_results (tenant_id, state, ready_at);
create index ads_results_won_idx on tenant.ads_results (tenant_id, won_at);
create index ads_results_correction_idx on tenant.ads_results (tenant_id, correction_at)
  where correction_at is not null;
select tenant_fn.protect('tenant.ads_results');

-- The records behind a result: the person record the sale refers to (`person`), every lead matched
-- to it (`lead`), and another person record or sale that only shares an address or a number
-- (`other`). Without it the deletion of a person or of a second lead would find no result.
create table tenant.ads_result_links (
  tenant_id uuid not null,
  result_id uuid not null,
  role text not null,
  type_id uuid not null,
  record_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, result_id, role, type_id, record_id),
  constraint ads_result_links_role_check check (role in ('person', 'lead', 'other'))
);
create index ads_result_links_record_idx on tenant.ads_result_links (tenant_id, type_id, record_id);
select tenant_fn.protect('tenant.ads_result_links');

-- Every record of a bound type that has any origin, by its addresses and numbers. `key_hash` is
-- the SHA-256 of tenant id, kind (e-mail or phone) and the normalized value; for matching only,
-- never shown, logged or sent. `seen_at`: when the record was last read for this row.
create table tenant.ads_result_people (
  tenant_id uuid not null,
  key_hash text not null,
  type_id uuid not null,
  record_id uuid not null,
  seen_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, key_hash, type_id, record_id),
  constraint ads_result_people_key_hash_check check (key_hash ~ '^[0-9a-f]{64}$')
);
create index ads_result_people_record_idx
  on tenant.ads_result_people (tenant_id, type_id, record_id);
create index ads_result_people_seen_idx on tenant.ads_result_people (tenant_id, seen_at);
select tenant_fn.protect('tenant.ads_result_people');

-- A sale that counts and has no lead or no origin yet: looked at again at `next_at` until `until`.
-- `won_at` is null when the history does not say the instant (`no_time`).
create table tenant.ads_result_looks (
  tenant_id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  kind text not null,
  won_at timestamptz,
  why text not null,
  next_at timestamptz not null,
  until timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, type_id, record_id, kind),
  constraint ads_result_looks_kind_check check (kind in ('qualified', 'won')),
  constraint ads_result_looks_why_check
    check (why in ('no_address', 'no_lead', 'ambiguous', 'no_origin', 'no_time'))
);
create index ads_result_looks_next_idx on tenant.ads_result_looks (tenant_id, next_at);
select tenant_fn.protect('tenant.ads_result_looks');

-- "The person with this address or number said no": the hash of `ads_result_people` and the id of
-- the origin row that said it, nothing else. One row for each origin, so that one "no" taken back
-- leaves the others. No deletion and no erasure of a record takes a row away.
create table tenant.ads_result_denied (
  tenant_id uuid not null,
  key_hash text not null,
  origin_id uuid not null,
  said_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, key_hash, origin_id),
  constraint ads_result_denied_key_hash_check check (key_hash ~ '^[0-9a-f]{64}$')
);
create index ads_result_denied_origin_idx on tenant.ads_result_denied (tenant_id, origin_id);
select tenant_fn.protect('tenant.ads_result_denied');

-- What the tenant's scan knows; one row, and a first row knows nothing yet.
-- - `binding`: ids of the sale type, its fields and options; `set_by`: the staff member who named
--   it, null when the rule found it; `role_id`: the role the records are read as.
-- - `started_at`: the first run, never moved. `feed_cursor` (a transaction number as text) and
--   `feed_epoch`: the place in the change feed.
-- - `checked_at`: the instant up to which the feed was read. It stands still while the cursor
--   does, so a gap is seen from it.
-- - `people_cursor`, `people_done`: the filling of `ads_result_people`; `people_shape`: the type
--   ids with their e-mail and phone fields it was filled with.
-- - `pass_cursor`: the full pass after a gap or a new binding (cause, since, cursor, count).
-- - `scan_wait_s`: the wait before the next scan. `daily_at`, `daily_cursor`: what runs once a day.
-- - `unmatched`: counts by reason and month. `alarmed`: code and account to the day of the alarm.
-- - `updated_by`: the staff member who changed the row last, null for a job.
create table tenant.ads_result_settings (
  tenant_id uuid not null,
  binding jsonb,
  set_by uuid,
  role_id uuid,
  started_at timestamptz,
  feed_cursor text,
  feed_epoch int,
  checked_at timestamptz,
  people_cursor jsonb,
  people_done boolean not null default false,
  people_shape jsonb,
  pass_cursor jsonb,
  scan_wait_s int,
  daily_at timestamptz,
  daily_cursor jsonb,
  unmatched jsonb not null default '{}',
  alarmed jsonb not null default '{}',
  version int not null default 1,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint ads_result_settings_binding_check
    check (jsonb_typeof(binding) = 'object' and octet_length(binding::text) <= 65536),
  constraint ads_result_settings_feed_cursor_len check (char_length(feed_cursor) between 1 and 100),
  constraint ads_result_settings_people_cursor_check
    check (jsonb_typeof(people_cursor) = 'object' and octet_length(people_cursor::text) <= 4096),
  constraint ads_result_settings_people_shape_check
    check (jsonb_typeof(people_shape) = 'object' and octet_length(people_shape::text) <= 4096),
  constraint ads_result_settings_pass_cursor_check
    check (jsonb_typeof(pass_cursor) = 'object' and octet_length(pass_cursor::text) <= 4096),
  constraint ads_result_settings_daily_cursor_check
    check (jsonb_typeof(daily_cursor) = 'object' and octet_length(daily_cursor::text) <= 4096),
  constraint ads_result_settings_unmatched_check
    check (jsonb_typeof(unmatched) = 'object' and octet_length(unmatched::text) <= 65536),
  constraint ads_result_settings_alarmed_check
    check (jsonb_typeof(alarmed) = 'object' and octet_length(alarmed::text) <= 65536)
);
select tenant_fn.protect('tenant.ads_result_settings');

-- The place at the platform that takes the results of one account and kind (a conversion action, a
-- dataset, a goal, a rule).
-- - `account_id`: our id of the account; `platform_id`: the platform's id of the target, null until
--   it is made or chosen; `number`: 1 for the first, the next one after it is gone or refused.
-- - `ours`: false for one that was there before and that staff chose; `choices`: what staff can
--   choose from (id and name); `chosen_at`: staff decided, also for a new one of ours.
-- - `missing_since`: the first complete list without our name. `error`: class and code.
create table tenant.ads_result_targets (
  tenant_id uuid not null,
  id uuid not null,
  account_id uuid not null,
  kind text not null,
  number smallint not null,
  platform_id text,
  name text not null,
  state text not null,
  ours boolean not null,
  choices jsonb,
  made_at timestamptz,
  missing_since timestamptz,
  chosen_at timestamptz,
  attempt smallint not null default 0,
  next_at timestamptz,
  error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_result_targets_number_key unique (tenant_id, account_id, kind, number),
  constraint ads_result_targets_kind_check check (kind in ('qualified', 'won', 'both')),
  constraint ads_result_targets_number_check check (number >= 0),
  constraint ads_result_targets_platform_id_len check (char_length(platform_id) between 1 and 500),
  constraint ads_result_targets_name_len check (char_length(name) between 1 and 200),
  constraint ads_result_targets_state_check check (state in ('making', 'ready', 'choose', 'gone')),
  constraint ads_result_targets_choices_check
    check (jsonb_typeof(choices) = 'array' and octet_length(choices::text) <= 65536),
  constraint ads_result_targets_attempt_check check (attempt >= 0),
  constraint ads_result_targets_error_check
    check (jsonb_typeof(error) = 'object' and octet_length(error::text) <= 4096)
);
select tenant_fn.protect('tenant.ads_result_targets');

-- LinkedIn only: whether a target is tied to an ad group; only `tied` lets a result go. Both ids
-- are ours. It names an advertisement and no person, so an erasure leaves it.
create table tenant.ads_result_ties (
  tenant_id uuid not null,
  target_id uuid not null,
  ad_group_id uuid not null,
  state text not null,
  attempt smallint not null default 0,
  sent_at timestamptz,
  tied_at timestamptz,
  next_at timestamptz,
  error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, target_id, ad_group_id),
  constraint ads_result_ties_state_check check (state in ('tying', 'tied', 'refused')),
  constraint ads_result_ties_attempt_check check (attempt >= 0),
  constraint ads_result_ties_error_check
    check (jsonb_typeof(error) = 'object' and octet_length(error::text) <= 4096),
  constraint ads_result_ties_tied_at_check check (state <> 'tied' or tied_at is not null)
);
create index ads_result_ties_due_idx on tenant.ads_result_ties (tenant_id, state, next_at);
select tenant_fn.protect('tenant.ads_result_ties');

-- The time of each file import of the sale type: what an import set is no news and gets no result.
-- Copied, because the row of the import itself is deleted 30 days after its end. `imported_by` is
-- the user who started it; `ended_at` is null while it runs.
create table tenant.ads_result_imports (
  tenant_id uuid not null,
  import_id uuid not null,
  type_id uuid not null,
  imported_by uuid not null,
  began_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, import_id)
);
create index ads_result_imports_type_idx
  on tenant.ads_result_imports (tenant_id, type_id, began_at);
select tenant_fn.protect('tenant.ads_result_imports');
