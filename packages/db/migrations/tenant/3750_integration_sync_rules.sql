-- The sync rules of track TINT (docs/design/part-37.md section 3, autobuild/SPEC.md Q37.73): each
-- rule pushes the records of one type to one object of a connection (`tenant.integration_connections`
-- of part 8) when they are created or updated. `mapping` is the list of field-to-property pairs;
-- `min_conditions` is the record store's JSON condition a record must meet. `role_id` is the role
-- the rule reads records as (TINTS08); `created_by` names the person who saved it (TINTS10).
create table tenant.integration_sync_rules (
  tenant_id uuid not null,
  id uuid not null,
  name text not null,
  connection_id uuid not null,
  object text not null,
  type_id uuid not null,
  events text[] not null,
  role_id uuid not null,
  mapping jsonb not null,
  min_conditions jsonb,
  active boolean not null default true,
  version int not null default 1,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint integration_sync_rules_name_length check (char_length(name) between 1 and 200),
  constraint integration_sync_rules_object_pattern check (object ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint integration_sync_rules_events_check
    check (cardinality(events) > 0 and events <@ array['created', 'updated']::text[]),
  constraint integration_sync_rules_mapping_array check (jsonb_typeof(mapping) = 'array'),
  constraint integration_sync_rules_mapping_size check (pg_column_size(mapping) <= 32768),
  constraint integration_sync_rules_conditions_object
    check (min_conditions is null or jsonb_typeof(min_conditions) = 'object')
);
create index integration_sync_rules_type_idx on tenant.integration_sync_rules (tenant_id, type_id)
  where active;
create index integration_sync_rules_connection_idx on tenant.integration_sync_rules
  (tenant_id, connection_id);
select tenant_fn.protect('tenant.integration_sync_rules');
