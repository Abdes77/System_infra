-- The moves of tenants between databases (track TS6D, docs/design/part-30.md 2.17, 2.22 and 3.5):
-- one row per move with its state, its window and its progress, at most one open move per tenant
-- (the partial unique index), and the three functions the client API announces a move through.
-- erp_admin reads and writes the table through the default privileges of 0001 (the staff
-- procedures); erp_client holds nothing on it and sees a move only through the functions, which
-- answer ids, times, minutes and a state: never the reason, the databases or the staff member.
create table platform.tenant_moves (
  id uuid primary key,                       -- newId()
  tenant_id uuid not null references platform.tenants (id),
  from_database_id text not null references platform.databases (id),
  to_database_id text not null references platform.databases (id),
  state text not null default 'scheduled',
  window_at timestamptz not null,
  notice_hours int not null default 48,
  expected_minutes int,
  reason text not null,
  requested_by_staff_id uuid,
  notice_sent_at timestamptz,
  cursor jsonb not null default '{}',
  stats jsonb not null default '{}',
  read_only_started_at timestamptz,
  read_only_ended_at timestamptz,
  switched_at timestamptz,
  cleanup_after timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_moves_state_check check (state in ('scheduled', 'copying', 'ready',
    'read_only', 'verifying', 'switching', 'switched', 'cleaning', 'done', 'aborted', 'failed')),
  constraint tenant_moves_databases_check check (from_database_id <> to_database_id),
  constraint tenant_moves_reason_check check (length(reason) between 3 and 500)
);
create unique index tenant_moves_one_open_idx on platform.tenant_moves (tenant_id)
  where state not in ('done', 'aborted', 'failed');
create index tenant_moves_state_window_idx on platform.tenant_moves (state, window_at);

-- The move the tenant's people are told about: its open move from 24 hours before the window until
-- the switch; no row otherwise.
create function platform_api.tenant_move_notice(p_tenant_id pg_catalog.uuid)
returns table (
  window_at pg_catalog.timestamptz,
  expected_minutes pg_catalog.int4,
  state pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select m.window_at, m.expected_minutes, m.state
    from platform.tenant_moves m
   where m.tenant_id = p_tenant_id
     and m.state in ('scheduled', 'copying', 'ready', 'read_only', 'verifying', 'switching')
     and pg_catalog.now() >= m.window_at - '24 hours'::pg_catalog.interval
$fn$;

-- The moves whose notice is still to be sent, the oldest window first: before `read_only`, the
-- window still ahead, not announced yet. A move without its expected minutes waits for them an
-- hour (`pnpm db:move plan` writes them), then it is announced without.
create function platform_api.tenant_moves_due_notices(p_limit pg_catalog.int4)
returns table (
  id pg_catalog.uuid,
  tenant_id pg_catalog.uuid,
  window_at pg_catalog.timestamptz,
  expected_minutes pg_catalog.int4
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
    select m.id, m.tenant_id, m.window_at, m.expected_minutes
      from platform.tenant_moves m
     where m.state in ('scheduled', 'copying', 'ready')
       and m.notice_sent_at is null
       and m.window_at > pg_catalog.now()
       and (m.expected_minutes is not null
            or m.created_at < pg_catalog.now() - '1 hour'::pg_catalog.interval)
     order by m.window_at, m.id
     limit p_limit;
end
$fn$;

-- Marks the notice of one move as sent, once, and only while the move still has the window that
-- was announced: after a reschedule between the read and the mark the new window stays due. The
-- caller's time has milliseconds (a JavaScript date), the column microseconds, so both are compared
-- in milliseconds.
create function platform_api.tenant_move_notice_sent(
  p_move_id pg_catalog.uuid,
  p_window_at pg_catalog.timestamptz
)
returns pg_catalog.void
language sql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.tenant_moves m
     set notice_sent_at = pg_catalog.now(), updated_at = pg_catalog.now()
   where m.id = p_move_id
     and m.notice_sent_at is null
     and pg_catalog.date_trunc('milliseconds', m.window_at)
         = pg_catalog.date_trunc('milliseconds', p_window_at)
$fn$;

revoke all on function platform_api.tenant_move_notice(pg_catalog.uuid) from public;
revoke all on function platform_api.tenant_moves_due_notices(pg_catalog.int4) from public;
revoke all on function platform_api.tenant_move_notice_sent(pg_catalog.uuid, pg_catalog.timestamptz)
  from public;
grant execute on function platform_api.tenant_move_notice(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.tenant_moves_due_notices(pg_catalog.int4)
  to erp_client, erp_admin;
grant execute on function platform_api.tenant_move_notice_sent(pg_catalog.uuid, pg_catalog.timestamptz)
  to erp_client, erp_admin;
