-- Very large record types (track TS10A, docs/design/part-33.md 2.13 and 3.1, Q33.1): the
-- staff-facing mirror of every type move of every tenant and the move settings. The tenant's jobs
-- report the state and progress of its moves through `platform_api.record_type_move_report`, and
-- read the staff requests and the settings through `platform_api.record_type_moves_for`; nothing
-- else of the app roles reaches the tables. erp_client holds no privilege on either table (the
-- default privileges of 0001 give erp_admin the table verbs, tenancy.md §1.7: the staff page reads
-- and writes the requests and the settings). The functions follow docs/HOWTO.md, "How to add a
-- definer function": pg_temp last, every type schema-qualified, granted by name, never
-- overloaded. They trust the caller with the tenant id (docs/contracts/tenancy.md §3), and the
-- report touches only rows of the tenant it is given, never a request or confirmation column.
create table platform.record_type_moves (
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  type_id uuid not null,
  -- The type's short key, for staff; never a label.
  type_key text,
  state text not null,
  ddl_pending boolean not null default false,
  live_count bigint,
  counted_at timestamptz,
  copied bigint not null default 0,
  total bigint not null default 0,
  -- { code, recordId?, fieldId? }: ids only.
  last_error jsonb,
  window_ms int,
  moved_at timestamptz,
  cleaned_at timestamptz,
  requested_at timestamptz,
  requested_by uuid,
  confirmed_at timestamptz,
  confirmed_by uuid,
  cancel_requested_at timestamptz,
  cancel_requested_by uuid,
  retry_requested_at timestamptz,
  retry_requested_by uuid,
  reported_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, type_id),
  constraint record_type_moves_state_check check (state in ('requested', 'flagged', 'planned',
    'created', 'copying', 'ready', 'switching', 'moved', 'failed', 'cancelled', 'reverting',
    'reverted')),
  constraint record_type_moves_type_key_check check (type_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint record_type_moves_counts_check check (copied >= 0 and total >= 0
    and (live_count is null or live_count >= 0) and (window_ms is null or window_ms >= 0)),
  constraint record_type_moves_last_error_check check (last_error is null
    or jsonb_typeof(last_error) = 'object')
);
create index record_type_moves_state_idx
  on platform.record_type_moves (state, updated_at desc, tenant_id, type_id);
create index record_type_moves_ddl_idx on platform.record_type_moves (tenant_id) where ddl_pending;

create table platform.record_type_move_settings (
  id smallint primary key default 1 check (id = 1),
  auto_switch boolean not null default false,
  -- The quiet hours, in UTC.
  quiet_from smallint not null default 2 check (quiet_from between 0 and 23),
  quiet_to smallint not null default 5 check (quiet_to between 0 and 23),
  max_tables_per_database int not null default 200
    check (max_tables_per_database between 1 and 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into platform.record_type_move_settings default values;

-- What the tenant's jobs report: at most 50 items, each
-- { typeId, state, typeKey?, ddlPending?, liveCount?, countedAt?, copied?, total?, lastError?,
--   windowMs?, movedAt?, cleanedAt? }. A report is the whole mirror of the type: an absent
-- optional member is written as null (`ddlPending` false, `copied` and `total` 0). Every item is
-- checked before anything is written; any other shape is `INVALID_BATCH` and writes nothing. Per
-- (tenant, type) the row is inserted or its reported columns, `reported_at` and `updated_at` are
-- replaced; the request and confirmation columns are never named. An unknown tenant: nothing is
-- written (as `usage_add`); the tenant row is held against its deletion meanwhile.
create function platform_api.record_type_move_report(
  p_tenant_id pg_catalog.uuid,
  p_items pg_catalog.jsonb
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_item pg_catalog.jsonb;
  v_error pg_catalog.jsonb;
  v_member pg_catalog.text;
  v_value pg_catalog.jsonb;
  v_number pg_catalog.numeric;
  v_limit pg_catalog.numeric;
  v_seen pg_catalog.text[] := '{}'::pg_catalog.text[];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'INVALID_BATCH';
  end if;

  for v_item in select e.value from jsonb_array_elements(p_items) e loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'INVALID_BATCH';
    end if;
    -- Only the twelve members, and the two that are required.
    if exists (
      select 1 from jsonb_object_keys(v_item) k
       where k not in ('typeId', 'typeKey', 'state', 'ddlPending', 'liveCount', 'countedAt',
                       'copied', 'total', 'lastError', 'windowMs', 'movedAt', 'cleanedAt')
    ) then
      raise exception 'INVALID_BATCH';
    end if;
    if jsonb_typeof(v_item -> 'typeId') is distinct from 'string'
       or (v_item ->> 'typeId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or (v_item ->> 'typeId') = any (v_seen) then
      raise exception 'INVALID_BATCH';
    end if;
    v_seen := v_seen || (v_item ->> 'typeId');
    if jsonb_typeof(v_item -> 'state') is distinct from 'string'
       or (v_item ->> 'state') not in ('requested', 'flagged', 'planned', 'created', 'copying',
                                       'ready', 'switching', 'moved', 'failed', 'cancelled',
                                       'reverting', 'reverted') then
      raise exception 'INVALID_BATCH';
    end if;
    if coalesce(jsonb_typeof(v_item -> 'typeKey'), 'null') not in ('null', 'string')
       or (v_item ->> 'typeKey') !~ '^[a-z][a-z0-9_]{0,39}$' then
      raise exception 'INVALID_BATCH';
    end if;
    if coalesce(jsonb_typeof(v_item -> 'ddlPending'), 'boolean') <> 'boolean' then
      raise exception 'INVALID_BATCH';
    end if;
    -- Counts: whole numbers from 0; a window fits int4.
    foreach v_member in array array['liveCount', 'copied', 'total', 'windowMs']::pg_catalog.text[] loop
      v_value := v_item -> v_member;
      continue when v_value is null or (jsonb_typeof(v_value) = 'null' and v_member in ('liveCount', 'windowMs'));
      if jsonb_typeof(v_value) <> 'number' then
        raise exception 'INVALID_BATCH';
      end if;
      v_number := v_value::pg_catalog.numeric;
      v_limit := 9223372036854775807;
      if v_member = 'windowMs' then
        v_limit := 2147483647;
      end if;
      if v_number < 0 or v_number <> trunc(v_number) or v_number > v_limit then
        raise exception 'INVALID_BATCH';
      end if;
    end loop;
    -- Times: ISO 8601 with a zone, as `Date.prototype.toISOString` writes them.
    foreach v_member in array array['countedAt', 'movedAt', 'cleanedAt']::pg_catalog.text[] loop
      v_value := v_item -> v_member;
      continue when v_value is null or jsonb_typeof(v_value) = 'null';
      if jsonb_typeof(v_value) <> 'string'
         or (v_value #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then
        raise exception 'INVALID_BATCH';
      end if;
      begin
        perform (v_value #>> '{}')::pg_catalog.timestamptz;
      exception when invalid_text_representation or datetime_field_overflow
                     or invalid_datetime_format or invalid_time_zone_displacement_value then
        raise exception 'INVALID_BATCH';
      end;
    end loop;
    -- The error: { code, recordId?, fieldId? }, ids only.
    v_error := v_item -> 'lastError';
    if v_error is not null and jsonb_typeof(v_error) <> 'null' then
      if jsonb_typeof(v_error) <> 'object'
         or exists (select 1 from jsonb_object_keys(v_error) k
                     where k not in ('code', 'recordId', 'fieldId'))
         or jsonb_typeof(v_error -> 'code') is distinct from 'string'
         or (v_error ->> 'code') !~ '^[a-z][a-z_]{0,39}$'
         or coalesce(jsonb_typeof(v_error -> 'recordId'), 'string') <> 'string'
         or (v_error ->> 'recordId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or coalesce(jsonb_typeof(v_error -> 'fieldId'), 'string') <> 'string'
         or (v_error ->> 'fieldId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'INVALID_BATCH';
      end if;
    end if;
  end loop;

  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found then
    return;
  end if;

  insert into platform.record_type_moves as m (
    tenant_id, type_id, type_key, state, ddl_pending, live_count, counted_at, copied, total,
    last_error, window_ms, moved_at, cleaned_at, reported_at, updated_at
  )
  select p_tenant_id,
         (e.value ->> 'typeId')::pg_catalog.uuid,
         e.value ->> 'typeKey',
         e.value ->> 'state',
         coalesce((e.value ->> 'ddlPending')::pg_catalog.bool, false),
         (e.value ->> 'liveCount')::pg_catalog.numeric::pg_catalog.int8,
         (e.value ->> 'countedAt')::pg_catalog.timestamptz,
         coalesce((e.value ->> 'copied')::pg_catalog.numeric::pg_catalog.int8, 0),
         coalesce((e.value ->> 'total')::pg_catalog.numeric::pg_catalog.int8, 0),
         nullif(e.value -> 'lastError', 'null'::pg_catalog.jsonb),
         (e.value ->> 'windowMs')::pg_catalog.numeric::pg_catalog.int4,
         (e.value ->> 'movedAt')::pg_catalog.timestamptz,
         (e.value ->> 'cleanedAt')::pg_catalog.timestamptz,
         now(),
         now()
    from jsonb_array_elements(p_items) e
  on conflict (tenant_id, type_id) do update
     set type_key = excluded.type_key,
         state = excluded.state,
         ddl_pending = excluded.ddl_pending,
         live_count = excluded.live_count,
         counted_at = excluded.counted_at,
         copied = excluded.copied,
         total = excluded.total,
         last_error = excluded.last_error,
         window_ms = excluded.window_ms,
         moved_at = excluded.moved_at,
         cleaned_at = excluded.cleaned_at,
         reported_at = excluded.reported_at,
         updated_at = excluded.updated_at;
end
$fn$;

-- What the tenant's jobs read: the settings, the number of rows that can hold a generated table
-- among the tenants of the asked tenant's database (states `created` to `reverted` but `failed`
-- and `cancelled` included: tables are never dropped), and the staff requests of that tenant's
-- types alone, by type id. An unknown tenant: the settings, 0 and no items.
create function platform_api.record_type_moves_for(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
    'settings', (
      select jsonb_build_object(
        'autoSwitch', s.auto_switch,
        'quietFrom', s.quiet_from,
        'quietTo', s.quiet_to,
        'maxTablesPerDatabase', s.max_tables_per_database
      )
        from platform.record_type_move_settings s
       where s.id = 1
    ),
    'tablesInDatabase', (
      select count(*)
        from platform.record_type_moves m
        join platform.tenants t on t.id = m.tenant_id
       where t.database_id = (select o.database_id from platform.tenants o where o.id = p_tenant_id)
         and m.state in ('created', 'copying', 'ready', 'switching', 'moved', 'failed',
                         'cancelled', 'reverting', 'reverted')
    ),
    'items', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'typeId', m.type_id,
                 'requestedAt', m.requested_at,
                 'confirmedAt', m.confirmed_at,
                 'cancelRequestedAt', m.cancel_requested_at,
                 'retryRequestedAt', m.retry_requested_at
               )
               order by m.type_id
             )
        from platform.record_type_moves m
       where m.tenant_id = p_tenant_id
    ), '[]'::pg_catalog.jsonb)
  )
$fn$;

revoke all on function platform_api.record_type_move_report(pg_catalog.uuid, pg_catalog.jsonb)
  from public;
revoke all on function platform_api.record_type_moves_for(pg_catalog.uuid) from public;
grant execute on function platform_api.record_type_move_report(pg_catalog.uuid, pg_catalog.jsonb)
  to erp_client, erp_admin;
grant execute on function platform_api.record_type_moves_for(pg_catalog.uuid)
  to erp_client, erp_admin;
