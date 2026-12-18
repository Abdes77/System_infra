-- The workspace's own design pack (track TDSNS, QDSN.3): one row per tenant, `pack` a pack key or
-- null (a reset stores null, so the row is never deleted). No row, a null or a key the registry
-- does not know means the platform default; the choice counts only while the tenant has the
-- feature `design.packs` (`designOf` in packages/server/src/design.ts).
create table tenant.design_settings (
  tenant_id uuid not null,
  pack text null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint design_settings_pack_check check (pack ~ '^[a-z][a-z0-9-]{1,39}$')
);
select tenant_fn.protect('tenant.design_settings');

-- The default privileges of 0001 give both app roles all four verbs. The client app reads,
-- inserts and updates the one row and never deletes it; staff only read it.
revoke delete on tenant.design_settings from erp_client;
revoke insert, update, delete on tenant.design_settings from erp_admin;
