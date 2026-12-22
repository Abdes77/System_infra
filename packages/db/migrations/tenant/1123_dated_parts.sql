-- The parts of the dated tables (docs/design/part-11.md 2.5, 2.7 and section 3.1, track T11A;
-- docs/DECISIONS.md "T11A (orchestrator, rescue of T11AS02)"). The parts in schema `tenant_time`
-- are created, repaired and dropped only by the database owner, `erp_migrator`, from TypeScript
-- on an owner connection (`maintainDatedPartsOn` in packages/db/src/dated-parts.ts, run by
-- `pnpm db:migrate` after the files of every tenant database, by `pnpm db:parts` and by the
-- switch): no function in this database creates, attaches or drops a part. This file adds only
-- the reading function the admin role may call, and widens the horizon the owner run makes,
-- because app processes never hold the owner's URL: 24 months of `audit_log_v2` and 45 days of
-- `outbox_v2` ahead (a row beyond it lands in the default part and is moved by the next run).

-- Where the parts stand: every part (and default part) of every registered table, its bounds as
-- ids and times (null for the default part), and the planner's estimate of its rows
-- (`pg_class.reltuples`, null before the first analyze), which row-level security does not hide.
create function tenant_fn.dated_parts_status()
returns table (
  parent pg_catalog.text,
  part pg_catalog.text,
  lower_id pg_catalog.uuid,
  upper_id pg_catalog.uuid,
  lower_at pg_catalog.timestamptz,
  upper_at pg_catalog.timestamptz,
  est_rows pg_catalog.int8
)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
set lock_timeout = '500ms'
as $fn$
  select d.parent,
         pg_catalog.format('%I.%I', n.nspname, c.relname),
         b.lo,
         b.hi,
         tenant_fn.uuid7_time(b.lo),
         tenant_fn.uuid7_time(b.hi),
         case when c.reltuples < 0 then null else c.reltuples::pg_catalog.int8 end
    from lifecycle.dated_tables d
    join pg_catalog.pg_inherits i on i.inhparent = pg_catalog.to_regclass(d.parent)
    join pg_catalog.pg_class c on c.oid = i.inhrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join lateral (
      select pg_catalog.substring(pg_catalog.pg_get_expr(c.relpartbound, c.oid),
               'FROM [(]''([0-9a-f-]+)''[)]')::pg_catalog.uuid as lo,
             pg_catalog.substring(pg_catalog.pg_get_expr(c.relpartbound, c.oid),
               'TO [(]''([0-9a-f-]+)''[)]')::pg_catalog.uuid as hi) b
   order by d.parent, b.lo nulls first
$fn$;

revoke all on function tenant_fn.dated_parts_status() from public;
grant execute on function tenant_fn.dated_parts_status() to erp_admin;

update lifecycle.dated_tables set ahead = 24 where parent = 'tenant.audit_log_v2';
update lifecycle.dated_tables set ahead = 45 where parent = 'tenant.outbox_v2';
