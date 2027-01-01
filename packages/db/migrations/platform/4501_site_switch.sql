-- One switch for every website of every tenant (docs/design/part-45.md section 4; autobuild/SPEC.md
-- Q45.101; step TWS1S01): off, no website is served, without a deployment. One row, on at first.
-- Staff change it through the table rights erp_admin gets by the default privileges of 0001 (track
-- TWS12: `"on"`, `changed_at` and `changed_by`, the staff user, in one update); erp_client holds no
-- privilege on it and only reads it through the function below.
create table platform.site_switch (
  id smallint primary key default 1,
  "on" boolean not null,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  constraint site_switch_one_row check (id = 1)
);
insert into platform.site_switch ("on") values (true);

-- Always one row. A table without its row counts as off (`changed_at` is then 1970-01-01): when
-- nobody can say that websites are on, none is served.
create function platform_api.site_switch()
returns table (is_on pg_catalog.bool, changed_at pg_catalog.timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce(s."on", false), coalesce(s.changed_at, to_timestamp(0))
    from (select 1 as id) o
    left join platform.site_switch s on s.id = o.id
$fn$;

revoke all on function platform_api.site_switch() from public;
grant execute on function platform_api.site_switch() to erp_client, erp_admin;
