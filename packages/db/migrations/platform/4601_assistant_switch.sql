-- The assistant's stop for everyone (track TAS8, docs/design/part-46.md section 3): one row at most,
-- set by staff. `on`: as each user chose; `ask_always`: every save is asked; `read_only`: it changes
-- nothing; `off`: it does nothing. `reason`, `set_by` (the staff id) and `set_at` tell of the last
-- change; all three are null until staff make one.
create table platform.assistant_switch (
  id smallint primary key default 1,
  mode text not null default 'on',
  reason text,
  set_by uuid,
  set_at timestamptz,
  constraint assistant_switch_id_check check (id = 1),
  constraint assistant_switch_mode_check check (mode in ('on', 'ask_always', 'read_only', 'off'))
);

insert into platform.assistant_switch (id, mode) values (1, 'on');

-- Every privilege on the table is stated here, so the catalog is the same whether this file runs
-- before 0090, 0095 and the 01xx files or after them. The client role holds nothing on it
-- (docs/contracts/tenancy.md §1.5) and reads the mode only through platform_api.assistant_mode();
-- the staff role reads and writes it as it does every platform table (0001's default privileges,
-- restated by name).
revoke all on platform.assistant_switch from public;
revoke all on platform.assistant_switch from erp_client;
grant select, insert, update, delete on platform.assistant_switch to erp_admin;

-- The stored mode, or `off` without a row: this is the emergency stop, so a gap stops. It takes no
-- argument and answers one of four words, the same for every caller: it reveals nothing of any
-- tenant, nor the reason or the staff member.
create function platform_api.assistant_mode() returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_mode pg_catalog.text;
begin
  select s.mode into v_mode from platform.assistant_switch s where s.id = 1;
  return coalesce(v_mode, 'off');
end
$fn$;

revoke all on function platform_api.assistant_mode() from public;
grant execute on function platform_api.assistant_mode() to erp_client, erp_admin;
