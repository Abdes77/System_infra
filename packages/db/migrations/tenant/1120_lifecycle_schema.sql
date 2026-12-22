-- The lifecycle of dated tables (docs/design/part-11.md 2.1 to 2.3, 2.7 and section 3.1, track
-- T11A): the flag `logs` that names the tables `commitChange` writes the audit row and the outbox
-- rows to, the registry of tables split into parts by time, the schema `tenant_time` that holds
-- those parts, and the two functions that turn a time into a UUID version 7 bound and back.
-- Nothing reads or writes the new tables until the write path routes to them (T11AS03).

create schema lifecycle;
revoke all on schema lifecycle from public;
grant usage on schema lifecycle to erp_client, erp_admin;

-- One flag per tenant database. `logs` is `v2` on a database whose `tenant.audit_log` never held
-- a row (a fresh install, a new tenant database), `legacy` otherwise: a table whose rows were
-- deleted keeps its pages and stays `legacy`. The online step `1150_logs_switch` moves it (T11AS07).
-- Only the migrator writes it; both app roles read it.
create table lifecycle.settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
revoke all on lifecycle.settings from public, erp_client, erp_admin;
grant select on lifecycle.settings to erp_client, erp_admin;

insert into lifecycle.settings (key, value)
values ('logs', case when pg_relation_size('tenant.audit_log') = 0 then 'v2' else 'legacy' end);

-- The registry of dated tables (2.7). The owner function of T11AS02 reads it to create parts
-- ahead and to drop old ones; only the migrator writes it, `erp_admin` reads it.
create table lifecycle.dated_tables (
  parent text primary key,
  unit text not null check (unit in ('day', 'month')),
  ahead int not null check (ahead between 1 and 60),
  retention text not null check (retention in ('outbox', 'archive', 'drop')),
  keep_days int check (keep_days >= 1)
);
revoke all on lifecycle.dated_tables from public, erp_client, erp_admin;
grant select on lifecycle.dated_tables to erp_admin;

insert into lifecycle.dated_tables (parent, unit, ahead, retention, keep_days) values
  ('tenant.audit_log_v2', 'month', 3, 'archive', null),
  ('tenant.outbox_v2', 'day', 7, 'outbox', 14);

-- The parts of the dated tables live here, as T02B's parts live in `tenant_part`: no app role
-- holds anything on the schema or its tables; reads and writes go through the parent.
create schema tenant_time;
revoke all on schema tenant_time from public;

-- The lower bound of a millisecond among UUID version 7 ids (RFC 9562): the milliseconds since
-- 1970 of `t` in the first 48 bits, zeros after. Every id `newId()` makes in the millisecond of
-- `t` lies in [uuid7_floor(t), uuid7_floor(t + 1 ms)). Times before 1970 give the zero id, times
-- after the 48-bit range give its last millisecond.
create function tenant_fn.uuid7_floor(t pg_catalog.timestamptz) returns pg_catalog.uuid
language sql
immutable
strict
parallel safe
set search_path = pg_catalog, pg_temp
as $fn$
  select (pg_catalog.lpad(pg_catalog.to_hex(
            least(greatest(
              pg_catalog.floor(extract(epoch from t) * 1000), 0), 281474976710655)
            ::pg_catalog.int8), 12, '0')
          || '00000000000000000000')::pg_catalog.uuid
$fn$;

-- The millisecond an id of UUID version 7 was made in: its first 48 bits as a time. Whole
-- seconds and the milliseconds are added apart, so no rounding of a float reaches the result.
create function tenant_fn.uuid7_time(id pg_catalog.uuid) returns pg_catalog.timestamptz
language sql
immutable
strict
parallel safe
set search_path = pg_catalog, pg_temp
as $fn$
  select pg_catalog.to_timestamp((x.ms / 1000)::pg_catalog.float8)
         + (x.ms % 1000)::pg_catalog.float8 * '1 millisecond'::pg_catalog.interval
    from (select (pg_catalog.get_byte(b.v, 0)::pg_catalog.int8 << 40)
                 | (pg_catalog.get_byte(b.v, 1)::pg_catalog.int8 << 32)
                 | (pg_catalog.get_byte(b.v, 2)::pg_catalog.int8 << 24)
                 | (pg_catalog.get_byte(b.v, 3)::pg_catalog.int8 << 16)
                 | (pg_catalog.get_byte(b.v, 4)::pg_catalog.int8 << 8)
                 | pg_catalog.get_byte(b.v, 5)::pg_catalog.int8 as ms
            from (select pg_catalog.uuid_send(id) as v) as b) as x
$fn$;

revoke all on function tenant_fn.uuid7_floor(pg_catalog.timestamptz) from public;
revoke all on function tenant_fn.uuid7_time(pg_catalog.uuid) from public;
grant execute on function tenant_fn.uuid7_floor(pg_catalog.timestamptz) to erp_admin;
grant execute on function tenant_fn.uuid7_time(pg_catalog.uuid) to erp_admin;
