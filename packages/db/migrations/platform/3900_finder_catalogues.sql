-- The place catalogue of lead finding (docs/design/part-39.md section 8; track TLFC): one row per
-- release of the open data, which holds what was imported and which release is in use. The
-- places themselves are files. It is public data of no tenant: no row names one.
--
-- At most one release is `active` (the partial unique index). The states:
--   importing  its files are being written (a row may stay here over several runs)
--   ready      every open country is complete; it may be activated
--   active     every tenant reads it
--   old        it was active before; it may be activated again while its files are there
-- `cleaned_at` says that the files are gone (or are being removed): such a release is never
-- activated; it may only be imported anew.
create table platform.finder_catalogues (
  release text primary key,
  source text not null,
  state text not null,
  places bigint,                          -- null while nobody has counted
  countries jsonb not null default '{}',  -- per country what was imported: places, files, hash
  measured jsonb not null default '{}',   -- the figures of the import's report
  imported_at timestamptz,                -- when it became `ready`; null while `importing`
  activated_at timestamptz,               -- when it last became `active`
  cleaned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finder_catalogues_release_check
    check (release ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}[.][0-9]{1,3}$'),
  constraint finder_catalogues_source_check check (source in ('overture')),
  constraint finder_catalogues_state_check
    check (state in ('importing', 'ready', 'active', 'old')),
  constraint finder_catalogues_places_check check (places >= 0),
  constraint finder_catalogues_countries_check check (jsonb_typeof(countries) = 'object'),
  constraint finder_catalogues_measured_check check (jsonb_typeof(measured) = 'object'),
  constraint finder_catalogues_active_files_check
    check (state <> 'active' or cleaned_at is null)
);
create unique index finder_catalogues_active_idx on platform.finder_catalogues (state)
  where state = 'active';

-- erp_admin only reads the table: a switch goes through finder_catalogue_activate, which keeps
-- the order of the states. erp_client holds nothing on it (docs/contracts/tenancy.md 1.5).
revoke all on platform.finder_catalogues from public;
revoke all on platform.finder_catalogues from erp_client;
revoke all on platform.finder_catalogues from erp_admin;
grant select on platform.finder_catalogues to erp_admin;

-- The release in use, or null when none is. No argument, the same answer for every caller.
create function platform_api.finder_catalogue_active() returns pg_catalog.text
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select c.release from platform.finder_catalogues c where c.state = 'active'
$fn$;

-- Each function below takes the same lock on the table before it reads: they run one after the
-- other, and each sees what the one before it committed.

-- Notes the state of an import and answers the stored state. For the import alone, which
-- connects as the owner: anybody else hears `NOT_ALLOWED`, erp_admin too, although it holds
-- EXECUTE on every function of this schema (docs/contracts/tenancy.md 1.7).
--   `importing`  a release that is new, `importing` (a new run, or the next country noted),
--                `ready` (imported again) or cleaned, whatever its state: the values given are
--                stored, `imported_at` and `cleaned_at` become null. `p_places` may be null.
--   `ready`      a release that is `importing`: the values are stored, `imported_at` is set. One
--                that is `ready` already, with the same values: nothing changes.
-- `CATALOGUE_LOCKED`: the release is `active`, or `old` with its files. `INVALID_CATALOGUE`: a
-- malformed argument (a null one too, but for `p_places` as said), or `ready` for a release that is
-- new, cleaned, or `ready` with other values.
create function platform_api.finder_catalogue_put(
  p_release pg_catalog.text,
  p_source pg_catalog.text,
  p_state pg_catalog.text,
  p_places pg_catalog.int8,
  p_countries pg_catalog.jsonb,
  p_measured pg_catalog.jsonb
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.finder_catalogues;
begin
  -- In a definer function current_user is the owner; session_user is who signed in.
  if not pg_catalog.pg_has_role(session_user, current_user, 'member') then
    raise exception 'NOT_ALLOWED';
  end if;
  lock table platform.finder_catalogues in share row exclusive mode;

  if p_release is null
     or p_release !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}[.][0-9]{1,3}$'
     or p_source is distinct from 'overture'
     or p_state is null
     or p_state not in ('importing', 'ready')
     or (p_places is null and p_state = 'ready')
     or p_places < 0
     or jsonb_typeof(p_countries) is distinct from 'object'
     or jsonb_typeof(p_measured) is distinct from 'object' then
    raise exception 'INVALID_CATALOGUE';
  end if;

  select c.* into v_row from platform.finder_catalogues c where c.release = p_release;
  if not found then
    if p_state <> 'importing' then
      raise exception 'INVALID_CATALOGUE';
    end if;
    insert into platform.finder_catalogues (release, source, state, places, countries, measured)
    values (p_release, p_source, 'importing', p_places, p_countries, p_measured);
    return 'importing';
  end if;

  if v_row.cleaned_at is null and v_row.state in ('active', 'old') then
    raise exception 'CATALOGUE_LOCKED';
  end if;

  if p_state = 'importing' then
    update platform.finder_catalogues c
       set source = p_source,
           state = 'importing',
           places = p_places,
           countries = p_countries,
           measured = p_measured,
           imported_at = null,
           cleaned_at = null,
           updated_at = now()
     where c.release = p_release;
    return 'importing';
  end if;

  if v_row.cleaned_at is null and v_row.state = 'importing' then
    update platform.finder_catalogues c
       set source = p_source,
           state = 'ready',
           places = p_places,
           countries = p_countries,
           measured = p_measured,
           imported_at = now(),
           updated_at = now()
     where c.release = p_release;
    return 'ready';
  end if;

  if v_row.cleaned_at is null
     and v_row.state = 'ready'
     and v_row.source = p_source
     and v_row.places is not distinct from p_places
     and v_row.countries = p_countries
     and v_row.measured = p_measured then
    return 'ready';
  end if;
  raise exception 'INVALID_CATALOGUE';
end
$fn$;

-- Puts `p_release` in use, for every tenant at once, and answers the release that was in use
-- before, or null. `p_release` null: none is in use afterwards. `p_expected` is the release the
-- caller believes in use (null: none). In this order: `CATALOGUE_NOT_FOUND` (no such release),
-- `CATALOGUE_CHANGED` (another one than `p_expected` is in use), nothing changes when
-- `p_release` is in use already, `CATALOGUE_NOT_READY` (neither `ready` nor `old`, or its files are
-- gone). The one in use becomes `old`.
create function platform_api.finder_catalogue_activate(
  p_release pg_catalog.text,
  p_expected pg_catalog.text
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_active pg_catalog.text;
  v_state pg_catalog.text;
  v_cleaned pg_catalog.timestamptz;
  v_at pg_catalog.timestamptz;
begin
  lock table platform.finder_catalogues in share row exclusive mode;

  if p_release is not null then
    select c.state, c.cleaned_at into v_state, v_cleaned
      from platform.finder_catalogues c
     where c.release = p_release;
    if not found then
      raise exception 'CATALOGUE_NOT_FOUND';
    end if;
  end if;
  select c.release into v_active from platform.finder_catalogues c where c.state = 'active';
  if v_active is distinct from p_expected then
    raise exception 'CATALOGUE_CHANGED';
  end if;
  if p_release is not distinct from v_active then
    return v_active;
  end if;
  if p_release is not null and (v_state not in ('ready', 'old') or v_cleaned is not null) then
    raise exception 'CATALOGUE_NOT_READY';
  end if;

  -- finder_catalogue_clean finds the way back by the newest activated_at, so the times follow the
  -- order of the switches: read after the lock (now() is the start of the transaction, which may
  -- have waited for the lock) and always later than every earlier one (the clock may be set back).
  v_at := greatest(
    clock_timestamp(),
    (select max(c.activated_at) from platform.finder_catalogues c)
      + '1 microsecond'::pg_catalog.interval
  );
  -- The old one first: at no moment are there two.
  update platform.finder_catalogues c
     set state = 'old', updated_at = now()
   where c.state = 'active';
  if p_release is not null then
    update platform.finder_catalogues c
       set state = 'active', activated_at = v_at, updated_at = now()
     where c.release = p_release;
  end if;
  return v_active;
end
$fn$;

-- Says whether the files of a release may be removed, and marks it (`cleaned_at`) before it
-- answers true: the caller removes the files afterwards. True for
--   a release marked before (a run that ended between mark and removal is finished by the next);
--   an `old` release, unless it is the way back: the last one that was in use and has its files;
--   a `ready` or `importing` release older than the one in use, by its day, then by the number after
--   the dot.
-- Otherwise false: the one in use, a newer release, any `ready` or `importing` one while none is
-- in use, an unknown one. For the import alone, as finder_catalogue_put: `NOT_ALLOWED`.
create function platform_api.finder_catalogue_clean(p_release pg_catalog.text)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.finder_catalogues;
begin
  if not pg_catalog.pg_has_role(session_user, current_user, 'member') then
    raise exception 'NOT_ALLOWED';
  end if;
  lock table platform.finder_catalogues in share row exclusive mode;

  select c.* into v_row from platform.finder_catalogues c where c.release = p_release;
  if not found or v_row.state = 'active' then
    return false;
  end if;
  if v_row.cleaned_at is not null then
    return true;
  end if;
  if v_row.state = 'old' then
    perform 1 from platform.finder_catalogues c
      where c.state = 'old' and c.cleaned_at is null and c.activated_at > v_row.activated_at;
  else
    perform 1 from platform.finder_catalogues c
      where c.state = 'active'
        and (split_part(v_row.release, '.', 1) collate pg_catalog."C",
             split_part(v_row.release, '.', 2)::pg_catalog.int4)
          < (split_part(c.release, '.', 1) collate pg_catalog."C",
             split_part(c.release, '.', 2)::pg_catalog.int4);
  end if;
  if not found then
    return false;
  end if;
  update platform.finder_catalogues c
     set cleaned_at = now(), updated_at = now()
   where c.release = p_release;
  return true;
end
$fn$;

-- The client role may run `active` alone: SQL run as erp_client must not switch the catalogue of
-- every tenant. erp_admin holds EXECUTE on every function here through the default privileges of
-- 0001, named again so that the file says who holds what; put and clean refuse it inside.
revoke all on function platform_api.finder_catalogue_active() from public;
revoke all on function platform_api.finder_catalogue_put(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int8, pg_catalog.jsonb,
  pg_catalog.jsonb
) from public, erp_client;
revoke all on function platform_api.finder_catalogue_activate(pg_catalog.text, pg_catalog.text)
  from public, erp_client;
revoke all on function platform_api.finder_catalogue_clean(pg_catalog.text)
  from public, erp_client;
grant execute on function platform_api.finder_catalogue_active() to erp_client, erp_admin;
grant execute on function platform_api.finder_catalogue_put(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int8, pg_catalog.jsonb,
  pg_catalog.jsonb
) to erp_admin;
grant execute on function platform_api.finder_catalogue_activate(pg_catalog.text, pg_catalog.text)
  to erp_admin;
grant execute on function platform_api.finder_catalogue_clean(pg_catalog.text) to erp_admin;
