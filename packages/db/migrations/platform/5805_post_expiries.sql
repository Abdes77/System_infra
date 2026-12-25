-- When data of a tenant that a network lets us keep for a time only must be gone (track TPO1,
-- docs/design/part-58.md section 4 and 7.8, D24): where the sweep of the staff side has to look. It
-- holds no content: the rows with a life span stand in the tenant's database, each with its own
-- hour. The put comes before such a row is written, since the platform and the tenant may be two
-- databases: an entry without a row is harmless, a row without an entry would never be swept.
-- erp_client holds no right on the table and reaches it only through `post_expiry_put`; erp_admin
-- gets the table verbs through the default privileges of 0001. `tenant_id` has no foreign key: the
-- deletion of a tenant removes its rows (packages/server-admin/src/lifecycle/delete.ts).
create table platform.post_expiries (
  tenant_id uuid not null,
  what text not null,
  -- The earliest time due of all rows of this kind.
  due_at timestamptz not null,
  -- Names the last put: the sweep changes the entry only `where rev = <the one it read>`.
  rev bigint not null,
  -- When the last put was: its row may not be committed yet, so the sweep leaves a fresh one alone.
  put_at timestamptz not null default clock_timestamp(),
  -- When the sweep last looked, whatever came of it; null: never.
  looked_at timestamptz,
  primary key (tenant_id, what),
  constraint post_expiries_what_check check (what in ('comments', 'figures', 'renditions')),
  constraint post_expiries_due_at_check check (isfinite(due_at)),
  -- Below 2^53, so that JavaScript holds it as a number.
  constraint post_expiries_rev_check check (rev between 1 and 9007199254740991)
);
create index post_expiries_due_idx on platform.post_expiries (due_at);

-- Notes that data of this kind is due at `p_due`; an entry that is there keeps the earlier time.
-- `TENANT_NOT_FOUND`: no such tenant (a closed one is known). The table refuses an unknown kind and
-- a time that is null or infinite. It trusts the caller with the tenant id
-- (docs/contracts/tenancy.md §3) and answers nothing.
--
-- `rev` never repeats for one key, also not after the entry was deleted: a new row starts at the
-- microseconds of the clock, and a put takes the greater of that and the next number. From 1 again,
-- a sweep that slept for minutes would delete the entry of a later put. `put_at` and `rev` are times
-- from after every wait: a put waits for the tenant's row, for the other puts of its key (the
-- advisory lock: without it a first put would wait inside its own insert) and for the sweep's change
-- of the entry (`for update`), and only then writes. The sweep deletes entries, so a put that only
-- waited in its insert would store the time from before the wait.
create function platform_api.post_expiry_put(
  p_tenant pg_catalog.uuid,
  p_what pg_catalog.text,
  p_due pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- The lock holds off only the deletion of the tenant.
  perform 1 from platform.tenants t where t.id = p_tenant for key share;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'platform.post_expiries:' || p_tenant::pg_catalog.text || ':' || p_what, 0
    )
  );
  perform 1 from platform.post_expiries e
    where e.tenant_id = p_tenant and e.what = p_what
      for update;
  insert into platform.post_expiries as e (tenant_id, what, due_at, rev, put_at)
  values (
    p_tenant, p_what, p_due,
    (extract(epoch from pg_catalog.clock_timestamp()) * 1000000)::pg_catalog.int8,
    pg_catalog.clock_timestamp()
  )
  on conflict (tenant_id, what) do update
    set due_at = least(e.due_at, excluded.due_at),
        rev = greatest(
          (extract(epoch from pg_catalog.clock_timestamp()) * 1000000)::pg_catalog.int8,
          e.rev + 1
        ),
        put_at = pg_catalog.clock_timestamp();
end
$fn$;

-- The client role only, as `post_switch` (5800).
revoke all on function platform_api.post_expiry_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) from public, erp_admin;
grant execute on function platform_api.post_expiry_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) to erp_client;
