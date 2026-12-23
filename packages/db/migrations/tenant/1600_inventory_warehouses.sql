-- The stock settings of a warehouse (part 16, design 3.1): one row per organisation unit of kind
-- `warehouse`, naming the legal entity its stock belongs to and whether it may go below zero (D8).
-- The unit and the entity are checked in code, not tied to other tables. A warehouse with stock
-- history is never deleted: the app roles hold no DELETE.
create table tenant.inventory_warehouses (
  tenant_id uuid not null,
  org_unit_id uuid not null,
  legal_entity_id uuid not null,
  allow_negative boolean not null default false,
  address text not null default '',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, org_unit_id),
  constraint inventory_warehouses_address_length check (length(address) <= 1000)
);
create index inventory_warehouses_entity_idx on tenant.inventory_warehouses (tenant_id, legal_entity_id);
select tenant_fn.protect('tenant.inventory_warehouses');
revoke delete on tenant.inventory_warehouses from erp_client, erp_admin;
