-- Public links (track T20D, docs/design/part-20.md 3.2): one row per link to one record, viewed with
-- a portal role until it expires or is revoked. Only the SHA-256 of the link's token is stored. No
-- foreign key: a link outlives its record, role, page and creator and is judged on each request.
-- Existing tenants get an empty table; the default grants of 0001 apply (both roles, all verbs).
create table tenant.portal_links (
  tenant_id uuid not null,
  id uuid not null,
  token_hash text not null,
  record_type_id uuid not null,
  record_id uuid not null,
  role_id uuid not null,
  page_id uuid not null,
  param_name text not null,
  note text check (length(note) <= 200),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
create unique index portal_links_token_key on tenant.portal_links (tenant_id, token_hash);
create index portal_links_record_idx on tenant.portal_links (tenant_id, record_type_id, record_id);
create index portal_links_creator_idx on tenant.portal_links (tenant_id, created_by, created_at);
select tenant_fn.protect('tenant.portal_links');
