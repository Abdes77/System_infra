-- The client role cannot start a staff job through the outbox (docs/THREAT_MODEL.md, F-A1). The
-- policy `due_insert` of 0201 refuses it a pointer of topic `job.staff.*`, for such a job runs as
-- the admin role; but the admin rebuild (`rebuildPointers`, also run by every tenant restore)
-- writes the pointer of every open staff row it finds in the outbox, whoever wrote that row.
--
-- A trigger and not a second policy: every tenant table has exactly the one policy of
-- `tenant_fn.protect` (docs/contracts/tenancy.md §2.2; the hourly isolation probe reports a table
-- with another), and a policy cannot compare a row before and after an update. Numbered after 1122,
-- for `outbox_v2` must exist in a new database too. A trigger on the partitioned table reaches its
-- parts, those of a later day included. The `when` conditions leave every other row alone.
--
-- Of a staff row the client role may do two things the job system does as that role: end it for
-- good (`attempts` to 10 and nothing else: `failEvent`, when the worker takes a dead staff job from
-- the queue) and delete one that is processed or ended (the daily `lifecycle.sweep`). Neither
-- starts a job. Reading stays as it was.
create function tenant_fn.outbox_staff_topics() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if tg_op = 'DELETE' and (old.processed_at is not null or old.attempts >= 10) then
    return old;
  end if;
  if tg_op = 'UPDATE' then
    old.attempts := 10;
    if new is not distinct from old then
      return new;
    end if;
  end if;
  raise exception 'outbox rows of a staff job are written by the admin role only'
    using errcode = 'insufficient_privilege';
end
$fn$;
revoke all on function tenant_fn.outbox_staff_topics() from public;

create trigger outbox_staff_topics_ins before insert on tenant.outbox
  for each row when (current_user = 'erp_client' and new.topic like 'job.staff.%')
  execute function tenant_fn.outbox_staff_topics();
create trigger outbox_staff_topics_upd before update on tenant.outbox
  for each row when (current_user = 'erp_client'
    and (old.topic like 'job.staff.%' or new.topic like 'job.staff.%'))
  execute function tenant_fn.outbox_staff_topics();
create trigger outbox_staff_topics_del before delete on tenant.outbox
  for each row when (current_user = 'erp_client' and old.topic like 'job.staff.%')
  execute function tenant_fn.outbox_staff_topics();

create trigger outbox_staff_topics_ins before insert on tenant.outbox_v2
  for each row when (current_user = 'erp_client' and new.topic like 'job.staff.%')
  execute function tenant_fn.outbox_staff_topics();
create trigger outbox_staff_topics_upd before update on tenant.outbox_v2
  for each row when (current_user = 'erp_client'
    and (old.topic like 'job.staff.%' or new.topic like 'job.staff.%'))
  execute function tenant_fn.outbox_staff_topics();
create trigger outbox_staff_topics_del before delete on tenant.outbox_v2
  for each row when (current_user = 'erp_client' and old.topic like 'job.staff.%')
  execute function tenant_fn.outbox_staff_topics();
