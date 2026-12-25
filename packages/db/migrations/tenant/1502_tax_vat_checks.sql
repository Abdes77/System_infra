-- Every VAT number a tenant had checked, with the answer (part 15, design 3.1): `number` is without
-- the country prefix, `requester` the own number it was asked with. A check is evidence: the app
-- roles add and read rows, and hold neither UPDATE nor DELETE.
create table tenant.tax_vat_checks (
  tenant_id uuid not null,
  id uuid not null,
  country text not null,
  number text not null,
  status text not null,
  name text not null default '',
  address text not null default '',
  request_identifier text not null default '',
  requester text not null default '',
  source text not null,
  checked_at timestamptz not null,
  checked_by uuid,
  primary key (tenant_id, id),
  constraint tax_vat_checks_status_check check (status in ('valid', 'invalid')),
  constraint tax_vat_checks_source_check check (source in ('vies', 'fixture'))
);
create index tax_vat_checks_number_idx
  on tenant.tax_vat_checks (tenant_id, country, number, checked_at desc);
select tenant_fn.protect('tenant.tax_vat_checks');
revoke update, delete on tenant.tax_vat_checks from erp_client, erp_admin;
