-- Websites (track TWS1, docs/design/part-45.md section 4; autobuild/SPEC.md Q45.102, Q45.103): one
-- row per website of the tenant. What visitors see is the version of the approval that
-- `live_approval_id` names; `previous_approval_id` is the one "back" returns to. Neither pointer has
-- a foreign key (sites and approvals would name each other): `tenant_fn.sites_guard` checks them.
create table tenant.sites (
  tenant_id uuid not null,
  id uuid not null,
  name text not null,
  status text not null default 'new',
  live_approval_id uuid,
  previous_approval_id uuid,
  stopped_code text,
  rev int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (tenant_id, id),
  constraint sites_name_len check (char_length(name) between 1 and 120),
  constraint sites_status_check check (status in ('new', 'live', 'paused', 'stopped')),
  constraint sites_live_approval check (status <> 'live' or live_approval_id is not null),
  constraint sites_stopped_code_set check ((status = 'stopped') = (stopped_code is not null)),
  constraint sites_stopped_code_check check (stopped_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint sites_rev_check check (rev >= 1)
);
select tenant_fn.protect('tenant.sites');

-- The yes, kept by the database itself: no version goes online without a person's yes for exactly
-- its content, whatever the server or somebody who holds the role of the app sends.
--
-- For all the triggers of the websites (here, 4503, 4504, 4508):
-- * `security invoker`: `current_user` is the role that writes. `erp_migrator` passes first, because
--   `tenant_fn.purge_tenant` runs as it and deletes a closed account whole.
-- * Every refusal has SQLSTATE 42501 and one stable word as its message; the server reads the word.
--   42501, because a trigger before a row runs before row security is asked, and a row of another
--   tenant has to be refused with that code (docs/contracts/tenancy.md 2.4). A row or a parent that
--   is not visible is refused too, never passed as a null.
-- * Only in a read committed transaction. Under repeatable read or serializable the snapshot is
--   older than the wait for the lock on the site's row, and a withdrawal or a flag that was
--   committed meanwhile would not be seen.
create function tenant_fn.sites_guard() returns trigger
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
  -- Only staff end a stop or change what it says; the database knows them by their role.
  if was_status = 'stopped' and current_user <> 'erp_admin'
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
create trigger sites_guard before insert or update or delete on tenant.sites
  for each row execute function tenant_fn.sites_guard();
