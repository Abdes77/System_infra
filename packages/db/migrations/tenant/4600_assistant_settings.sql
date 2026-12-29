-- A user's own settings of the assistant (track TAS8, docs/design/part-46.md section 3): whether it
-- asks before it saves, and whether it speaks its answers. One row per user, created on the first
-- change; no row means the defaults. `user_id` has no foreign key: the users live in the platform
-- database. Existing tenants get an empty table; nothing is converted. The default grants of 0001
-- apply (both roles, all verbs).
create table tenant.assistant_settings (
  tenant_id uuid not null,
  user_id uuid not null,
  ask_before_saving boolean not null default true,
  speak_answers boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
select tenant_fn.protect('tenant.assistant_settings');
