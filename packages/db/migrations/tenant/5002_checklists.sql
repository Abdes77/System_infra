-- The checklists themselves (docs/design/part-50.md section 4, track TPREP1): one row per checklist
-- that was started, with the template version it is made of. On which records it hangs is 5003, the
-- answers are 5004 to 5006. No answer, note or name of a record stands here.
--
-- `version` is the one counter of a checklist: every save that changes anything raises it by one,
-- and an answer that is new or changed takes that number as its own `version` (5004). A tenant
-- restore gives it a number above all the company ever had here (packages/server-admin/src/restore/
-- versions.ts), so an answer given after the restore never gets a number an old device can hold.
create table tenant.checklists (
  tenant_id uuid not null,
  id uuid not null,
  template_version_id uuid not null,
  title text not null,
  state text not null default 'draft',
  filler_id uuid,
  completed_by uuid,
  completed_at timestamptz,
  locked_at timestamptz,
  locked_by_type uuid,
  locked_by_id uuid,
  report_file_id uuid,
  version int not null default 1,
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint checklists_template_version_fkey foreign key (tenant_id, template_version_id)
    references tenant.checklist_template_versions (tenant_id, id),
  constraint checklists_title_len check (char_length(title) between 1 and 200),
  constraint checklists_state_check check (state in ('draft', 'complete')),
  -- `completed_by` may be null on a complete one: completed through a link.
  constraint checklists_completed_check check (
    (state = 'complete') = (completed_at is not null)
    and (completed_by is null or completed_at is not null)),
  constraint checklists_locked_check check (
    (locked_at is null) = (locked_by_type is null) and (locked_at is null) = (locked_by_id is null)
    and (locked_at is null or state = 'complete')),
  -- The stored report is that of a locked checklist; the others are rows of 5008.
  constraint checklists_report_check check (report_file_id is null or locked_at is not null),
  constraint checklists_version_min check (version >= 1)
);
create index checklists_template_version_idx on tenant.checklists (tenant_id, template_version_id);
select tenant_fn.protect('tenant.checklists');

-- The guard of a locked checklist. Of such a row nothing changes and it does not go, but for:
--   - the owner (`erp_migrator`): tenant_fn.restore_swap and tenant_fn.purge_tenant (see 5001);
--   - a removal: `erp.checklist_removal` = `on`, set with set_config(..., true) for its transaction
--     by packages/server/src/checklists/erase.ts alone. It lets a row go and never lets one change;
--   - `report_file_id`, once from null to a value, and nothing else with it;
--   - the version raise of a tenant restore, which comes after the swap as `erp_admin`: `version`
--     goes up, and nothing else with it.
-- The rows are compared as text of their JSON, so 1.0 written as 1.00 is a change too.
create function tenant_fn.checklist_lock_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_old pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.locked_at is not null
       and coalesce(current_setting('erp.checklist_removal', true), '') <> 'on' then
      raise exception 'CHECKLIST_LOCKED';
    end if;
    return old;
  end if;
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'a row of % stays with its tenant', tg_table_name using errcode = '42501';
  end if;
  if old.locked_at is null then
    return new;
  end if;
  v_old := to_jsonb(old);
  v_new := to_jsonb(new);
  if old.report_file_id is null and new.report_file_id is not null
     and (v_new - 'report_file_id')::pg_catalog.text
         = (v_old - 'report_file_id')::pg_catalog.text then
    return new;
  end if;
  if current_user = 'erp_admin' and new.version > old.version
     and (v_new - 'version')::pg_catalog.text = (v_old - 'version')::pg_catalog.text then
    return new;
  end if;
  raise exception 'CHECKLIST_LOCKED';
end
$fn$;
create trigger checklists_guard before update or delete on tenant.checklists
  for each row execute function tenant_fn.checklist_lock_guard();
