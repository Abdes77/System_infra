-- Page views as they arrive (track TWS3, autobuild/SPEC.md Q45.301, Q45.305): a working table, whose
-- rows live at most 25 hours. `insertBeacon` of `@erp/db` adds them without an audit row
-- (docs/contracts/tenancy.md 5.1), the job `sites.visits` makes visits of them and deletes them. No
-- foreign key but the site: what names a visitor or a version that is gone is dropped there.
-- `source` is `{ from, ref }`, the address of an arrival and the host it came from; its limit holds
-- 2,000 characters however they are written.
create table tenant.site_beacons (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  visitor_id uuid not null,
  version_id uuid not null,
  page_key text not null,
  at timestamptz not null default now(),
  events jsonb not null,
  source jsonb,
  primary key (tenant_id, id),
  constraint site_beacons_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_beacons_page_key_len check (char_length(page_key) between 1 and 100),
  constraint site_beacons_events_check check (jsonb_typeof(events) = 'array'),
  constraint site_beacons_events_size check (octet_length(events::text) <= 4000),
  constraint site_beacons_source_check check (jsonb_typeof(source) = 'object'),
  constraint site_beacons_source_size check (octet_length(source::text) <= 14000)
);
create index site_beacons_at_idx on tenant.site_beacons (tenant_id, at);
create index site_beacons_visitor_idx on tenant.site_beacons (tenant_id, visitor_id);
select tenant_fn.protect('tenant.site_beacons');

-- The rules all triggers of the websites share stand in 4502.
create function tenant_fn.site_beacons_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user = 'erp_migrator' then
    return new;
  end if;
  raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
end
$fn$;
create trigger site_beacons_guard before update on tenant.site_beacons
  for each row execute function tenant_fn.site_beacons_guard();
