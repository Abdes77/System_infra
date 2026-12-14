-- Unified inbox (track TINB, docs/design/part-36.md 4.1): one row per channel identity of a
-- person writing in (a mailbox address, a WhatsApp id, a page-scoped id, a widget visitor id).
-- 3606 adds the lead it resolves to (design 13 L2).
create table tenant.inbox_identities (
  tenant_id uuid not null,
  id uuid not null,
  channel_id uuid not null,
  external_id text not null,
  display_name text,
  phone text,
  email text,
  opted_out_at timestamptz,
  blocked boolean not null default false,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
create unique index inbox_identities_external_idx on tenant.inbox_identities
  (tenant_id, channel_id, external_id);
select tenant_fn.protect('tenant.inbox_identities');
