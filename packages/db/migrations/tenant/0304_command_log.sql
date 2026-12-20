-- Commands already carried out, so that a repeated command is answered, not run again
-- (docs/design/part-03.md 3.1). `result` holds identifiers only. The sweep deletes old rows.
create table tenant.command_log (
  tenant_id uuid not null,
  command_id uuid not null,
  actor_user_id uuid,
  actor_staff_id uuid,
  action text not null,
  object_kind text not null,
  object_id text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (tenant_id, command_id)
);
create index command_log_created_idx on tenant.command_log (tenant_id, created_at);
select tenant_fn.protect('tenant.command_log');
