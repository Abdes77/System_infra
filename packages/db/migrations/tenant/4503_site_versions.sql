-- The versions of a website (track TWS1, docs/design/part-45.md section 4): the whole site as one
-- document, with the SHA-256 of its canonical text, which a person's yes names. A version is never
-- changed; one that nobody decided about and no look flagged may be deleted (a job does it after 180
-- days). `based_on` has no foreign key: the version it names may be gone.
create table tenant.site_versions (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  number int not null,
  origin text not null,
  doc jsonb not null,
  sha256 text not null,
  based_on uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (tenant_id, id),
  constraint site_versions_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_versions_number_key unique (tenant_id, site_id, number),
  constraint site_versions_number_check check (number >= 1),
  constraint site_versions_origin_check check (origin in ('automation', 'person', 'test')),
  constraint site_versions_doc_check check (jsonb_typeof(doc) = 'object'),
  constraint site_versions_doc_size check (octet_length(doc::text) <= 1048576),
  constraint site_versions_sha256_hex check (sha256 ~ '^[0-9a-f]{64}$')
);
select tenant_fn.protect('tenant.site_versions');

-- The rules all these triggers share stand in 4502.
create function tenant_fn.site_versions_guard() returns trigger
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
  if tg_op = 'UPDATE' then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
  end if;
  -- The version's row is locked by this deletion. An approval or a flag that is being written holds
  -- it too (`for key share`, 4504 and 4508), so this waited for it and sees it now; one that comes
  -- later finds the row taken and is refused.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted')
     or exists (select from tenant.site_approvals a
                 where a.tenant_id = old.tenant_id and a.version_id = old.id)
     or exists (select from tenant.site_flags f
                 where f.tenant_id = old.tenant_id and f.version_id = old.id) then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
  end if;
  return old;
end
$fn$;
create trigger site_versions_guard before update or delete on tenant.site_versions
  for each row execute function tenant_fn.site_versions_guard();
