-- Advertising (track TADS, docs/design/part-41.md section 7, autobuild/SPEC.md Q41.1111 and
-- Q41.1112): whether a tenant advertises (`ads_settings`, one row per tenant) and through which
-- advertising accounts (`ads_accounts`). Money is whole minor units of the currency beside it.
-- No foreign key (Q41.1111): ids inside the tenant are checked in code under the tenant's lock.
-- `updated_at` is set by the writer.
create table tenant.ads_settings (
  tenant_id uuid not null,
  state text not null default 'off',
  -- The one platform the tenant wants, or null: all.
  only_platform text,
  terms_version text,
  terms_by uuid,
  terms_at timestamptz,
  mode text not null default 'automatic',
  -- What the tenant asked for. What is in force is the row of `ads_limits` with the tenant's id.
  budget_minor bigint,
  budget_currency text,
  -- Null: the ceiling every tenant has (Q41.1134).
  ceiling_minor bigint,
  ceiling_currency text,
  stopped_at timestamptz,
  stopped_by uuid,
  stopped_by_staff boolean not null default false,
  stop_reason text,
  domains jsonb not null default '[]',
  bindings jsonb not null default '{}',
  run_role_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint ads_settings_state_check check (state in ('off', 'starting', 'on', 'stopping')),
  constraint ads_settings_only_platform_check
    check (only_platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_settings_terms_together
    check (num_nulls(terms_version, terms_by, terms_at) in (0, 3)),
  constraint ads_settings_terms_version_length
    check (char_length(terms_version) between 1 and 60),
  constraint ads_settings_mode_check check (mode in ('automatic', 'approve', 'suggest')),
  constraint ads_settings_budget_together
    check (num_nulls(budget_minor, budget_currency) in (0, 2)),
  constraint ads_settings_budget_min check (budget_minor >= 0),
  constraint ads_settings_budget_currency_check check (budget_currency ~ '^[A-Z]{3}$'),
  constraint ads_settings_ceiling_together
    check (num_nulls(ceiling_minor, ceiling_currency) in (0, 2)),
  constraint ads_settings_ceiling_min check (ceiling_minor >= 0),
  constraint ads_settings_ceiling_currency_check check (ceiling_currency ~ '^[A-Z]{3}$'),
  constraint ads_settings_stop_reason_length check (char_length(stop_reason) <= 500),
  constraint ads_settings_domains_check
    check (jsonb_typeof(domains) = 'array' and octet_length(domains::text) <= 65536),
  constraint ads_settings_bindings_check
    check (jsonb_typeof(bindings) = 'object' and octet_length(bindings::text) <= 65536),
  constraint ads_settings_version_min check (version >= 1)
);
select tenant_fn.protect('tenant.ads_settings');

create table tenant.ads_accounts (
  tenant_id uuid not null,
  id uuid not null,
  -- `managed`: opened by us below our own manager; `connected`: the tenant's own, signed in to.
  origin text not null,
  connection_id uuid,
  platform text not null,
  external_id text,
  parent_external_id text,
  -- The Page, organisation or TikTok identity that ads speak for.
  identity_id text,
  name text not null default '',
  currency text not null,
  time_zone text not null,
  status text not null,
  closed_at timestamptz,
  -- Null: the mode of `ads_settings`.
  mode text,
  usable boolean not null default false,
  -- Null: the platform does not say.
  payable boolean,
  -- What somebody must do, who, and the operation that said so: a need that came from a read ends
  -- when that read works again.
  needs text,
  needs_who text,
  needs_from text,
  stopped_at timestamptz,
  stop_cause text,
  paused_until_fixed boolean not null default false,
  resume_plan jsonb,
  -- The spending limit the account has at the platform, as last read; null: none known.
  cap_minor bigint,
  -- Spending older than the figures that are kept.
  spent_archived_minor bigint not null default 0,
  opened_at timestamptz,
  -- Set once, by the record of the first applied `set_status active`.
  first_active_at timestamptz,
  structure_read_at timestamptz,
  figures_read_at timestamptz,
  figures_through date,
  -- The last day whose spending was booked (Q41.1173).
  booked_through date,
  -- The first `auth` or `permission` error not yet answered by a success (Q41.1123).
  access_error_at timestamptz,
  next_watch_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_accounts_origin_check check (origin in ('managed', 'connected')),
  -- A connected account loses its connection only once it is closed.
  constraint ads_accounts_connection_check
    check (case when origin = 'managed' then connection_id is null
                else connection_id is not null or status = 'closed' end),
  constraint ads_accounts_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_accounts_external_id_length check (char_length(external_id) between 1 and 200),
  constraint ads_accounts_parent_external_id_length
    check (char_length(parent_external_id) between 1 and 200),
  constraint ads_accounts_identity_id_length check (char_length(identity_id) between 1 and 200),
  constraint ads_accounts_name_length check (char_length(name) <= 200),
  constraint ads_accounts_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_accounts_time_zone_length check (char_length(time_zone) between 1 and 64),
  constraint ads_accounts_status_check
    check (status in ('requested', 'active', 'closed', 'lost_access')),
  constraint ads_accounts_closed_at_check
    check ((status = 'closed') = (closed_at is not null)),
  constraint ads_accounts_mode_check check (mode in ('automatic', 'approve', 'suggest')),
  constraint ads_accounts_needs_pattern check (needs ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_accounts_needs_who_check check (needs_who in ('tenant', 'staff')),
  constraint ads_accounts_needs_from_length check (char_length(needs_from) between 1 and 60),
  constraint ads_accounts_needs_together
    check (needs is not null or (needs_who is null and needs_from is null)),
  constraint ads_accounts_stop_cause_pattern check (stop_cause ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_accounts_resume_plan_size check (octet_length(resume_plan::text) <= 65536),
  constraint ads_accounts_cap_min check (cap_minor >= 0),
  constraint ads_accounts_spent_archived_min check (spent_archived_minor >= 0)
);
-- One managed account per platform. `requested` counts, so a second request cannot start beside
-- the first.
create unique index ads_accounts_managed_idx on tenant.ads_accounts (tenant_id, platform, origin)
  where origin = 'managed' and status <> 'closed';
-- One open row per account at the platform, managed or connected.
create unique index ads_accounts_external_idx
  on tenant.ads_accounts (tenant_id, platform, external_id)
  where status <> 'closed';
select tenant_fn.protect('tenant.ads_accounts');

-- Nobody deletes a row: a closed account still counts in the money spent, and the settings hold
-- the accepted terms. A deleted tenant's rows go with `tenant_fn.purge_tenant`, which is not
-- bound by this.
revoke delete on tenant.ads_settings, tenant.ads_accounts from erp_client, erp_admin;
