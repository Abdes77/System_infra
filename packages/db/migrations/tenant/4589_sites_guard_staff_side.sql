-- The guard of the websites, with the rules of 4509 and for either role of the staff side (docs/contracts/
-- tenancy.md §1.7; track T12H, merge of main 9751f78ce8). 4509 made `tenant_fn.sites_guard` again with
-- three rules more and compares the role that writes with `erp_admin`. 4586 had made it for both staff
-- roles, without those rules. On a new database 4586 runs last and the three rules were gone; on a
-- database that had 4586 already 4509 took `erp_ops` for the tenant's own app, which may put a website
-- online and may not end a stop.
--
-- So the function is that of 4509 word for word but for its two tests of the role, which ask for the role
-- of the tenant's own app, as 4586 does: the guard runs with the rights of whoever writes, who may not ask
-- `staff_reach.staff_role()`, and in state A two roles are staff. The other function of 4509,
-- `site_versions_guard`, names no role, and `site_approvals_guard` is made by 4586 last in either order.
-- `create or replace` keeps the owner, the grants and the triggers.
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

  -- Staff end a stop in the pause; a site that was never live may also be `new` again.
  if was_status = 'stopped' and new.status = 'new' and was_live is not null then
    raise exception using errcode = '42501', message = 'SITE_PERSON_ONLY';
  end if;
  if was_live is not null and new.live_approval_id is null then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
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
       and a.decision = 'yes' and a.purpose = 'go_live';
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
  -- All that comes here puts a version online or keeps one for "back": a person of the company does
  -- that, never staff.
  if current_user <> 'erp_client' then
    raise exception using errcode = '42501', message = 'SITE_PERSON_ONLY';
  end if;
  return new;
end
$fn$;
