-- Period locks (part 15, design D10; track T15D): per legal entity and area the last day that is
-- closed. The guards of 1510 refuse to post a document, or to write a dated row, on or before it.
-- The area `all` closes every area. A period is opened again by an earlier day, with its reason,
-- never by deleting the row: the app roles hold no DELETE. The entity's id is checked in code.
create table tenant.period_locks (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  area text not null,
  locked_through date not null,
  reason text not null default '',
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, legal_entity_id, area),
  constraint period_locks_area_check check (area ~ '^[a-z][a-z_]{0,19}$'),
  constraint period_locks_reason_length check (char_length(reason) <= 500),
  constraint period_locks_version_check check (version >= 1)
);
select tenant_fn.protect('tenant.period_locks');
revoke delete on tenant.period_locks from erp_client, erp_admin;
