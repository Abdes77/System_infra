-- Imports (docs/design/part-06.md §3.2): one row per CSV import and its stored chunks.
-- Each element of import_chunks.lines is one row (its cells and the row's command id); rows are
-- written repeat-safe through the record store's commandId, so there is no marker table.
create table tenant.imports (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  mode text not null check (mode in ('create','upsert')),
  status text not null default 'queued'
    check (status in ('queued','running','done','failed','cancelled')),
  header jsonb not null,
  rows int not null,
  next_row int not null default 0,
  created int not null default 0,
  updated int not null default 0,
  failed int not null default 0,
  errors jsonb not null default '[]',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (tenant_id, id)
);
create index imports_created_at_idx on tenant.imports (tenant_id, created_at);
select tenant_fn.protect('tenant.imports');

create table tenant.import_chunks (
  tenant_id uuid not null,
  import_id uuid not null,
  seq int not null,
  first_row int not null,
  lines jsonb not null,
  primary key (tenant_id, import_id, seq)
);
select tenant_fn.protect('tenant.import_chunks');
