-- The stop of the personal layer for everyone (track TUP5, docs/design/part-47.md section 8): one
-- row at most, set by staff. Each of `layout`, `fields`, `pages` and `share` says whether that part
-- may work at all; false stops it in every workspace, and what users made is kept. `reason`,
-- `set_by` (the staff id) and `set_at` tell of the last change; all three are null until staff make
-- one.
create table platform.personal_switch (
  id smallint primary key default 1,
  layout boolean not null default true,
  fields boolean not null default true,
  pages boolean not null default true,
  share boolean not null default true,
  reason text,
  set_by uuid,
  set_at timestamptz,
  constraint personal_switch_id_check check (id = 1)
);

insert into platform.personal_switch (id) values (1);

-- Every privilege on the table is stated here, so the catalog is the same whether this file runs
-- before 0090, 0095 and the 01xx files or after them. The client role holds nothing on it
-- (docs/contracts/tenancy.md §1.5) and reads the four values only through
-- platform_api.personal_switch(); the staff role reads and writes it as it does every platform
-- table (0001's default privileges, restated by name).
revoke all on platform.personal_switch from public;
revoke all on platform.personal_switch from erp_client;
grant select, insert, update, delete on platform.personal_switch to erp_admin;

-- The four values, always as one row; four times false without a stored row: this is an emergency
-- stop, so a gap stops. It takes no argument and answers the same to every caller: it reveals
-- nothing of any tenant, nor the reason or the staff member.
create function platform_api.personal_switch()
returns table (
  layout pg_catalog.bool,
  fields pg_catalog.bool,
  pages pg_catalog.bool,
  share pg_catalog.bool
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- An aggregate answers one row whether or not there is one to read.
  return query
    select coalesce(bool_and(s.layout), false),
           coalesce(bool_and(s.fields), false),
           coalesce(bool_and(s.pages), false),
           coalesce(bool_and(s.share), false)
      from platform.personal_switch s
     where s.id = 1;
end
$fn$;

revoke all on function platform_api.personal_switch() from public;
grant execute on function platform_api.personal_switch() to erp_client, erp_admin;
