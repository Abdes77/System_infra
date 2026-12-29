-- Which country pack was applied to which legal entity (part 14, design P10): one row per entity,
-- with the version applied of the pack and of each of its parts (`parts`: part to pack version).
-- An applied pack is never taken back: the app roles hold no DELETE. The entity is checked in
-- code, not tied to its table.
create table tenant.country_pack_entities (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  pack_id text not null,
  pack_version text not null,
  parts jsonb not null default '{}',
  applied_at timestamptz not null default now(),
  applied_by uuid,
  version integer not null default 1,
  primary key (tenant_id, legal_entity_id),
  constraint country_pack_entities_pack_id_check check (pack_id ~ '^[a-z]{2}$'),
  constraint country_pack_entities_parts_check check (jsonb_typeof(parts) = 'object')
);
select tenant_fn.protect('tenant.country_pack_entities');
revoke delete on tenant.country_pack_entities from erp_client, erp_admin;
