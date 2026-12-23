-- The currencies a tenant has enabled for its money fields and rates (part 14, design 3.2), in the
-- order the tenant chose (`position`). The code is an ISO 4217 style three-letter upper-case code.
create table tenant.currencies (
  tenant_id uuid not null,
  code text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (tenant_id, code),
  constraint currencies_code_check check (code ~ '^[A-Z]{3}$')
);
select tenant_fn.protect('tenant.currencies');
