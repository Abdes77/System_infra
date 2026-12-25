-- What the AI proposes to test of a tenant's own things (track TAB4, docs/design/part-43.md): the same
-- table as in schema `platform` (4330), with `tenant_id` first in every key and index. A tenant's
-- words stay here. Both app roles hold the verbs of the default privileges of 0001 except DELETE:
-- only the deletion of the tenant (`tenant_fn.purge_tenant`, as the owner) removes a proposal. No
-- foreign key: a proposal names its test by id only.

-- `sha256`: of the new version, once there is one that fits. `versions`: version a and version b as in
-- `experiments`; the `ref` of b is null until the kind has made it. `codes`: why it was refused or
-- what it still needs, capitals too (`price_floor:EUR`). `test_rev`: the `rev` of the draft that
-- staff were shown. `holder` and `lease_until`: who asks, and until when. `enter_after`: a written
-- proposal is not entered before it. `cost_micro_usd` in millionths of a US dollar.
create table tenant.experiment_proposals (
  tenant_id uuid not null,
  id uuid not null,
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
  primary key (tenant_id, id),
  constraint experiment_proposals_sha256_key unique (tenant_id, kind, subject, sha256),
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
  on tenant.experiment_proposals (tenant_id, kind, subject)
  where state in ('due', 'asking', 'written', 'waits');
-- A test belongs to one proposal.
create unique index experiment_proposals_test_idx on tenant.experiment_proposals (tenant_id, test_id)
  where test_id is not null;
select tenant_fn.protect('tenant.experiment_proposals');
revoke delete on tenant.experiment_proposals from erp_client, erp_admin;
