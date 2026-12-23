-- Reorder rules (part 16, design 3.1 and D16): a typed record table of user rows with the default
-- grants. Two rules for one warehouse and product are allowed (the higher minimum counts), so the
-- pair index is not unique. Required fields are checked by the record store, as for every user row.
create table tenant.rt_stock_reorder (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  owner_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  deleted_at timestamptz,
  warehouse_id uuid,
  product_id uuid,
  min_quantity numeric(15,6),
  reorder_quantity numeric(15,6),
  note text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_stock_reorder_version_min check (version >= 1),
  constraint rt_stock_reorder_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_stock_reorder_min_quantity_check check (min_quantity >= 0),
  constraint rt_stock_reorder_reorder_quantity_check check (reorder_quantity >= 0)
);
create index rt_stock_reorder_type_idx on tenant.rt_stock_reorder (tenant_id, type_id, id) where deleted_at is null;
create index rt_stock_reorder_owner_idx on tenant.rt_stock_reorder (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_stock_reorder_pair_idx on tenant.rt_stock_reorder (tenant_id, warehouse_id, product_id) where deleted_at is null;
select tenant_fn.protect('tenant.rt_stock_reorder');
