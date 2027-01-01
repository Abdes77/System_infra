-- What becomes of somebody after the website (track TWS3, autobuild/SPEC.md Q45.301, Q45.315): signed
-- up, used it first, paid, renewed, ended. It lies in the tenant whose website it was. `subject_id` is
-- who signed up, `source_id` what happened, once for each kind. `site_id` is null for a signup that
-- came by no website of ours; visitor and visit are emptied when consent is taken back.
create table tenant.site_steps (
  tenant_id uuid not null,
  id uuid not null,
  kind text not null,
  source_id uuid not null,
  subject_id uuid not null,
  site_id uuid,
  visitor_id uuid,
  visit_id uuid,
  version_id uuid,
  at timestamptz not null default now(),
  amount_minor bigint,
  currency text,
  primary key (tenant_id, id),
  constraint site_steps_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_steps_source_key unique (tenant_id, kind, source_id),
  constraint site_steps_kind_check
    check (kind in ('signup', 'first_use', 'payment', 'renewal', 'cancelled')),
  constraint site_steps_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint site_steps_amount check ((amount_minor is null) = (currency is null))
);
create index site_steps_subject_idx on tenant.site_steps (tenant_id, subject_id, at);
create index site_steps_visitor_idx on tenant.site_steps (tenant_id, visitor_id);
select tenant_fn.protect('tenant.site_steps');
