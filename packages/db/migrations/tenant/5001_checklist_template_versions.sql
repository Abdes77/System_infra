-- The versions of a checklist template (docs/design/part-50.md section 4, track TPREP1). A row
-- without `published_at` is the one draft of its template; publishing gives it a number, the
-- SHA-256 of its document and the time, all at once. A checklist pins the version it was started
-- from, so a published version never changes and never goes: the trigger below refuses it.
-- `doc` is at most 200 kB in its canonical text (packages/preparation); the text of a `jsonb` has a
-- space more after each colon and comma, so the check here allows twice as much.
create table tenant.checklist_template_versions (
  tenant_id uuid not null,
  id uuid not null,
  template_id uuid not null,
  number int,
  doc jsonb not null,
  sha256 text,
  published_at timestamptz,
  published_by uuid,
  primary key (tenant_id, id),
  constraint checklist_template_versions_template_fkey
    foreign key (tenant_id, template_id) references tenant.checklist_templates (tenant_id, id),
  constraint checklist_template_versions_number_min check (number >= 1),
  constraint checklist_template_versions_doc_object check (jsonb_typeof(doc) = 'object'),
  constraint checklist_template_versions_doc_size check (octet_length(doc::text) <= 409600),
  constraint checklist_template_versions_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  -- `published_by` may be null on a published one: written by the code of a module.
  constraint checklist_template_versions_published_check check (
    (published_at is null) = (number is null) and (published_at is null) = (sha256 is null)
    and (published_by is null or published_at is not null))
);
create unique index checklist_template_versions_number_key
  on tenant.checklist_template_versions (tenant_id, template_id, number);
create unique index checklist_template_versions_draft_key
  on tenant.checklist_template_versions (tenant_id, template_id) where published_at is null;
select tenant_fn.protect('tenant.checklist_template_versions');

-- The guard of a published version: no change and no removal, by either app role, under no setting.
-- `security invoker`, so `current_user` is the role that writes. The owner (`erp_migrator`) passes:
-- tenant_fn.restore_swap and tenant_fn.purge_tenant write and delete these rows as every other
-- table's. The queries behind `on delete cascade` and `set null` of a foreign key run as the owner
-- too and would pass, so no foreign key of these tables has either (1510 says the same).
-- A refusal is SQLSTATE P0001 with the code as the whole message, here and in 5002 and 5004. An
-- update that gives a row another tenant is 42501, the code of row security: it compares the two rows
-- only, because the statement itself can change the setting `app.tenant_id` (1515).
create function tenant_fn.checklist_version_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.tenant_id is distinct from old.tenant_id then
    raise exception 'a row of % stays with its tenant', tg_table_name using errcode = '42501';
  end if;
  if old.published_at is not null then
    raise exception 'CHECKLIST_VERSION_PUBLISHED';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$fn$;
create trigger checklist_template_versions_guard
  before update or delete on tenant.checklist_template_versions
  for each row execute function tenant_fn.checklist_version_guard();
