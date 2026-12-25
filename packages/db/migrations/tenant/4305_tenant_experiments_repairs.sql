-- Repairs of 4301 after an independent review (track TAB1, step TAB1S08c). The same for the tests of
-- the platform: 4304.

-- Nobody but the owner of the table deletes a test. A program that could delete a started test could
-- insert it again with the same id and other content, past the guard below.
-- Deleting a tenant (`tenant_fn.purge_tenant`) and restoring one (`tenant_fn.restore_swap`) run as
-- the owner.
revoke delete on tenant.experiments from erp_client, erp_admin;

-- As before (4301), and also: the id of a started test stays, because its units and events name the
-- test by id only, and a test that ended stays ended.
create or replace function tenant_fn.experiments_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if old.started_at is null then
    return new;
  end if;
  if new.id is distinct from old.id
    or new.kind is distinct from old.kind
    or new.subject is distinct from old.subject
    or new.goals is distinct from old.goals
    or new.key is distinct from old.key
    or new.started_at is distinct from old.started_at
    or (
      select jsonb_agg(
               case jsonb_typeof(v.item)
                 when 'object' then v.item - 'droppedAt' - 'dropCode'
                 else v.item
               end
               order by v.place)
        from jsonb_array_elements(
               case jsonb_typeof(new.versions) when 'array' then new.versions end
             ) with ordinality v(item, place)
    ) is distinct from (
      select jsonb_agg(
               case jsonb_typeof(v.item)
                 when 'object' then v.item - 'droppedAt' - 'dropCode'
                 else v.item
               end
               order by v.place)
        from jsonb_array_elements(
               case jsonb_typeof(old.versions) when 'array' then old.versions end
             ) with ordinality v(item, place)
    )
  then
    raise exception 'test % has started: what it tests cannot be changed', old.id
      using errcode = 'restrict_violation';
  end if;
  if old.state = 'ended' and new.state is distinct from old.state then
    raise exception 'test % has ended: it does not begin again', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$fn$;
