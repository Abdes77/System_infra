-- What the look at suspicious websites found in a version (track TWS1, docs/design/part-45.md section
-- 4): codes, found when it was saved or by the nightly job. Rows are only added; a flagged version
-- goes online again only after a later `staff_cleared` in `tenant.site_approvals`.
create table tenant.site_flags (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  version_id uuid not null,
  codes text[] not null,
  source text not null,
  at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint site_flags_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_flags_version_fkey
    foreign key (tenant_id, version_id) references tenant.site_versions (tenant_id, id),
  constraint site_flags_codes_check
    check (cardinality(codes) >= 1 and array_position(codes, null) is null),
  constraint site_flags_codes_size check (octet_length(array_to_string(codes, ',')) <= 4000),
  constraint site_flags_source_check check (source in ('saved', 'nightly'))
);
create index site_flags_site_idx on tenant.site_flags (tenant_id, site_id, at);
create index site_flags_version_idx on tenant.site_flags (tenant_id, version_id, at);
select tenant_fn.protect('tenant.site_flags');

-- The rules all these triggers share stand in 4502; the locks and `at` are those of 4504.
create function tenant_fn.site_flags_guard() returns trigger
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
  if tg_op <> 'INSERT' then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
  end if;
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  perform from tenant.sites s
    where s.tenant_id = new.tenant_id and s.id = new.site_id
      for no key update;
  if not found then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  perform from tenant.site_versions v
    where v.tenant_id = new.tenant_id and v.site_id = new.site_id and v.id = new.version_id
      for key share skip locked;
  if not found then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  new.at := greatest(
    clock_timestamp(),
    (select max(a.at) from tenant.site_approvals a
      where a.tenant_id = new.tenant_id and a.site_id = new.site_id)
      + '1 microsecond'::pg_catalog.interval,
    (select max(f.at) from tenant.site_flags f
      where f.tenant_id = new.tenant_id and f.site_id = new.site_id)
      + '1 microsecond'::pg_catalog.interval
  );
  return new;
end
$fn$;
create trigger site_flags_guard before insert or update or delete on tenant.site_flags
  for each row execute function tenant_fn.site_flags_guard();
