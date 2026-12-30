-- Staff tasks (track T12H, docs/design/part-12.md 2.29): the work in a tenant's data that a staff
-- request asks for and a runner does through the reach of the database, while the request waits.
-- `kind` is one of the closed list in packages/server-admin/src/staff-tasks; never SQL.
--
-- `input` and `result` are `json`, not `jsonb`: the text stays as it was written, so the hash of the
-- input can be taken again and the answer keeps its order. No foreign key: a task of a tenant that was
-- deleted meanwhile ends like every other.
--
-- Narrow rights: `erp_admin` inserts and reads, and moves a task on; who asked for what is fixed with
-- the row. Clearing and deleting happen in `platform_api.staff_tasks_clean()` alone.
create table platform.staff_tenant_tasks (
  id uuid primary key,                       -- newId()
  kind text not null,                        -- the dotted path of the staff procedure
  tenant_id uuid,                            -- null: work that is about no one tenant
  staff_id uuid not null,
  request_id text not null,
  audit_id uuid not null,                    -- its row in platform.staff_audit
  input json,                                -- cleared when the task ends
  input_hash text not null,                  -- SHA-256 of the text of the input
  state text not null default 'queued'
    check (state in ('queued', 'running', 'done', 'failed', 'expired')),
  lease_owner uuid,                          -- one per claim
  lease_until timestamptz,
  result json,                               -- cleared 10 minutes after the end
  error jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint staff_tenant_tasks_lease_check
    check ((state = 'running') = (lease_owner is not null and lease_until is not null)),
  constraint staff_tenant_tasks_end_check
    check ((state in ('done', 'failed', 'expired')) = (finished_at is not null))
);
-- One open task for equal requests of one staff member: the second joins it.
create unique index staff_tenant_tasks_open_idx
  on platform.staff_tenant_tasks (staff_id, kind, tenant_id, input_hash) nulls not distinct
  where state in ('queued', 'running');

revoke all on platform.staff_tenant_tasks from public, erp_client, erp_admin;
grant select, insert on platform.staff_tenant_tasks to erp_admin;
grant update (state, lease_owner, lease_until, result, error, started_at, finished_at)
  on platform.staff_tenant_tasks to erp_admin;

-- Ends what is overdue, whatever database it is about: a task that waited 10 minutes is `expired`
-- and never run; one that began and whose lease is over is `failed`, `interrupted`. Then clears the
-- input of ended tasks, 10 minutes after the end the result and what an error says beyond its code,
-- and deletes the row after 24 hours. Answers the tasks it ended, for their audit rows. Rows another
-- caller works on are passed by: the next pass finds them.
create function platform_api.staff_tasks_clean()
returns table (task_id pg_catalog.uuid, ended_as pg_catalog.text)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  return query
  update platform.staff_tenant_tasks t
     set state = case t.state when 'queued' then 'expired' else 'failed' end,
         error = case t.state when 'running' then jsonb_build_object('type', 'interrupted') end,
         finished_at = now(),
         lease_owner = null,
         lease_until = null
   where t.id in (
           select o.id from platform.staff_tenant_tasks o
            where o.created_at < now() - '10 minutes'::pg_catalog.interval
              and (o.state = 'queued' or (o.state = 'running' and o.lease_until < now()))
              for update skip locked)
  returning t.id, t.state;

  update platform.staff_tenant_tasks t
     set input = null
   where t.id in (
           select o.id from platform.staff_tenant_tasks o
            where o.finished_at is not null and o.input is not null
              for update skip locked);

  update platform.staff_tenant_tasks t
     set result = null,
         error = t.error - 'data' - 'message'
   where t.id in (
           select o.id from platform.staff_tenant_tasks o
            where o.finished_at < now() - '10 minutes'::pg_catalog.interval
              and (o.result is not null or o.error ? 'data' or o.error ? 'message')
              for update skip locked);

  delete from platform.staff_tenant_tasks t
   where t.id in (
           select o.id from platform.staff_tenant_tasks o
            where o.finished_at < now() - '24 hours'::pg_catalog.interval
              for update skip locked);
end
$fn$;

revoke all on function platform_api.staff_tasks_clean() from public, erp_client;
grant execute on function platform_api.staff_tasks_clean() to erp_admin;
