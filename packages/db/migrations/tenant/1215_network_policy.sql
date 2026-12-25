-- The tenant's network allow-list (design part 12, section 3.2, step T12FS01): one row per
-- tenant. No row means no restriction; an empty list deletes the row. `cidrs` holds the ranges
-- as text and is checked in code, not by a constraint. A security setting: a restore keeps it.
create table tenant.network_policy (
  tenant_id uuid not null,
  cidrs text[] not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id)
);
select tenant_fn.protect('tenant.network_policy');

-- The default privileges of 0001 give both app roles all four verbs. The client app keeps them;
-- staff only read the row, because no staff code writes a tenant's sign-in settings.
revoke insert, update, delete on tenant.network_policy from erp_admin;
