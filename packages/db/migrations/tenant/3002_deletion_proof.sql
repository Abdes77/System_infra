-- The deletion functions of a tenant ask its own database whether the tenant is being deleted (chain F,
-- 1 January 2027; docs/contracts/tenancy.md §1.7, §2.5). They stood on the caller alone, which decides by the
-- platform's rows; those may lie in another database, so the proof has to stand in this one. It is the
-- tenant's row of `hosting.tenants` (3001), which no app role can write: `closed_for` says why the tenant
-- takes no writes. `read_only` alone does not, for a move passes through that state with live rows.
--
--   - `tenant_fn.close_tenant_writes` (1136) writes `closed_for = 'deletion'` with its `read_only`, and
--     answers false where that stands already. Any other row it leaves as it is and refuses
--     (`not_closed_for_deletion`): `read_only` for another reason, `incoming`, `moved`, `restored`. Such a
--     tenant cannot be emptied, and its deletion learns so before it removes the first file.
--   - `hosting.set_state`, the owner's, takes `closed_for` away: who opens, moves or restores the tenant
--     ends the proof with it.
--   - `tenant_fn.purge_tenant_batch` (1135) and `tenant_fn.purge_tenant` (0003, 0090) go on only for a row that is
--     `read_only` and closed for a deletion; else `not_closed_for_deletion` (SQLSTATE P0001, the code as
--     the whole message) and no row is gone. They hold that row shared until their transaction ends, so a
--     reopening waits for them, and they see one that was committed while they waited.
--   - A session of the owner (a seed, the clean-up of tests, a tool of a move) is not asked: it may write the
--     row itself.
--
-- The functions are replaced with the same signature and owner; their grants are repeated at the end. The release that runs while this
-- file is applied closes a tenant before it removes anything, so its deletions go on.

alter table hosting.tenants
  add column closed_for text,
  add constraint hosting_tenants_closed_for_check
    check (closed_for is null or (closed_for = 'deletion' and state = 'read_only'));

-- A deletion past its line when this file runs: until now nothing else in the product made a row
-- `read_only`. The policy binds the owner too, so it is lifted for the one statement, within this
-- file's transaction and under the lock the table holds since the change above.
alter table hosting.tenants no force row level security;
update hosting.tenants set closed_for = 'deletion' where state = 'read_only';
alter table hosting.tenants force row level security;

-- For the two functions below alone: no grant. The caller has set `app.tenant_id` to the tenant.
create function tenant_fn.assert_purgeable(p_tenant_id pg_catalog.uuid)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_closed_for pg_catalog.text;
begin
  -- `session_user`: inside a definer function `current_user` is always the owner.
  if pg_catalog.pg_has_role(session_user, current_user, 'MEMBER') then
    return;
  end if;
  select t.closed_for into v_closed_for
    from hosting.tenants t
   where t.tenant_id = p_tenant_id and t.state = 'read_only'
     for share;
  if v_closed_for is distinct from 'deletion' then
    raise exception 'not_closed_for_deletion';
  end if;
end
$fn$;

revoke all on function tenant_fn.assert_purgeable(pg_catalog.uuid) from public;

create or replace function tenant_fn.close_tenant_writes(p_tenant_id pg_catalog.uuid)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null then
    raise exception 'invalid_argument';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('erp:hosting:' || p_tenant_id::pg_catalog.text, 0));
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  insert into hosting.tenants as t (tenant_id, state, closed_for)
  values (p_tenant_id, 'read_only', 'deletion')
  on conflict (tenant_id) do update
    set state = 'read_only', closed_for = 'deletion', changed_at = pg_catalog.now()
    where t.state = 'active';
  get diagnostics v_count = row_count;
  if v_count = 0 then
    perform 1 from hosting.tenants t
      where t.tenant_id = p_tenant_id and t.state = 'read_only' and t.closed_for = 'deletion';
    if not found then
      raise exception 'not_closed_for_deletion';
    end if;
  end if;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count > 0;
end
$fn$;

create or replace function hosting.set_state(
  p_tenant_id pg_catalog.uuid,
  p_state pg_catalog.text,
  p_moved_to pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, hosting, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
begin
  if p_tenant_id is null then
    raise exception 'invalid_argument';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  if p_state is null then
    delete from hosting.tenants t where t.tenant_id = p_tenant_id;
  else
    insert into hosting.tenants as t (tenant_id, state, moved_to, changed_at)
    values (p_tenant_id, p_state, p_moved_to, pg_catalog.now())
    on conflict (tenant_id) do update
      set state = excluded.state, moved_to = excluded.moved_to, closed_for = null,
          changed_at = pg_catalog.now();
  end if;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
end
$fn$;

create or replace function tenant_fn.purge_tenant_batch(
  p_tenant_id pg_catalog.uuid,
  p_table pg_catalog.text,
  p_limit pg_catalog.int4
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_relid pg_catalog.oid;
  v_name pg_catalog.text;
  v_outer pg_catalog.text;
  v_inner pg_catalog.text;
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null then
    raise exception 'invalid_argument';
  end if;
  -- The table (design 2.10): only a table of schema tenant from the catalog, its name compared
  -- as text.
  select c.oid, c.relname::pg_catalog.text into v_relid, v_name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant'
     and c.relname::pg_catalog.text = p_table
     and c.relkind in ('r', 'p')
     and not c.relispartition;
  if v_relid is null then
    raise exception 'invalid_table';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'invalid_limit';
  end if;
  -- The primary key's columns in key order, each quoted.
  select pg_catalog.string_agg(pg_catalog.format('t.%I', a.attname), ', '
           order by pg_catalog.array_position(i.indkey::pg_catalog.int2[], a.attnum)),
         pg_catalog.string_agg(pg_catalog.format('s.%I', a.attname), ', '
           order by pg_catalog.array_position(i.indkey::pg_catalog.int2[], a.attnum))
    into v_outer, v_inner
    from pg_catalog.pg_index i
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
   where i.indrelid = v_relid and i.indisprimary;
  if v_outer is null then
    raise exception 'invalid_table';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  perform tenant_fn.assert_purgeable(p_tenant_id);
  execute pg_catalog.format(
    'delete from tenant.%1$I t where t.tenant_id = $1 and (%2$s) in'
    || ' (select %3$s from tenant.%1$I s where s.tenant_id = $1 limit $2)',
    v_name, v_outer, v_inner)
    using p_tenant_id, p_limit;
  get diagnostics v_count = row_count;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count;
end
$fn$;

create or replace function tenant_fn.purge_tenant(tenant_id pg_catalog.uuid) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  prior pg_catalog.text := coalesce(current_setting('app.tenant_id', true), '');
  pending pg_catalog.text[];
  later pg_catalog.text[];
  name pg_catalog.text;
begin
  select coalesce(array_agg(c.relname::pg_catalog.text order by c.relname), '{}') into pending
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p');
  perform set_config('app.tenant_id', purge_tenant.tenant_id::pg_catalog.text, true);
  perform tenant_fn.assert_purgeable(purge_tenant.tenant_id);
  while coalesce(array_length(pending, 1), 0) > 0 loop
    later := '{}';
    foreach name in array pending loop
      begin
        execute format('delete from tenant.%I t where t.tenant_id = $1', name)
          using purge_tenant.tenant_id;
      exception when foreign_key_violation then
        later := later || name;
      end;
    end loop;
    if coalesce(array_length(later, 1), 0) = coalesce(array_length(pending, 1), 0) then
      raise exception 'purge_tenant: cannot delete from %', later;
    end if;
    pending := later;
  end loop;
  perform set_config('app.tenant_id', prior, true);
end
$fn$;

revoke all on function tenant_fn.close_tenant_writes(pg_catalog.uuid) from public;
revoke all on function hosting.set_state(pg_catalog.uuid, pg_catalog.text, pg_catalog.text) from public;
revoke all on function tenant_fn.purge_tenant_batch(pg_catalog.uuid, pg_catalog.text, pg_catalog.int4)
  from public;
revoke all on function tenant_fn.purge_tenant(pg_catalog.uuid) from public;
grant execute on function
  tenant_fn.close_tenant_writes(pg_catalog.uuid),
  tenant_fn.purge_tenant_batch(pg_catalog.uuid, pg_catalog.text, pg_catalog.int4),
  tenant_fn.purge_tenant(pg_catalog.uuid) to erp_admin;
