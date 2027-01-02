-- The answers to the question on a website, as proof (track TWS3, autobuild/SPEC.md Q45.301): one row
-- per answer, also for one that takes back. `visitor_id` is null for a refusal by somebody who was no
-- visitor. Basis `signal`: the browser refused; `on_request`: somebody asked the owner of the website
-- to forget him or her (the spec's word for it is refused in our source by the check `no-crm-code`).
-- Rows are only added; they are kept 25 months, whatever the server sends.
create table tenant.site_consents (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  visitor_id uuid,
  at timestamptz not null default now(),
  basis text not null,
  statistics boolean not null,
  marketing boolean not null,
  wording int not null,
  language text not null,
  country text,
  primary key (tenant_id, id),
  constraint site_consents_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_consents_basis_check
    check (basis in ('yes', 'yes_over_signal', 'no', 'not_asked', 'signal', 'on_request')),
  constraint site_consents_marketing_check check (statistics or not marketing),
  constraint site_consents_wording_check check (wording >= 1),
  constraint site_consents_language_len check (char_length(language) between 1 and 35),
  constraint site_consents_country_check check (country ~ '^[A-Z]{2}$')
);
create index site_consents_site_idx on tenant.site_consents (tenant_id, site_id, at);
create index site_consents_at_idx on tenant.site_consents (tenant_id, at);
select tenant_fn.protect('tenant.site_consents');

-- The rules all triggers of the websites share stand in 4502. The age is taken by the database's
-- clock; `now()` is the beginning of the transaction, so a long one deletes less, never more.
create function tenant_fn.site_consents_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' and old.at <= now() - '25 months'::pg_catalog.interval then
    return old;
  end if;
  raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
end
$fn$;
create trigger site_consents_guard before update or delete on tenant.site_consents
  for each row execute function tenant_fn.site_consents_guard();
