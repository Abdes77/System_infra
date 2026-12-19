-- Operations on one tenant (track T11F, docs/design/part-11.md 2.9 to 2.17 and section 3.6;
-- docs/DECISIONS.md "T11F plan"). Additive. Nothing for erp_client; erp_admin holds its verbs
-- through the default privileges of 0001, restated by name below as 3800 does.
--   tenant_operations      one row per deletion or export of a tenant, run in slices by the
--                          lifecycle tick (2.9): at most one open row per tenant and kind. The
--                          tick claims the open operation whose last checkpoint is oldest
--                          (`checkpoint_at`, T11FS04). No foreign key: the history outlives the
--                          tenant.
--   tenant_retention       staff's settings of one tenant (2.17); goes with its tenant.
--   retained_archives      one row per retained file (2.11, 2.16); outlives the tenant.
--   deletion_certificates  one row per deleted tenant: what went and what was kept (2.11).
--   archive_runs           one row per archived month part of one tenant database (2.16). The
--                          tick copies the month and sets `copied` (`copied_at`); the owner's
--                          `pnpm db:parts` drops the part and sets `done` (T11FS02, T11FS09).

create table platform.tenant_operations (
  id uuid primary key,                       -- newId()
  tenant_id uuid not null,
  kind text not null check (kind in ('delete', 'export')),
  state text not null check (state in ('queued', 'running', 'done', 'failed', 'cancelled')),
  requested_by uuid,                         -- staff user id; null for the automatic deletion
  reason text,
  not_before timestamptz not null default now(),
  cursor jsonb not null default '{}',
  progress jsonb not null default '{}',
  result jsonb,
  error_code text,
  attempts int not null default 0,
  lease_until timestamptz,
  checkpoint_at timestamptz,
  notice_sent_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create unique index tenant_operations_open_idx on platform.tenant_operations (tenant_id, kind)
  where state in ('queued', 'running');
create index tenant_operations_state_idx on platform.tenant_operations (state, not_before);
grant select, insert, update on platform.tenant_operations to erp_admin;

create table platform.tenant_retention (
  tenant_id uuid primary key references platform.tenants (id) on delete cascade,
  closed_keep_days int not null default 30 check (closed_keep_days >= 30),
  audit_keep_years int not null default 7 check (audit_keep_years >= 7),
  reason text not null,
  updated_by uuid not null,                  -- staff user id
  updated_at timestamptz not null default now()
);
grant select, insert, update on platform.tenant_retention to erp_admin;

create table platform.retained_archives (
  id uuid primary key,                       -- newId()
  tenant_id uuid not null,
  kind text not null check (kind in ('audit')),
  source text not null check (source in ('archive', 'deletion')),
  object_key text not null unique,
  period_from timestamptz not null,
  period_to timestamptz not null,
  rows bigint not null,
  bytes bigint not null,
  sha256 text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index retained_archives_tenant_idx on platform.retained_archives (tenant_id, period_from);
create index retained_archives_expires_idx on platform.retained_archives (expires_at)
  where removed_at is null;
grant select, insert, update on platform.retained_archives to erp_admin;

create table platform.deletion_certificates (
  tenant_id uuid primary key,
  operation_id uuid not null,
  name text not null,
  subdomain text not null,
  closed_at timestamptz,
  deleted_at timestamptz not null,
  rows jsonb not null,
  files_removed bigint not null,
  retained jsonb not null,
  stripe jsonb not null default '{}'
);
grant select, insert, update on platform.deletion_certificates to erp_admin;

create table platform.archive_runs (
  database_id text not null,
  part text not null,
  period_from timestamptz not null,
  period_to timestamptz not null,
  state text not null check (state in ('queued', 'running', 'copied', 'done', 'failed')),
  expected jsonb not null default '{}',
  cursor jsonb not null default '{}',
  error_code text,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  copied_at timestamptz,
  finished_at timestamptz,
  primary key (database_id, part)
);
grant select, insert, update on platform.archive_runs to erp_admin;
