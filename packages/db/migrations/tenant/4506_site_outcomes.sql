-- What a visit of a website led to (track TWS1, docs/design/part-45.md section 4): one row per form,
-- booking, order or chat (`via`, `source_id`), with the page and section it came from. The lead it
-- belongs to and the sum of the later customer are filled in when they are known.
create table tenant.site_outcomes (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  version_id uuid not null,
  page_key text not null,
  section_id text not null,
  via text not null,
  source_id uuid not null,
  kind text not null,
  at timestamptz not null default now(),
  visitor_id uuid,
  type_id uuid,                                 -- null for a sale: `record_id` is then the order
  record_id uuid,                               -- emptied when the record is deleted
  lead_type_id uuid,
  lead_record_id uuid,
  amount_minor bigint,
  currency text,
  landing text,
  consent text not null,
  state text not null default 'counted',
  customer_at timestamptz,
  customer_minor bigint,
  customer_currency text,
  primary key (tenant_id, id),
  constraint site_outcomes_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_outcomes_source_key unique (tenant_id, via, source_id),
  constraint site_outcomes_page_key_len check (char_length(page_key) between 1 and 100),
  constraint site_outcomes_section_id_len check (char_length(section_id) between 1 and 100),
  constraint site_outcomes_via_check check (via in ('form', 'booking', 'shop', 'chat')),
  constraint site_outcomes_kind_check check (kind in ('lead', 'booking', 'sale')),
  constraint site_outcomes_consent_check check (consent in ('granted', 'denied', 'unknown')),
  constraint site_outcomes_state_check check (state in ('counted', 'taken_back')),
  constraint site_outcomes_landing_len check (char_length(landing) <= 2000),
  constraint site_outcomes_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint site_outcomes_customer_currency_check check (customer_currency ~ '^[A-Z]{3}$'),
  constraint site_outcomes_amount check ((amount_minor is null) = (currency is null)),
  constraint site_outcomes_customer_amount
    check ((customer_minor is null) = (customer_currency is null))
);
create index site_outcomes_site_idx on tenant.site_outcomes (tenant_id, site_id, at);
create index site_outcomes_record_idx on tenant.site_outcomes (tenant_id, type_id, record_id);
create index site_outcomes_lead_idx
  on tenant.site_outcomes (tenant_id, lead_type_id, lead_record_id);
create index site_outcomes_visitor_idx on tenant.site_outcomes (tenant_id, visitor_id);
select tenant_fn.protect('tenant.site_outcomes');
