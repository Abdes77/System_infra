-- The catalogue of places after the second reading of its rights (track TLFC, TLFCS21): a role of
-- its own for the monthly import, the identity of this database, the businesses staff took out of the
-- catalogue, and what the reader asks of both. Nothing here is of a tenant.

-- ---- the import's own role ----

-- `erp_finder_import` signs in for the import and for nothing else (docs/contracts/tenancy.md
-- 1.10). `pnpm db:setup` makes it on a development machine. On a hosted database erp_migrator may make
-- no role, so the owner of the server makes it, before or after this file: what it may do stands
-- once, in `platform.finder_import_grants()` at the end of this file, which this file calls and
-- which erp_migrator calls again after the role was made (docs/RUNBOOK.md).

-- The two functions of the import, word for word as in 3900 but for who may call them, also a session
-- that signed in as erp_finder_import, and for how much `put` takes. erp_admin still hears
-- NOT_ALLOWED, and erp_client may not run them at all (`create or replace` keeps the grants).
--
-- What `put` takes is bounded, so that whoever holds the import's address cannot fill the database of
-- every tenant's platform. The sizes are those of the value as text:
--   `CATALOGUE_TOO_LARGE`  `countries` over 32 KiB or `measured` over 512 KiB. Release 2026-12-16.0
--                          with its eight countries makes 2.1 KB and 5.1 KB
--                          (docs/research/finder-places.md, written as tools/finder/import.mjs does):
--                          16 and 100 times that. A release full of names of its own can make
--                          `measured` 0.49 MB (150 names a country of 100 characters of 4 bytes,
--                          tools/finder/names.mjs), which still fits.
--   `TOO_MANY_CATALOGUES`  a new release when there are 120 rows: one a month makes 12 a year, times
--                          ten years. A release that has its row is noted as before.
create or replace function platform_api.finder_catalogue_put(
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
  if not pg_catalog.pg_has_role(session_user, current_user, 'member')
     and session_user <> 'erp_finder_import' then
    raise exception 'NOT_ALLOWED';
  end if;
  -- Before the lock: nobody waits while a large value is measured.
  if octet_length(p_countries::pg_catalog.text) > 32768
     or octet_length(p_measured::pg_catalog.text) > 524288 then
    raise exception 'CATALOGUE_TOO_LARGE';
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
    -- Under the lock, so two new releases at once are counted one after the other.
    if (select count(*) from platform.finder_catalogues) >= 120 then
      raise exception 'TOO_MANY_CATALOGUES';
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

create or replace function platform_api.finder_catalogue_clean(p_release pg_catalog.text)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.finder_catalogues;
begin
  if not pg_catalog.pg_has_role(session_user, current_user, 'member')
     and session_user <> 'erp_finder_import' then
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

-- ---- which database this is ----

-- One row, made here. The import writes the id into the bucket beside its files, so that a clean-up
-- run against another database (a test one, a new one) does not remove the files of this one. A copy
-- of the whole database holds the same id: whoever makes a copy that is used beside the first gives
-- the copy a new one (`update platform.finder_identity set id = gen_random_uuid()`).
create table platform.finder_identity (
  only_row boolean primary key default true,
  id uuid not null default gen_random_uuid(),
  constraint finder_identity_only_row_check check (only_row)
);
insert into platform.finder_identity default values;
revoke all on platform.finder_identity from public, erp_client, erp_admin;

-- The id of this database, for the owner and the import. erp_admin holds EXECUTE on every function
-- of this schema (docs/contracts/tenancy.md 1.7) and hears NOT_ALLOWED, as from the two above.
create function platform_api.finder_database_id() returns pg_catalog.text
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if not pg_catalog.pg_has_role(session_user, current_user, 'member')
     and session_user <> 'erp_finder_import' then
    raise exception 'NOT_ALLOWED';
  end if;
  return (select i.id::pg_catalog.text from platform.finder_identity i);
end
$fn$;

-- ---- businesses taken out of the catalogue ----

-- One row for each business staff took out: by its id in the open data (`CataloguePlace.id`), by the
-- dataset and the id it has there, or by both. The reader leaves out the place ids from the moment
-- the row is there; dataset and record are only known to the import, which leaves them out of the
-- NEXT release: a row without a place id changes nothing in the release in use.
-- Only ids and the reason: no name, address or telephone number of the business.
create table platform.finder_removals (
  id uuid primary key,
  place_id text,
  source text,                            -- the dataset, as the open data names it
  record_id text,                         -- its id in that dataset
  reason text not null,
  by uuid not null,                       -- the staff id
  at timestamptz not null default clock_timestamp(),
  constraint finder_removals_names_check
    check ((source is null) = (record_id is null) and (place_id is not null or source is not null)),
  constraint finder_removals_place_id_check check (char_length(place_id) between 1 and 200),
  constraint finder_removals_source_check check (char_length(source) between 1 and 100),
  constraint finder_removals_record_id_check check (char_length(record_id) between 1 and 500),
  constraint finder_removals_reason_check check (char_length(reason) between 3 and 500),
  constraint finder_removals_place_key unique (place_id),
  constraint finder_removals_record_key unique (source, record_id)
);
-- The list of staff, newest first.
create index finder_removals_newest_idx on platform.finder_removals (at desc, id desc);

-- erp_admin only reads the table and writes it through the two functions below: what the record of the
-- changes (3901) says of a row stays true. erp_client holds nothing on it
-- (docs/contracts/tenancy.md 1.5).
revoke all on platform.finder_removals from public, erp_client, erp_admin;
grant select on platform.finder_removals to erp_admin;

-- Takes a business out. When it is on the list already by its place id alone, or by its record alone,
-- and more is given now, that row is completed: it keeps its id, reason, staff member and time.
-- Answers that row as it was, `{id, placeId, source, recordId, reason}`, or null when a new row was
-- written, under `p_id`.
--   `REMOVAL_EXISTS`       everything given is on the list; nothing is written
--   `REMOVAL_CANNOT_JOIN`  a part of what is given is on the list, but with another place id or
--                          record, or place id and record are on it in two rows; nothing is written
-- A malformed row is refused by the table (23514, 23502). One call runs after the other.
create function platform_api.finder_removal_add(
  p_id pg_catalog.uuid,
  p_place_id pg_catalog.text,
  p_source pg_catalog.text,
  p_record_id pg_catalog.text,
  p_reason pg_catalog.text,
  p_by pg_catalog.uuid
)
returns pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_row platform.finder_removals;
begin
  lock table platform.finder_removals in share row exclusive mode;
  select r.* into v_row from platform.finder_removals r
   where r.place_id = p_place_id or (r.source = p_source and r.record_id = p_record_id)
   limit 1;
  if not found then
    insert into platform.finder_removals (id, place_id, source, record_id, reason, by)
    values (p_id, p_place_id, p_source, p_record_id, p_reason, p_by)
    on conflict do nothing;
    if not found then
      raise exception 'REMOVAL_EXISTS';
    end if;
    return null;
  end if;

  if v_row.place_id <> p_place_id or v_row.source <> p_source or v_row.record_id <> p_record_id
     or exists (
       select from platform.finder_removals r
        where r.id <> v_row.id
          and (r.place_id = p_place_id or (r.source = p_source and r.record_id = p_record_id))
     ) then
    raise exception 'REMOVAL_CANNOT_JOIN';
  end if;
  if (p_place_id is null or v_row.place_id is not null)
     and (p_source is null or v_row.source is not null) then
    raise exception 'REMOVAL_EXISTS';
  end if;
  update platform.finder_removals r
     set place_id = coalesce(r.place_id, p_place_id),
         source = coalesce(r.source, p_source),
         record_id = coalesce(r.record_id, p_record_id)
   where r.id = v_row.id;
  return jsonb_build_object(
    'id', v_row.id, 'placeId', v_row.place_id, 'source', v_row.source,
    'recordId', v_row.record_id, 'reason', v_row.reason);
end
$fn$;

-- Takes a change of a row back: when the row of that id names exactly what `p_present` says, it is
-- taken off the list (`p_before` null) or names what `p_before` says. Both have the members
-- `placeId`, `source` and `recordId`. False, and nothing changes, when there is no such row or it names
-- something else, or when another row has what it would name.
create function platform_api.finder_removal_take_back(
  p_id pg_catalog.uuid,
  p_present pg_catalog.jsonb,
  p_before pg_catalog.jsonb
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_before is null then
    delete from platform.finder_removals r
     where r.id = p_id
       and r.place_id is not distinct from p_present ->> 'placeId'
       and r.source is not distinct from p_present ->> 'source'
       and r.record_id is not distinct from p_present ->> 'recordId';
    return found;
  end if;
  update platform.finder_removals r
     set place_id = p_before ->> 'placeId',
         source = p_before ->> 'source',
         record_id = p_before ->> 'recordId'
   where r.id = p_id
     and r.place_id is not distinct from p_present ->> 'placeId'
     and r.source is not distinct from p_present ->> 'source'
     and r.record_id is not distinct from p_present ->> 'recordId';
  return found;
exception
  when unique_violation then
    return false;
end
$fn$;

-- ---- what the reader asks ----

-- The release in use with the hash of the index file of each of its countries, or null when none is in
-- use. The hash is what the import noted in `countries` (`index`); a country without one is not named,
-- and the reader then has no answer for it.
create function platform_api.finder_catalogue_in_use() returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
           'release', c.release,
           'index', (select coalesce(jsonb_object_agg(e.key, e.value -> 'index'), '{}')
                       from jsonb_each(c.countries) e
                      where e.value ->> 'index' ~ '^[0-9a-f]{64}$')
         )
    from platform.finder_catalogues c
   where c.state = 'active'
$fn$;

-- Which of these place ids are on the list, at most 1,000 at once (`TOO_MANY_IDS`). It never gives the
-- list itself, nor who, when or why.
create function platform_api.finder_removed(p_ids pg_catalog.text[])
returns pg_catalog.text[]
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if cardinality(p_ids) > 1000 then
    raise exception 'TOO_MANY_IDS';
  end if;
  return array(select r.place_id from platform.finder_removals r where r.place_id = any (p_ids));
end
$fn$;

-- ---- who may do what ----

revoke all on function platform_api.finder_database_id() from public, erp_client;
revoke all on function platform_api.finder_removal_add(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.uuid
) from public, erp_client;
revoke all on function platform_api.finder_removal_take_back(
  pg_catalog.uuid, pg_catalog.jsonb, pg_catalog.jsonb
) from public, erp_client;
revoke all on function platform_api.finder_catalogue_in_use() from public;
revoke all on function platform_api.finder_removed(pg_catalog.text[]) from public;
grant execute on function platform_api.finder_database_id() to erp_admin;
grant execute on function platform_api.finder_removal_add(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.uuid
) to erp_admin;
grant execute on function platform_api.finder_removal_take_back(
  pg_catalog.uuid, pg_catalog.jsonb, pg_catalog.jsonb
) to erp_admin;
grant execute on function platform_api.finder_catalogue_in_use() to erp_client, erp_admin;
grant execute on function platform_api.finder_removed(pg_catalog.text[]) to erp_client, erp_admin;

-- Gives erp_finder_import all it may do on this database, and says what it did; it may run again.
--   `granted`      the role has the rights below
--   `no role`      there is none yet: nothing is granted
--   `not granted`  the role could do more than sign in (superuser, BYPASSRLS, CREATEROLE, CREATEDB,
--                  REPLICATION, or a member of another role, as a role made in the console of a host
--                  may be): it holds nothing of the rights below any more, also when it had them, until
--                  it is made anew. What its powers give it by themselves is not of this function
-- It never raises, so that no deployment stops for the role. Not a definer function: only
-- erp_migrator, which owns everything named here, may run it.
create function platform.finder_import_grants() returns pg_catalog.text
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_plain pg_catalog.bool;
begin
  select not (r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)
         and not exists (select from pg_auth_members m where m.member = r.oid)
    into v_plain
    from pg_roles r
   where r.rolname = 'erp_finder_import';
  if v_plain is null then
    return 'no role';
  end if;
  -- First all of it back, so that no earlier grant stands when the answer is `not granted`. (Of the
  -- table, that takes its columns along.)
  revoke all on schema platform, platform_api from erp_finder_import;
  revoke all on platform.finder_catalogues, platform.finder_removals from erp_finder_import;
  revoke all on function platform_api.finder_catalogue_put(
    pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int8, pg_catalog.jsonb,
    pg_catalog.jsonb
  ) from erp_finder_import;
  revoke all on function platform_api.finder_catalogue_clean(pg_catalog.text)
    from erp_finder_import;
  revoke all on function platform_api.finder_database_id() from erp_finder_import;
  if not v_plain then
    return 'not granted';
  end if;
  grant usage on schema platform, platform_api to erp_finder_import;
  grant select on platform.finder_catalogues to erp_finder_import;
  -- Never who took a business out, nor why.
  grant select (place_id, source, record_id) on platform.finder_removals to erp_finder_import;
  -- `all` on a function is the right to call it; there is no other.
  grant all on function platform_api.finder_catalogue_put(
    pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int8, pg_catalog.jsonb,
    pg_catalog.jsonb
  ) to erp_finder_import;
  grant all on function platform_api.finder_catalogue_clean(pg_catalog.text)
    to erp_finder_import;
  grant all on function platform_api.finder_database_id() to erp_finder_import;
  return 'granted';
end
$fn$;
revoke all on function platform.finder_import_grants() from public, erp_client, erp_admin;

select platform.finder_import_grants();
