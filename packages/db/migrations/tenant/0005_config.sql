-- The tenant configuration (docs/contracts/configuration.md §7.1, §7.2): immutable versions and
-- one state row per tenant that holds the pointer to the published version and the open draft.
create table tenant.config_versions (
  tenant_id uuid not null,
  version int not null,
  doc jsonb not null,
  pins jsonb not null,
  source text not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, version),
  constraint config_versions_version_min check (version >= 1),
  constraint config_versions_source_check check (source in ('provision', 'publish', 'rollback', 'upgrade')),
  constraint config_versions_doc_object check (jsonb_typeof(doc) = 'object'),
  constraint config_versions_pins_array check (jsonb_typeof(pins) = 'array')
);
select tenant_fn.protect('tenant.config_versions');
revoke all on tenant.config_versions from erp_client, erp_admin;
grant select, insert on tenant.config_versions to erp_client, erp_admin;

create table tenant.config_state (
  tenant_id uuid not null,
  published_version int not null,
  draft jsonb,
  draft_pins jsonb,
  draft_base_version int,
  draft_rev int not null default 0,
  draft_updated_by uuid,
  draft_updated_at timestamptz,
  primary key (tenant_id),
  constraint config_state_draft_whole check
    ((draft is null) = (draft_pins is null) and (draft is null) = (draft_base_version is null)),
  constraint config_state_rev_min check (draft_rev >= 0)
);
select tenant_fn.protect('tenant.config_state');
