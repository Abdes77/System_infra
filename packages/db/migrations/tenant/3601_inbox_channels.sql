-- Unified inbox (track TINB, docs/design/part-36.md 4.1): one row per connected channel (a
-- mailbox, a WhatsApp number, a page, a widget, the test channel). `external_id` is the
-- provider's account id, which `platform.inbox_routes` maps to this tenant and channel; secrets
-- are kept sealed in `secret_box`, only their names in `secret_names`.
create table tenant.inbox_channels (
  tenant_id uuid not null,
  id uuid not null,
  kind text not null,
  name text not null,
  status text not null default 'active',
  external_id text not null,
  connection_id uuid,
  settings jsonb not null default '{}',
  secret_box jsonb,
  secret_names text[] not null default '{}',
  cursor jsonb not null default '{}',
  last_ok_at timestamptz,
  last_error_code text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (tenant_id, id),
  constraint inbox_channels_kind_check
    check (kind in ('email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test')),
  constraint inbox_channels_status_check
    check (status in ('active', 'paused', 'error', 'disabled')),
  constraint inbox_channels_name_len check (char_length(name) between 1 and 100),
  constraint inbox_channels_external_id_len check (char_length(external_id) between 1 and 320),
  constraint inbox_channels_settings_object check (jsonb_typeof(settings) = 'object'),
  constraint inbox_channels_settings_size check (octet_length(settings::text) <= 8192)
);
create unique index inbox_channels_external_idx on tenant.inbox_channels
  (tenant_id, kind, external_id);
select tenant_fn.protect('tenant.inbox_channels');
