-- Automations (track TSI1, docs/design/part-44.md section 6, autobuild/archive/TSI1/steps/TSI1-contract.md A):
-- something the platform does by itself, its versions (named texts and numbers that code puts into
-- a fixed frame), what happened to them, and the switches of staff. Platform data: a version is
-- the same for every tenant, and only `automation_switches` names one. The numbers of versions in
-- `automations` name rows of `automation_versions` of the same key; no foreign key, because the two
-- tables would name each other. erp_client holds no privilege on any of these tables and reaches
-- them only through the functions of 4401. erp_admin gets the table verbs through the default
-- privileges of 0001; what it may not do is taken away here, after each table.

-- One row per automation: which version is in use (`in_use`), which one goes back into use when it
-- is returned (`previous`), and which one is the text of the code (`base`). Every move is one
-- `update ... where rev = ...`. `calm_until`, `burst_*` and `obstacle` belong to the trials (TSI3),
-- `improver_rest_until` to the improver (TSI4), `base_seen` is the hash of the base last seen in a
-- running process, `released_*` who let the key be improved.
create table platform.automations (
  key text not null primary key,
  in_use int,
  previous int,
  base int,
  replaced_at timestamptz,
  calm_until timestamptz,
  burst_least int,
  burst_all boolean not null default false,
  burst_put_in_use int,
  burst_returned int,
  burst_last_at timestamptz,
  obstacle text,
  improver_rest_until timestamptz,
  base_seen text,
  base_seen_since timestamptz,
  released_at timestamptz,
  released_by uuid,
  rev int not null default 0,
  updated_at timestamptz not null default now(),
  constraint automations_key_check check (
    key ~ '^[a-z]+([.][a-z_]+)+$' and char_length(key) <= 60
  ),
  constraint automations_numbers_check check (in_use >= 1 and previous >= 1 and base >= 1),
  constraint automations_burst_check check (
    burst_least >= 0 and burst_put_in_use >= 0 and burst_returned >= 0
  ),
  constraint automations_obstacle_check check (char_length(obstacle) <= 500),
  constraint automations_base_seen_check check (base_seen ~ '^[0-9a-f]{64}$'),
  constraint automations_rev_check check (rev >= 0)
);
revoke delete on platform.automations from erp_admin;

-- One row per version, numbered from 1 within its key. `content` never changes, for no role of the
-- apps: a process keeps it by key and number. A content that is handed in again takes the row that
-- is there (the unique key). `set_aside`: replaced by staff, cleared when the version comes into
-- use again. `last_in_use_at` is set by every move, on both versions. The size of `content` is a
-- backstop: `jsonb` writes spaces, and the exact 64 KB are checked by `checkContent`.
create table platform.automation_versions (
  key text not null references platform.automations (key),
  number int not null,
  parent int,
  origin text not null,
  fork boolean not null default false,
  format int not null,
  content jsonb not null,
  sha256 text not null,
  state text not null,
  set_aside boolean not null default false,
  attempt int not null default 0,
  limits_rev int,
  last_in_use_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (key, number),
  constraint automation_versions_content_key unique (key, format, sha256),
  constraint automation_versions_number_check check (number >= 1),
  constraint automation_versions_parent_check check (parent >= 1),
  constraint automation_versions_origin_check check (origin in ('code', 'improver', 'staff')),
  constraint automation_versions_format_check check (format >= 1),
  constraint automation_versions_content_check check (jsonb_typeof(content) = 'object'),
  constraint automation_versions_content_size check (octet_length(content::text) <= 98304),
  constraint automation_versions_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint automation_versions_state_check check (
    state in (
      'written', 'checking', 'refused', 'ready', 'trial', 'in_use', 'kept', 'returned',
      'no_better', 'undecided', 'waits_for_staff'
    )
  ),
  constraint automation_versions_attempt_check check (attempt >= 0),
  constraint automation_versions_limits_rev_check check (limits_rev >= 0)
);
-- The versions that must not come into use by themselves (`returnedBases` of 4401).
create index automation_versions_returned_idx
  on platform.automation_versions (key)
  where set_aside or state in ('returned', 'refused');
revoke update, delete on platform.automation_versions from erp_admin;
grant update (state, set_aside, attempt, limits_rev, last_in_use_at)
  on platform.automation_versions to erp_admin;

-- What happened, one row per event, never changed or removed. An event names no tenant: a deleted
-- tenant leaves nothing in the platform tables that name one, and these rows stay. The staff audit
-- row names the tenant of a switch. Key `''`: about all automations.
create table platform.automation_events (
  id uuid not null primary key,
  key text not null,
  number int,
  event text not null,
  code text,
  detail jsonb not null default '{}',
  staff_id uuid,
  at timestamptz not null default now(),
  constraint automation_events_key_check check (
    key = '' or (key ~ '^[a-z]+([.][a-z_]+)+$' and char_length(key) <= 60)
  ),
  constraint automation_events_number_check check (number >= 1),
  constraint automation_events_event_check check (event ~ '^[a-z][a-z_]{0,39}$'),
  constraint automation_events_code_check check (char_length(code) <= 64),
  constraint automation_events_detail_check check (jsonb_typeof(detail) = 'object'),
  constraint automation_events_detail_size check (octet_length(detail::text) <= 4096)
);
create index automation_events_key_idx on platform.automation_events (key, at desc, id desc);
create index automation_events_at_idx on platform.automation_events (at desc, id desc);
revoke update, delete on platform.automation_events from erp_admin;

-- The switches: `freeze` (the version in use stays), `base` (the text of the code is used). One row
-- for everything (`all`), per automation, per tenant (key `''`) and per tenant and automation. The
-- zero id stands for "no tenant", so there is no foreign key to `platform.tenants`; the tenant's
-- deletion removes its rows. Staff change a row with a compare on `rev`. `auto_base_for` (a
-- version) and `auto_base_until` are the tick's own switch (TSI3), apart from the staff's. `freeze`
-- is a key word of SQL: written alone it needs quotes, as in `set "freeze" = true`.
create table platform.automation_switches (
  scope text not null,
  key text not null,
  tenant_id uuid not null,
  "freeze" boolean not null default false,
  base boolean not null default false,
  rev int not null default 0,
  set_by uuid,
  at timestamptz not null default now(),
  auto_base_for int,
  auto_base_until timestamptz,
  primary key (scope, key, tenant_id),
  constraint automation_switches_key_check check (
    key = '' or (key ~ '^[a-z]+([.][a-z_]+)+$' and char_length(key) <= 60)
  ),
  constraint automation_switches_scope_check check (
    case scope
      when 'all' then key = '' and tenant_id = '00000000-0000-0000-0000-000000000000'
      when 'automation' then key <> '' and tenant_id = '00000000-0000-0000-0000-000000000000'
      when 'tenant' then tenant_id <> '00000000-0000-0000-0000-000000000000'
      else false
    end
  ),
  constraint automation_switches_rev_check check (rev >= 0),
  constraint automation_switches_auto_base_for_check check (auto_base_for >= 1)
);
create index automation_switches_tenant_idx on platform.automation_switches (tenant_id);
