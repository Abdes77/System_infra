-- Unified inbox, WhatsApp channel (track TINB2, docs/design/part-36.md 4.3): the mirror of the
-- message templates Meta holds for a WhatsApp channel, one row per name and language, refreshed by
-- the template sync. Meta's states are mapped to `status` by `templateStatusOf` (TINB2S07). A
-- mirror of the provider, so it is never restored. No foreign key, as every inbox table.
create table tenant.inbox_wa_templates (
  tenant_id uuid not null,
  channel_id uuid not null,
  name text not null,
  language text not null,
  status text not null,
  category text,
  components jsonb not null default '[]',
  external_id text,
  rejection_reason text,
  synced_at timestamptz not null default now(),
  primary key (tenant_id, channel_id, name, language),
  constraint inbox_wa_templates_name_len check (char_length(name) between 1 and 512),
  constraint inbox_wa_templates_language_len check (char_length(language) between 2 and 15),
  constraint inbox_wa_templates_status_check
    check (status in ('draft', 'pending', 'approved', 'rejected', 'paused', 'disabled')),
  constraint inbox_wa_templates_components_array check (jsonb_typeof(components) = 'array'),
  constraint inbox_wa_templates_components_size check (octet_length(components::text) <= 65536)
);
select tenant_fn.protect('tenant.inbox_wa_templates');
