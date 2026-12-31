-- Several counters of the door in one call (track TWS18, autobuild/SPEC.md Q45.1806; `door_count` is
-- in 4578): a sending that is let through is counted for its address at the site, for its address
-- over all sites and at the site. A statement for each made the sign-in slower under a flood
-- (docs/DECISIONS.md, TWS18S13c).
--
-- `p_counters` is a list of 1 to 8 counters, each a list of a key, the seconds of its window and its
-- limit. Counts one more under the first key, then under the next, and so on while each count is
-- within its limit: after the first count over it nothing more is counted. One row for each key
-- counted, `place` 1 for the first. A row of the table is counted as `door_count` counts it. No row,
-- and nothing written, when it is no such list or when one counter has what `door_count` refuses or
-- a limit that is no whole number from 0.
-- All or nothing: a failure at any key leaves none of them counted. The rows stay locked to the end
-- of the call, so every caller names what many share after what few share, and two never wait for
-- each other. The commit does not wait for the disk, as for `door_count`.
create function platform_api.door_count_all(p_counters pg_catalog.jsonb)
returns table (
  place pg_catalog.int4,
  count pg_catalog.int4,
  expires_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
#variable_conflict use_column
declare
  v_length pg_catalog.int4;
  v_counter pg_catalog.jsonb;
  v_seconds pg_catalog.int4;
begin
  if p_counters is null or jsonb_typeof(p_counters) <> 'array' then
    return;
  end if;
  v_length := jsonb_array_length(p_counters);
  if v_length not between 1 and 8 then
    return;
  end if;
  for v_place in 0 .. v_length - 1 loop
    v_counter := p_counters -> v_place;
    if jsonb_typeof(v_counter) <> 'array'
      or jsonb_typeof(v_counter -> 0) is distinct from 'string'
      or char_length(v_counter ->> 0) not between 16 and 200
      or (v_counter ->> 0) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(v_counter ->> 1, '') !~ '^[0-9]{1,5}$'
      or coalesce(v_counter ->> 2, '') !~ '^[0-9]{1,16}$'
    then
      return;
    end if;
    v_seconds := (v_counter ->> 1)::pg_catalog.int4;
    if v_seconds not between 1 and 86400 then
      return;
    end if;
  end loop;
  perform set_config('synchronous_commit', 'off', true);
  for v_place in 0 .. v_length - 1 loop
    v_counter := p_counters -> v_place;
    v_seconds := (v_counter ->> 1)::pg_catalog.int4;
    insert into platform.door_marks as m (key, count, expires_at)
    values (v_counter ->> 0, 1, now() + make_interval(secs => v_seconds))
    on conflict (key) do update
      set count = case when m.expires_at <= now() then 1 else least(m.count, 2147483646) + 1 end,
          expires_at = case when m.expires_at <= now() then excluded.expires_at
                            else m.expires_at end
    returning v_place + 1, m.count, m.expires_at into place, count, expires_at;
    return next;
    exit when count > (v_counter ->> 2)::pg_catalog.int8;
  end loop;
end
$fn$;

revoke all on function platform_api.door_count_all(pg_catalog.jsonb) from public, erp_admin;
grant execute on function platform_api.door_count_all(pg_catalog.jsonb) to erp_client;
