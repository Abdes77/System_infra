-- Playbook overrides (track TKNW2, docs/design/part-37.md section 3, autobuild/SPEC.md Q37.21):
-- the tenant's own list for one section of the industry playbook, one row per section, which
-- replaces that section of the published playbook. `sources` is never replaced. The tenant's
-- segment is not stored here: it is the inbox setting `playbook.trade`. `base_version` is the
-- published version (platform migration 3711) the override was written against, null when there
-- was none. The size check is a backstop. Existing tenants get an empty table; nothing is
-- converted. The default grants of 0001 apply (both roles, all verbs).
create table tenant.knowledge_playbook_overrides (
  tenant_id uuid not null,
  section text not null,
  content jsonb not null,
  base_version int,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, section),
  constraint knowledge_playbook_overrides_section_check check (
    section in ('commonJobs', 'customerLanguage', 'urgencySignals', 'qualificationQuestions',
                'objections', 'seasonalPatterns', 'priceNorms', 'permitsAndRegulations',
                'vocabulary')
  ),
  constraint knowledge_playbook_overrides_content_check check (jsonb_typeof(content) = 'array'),
  constraint knowledge_playbook_overrides_content_size check (
    octet_length(content::text) <= 65536
  ),
  constraint knowledge_playbook_overrides_base_version_check check (base_version >= 1),
  constraint knowledge_playbook_overrides_version_check check (version >= 1)
);
select tenant_fn.protect('tenant.knowledge_playbook_overrides');
