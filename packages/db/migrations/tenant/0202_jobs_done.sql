-- Which job has finished which event of a tenant (docs/design/part-02.md 2.4, section 3): the
-- runner skips a job recorded here, and `ctx.commit` inserts the row in the transaction of the
-- handler's change, so a database effect happens once.
create table tenant.jobs_done (
  tenant_id uuid not null,
  outbox_id uuid not null,
  job text not null,
  done_at timestamptz not null default now(),
  primary key (tenant_id, outbox_id, job)
);
select tenant_fn.protect('tenant.jobs_done');
