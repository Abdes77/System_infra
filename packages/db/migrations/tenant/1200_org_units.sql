-- Org units and user groups of a tenant (part 12): the tree of units (company, branch, team),
-- its closure for "this unit and below", the users' places in it, and plain groups of users.
-- Ids across these tables are checked in code, so none of them is tied to another in the database.
create table tenant.org_units (
  tenant_id uuid not null,
  id uuid not null,
  parent_id uuid,
  kind text not null,
  code text,
  name jsonb not null,
  archived_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
create unique index org_units_code_key on tenant.org_units (tenant_id, code) where code is not null;
create index org_units_parent_idx on tenant.org_units (tenant_id, parent_id);
select tenant_fn.protect('tenant.org_units');

create table tenant.org_unit_closure (
  tenant_id uuid not null,
  ancestor_id uuid not null,
  descendant_id uuid not null,
  depth integer not null,
  primary key (tenant_id, ancestor_id, descendant_id)
);
create index org_unit_closure_desc_idx on tenant.org_unit_closure (tenant_id, descendant_id);
select tenant_fn.protect('tenant.org_unit_closure');

create table tenant.user_org_units (
  tenant_id uuid not null,
  user_id uuid not null,
  org_unit_id uuid not null,
  is_primary boolean not null default false,
  include_below boolean not null default true,
  primary key (tenant_id, user_id, org_unit_id)
);
create unique index user_org_units_primary_key on tenant.user_org_units (tenant_id, user_id) where is_primary;
create index user_org_units_unit_idx on tenant.user_org_units (tenant_id, org_unit_id);
select tenant_fn.protect('tenant.user_org_units');

create table tenant.user_groups (
  tenant_id uuid not null,
  id uuid not null,
  key text not null,
  name jsonb not null,
  archived_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
create unique index user_groups_key on tenant.user_groups (tenant_id, key);
select tenant_fn.protect('tenant.user_groups');

create table tenant.user_group_members (
  tenant_id uuid not null,
  group_id uuid not null,
  user_id uuid not null,
  primary key (tenant_id, group_id, user_id)
);
create index user_group_members_user_idx on tenant.user_group_members (tenant_id, user_id);
select tenant_fn.protect('tenant.user_group_members');
