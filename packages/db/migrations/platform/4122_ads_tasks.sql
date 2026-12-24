-- Tasks of managed advertising accounts (track TADM, autobuild/SPEC.md Q41.1202, Q41.1260;
-- docs/design/part-41.md section 7): what a person must do, for staff or for the tenant, one open
-- row per tenant, platform, code and subject however often it is asked for. erp_client holds no
-- privilege on the table and reaches it only through the three functions below (docs/HOWTO.md,
-- "How to add a definer function"); erp_admin gets the table verbs through the default privileges
-- of 0001 (staff read and end tasks there; the tenant deletion removes them).
-- The functions trust the caller with the tenant id (docs/contracts/tenancy.md §3).
--
-- Locks: a function that writes a task locks the tenant's row first, then the task, as
-- `deleteTenant` does. Without it a transaction that writes one task and then asks for a new one
-- (its foreign key locks the tenant's row) could wait for a deletion that waits for it.
--
-- Clocks: every instant is given by the code from its decision clock (`p_now`), never by the
-- database.

create table platform.ads_tasks (
  id uuid primary key,
  -- Null: a task for the platform alone, or for an account whose tenant is gone.
  tenant_id uuid references platform.tenants (id),
  platform text,
  "for" text not null,
  -- A form only: the closed list, and what each code means, stand in the code (Q41.1260).
  code text not null,
  -- Ids, codes and member names, never a name, an address, an amount or a platform's message.
  params jsonb not null default '{}',
  -- What the task is about where a tenant can have several of them (the external id of an account);
  -- no check ties a code to a subject.
  subject text not null default '',
  state text not null default 'open',
  -- How often it was asked for while open, first and last.
  count int not null default 1,
  opened_at timestamptz not null,
  last_at timestamptz not null,
  done_at timestamptz,
  -- The staff user, what they answered and their note; null for a task that ended by itself.
  done_by uuid,
  answer text,
  note text,
  -- The zero id stands for "no tenant" in the unique index, so no row may have it.
  constraint ads_tasks_tenant_check check (tenant_id <> '00000000-0000-0000-0000-000000000000'),
  constraint ads_tasks_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin')),
  constraint ads_tasks_for_check check ("for" in ('staff', 'tenant')),
  constraint ads_tasks_code_check check (code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint ads_tasks_params_check
    check (jsonb_typeof(params) = 'object' and octet_length(params::text) <= 4096),
  constraint ads_tasks_subject_length check (char_length(subject) <= 200),
  constraint ads_tasks_state_check check (state in ('open', 'done')),
  constraint ads_tasks_count_check check (count >= 1),
  constraint ads_tasks_done_check check ((state = 'done') = (done_at is not null)
    and (state = 'done' or num_nonnulls(done_by, answer, note) = 0)),
  constraint ads_tasks_answer_check check (answer in ('allow', 'refuse', 'again', 'give_up')),
  constraint ads_tasks_note_length check (char_length(note) <= 500)
);
create unique index ads_tasks_open_key on platform.ads_tasks (
  coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(platform, ''),
  code,
  subject
) where state = 'open';
create index ads_tasks_state_idx on platform.ads_tasks (state, "for", opened_at);
create index ads_tasks_tenant_idx on platform.ads_tasks (tenant_id);

-- Asks for a task: a new open one, or `count` and `last_at` of the open one raised and its params
-- replaced; null params keep those that stand and give a new task an empty object. Of many callers
-- at once the unique index makes one row; one that meets an ending task waits for it and then opens
-- a new one. `TENANT_NOT_FOUND` for a tenant that is not there; a closed one can have tasks (what
-- is left to do after it left). An open task never changes whom it is for: params written for
-- staff must not appear in the tenant's list. A value of a wrong form is refused here and not by the
-- table's checks, whose message holds the whole row.
create function platform_api.ads_task_put(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_for pg_catalog.text,
  p_code pg_catalog.text,
  p_params pg_catalog.jsonb,
  p_subject pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_for is null or p_code is null or p_subject is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_task_put: for, code, subject and now are required';
  end if;
  if p_platform not in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin')
    or p_for not in ('staff', 'tenant') or p_code !~ '^[a-z][a-z0-9_]{0,63}$'
    or jsonb_typeof(p_params) <> 'object' or octet_length(p_params::pg_catalog.text) > 4096
    or char_length(p_subject) > 200
  then
    raise exception using errcode = 'check_violation',
      message = 'ads_task_put: platform, for, code, params or subject has a wrong form';
  end if;
  if p_tenant_id is not null then
    perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
    if not found then
      raise exception 'TENANT_NOT_FOUND';
    end if;
  end if;
  insert into platform.ads_tasks as t
    (id, tenant_id, platform, "for", code, params, subject, opened_at, last_at)
  values (gen_random_uuid(), p_tenant_id, p_platform, p_for, p_code,
    coalesce(p_params, '{}'::pg_catalog.jsonb), p_subject, p_now, p_now)
  on conflict (
    coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::pg_catalog.uuid),
    coalesce(platform, ''), code, subject
  ) where state = 'open'
  do update set count = t.count + 1,
                last_at = greatest(t.last_at, p_now),
                params = coalesce(p_params, t.params)
          where t."for" = p_for;
  if not found then
    raise exception using errcode = 'check_violation',
      message = 'ads_task_put: the open task is for somebody else';
  end if;
end
$fn$;

-- Ends the open task of exactly this tenant, platform (each may be null), code and subject, whoever
-- it is for. `p_how` is the answer staff gave, null when it ended by itself. True when there was one.
-- An answer that is none is refused before the task is looked for: the table's own check would show
-- the task's whole row, the params for staff too.
create function platform_api.ads_task_end(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_code pg_catalog.text,
  p_how pg_catalog.text,
  p_subject pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_code is null or p_subject is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_task_end: code, subject and now are required';
  end if;
  if p_how not in ('allow', 'refuse', 'again', 'give_up') then
    raise exception using errcode = 'check_violation',
      message = 'ads_task_end: unknown answer';
  end if;
  -- A tenant that is not there has no task.
  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  -- The two `coalesce` find the row by the unique index, the two `distinct` say which one is meant.
  update platform.ads_tasks t
     set state = 'done', done_at = p_now, answer = p_how
   where t.state = 'open'
     and coalesce(t.tenant_id, '00000000-0000-0000-0000-000000000000'::pg_catalog.uuid)
       = coalesce(p_tenant_id, '00000000-0000-0000-0000-000000000000'::pg_catalog.uuid)
     and coalesce(t.platform, '') = coalesce(p_platform, '')
     and t.code = p_code
     and t.subject = p_subject
     and t.tenant_id is not distinct from p_tenant_id
     and t.platform is not distinct from p_platform;
  return found;
end
$fn$;

-- What this tenant itself has to do: its open tasks, oldest first, never one for staff, and none
-- for a null tenant.
create function platform_api.ads_tasks_of(p_tenant_id pg_catalog.uuid)
returns table (code pg_catalog.text, platform pg_catalog.text, params pg_catalog.jsonb)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.code, t.platform, t.params
    from platform.ads_tasks t
   where t.tenant_id = p_tenant_id and t.state = 'open' and t."for" = 'tenant'
   order by t.opened_at, t.id
$fn$;

revoke all on function platform_api.ads_task_put(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.jsonb,
  pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_task_end(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_tasks_of(pg_catalog.uuid) from public;
grant execute on function platform_api.ads_task_put(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.jsonb,
  pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_task_end(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_tasks_of(pg_catalog.uuid) to erp_client, erp_admin;
