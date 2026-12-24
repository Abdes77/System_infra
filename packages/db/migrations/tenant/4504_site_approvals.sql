-- What people decided about a version (track TWS1, docs/design/part-45.md section 4; autobuild/SPEC.md
-- Q45.103): a yes for exactly its content (`sha256`), a feedback, a withdrawal, or the clearing of
-- a flagged version by staff. Rows are only added; the order of `at` is the order of the decisions.
-- `user_id` is the person of a yes, and of the other decisions when there is one.
create table tenant.site_approvals (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  version_id uuid not null,
  sha256 text,
  decision text not null,
  purpose text,
  feedback text,
  user_id uuid,
  at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint site_approvals_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_approvals_version_fkey
    foreign key (tenant_id, version_id) references tenant.site_versions (tenant_id, id),
  constraint site_approvals_decision_check
    check (decision in ('yes', 'feedback', 'withdrawn', 'staff_cleared')),
  constraint site_approvals_purpose_check check (purpose in ('go_live', 'test')),
  constraint site_approvals_sha256_hex check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint site_approvals_feedback_len check (char_length(feedback) between 1 and 4000),
  constraint site_approvals_yes_purpose check ((decision = 'yes') = (purpose is not null)),
  constraint site_approvals_yes_sha256 check ((decision = 'yes') = (sha256 is not null)),
  constraint site_approvals_yes_user check (decision <> 'yes' or user_id is not null),
  constraint site_approvals_feedback_text
    check ((decision = 'feedback') = (feedback is not null))
);
create index site_approvals_site_idx on tenant.site_approvals (tenant_id, site_id, at);
create index site_approvals_version_idx on tenant.site_approvals (tenant_id, version_id, at);
select tenant_fn.protect('tenant.site_approvals');

-- The rules all these triggers share stand in 4502.
create function tenant_fn.site_approvals_guard() returns trigger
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
    -- Exactly the content that was shown, and never by staff.
    if new.sha256 is distinct from version_sha256 or current_user = 'erp_admin' then
      raise exception using errcode = '42501', message = 'SITE_NO_YES';
    end if;
  elsif new.decision = 'staff_cleared' then
    if current_user <> 'erp_admin' then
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
create trigger site_approvals_guard before insert or update or delete on tenant.site_approvals
  for each row execute function tenant_fn.site_approvals_guard();
