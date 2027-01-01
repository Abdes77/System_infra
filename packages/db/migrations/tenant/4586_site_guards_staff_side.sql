-- The guards of a website (4502, 4504) know the staff side by either of its roles (docs/contracts/
-- tenancy.md §1.7; track T12H, merge of main 5a021f0f7d). They compared the role that writes with
-- the one login the staff side had. The staff side's background work comes as a second one, which holds the
-- same rights, and in state B of `staff_reach.record` it comes as that one alone. So that role could
-- write a person's yes, which nobody of the staff may, and could neither clear a flagged version nor end
-- a stop.
--
-- Now both functions ask for the role of the tenant's own app: a yes is written by it and by no other;
-- what only staff may do it may not. Nobody but it and the staff side holds a right on these tables,
-- and the owner passes first, as before. They are the functions of 4502 and 4504 word for word but for
-- the three tests. `create or replace` keeps the owner, the grants and the triggers.
create or replace function tenant_fn.sites_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  was_status pg_catalog.text;
  was_code pg_catalog.text;
  was_live pg_catalog.uuid;
  was_previous pg_catalog.uuid;
  live_moved pg_catalog.bool;
  previous_moved pg_catalog.bool;
  live_asked pg_catalog.bool;
  pointer pg_catalog.uuid;
  yes_version pg_catalog.uuid;
  yes_sha256 pg_catalog.text;
  yes_at pg_catalog.timestamptz;
  version_sha256 pg_catalog.text;
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
  end if;
  if tg_op = 'UPDATE' then
    if new.tenant_id is distinct from old.tenant_id or new.id is distinct from old.id then
      raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
    end if;
    was_status := old.status;
    was_code := old.stopped_code;
    was_live := old.live_approval_id;
    was_previous := old.previous_approval_id;
  end if;

  live_moved := new.live_approval_id is not null
    and new.live_approval_id is distinct from was_live;
  previous_moved := new.previous_approval_id is not null
    and new.previous_approval_id is distinct from was_previous;
  -- A pointer moves neither on a stopped site nor in the change that ends the stop.
  if (live_moved or previous_moved) and (new.status = 'stopped' or was_status = 'stopped') then
    raise exception using errcode = '42501', message = 'SITE_STOPPED';
  end if;
  -- Only staff end a stop or change what it says; the database knows who is not staff by the role.
  if was_status = 'stopped' and current_user = 'erp_client'
     and (new.status is distinct from was_status
          or new.stopped_code is distinct from was_code) then
    raise exception using errcode = '42501', message = 'SITE_STAFF_ONLY';
  end if;

  -- The live pointer is asked about again whenever the site becomes live, so that a version
  -- withdrawn or flagged during a pause does not come back.
  live_asked := live_moved
    or (new.live_approval_id is not null
        and new.status = 'live' and was_status is distinct from 'live');
  if not live_asked and not previous_moved then
    return new;
  end if;
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  foreach pointer in array array[
    case when live_asked then new.live_approval_id end,
    case when previous_moved then new.previous_approval_id end
  ] loop
    continue when pointer is null;
    -- The site's row is locked by this update; approvals and flags lock it before they are written
    -- (4504, 4508), so what is read here is all there is.
    select a.version_id, a.sha256, a.at into yes_version, yes_sha256, yes_at
      from tenant.site_approvals a
     where a.tenant_id = new.tenant_id and a.site_id = new.id and a.id = pointer
       and a.decision = 'yes' and a.purpose in ('go_live', 'test');
    if not found then
      raise exception using errcode = '42501', message = 'SITE_NO_YES';
    end if;
    select v.sha256 into version_sha256
      from tenant.site_versions v
     where v.tenant_id = new.tenant_id and v.site_id = new.id and v.id = yes_version;
    if not found or version_sha256 is distinct from yes_sha256 then
      raise exception using errcode = '42501', message = 'SITE_NO_YES';
    end if;
    -- A row that is as late as another counts as later: a tie refuses, never allows.
    if exists (
      select from tenant.site_approvals w
       where w.tenant_id = new.tenant_id and w.version_id = yes_version
         and w.decision = 'withdrawn' and w.at >= yes_at
    ) then
      raise exception using errcode = '42501', message = 'SITE_NO_YES';
    end if;
    if exists (
      select from tenant.site_flags f
       where f.tenant_id = new.tenant_id and f.version_id = yes_version
         and not exists (
           select from tenant.site_approvals c
            where c.tenant_id = new.tenant_id and c.site_id = new.id
              and c.version_id = yes_version
              and c.decision = 'staff_cleared' and c.at > f.at
         )
    ) then
      raise exception using errcode = '42501', message = 'SITE_FLAGGED';
    end if;
  end loop;
  return new;
end
$fn$;

create or replace function tenant_fn.site_approvals_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  live pg_catalog.uuid;
  version_sha256 pg_catalog.text;
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op <> 'INSERT' then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
  end if;
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  -- The site's row first: decisions, flags and changes of the site's pointers stand in one order.
  -- `no key`: it excludes all of those and itself, but not the key share that the foreign key of a
  -- version just saved holds, else two people who each save and decide would wait for each other.
  select s.live_approval_id into live
    from tenant.sites s
   where s.tenant_id = new.tenant_id and s.id = new.site_id
     for no key update;
  if not found then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  -- `skip locked`: a version that is being deleted counts as gone. Waiting for its deletion while
  -- holding the site could end in a deadlock.
  select v.sha256 into version_sha256
    from tenant.site_versions v
   where v.tenant_id = new.tenant_id and v.site_id = new.site_id and v.id = new.version_id
     for key share skip locked;
  if not found then
    raise exception using errcode = '42501', message = 'SITE_NO_YES';
  end if;
  if new.decision = 'yes' then
    -- Exactly the content that was shown, and only in the tenant's own app: never by staff.
    if new.sha256 is distinct from version_sha256 or current_user <> 'erp_client' then
      raise exception using errcode = '42501', message = 'SITE_NO_YES';
    end if;
  elsif new.decision = 'staff_cleared' then
    if current_user = 'erp_client' then
      raise exception using errcode = '42501', message = 'SITE_STAFF_ONLY';
    end if;
  elsif new.decision = 'withdrawn' then
    if exists (
      select from tenant.site_approvals a
       where a.tenant_id = new.tenant_id and a.id = live and a.version_id = new.version_id
    ) then
      raise exception using errcode = '42501', message = 'SITE_VERSION_LIVE';
    end if;
  end if;
  -- Later than everything decided or flagged before, whatever was sent and whatever the clock says.
  new.at := greatest(
    clock_timestamp(),
    (select max(a.at) from tenant.site_approvals a
      where a.tenant_id = new.tenant_id and a.site_id = new.site_id)
      + '1 microsecond'::pg_catalog.interval,
    (select max(f.at) from tenant.site_flags f
      where f.tenant_id = new.tenant_id and f.site_id = new.site_id)
      + '1 microsecond'::pg_catalog.interval
  );
  return new;
end
$fn$;
