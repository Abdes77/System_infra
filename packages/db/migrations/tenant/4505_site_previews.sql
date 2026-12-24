-- Private links to one version of a website (track TWS1, docs/design/part-45.md section 4;
-- autobuild/SPEC.md Q45.109). Only the SHA-256 of a link's token is stored. No foreign key: the
-- version may be deleted before the link expires; the link then opens nothing.
create table tenant.site_previews (
  tenant_id uuid not null,
  token_hash text not null,
  version_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (tenant_id, token_hash),
  constraint site_previews_token_hash_hex check (token_hash ~ '^[0-9a-f]{64}$')
);
create index site_previews_version_idx on tenant.site_previews (tenant_id, version_id);
select tenant_fn.protect('tenant.site_previews');
