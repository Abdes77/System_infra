-- The standby's bookkeeping (docs/design/part-31.md §3.1; track TS7A). The same statements as
-- platform/3100_standby.sql, each idempotent, because platform and tenant data share one database
-- at launch. `standby.heartbeat` is replicated: the watcher bumps it with `standby.beat()` on the
-- primary and reads it on the standby to measure the lag. `standby.state` is each side's own role
-- and is never replicated (STANDBY_SKIP of tools/standby/tables.mjs). Both are one-row tables
-- without tenant_id, outside schema tenant: no restore-manifest entry, no tenant_fn.protect.
-- No grant to any application role and no default privileges on the schema; `standby:init`
-- grants EXECUTE on `standby.beat()` to erp_replicator. The definer's search path ends with
-- pg_temp (QSEC1.3, docs/DECISIONS.md).
create schema if not exists standby;
create table if not exists standby.heartbeat (
  id smallint primary key default 1 check (id = 1),
  seq bigint not null default 0,
  beat_at timestamptz not null default now()
);
insert into standby.heartbeat (id) values (1) on conflict do nothing;
create table if not exists standby.state (
  id smallint primary key default 1 check (id = 1),
  role text not null default 'none' check (role in ('none', 'primary', 'standby')),
  pair text,
  changed_at timestamptz not null default now()
);
insert into standby.state (id) values (1) on conflict do nothing;
create or replace function standby.beat() returns table (seq bigint, beat_at timestamptz)
  language sql security definer set search_path = pg_catalog, standby, pg_temp
  as $$ update standby.heartbeat set seq = seq + 1, beat_at = clock_timestamp()
        where id = 1 returning seq, beat_at $$;
revoke all on function standby.beat() from public;
