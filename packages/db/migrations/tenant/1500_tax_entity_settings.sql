-- The tax setup of a legal entity (part 15, design R1): the tax codes of its country pack it offers
-- (`offered_codes`; null: every code) and its defaults; rates stay in the pack. `known_codes`: the
-- pack's codes the choice was made from. The entity is checked in code.
create table tenant.tax_entity_settings (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  pack_id text not null,
  offered_codes text[],
  default_sales_code text,
  default_purchase_code text,
  exemption_options text[] not null default '{}',
  known_codes text[] not null default '{}',
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, legal_entity_id),
  constraint tax_entity_settings_pack_id_check check (pack_id ~ '^[a-z]{2}$')
);
select tenant_fn.protect('tenant.tax_entity_settings');
