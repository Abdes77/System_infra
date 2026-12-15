-- Outputs of print templates and report exports (docs/design/part-10.md section 3): one row per
-- file a person asked for, with the state of its job. No record data in the row: the title and
-- the file name are built at download from the page title and the record's label. Rows are
-- never deleted by the app; the cleanup sets the state to 'expired'.
create table tenant.print_outputs (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  source text not null,
  format text not null,
  page_id uuid not null,
  type_id uuid,
  record_id uuid,
  lang text not null,
  time_zone text not null default 'UTC',
  vars jsonb not null default '{}',
  perm_version integer not null,
  state text not null default 'queued',
  error text,
  file_id uuid,
  size bigint,
  notices jsonb not null default '[]',
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  expires_at timestamptz not null,
  attached_at timestamptz,
  primary key (tenant_id, id),
  constraint print_outputs_source_check check (source in ('print', 'report')),
  constraint print_outputs_format_check check (format in ('pdf', 'xlsx')),
  constraint print_outputs_state_check
    check (state in ('queued', 'running', 'done', 'failed', 'expired')),
  constraint print_outputs_lang_len check (char_length(lang) <= 35),
  constraint print_outputs_time_zone_len check (char_length(time_zone) <= 64),
  constraint print_outputs_error_len check (char_length(error) <= 60),
  constraint print_outputs_vars_size check (octet_length(vars::text) <= 2000)
);
create index print_outputs_user_idx
  on tenant.print_outputs (tenant_id, user_id, created_at desc, id);
create index print_outputs_expiry_idx
  on tenant.print_outputs (tenant_id, expires_at)
  where state = 'done' and attached_at is null;
select tenant_fn.protect('tenant.print_outputs');
revoke delete on tenant.print_outputs from erp_client, erp_admin;
