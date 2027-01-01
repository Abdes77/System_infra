-- The queue's figures without the queue's login (track TS6B, TS6BS14c; order 748;
-- docs/contracts/tenancy.md §1.4, §1.7, §5.5). On a host only the workers may become
-- `erp_dispatch`. What the client and the staff process read of the queue, they read through these
-- functions, each granted to the one role that needs it. They read `pgboss.job` and no other queue
-- schema. Functions 1 to 4 answer counts, ages and the heartbeats; 5 to 7 are the page of failed
-- jobs, for `erp_admin` alone. None answers a pointer, the data of a job or a tenant's name.
--
-- The conditions are those of `stats()`, `failures` and `liveWorker` in packages/db/src/queue.ts;
-- packages/db/test/queue-figures.test.ts compares both on the same rows.

-- `jobs.due` has forced row-level security, which binds its owner too: without this policy a
-- definer function of `erp_migrator` counts 0 pointers and says nothing. It shows the pointers only
-- where an app role signed in, that is inside such a function: there `current_user` is the owner
-- and `session_user` the login. A session of `erp_migrator` itself still sees none, and gets 0
-- pointers from the functions below too.
create policy due_figures on jobs.due for select to erp_migrator
  using (session_user in ('erp_client', 'erp_admin'));

-- The age of the oldest pointer is counted in seconds, not in times, and leaves out a pointer whose
-- time is infinite: `erp_client` may insert any `run_at`, `created_at` and `tries`, and
-- `now() - 'infinity'` or a time before the first one PostgreSQL knows is an error, which would
-- take the figures of the whole database away.

-- 1. The three numbers of `GET /api/health/ready`, over the whole database, for `erp_client`.
-- A time so far back that its age fits no integer counts as the largest one.
create function jobs.readiness_figures()
returns table (
  lag_seconds pg_catalog.int4,
  dead_jobs pg_catalog.int4,
  worker_seen_seconds pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  select
    greatest(
      0,
      (select least(2147483647, coalesce(floor(extract(epoch from pg_catalog.now())
                - min(greatest(extract(epoch from d.created_at),
                               extract(epoch from d.run_at) - d.tries * 60.0))
                  filter (where pg_catalog.isfinite(greatest(d.created_at, d.run_at)))), 0))
         from jobs.due d),
      (select least(2147483647,
                coalesce(floor(extract(epoch from pg_catalog.now() - min(j.start_after))), 0))
         from pgboss.job j
        where j.name in ('interactive', 'automation', 'bulk', 'pdf')
          and j.state in ('created', 'retry') and j.start_after <= pg_catalog.now())
    )::pg_catalog.int4,
    (select count(*)::pg_catalog.int4 from jobs.failures f
      where f.state = 'open' and f.queue <> 'staff'
        and f.failed_at >= pg_catalog.now() - '1 hour'::pg_catalog.interval),
    (select greatest(0, least(2147483647,
              floor(extract(epoch from pg_catalog.now() - w.seen_at))))::pg_catalog.int4
       from jobs.workers w where w.kind = 'worker' order by w.seen_at desc limit 1)
$fn$;

-- 2. The figures of the page Operations, without the heartbeats: per queue the waiting and active
-- jobs and the age of the oldest ready one, the due pointers' count and age, the open failures.
create function jobs.staff_queue_figures()
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  select pg_catalog.jsonb_build_object(
    'queues', (
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'name', q.name,
               'queued', coalesce(c.queued, 0),
               'active', coalesce(c.active, 0),
               'oldest_seconds', coalesce(c.oldest, 0)) order by q.place)
        from unnest(array['interactive', 'automation', 'bulk', 'pdf', 'webhooks', 'staff', 'dead'])
               with ordinality as q (name, place)
        left join (
          select j.name,
                 count(*) filter (where j.state in ('created', 'retry')) as queued,
                 count(*) filter (where j.state = 'active') as active,
                 greatest(0, least(2147483647, coalesce(floor(extract(epoch from
                   pg_catalog.now() - min(j.start_after) filter (
                     where j.state in ('created', 'retry')
                       and j.start_after <= pg_catalog.now()))), 0)))::pg_catalog.int4 as oldest
            from pgboss.job j
           where j.state in ('created', 'retry', 'active')
           group by j.name) c on c.name = q.name),
    'due', (
      select pg_catalog.jsonb_build_object(
               'count', count(*),
               'oldest_seconds', greatest(0, least(2147483647, coalesce(floor(
                 extract(epoch from pg_catalog.now())
                 - min(greatest(extract(epoch from d.created_at),
                                extract(epoch from d.run_at) - d.tries * 60.0))
                   filter (where pg_catalog.isfinite(greatest(d.created_at, d.run_at)))), 0))
                 )::pg_catalog.int4)
        from jobs.due d),
    'open_failures', (select count(*) from jobs.failures f where f.state = 'open'))
$fn$;

-- 3. The heartbeats seen within the window before `at` (null: now).
create function jobs.staff_workers(
  within_seconds pg_catalog.float8,
  at pg_catalog.timestamptz default null
)
returns table (
  id pg_catalog.uuid,
  kind pg_catalog.text,
  queues pg_catalog.text[],
  build pg_catalog.text,
  seen_at pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  select w.id, w.kind, w.queues, w.build, w.seen_at
    from jobs.workers w
   where w.seen_at >= coalesce(staff_workers.at, pg_catalog.now())
                      - pg_catalog.make_interval(secs => staff_workers.within_seconds)
   order by w.seen_at desc, w.id
$fn$;

-- 4. The open failures by tenant (null `tenants`: all, those without a tenant as one row). With
-- `since`, the times of `tenants` in their order, only the failures later than the tenant's own.
create function jobs.staff_open_failures(
  tenants pg_catalog.uuid[] default null,
  since pg_catalog.timestamptz[] default null
)
returns table (tenant_id pg_catalog.uuid, n pg_catalog.int4)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  select f.tenant_id, count(*)::pg_catalog.int4
    from jobs.failures f
   where staff_open_failures.since is null and f.state = 'open'
     and (staff_open_failures.tenants is null
          or f.tenant_id = any (staff_open_failures.tenants))
   group by f.tenant_id
  union all
  select f.tenant_id, count(*)::pg_catalog.int4
    from jobs.failures f
    join unnest(staff_open_failures.tenants, staff_open_failures.since) as s (tenant, after)
      on f.tenant_id = s.tenant
   where staff_open_failures.since is not null and f.state = 'open' and f.failed_at > s.after
   group by f.tenant_id
$fn$;

-- 5. A page of the failed jobs, newest first, at most 100: what the page Operations lists.
create function jobs.staff_failures(
  only_state pg_catalog.text default null,
  tenant pg_catalog.uuid default null,
  before_at pg_catalog.timestamptz default null,
  before_id pg_catalog.uuid default null,
  page pg_catalog.int4 default 50
)
returns table (
  id pg_catalog.uuid,
  queue pg_catalog.text,
  job pg_catalog.text,
  tenant_id pg_catalog.uuid,
  outbox_id pg_catalog.uuid,
  attempts pg_catalog.int4,
  code pg_catalog.text,
  message pg_catalog.text,
  failed_at pg_catalog.timestamptz,
  state pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  select f.id, f.queue, f.job, f.tenant_id, f.outbox_id, f.attempts, f.code, f.message,
         f.failed_at, f.state
    from jobs.failures f
   where (staff_failures.only_state is null or f.state = staff_failures.only_state)
     and (staff_failures.tenant is null or f.tenant_id = staff_failures.tenant)
     and (staff_failures.before_at is null
          or (f.failed_at, f.id) < (staff_failures.before_at, staff_failures.before_id))
   order by f.failed_at desc, f.id desc
   limit greatest(0, least(100, coalesce(staff_failures.page, 0)))
$fn$;

-- 6. One failed job, with who resolved it and when.
create function jobs.staff_failure(failure pg_catalog.uuid)
returns table (
  id pg_catalog.uuid,
  queue pg_catalog.text,
  job pg_catalog.text,
  tenant_id pg_catalog.uuid,
  outbox_id pg_catalog.uuid,
  attempts pg_catalog.int4,
  code pg_catalog.text,
  message pg_catalog.text,
  failed_at pg_catalog.timestamptz,
  state pg_catalog.text,
  resolved_at pg_catalog.timestamptz,
  resolved_by pg_catalog.uuid
)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  select f.id, f.queue, f.job, f.tenant_id, f.outbox_id, f.attempts, f.code, f.message,
         f.failed_at, f.state, f.resolved_at, f.resolved_by
    from jobs.failures f
   where f.id = staff_failure.failure
$fn$;

-- 7. The one write: an open failure becomes `retried` or `discarded`, by a staff member, once.
-- Answers whether it changed.
create function jobs.staff_failure_resolve(
  failure pg_catalog.uuid,
  new_state pg_catalog.text,
  staff pg_catalog.uuid
)
returns pg_catalog.bool
language sql
volatile
security definer
set search_path = pg_catalog, pg_temp
as $fn$
  with changed as (
    update jobs.failures f
       set state = staff_failure_resolve.new_state,
           resolved_at = pg_catalog.now(),
           resolved_by = staff_failure_resolve.staff
     where f.id = staff_failure_resolve.failure and f.state = 'open'
       and staff_failure_resolve.new_state in ('retried', 'discarded')
       and staff_failure_resolve.staff is not null
    returning 1)
  select count(*) > 0 from changed
$fn$;

revoke all on function
  jobs.readiness_figures(),
  jobs.staff_queue_figures(),
  jobs.staff_workers(pg_catalog.float8, pg_catalog.timestamptz),
  jobs.staff_open_failures(pg_catalog.uuid[], pg_catalog.timestamptz[]),
  jobs.staff_failures(pg_catalog.text, pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.uuid,
    pg_catalog.int4),
  jobs.staff_failure(pg_catalog.uuid),
  jobs.staff_failure_resolve(pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid)
from public;

grant execute on function jobs.readiness_figures() to erp_client;
grant execute on function
  jobs.staff_queue_figures(),
  jobs.staff_workers(pg_catalog.float8, pg_catalog.timestamptz),
  jobs.staff_open_failures(pg_catalog.uuid[], pg_catalog.timestamptz[]),
  jobs.staff_failures(pg_catalog.text, pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.uuid,
    pg_catalog.int4),
  jobs.staff_failure(pg_catalog.uuid),
  jobs.staff_failure_resolve(pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid)
to erp_admin;
