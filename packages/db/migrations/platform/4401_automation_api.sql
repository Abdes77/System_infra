-- What the tenant side does with automations (track TSI1, docs/design/part-44.md sections 6 and 7,
-- autobuild/archive/TSI1/steps/TSI1-contract.md B): it reads the state of an automation, reads the content of a
-- version, and hands in the totals of one tenant's day. erp_client holds no privilege on the table
-- here or on those of 4400 and reaches them only through the three functions below
-- (docs/HOWTO.md, "How to add a definer function"). The functions trust the caller with the tenant
-- id (docs/contracts/tenancy.md section 3), and the one that writes touches one row of that tenant.

-- What a version did for one tenant on one day (UTC), counted in units of the automation's work:
-- computed from the tenant's own rows of that day and set as a whole, never added. A row whose
-- `seq` is higher is not overwritten by a lower one. `trial_id`: the zero id outside a trial, where
-- `stage` is 0. `quiet`: units per reason of a quiet ending. `due_at`: when the next figure of a
-- unit is finished. `pairs`: units that can be graded in pairs. `figures`: per figure n, sum, sum
-- of squares and how many are not zero, for the counted units and for all. Counts and names of
-- counts only, never a text of a tenant. The tenant's deletion removes its rows.
create table platform.automation_totals (
  key text not null,
  number int not null,
  trial_id uuid not null,
  stage int not null,
  tenant_id uuid not null,
  day date not null,
  seq bigint not null,
  units int not null,
  counted int not null,
  runs int not null,
  failures int not null,
  touches int not null,
  mosts int not null,
  quiet jsonb not null,
  due_at timestamptz,
  pairs int not null default 0,
  figures jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (key, number, trial_id, stage, tenant_id, day),
  constraint automation_totals_key_check check (
    key ~ '^[a-z]+([.][a-z_]+)+$' and char_length(key) <= 60
  ),
  constraint automation_totals_number_check check (number >= 1),
  constraint automation_totals_stage_check check (stage between 0 and 4),
  constraint automation_totals_counts_check check (
    units >= 0 and counted >= 0 and runs >= 0 and failures >= 0 and touches >= 0 and mosts >= 0
  ),
  constraint automation_totals_pairs_check check (pairs between 0 and 5),
  constraint automation_totals_quiet_check check (jsonb_typeof(quiet) = 'object'),
  constraint automation_totals_figures_check check (jsonb_typeof(figures) = 'object')
);
create index automation_totals_tenant_idx on platform.automation_totals (tenant_id);
create index automation_totals_day_idx on platform.automation_totals (day);
create index automation_totals_due_idx on platform.automation_totals (due_at)
  where due_at is not null and counted > 0;

-- The state of an automation for one tenant, read before every run: null when the key has no row
-- or no version in use. The heads of the version in use and the one before it (never a content),
-- whether one of the four switch rows freezes it or asks for the text of the code (the tick's own
-- switch too, while it runs and only for the version it names), the hash of every version that was
-- returned, refused or set aside, whoever wrote it, and the database's clock. An unknown tenant
-- has no switch of its own: it gets the answer that holds for all.
create function platform_api.automation_state(p_key pg_catalog.text, p_tenant pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
    'rev', a.rev,
    'inUse', jsonb_build_object(
      'number', u.number, 'origin', u.origin, 'sha256', u.sha256, 'format', u.format,
      'state', u.state, 'limitsRev', coalesce(u.limits_rev, 0)
    ),
    'previous', case when p.number is not null then jsonb_build_object(
      'number', p.number, 'origin', p.origin, 'sha256', p.sha256, 'format', p.format,
      'state', p.state, 'limitsRev', coalesce(p.limits_rev, 0)
    ) end,
    'freeze', s."freeze",
    'base', s.base,
    'returnedBases', (
      select coalesce(jsonb_agg(r.sha256 order by r.number), '[]'::pg_catalog.jsonb)
        from platform.automation_versions r
       where r.key = a.key and (r.set_aside or r.state in ('returned', 'refused'))
    ),
    'now', to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )
    from platform.automations a
    join platform.automation_versions u on u.key = a.key and u.number = a.in_use
    left join platform.automation_versions p on p.key = a.key and p.number = a.previous
    cross join lateral (
      select coalesce(bool_or(w."freeze"), false) as "freeze",
             coalesce(bool_or(
               w.base
               or (w.scope = 'tenant' and w.key = a.key and w.auto_base_for = a.in_use
                   and coalesce(w.auto_base_until > now(), false))
             ), false) as base
        from platform.automation_switches w
       where (w.scope = 'all' and w.key = ''
              and w.tenant_id = '00000000-0000-0000-0000-000000000000')
          or (w.scope = 'automation' and w.key = a.key
              and w.tenant_id = '00000000-0000-0000-0000-000000000000')
          or (w.scope = 'tenant' and w.key = '' and w.tenant_id = p_tenant)
          or (w.scope = 'tenant' and w.key = a.key and w.tenant_id = p_tenant)
    ) s
   where a.key = p_key
$fn$;

-- The content of one version, which never changes; no row for an unknown one. Platform data of no
-- tenant, read by key and number, the same for every caller.
create function platform_api.automation_content(
  p_key pg_catalog.text,
  p_number pg_catalog.int4
)
returns table (format pg_catalog.int4, content pg_catalog.jsonb, sha256 pg_catalog.text)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select v.format, v.content, v.sha256 from platform.automation_versions v
   where v.key = p_key and v.number = p_number
$fn$;

-- Sets the totals of one tenant, version, trial, stage and day. False, and nothing is written: the
-- tenant is unknown or not active (its row is locked against deletion), the version is unknown,
-- the day (UTC) is later than tomorrow or more than 181 days ago, or a higher `seq` is stored.
-- `INVALID_TOTALS`: `p_totals` is anything but the counts of `AutomationTotals`
-- (packages/db/src/contract.ts). Each check stands alone, because a cast in a later one relies on
-- the earlier ones, so that no value ends as another error whose text would repeat it.
create function platform_api.automation_totals_put(
  p_tenant pg_catalog.uuid,
  p_key pg_catalog.text,
  p_number pg_catalog.int4,
  p_trial pg_catalog.uuid,
  p_stage pg_catalog.int4,
  p_day pg_catalog.date,
  p_seq pg_catalog.int8,
  p_totals pg_catalog.jsonb
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_today pg_catalog.date := timezone('UTC', now())::pg_catalog.date;
  v_most pg_catalog.int4 := 2147483647;
  v_members pg_catalog.text[] := array[
    'units', 'counted', 'runs', 'failures', 'touches', 'mosts', 'quiet', 'dueAt', 'pairs', 'figures'
  ];
  v_units pg_catalog.numeric;
  v_quiet pg_catalog.jsonb;
  v_figures pg_catalog.jsonb;
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant and t.status = 'active'
      for key share;
  if not found then
    return false;
  end if;
  perform 1 from platform.automation_versions v where v.key = p_key and v.number = p_number;
  if not found then
    return false;
  end if;
  if p_day is null or p_day > v_today + 1 or p_day < v_today - 181 then
    return false;
  end if;

  -- An object of at most 4,096 bytes with exactly the ten members.
  if jsonb_typeof(p_totals) is distinct from 'object'
     or octet_length(p_totals::pg_catalog.text) > 4096 then
    raise exception 'INVALID_TOTALS';
  end if;
  if not p_totals ?& v_members or p_totals - v_members <> '{}'::pg_catalog.jsonb then
    raise exception 'INVALID_TOTALS';
  end if;

  -- The counts: whole numbers from 0, four of them at most `units`, `pairs` at most 5.
  if exists (
    select 1 from jsonb_each(p_totals) m
     where m.key not in ('quiet', 'dueAt', 'figures')
       and case when jsonb_typeof(m.value) = 'number'
             then m.value::pg_catalog.numeric % 1 <> 0
               or m.value::pg_catalog.numeric not between 0 and v_most
             else true end
  ) then
    raise exception 'INVALID_TOTALS';
  end if;
  v_units := (p_totals -> 'units')::pg_catalog.numeric;
  if exists (
    select 1 from jsonb_each(p_totals) m
     where case
             when m.key in ('counted', 'failures', 'touches', 'mosts')
               then m.value::pg_catalog.numeric > v_units
             when m.key = 'pairs' then m.value::pg_catalog.numeric > 5
             else false
           end
  ) then
    raise exception 'INVALID_TOTALS';
  end if;

  -- When the next figure is finished: null, or a time with its zone.
  if jsonb_typeof(p_totals -> 'dueAt') <> 'null' then
    if jsonb_typeof(p_totals -> 'dueAt') <> 'string'
       or (p_totals ->> 'dueAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
       or not pg_input_is_valid(p_totals ->> 'dueAt', 'pg_catalog.timestamptz') then
      raise exception 'INVALID_TOTALS';
    end if;
  end if;

  -- At most two reasons and four figures, by name.
  v_quiet := p_totals -> 'quiet';
  v_figures := p_totals -> 'figures';
  if jsonb_typeof(v_quiet) <> 'object' or jsonb_typeof(v_figures) <> 'object' then
    raise exception 'INVALID_TOTALS';
  end if;
  if (select count(*) from jsonb_object_keys(v_quiet)) > 2
     or (select count(*) from jsonb_object_keys(v_figures)) > 4
     or exists (
       select 1 from jsonb_object_keys(v_quiet || v_figures) n(k)
        where n.k !~ '^[a-z][a-z_]{0,39}$'
     ) then
    raise exception 'INVALID_TOTALS';
  end if;
  if exists (
    select 1 from jsonb_each(v_quiet) r
     where case when jsonb_typeof(r.value) = 'number'
             then r.value::pg_catalog.numeric % 1 <> 0
               or r.value::pg_catalog.numeric not between 0 and v_units
             else true end
  ) then
    raise exception 'INVALID_TOTALS';
  end if;

  -- A figure: exactly `counted` and `all`, each exactly four numbers.
  if exists (
    select 1 from jsonb_each(v_figures) f
     where case when jsonb_typeof(f.value) = 'object'
             then not f.value ?& array['counted', 'all']
               or f.value - array['counted', 'all'] <> '{}'::pg_catalog.jsonb
             else true end
  ) then
    raise exception 'INVALID_TOTALS';
  end if;
  if exists (
    select 1 from jsonb_each(v_figures) f
     cross join lateral jsonb_each(f.value) h
     where case when jsonb_typeof(h.value) = 'object'
             then not h.value ?& array['n', 'sum', 'squares', 'nonZero']
               or h.value - array['n', 'sum', 'squares', 'nonZero'] <> '{}'::pg_catalog.jsonb
             else true end
  ) then
    raise exception 'INVALID_TOTALS';
  end if;
  if exists (
    select 1 from jsonb_each(v_figures) f
     cross join lateral jsonb_each(f.value) h
     cross join lateral jsonb_each(h.value) x
     where jsonb_typeof(x.value) <> 'number'
  ) then
    raise exception 'INVALID_TOTALS';
  end if;
  -- Finite: what a double holds, so that every reader gets the number, not an infinity nor an
  -- error of the cast. At most 17 digits apart from the zeros at both ends, as every double is
  -- written: a longer number would be room for a text in digits.
  if exists (
    select 1 from jsonb_each(v_figures) f
     cross join lateral jsonb_each(f.value) h
     cross join lateral jsonb_to_record(h.value) as x(
       n pg_catalog.numeric,
       sum pg_catalog.numeric,
       squares pg_catalog.numeric,
       "nonZero" pg_catalog.numeric
     )
     where x.n % 1 <> 0 or x.n not between 0 and v_units
        or x."nonZero" % 1 <> 0 or x."nonZero" not between 0 and x.n
        or x.squares < 0
        or exists (
          select 1 from (values (x.sum), (x.squares)) d(v)
           where d.v <> 0
             and (abs(d.v) not between 4.9e-324 and 1.7976931348623157e308
                  or length(btrim(replace(abs(d.v)::pg_catalog.text, '.', ''), '0')) > 17)
        )
  ) then
    raise exception 'INVALID_TOTALS';
  end if;

  insert into platform.automation_totals as o (
    key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures, touches,
    mosts, quiet, due_at, pairs, figures, updated_at
  )
  select p_key, p_number, p_trial, p_stage, p_tenant, p_day, p_seq, x.units, x.counted, x.runs,
         x.failures, x.touches, x.mosts, v_quiet, x."dueAt", x.pairs, v_figures, now()
    from jsonb_to_record(p_totals) as x(
      units pg_catalog.numeric,
      counted pg_catalog.numeric,
      runs pg_catalog.numeric,
      failures pg_catalog.numeric,
      touches pg_catalog.numeric,
      mosts pg_catalog.numeric,
      pairs pg_catalog.numeric,
      "dueAt" pg_catalog.timestamptz
    )
  on conflict (key, number, trial_id, stage, tenant_id, day) do update
     set seq = excluded.seq,
         units = excluded.units,
         counted = excluded.counted,
         runs = excluded.runs,
         failures = excluded.failures,
         touches = excluded.touches,
         mosts = excluded.mosts,
         quiet = excluded.quiet,
         due_at = excluded.due_at,
         pairs = excluded.pairs,
         figures = excluded.figures,
         updated_at = excluded.updated_at
   where excluded.seq >= o.seq;
  return found;
end
$fn$;

revoke all on function platform_api.automation_state(pg_catalog.text, pg_catalog.uuid) from public;
revoke all on function platform_api.automation_content(pg_catalog.text, pg_catalog.int4)
  from public;
revoke all on function platform_api.automation_totals_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.int4, pg_catalog.uuid, pg_catalog.int4,
  pg_catalog.date, pg_catalog.int8, pg_catalog.jsonb
) from public;
grant execute on function platform_api.automation_state(pg_catalog.text, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.automation_content(pg_catalog.text, pg_catalog.int4)
  to erp_client, erp_admin;
grant execute on function platform_api.automation_totals_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.int4, pg_catalog.uuid, pg_catalog.int4,
  pg_catalog.date, pg_catalog.int8, pg_catalog.jsonb
) to erp_client, erp_admin;
