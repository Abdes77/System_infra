-- The platform's default design pack (track TDSNS, QDSN.3): one row at most, the pack staff chose
-- for every workspace that has no choice of its own. No row means `default`. The key is checked
-- against the registry by the app (`isDesignPackKey`); the pattern here only keeps the column a
-- key. `updated_by` is the staff id of the last change.
create table platform.design_settings (
  id boolean primary key default true check (id),
  pack text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint design_settings_pack_check check (pack ~ '^[a-z][a-z0-9-]{1,39}$')
);

-- Every privilege on the table is stated here, so the catalog is the same whether this file runs
-- before 0090, 0095 and the 01xx files (a fresh database) or after them (an existing one). The
-- client role holds nothing on it (docs/contracts/tenancy.md §1.5) and reads the pack only
-- through platform_api.design_default(); the staff role reads and writes it as it does every
-- platform table (0001's default privileges, restated by name).
revoke all on platform.design_settings from public;
revoke all on platform.design_settings from erp_client;
grant select, insert, update, delete on platform.design_settings to erp_admin;

-- The stored pack, or `default` without a row. It takes no argument and answers only a pack key,
-- the same for every caller: it reveals nothing of any tenant.
create function platform_api.design_default() returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_pack pg_catalog.text;
begin
  select d.pack into v_pack from platform.design_settings d where d.id;
  return coalesce(v_pack, 'default');
end
$fn$;

revoke all on function platform_api.design_default() from public;
grant execute on function platform_api.design_default() to erp_client, erp_admin;
