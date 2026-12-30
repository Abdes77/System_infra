-- The templates of checklists (docs/design/part-50.md section 4, track TPREP1): one row per
-- checklist a company can start, written by its own admins or taken over from an origin of ours.
-- The content stands in the versions (5001). `origin_key` is null for a template of the company's
-- own, else `neutral.<key>`, `pack.<pack>.<key>` or `<module>.<key>`: unique per tenant, so of
-- several that write the same origin at once one row stays. `type_ids`: the record types it is
-- offered for (none: everywhere). `changed_at`: when the company first published a version of its
-- own; from then on no newer version of the origin replaces it.
-- `live_version_id` has no foreign key: the versions refer to their template, and two tables that
-- refer to each other could not be emptied one after the other (tenant_fn.purge_order).
create table tenant.checklist_templates (
  tenant_id uuid not null,
  id uuid not null,
  name jsonb not null,
  type_ids uuid[] not null default '{}',
  class_keys text[] not null default '{}',
  live_version_id uuid,
  origin_key text,
  origin_sha256 text,
  changed_at timestamptz,
  archived_at timestamptz,
  version int not null default 1,
  primary key (tenant_id, id),
  constraint checklist_templates_name_object check (jsonb_typeof(name) = 'object'),
  constraint checklist_templates_name_size check (octet_length(name::text) <= 65536),
  constraint checklist_templates_origin_key_len check (char_length(origin_key) between 1 and 200),
  constraint checklist_templates_origin_sha256_check check (origin_sha256 ~ '^[0-9a-f]{64}$'),
  constraint checklist_templates_version_min check (version >= 1)
);
create unique index checklist_templates_origin_key on tenant.checklist_templates (tenant_id, origin_key)
  where origin_key is not null;
select tenant_fn.protect('tenant.checklist_templates');
