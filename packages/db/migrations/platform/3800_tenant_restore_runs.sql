-- One run of a tenant restore (docs/design/part-38.md §3.1; track TRST1): a dry run or a real
-- run of one tenant to the moment `at`. At most one open run per tenant (the partial unique
-- index). Nothing for erp_client; erp_admin also holds DELETE through the default privileges of
-- 0001, which `deleteTenant` needs for the run rows: rows go only with their tenant.
create table platform.tenant_restore_runs (
  id uuid primary key,                                    -- newId()
  tenant_id uuid not null references platform.tenants (id),
  at timestamptz not null,                                -- the restore point, UTC
  dry_run boolean not null,
  preview_id uuid references platform.tenant_restore_runs (id),  -- a real run's dry run
  reason text not null,
  options jsonb not null default '{}',   -- { restoreRemovedAccess, confirmAccessChanges }
  requested_by uuid not null,            -- staff user id
  via text not null,
  state text not null default 'requested',
  phase_cursor jsonb not null default '{}',  -- { table, after: [pk values], seq }
  source_kind text,                          -- none | fake | neon
  source_ref jsonb not null default '{}',    -- host ids only: never a URL or a password
  report jsonb not null default '{}',        -- counts and ids only (design 3.3)
  error_code text,
  lease_owner uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  swapped_at timestamptz,
  finished_at timestamptz,
  constraint tenant_restore_runs_via_check check (via in ('api', 'command')),
  constraint tenant_restore_runs_state_check check (state in ('requested', 'snapshot', 'checking',
    'counting', 'staging', 'swapping', 'auth', 'finishing', 'needs_command', 'done', 'failed',
    'cancelled')),
  constraint tenant_restore_runs_reason_check check (length(reason) between 3 and 500),
  constraint tenant_restore_runs_preview_check check (dry_run or preview_id is not null)
);
create unique index tenant_restore_runs_open_idx on platform.tenant_restore_runs (tenant_id)
  where state not in ('done', 'failed', 'cancelled');
create index tenant_restore_runs_tenant_idx on platform.tenant_restore_runs (tenant_id, created_at desc);
grant select, insert, update on platform.tenant_restore_runs to erp_admin;
