-- What the AI proposes to test (track TAB4, docs/design/part-43.md): one row per question to the model
-- about one thing of the platform and what became of it, what the questions cost, and whether and how
-- much may be asked. A tenant's proposals are in schema `tenant` (4331). One process asks for both, the
-- staff worker: erp_client holds no right on these tables and no function of `platform_api` reaches
-- them. erp_admin has the table verbs of the default privileges of 0001, less DELETE where nothing
-- is ever deleted. No foreign key: a proposal names its test by id only.

-- `sha256`: of the new version, once there is one that fits. `versions`: version a and version b as in
-- `experiments`; the `ref` of b is null until the kind has made it. `codes`: why it was refused or
-- what it still needs, capitals too (`price_floor:EUR`). `test_rev`: the `rev` of the draft that
-- staff were shown. `holder` and `lease_until`: who asks, and until when. `enter_after`: a written
-- proposal is not entered before it. `cost_micro_usd` in millionths of a US dollar.
create table platform.experiment_proposals (
  id uuid primary key,
  kind text not null,
  subject text not null,
  state text not null,
  sha256 text,
  versions jsonb,
  reason text,
  codes text[] not null default '{}',
  forecast jsonb,
  amounts jsonb,
  test_id uuid,
  test_rev int,
  waits_since timestamptz,
  model text,
  requests int not null default 0,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_micro_usd bigint not null default 0,
  holder uuid,
  lease_until timestamptz,
  asked_at timestamptz,
  decided_by uuid,
  enter_after timestamptz,
  rev int not null default 1,
  at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint experiment_proposals_sha256_key unique (kind, subject, sha256),
  constraint experiment_proposals_kind_check check (kind ~ '^[a-z][a-z0-9_.:]*$'),
  constraint experiment_proposals_kind_len check (char_length(kind) <= 80),
  constraint experiment_proposals_subject_len check (char_length(subject) between 1 and 200),
  constraint experiment_proposals_state_check check (
    state in ('due', 'asking', 'written', 'refused', 'too_few', 'waits', 'started', 'declined')
  ),
  constraint experiment_proposals_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint experiment_proposals_versions_check check (
    case jsonb_typeof(versions)
      when 'array' then jsonb_array_length(versions) = 2
        and not jsonb_path_exists(versions, 'strict $[*] ? (@.type() != "object")')
      else versions is null
    end
  ),
  constraint experiment_proposals_reason_len check (char_length(reason) <= 1000),
  -- The list as text: an element with any other character, an empty one and the word null are
  -- written in quotes, a missing one as NULL, a list of lists with more braces. None of them fits.
  constraint experiment_proposals_codes_check check (
    codes::text ~ '^\{([a-z][A-Za-z0-9_.:]{0,79}(,[a-z][A-Za-z0-9_.:]{0,79})*)?\}$'
  ),
  constraint experiment_proposals_codes_len check (cardinality(codes) <= 40),
  constraint experiment_proposals_use_check check (
    requests >= 0 and input_tokens >= 0 and output_tokens >= 0 and cost_micro_usd >= 0
  ),
  constraint experiment_proposals_asked_check check ((state = 'due') = (asked_at is null)),
  constraint experiment_proposals_holder_check check ((state = 'asking') = (holder is not null)),
  constraint experiment_proposals_lease_check check (
    (state = 'asking') = (lease_until is not null)
  ),
  constraint experiment_proposals_test_check check (
    state not in ('waits', 'started') or test_id is not null
  ),
  constraint experiment_proposals_test_rev_check check (state <> 'waits' or test_rev is not null),
  constraint experiment_proposals_waits_since_check check (
    (state = 'waits') = (waits_since is not null)
  ),
  constraint experiment_proposals_enter_after_check check (
    enter_after is null or state = 'written'
  )
);
-- One unanswered proposal per subject, whoever writes first.
create unique index experiment_proposals_unanswered_idx
  on platform.experiment_proposals (kind, subject)
  where state in ('due', 'asking', 'written', 'waits');
-- A test belongs to one proposal.
create unique index experiment_proposals_test_idx on platform.experiment_proposals (test_id)
  where test_id is not null;
comment on table platform.experiment_proposals is
  'Platform kinds only, a tenant''s words never: a tenant''s proposal is a row of tenant.experiment_proposals.';

-- What the questions of a month (UTC) cost, per kind: of the tenants' kinds the sum of all tenants.
-- `cost_micro_usd` holds the amounts reserved for questions under way too.
create table platform.experiment_ai_use (
  month text not null,
  kind text not null,
  scope text not null,
  calls bigint not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_micro_usd bigint not null default 0,
  primary key (month, kind),
  constraint experiment_ai_use_month_check check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint experiment_ai_use_kind_check check (kind ~ '^[a-z][a-z0-9_.:]*$'),
  constraint experiment_ai_use_kind_len check (char_length(kind) <= 80),
  constraint experiment_ai_use_scope_check check (scope in ('platform', 'tenant')),
  constraint experiment_ai_use_numbers_check check (
    calls >= 0 and input_tokens >= 0 and output_tokens >= 0 and cost_micro_usd >= 0
  )
);
revoke delete on platform.experiment_ai_use from erp_admin;

-- Whether the AI may ask at all, and for how much in one month (50 US dollars): one row.
create table platform.experiment_ai_settings (
  id text primary key,
  "on" boolean not null default true,
  month_most_micro_usd bigint not null default 50000000,
  rev int not null default 1,
  updated_at timestamptz not null default now(),
  constraint experiment_ai_settings_one_check check (id = 'one'),
  constraint experiment_ai_settings_month_most_check check (
    month_most_micro_usd between 0 and 10000000000
  )
);
insert into platform.experiment_ai_settings (id) values ('one');
revoke delete on platform.experiment_ai_settings from erp_admin;
