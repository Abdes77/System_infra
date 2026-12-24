-- Industry playbooks (track TKNW2, docs/design/part-37.md sections 2 (M9) and 3,
-- autobuild/SPEC.md Q37.21): one row per segment (a trade) and version. Staff generate and edit
-- them; a tenant reads the published one only. `status`: `generating` (a generation holds the
-- row until `lease_until`; a lost lease starts again from `brief`), `draft`, `published`,
-- `retired` (published before), `failed` (with its `error_code`). `document` is the playbook,
-- `sources` the pages its research used, `tokens` and `attempts` what its generation cost. The
-- research conversation is never kept. The size checks are backstops. erp_client holds no
-- privilege on the table and reaches it only through `platform_api.knowledge_playbook_published`;
-- erp_admin gets the table verbs through the default privileges of 0001 (staff write it through
-- `authDb('admin')`, as `platform.module_setting_presets`).
create table platform.knowledge_playbooks (
  segment text not null,
  version int not null,
  status text not null,
  origin text not null,
  brief jsonb not null default '{}',
  document jsonb,
  sources jsonb not null default '[]',
  error_code text,
  tokens bigint not null default 0,
  attempts int not null default 0,
  lease_until timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  published_by uuid,
  primary key (segment, version),
  constraint knowledge_playbooks_segment_check check (segment ~ '^[a-z][a-z0-9-]{0,39}$'),
  constraint knowledge_playbooks_version_check check (version >= 1),
  constraint knowledge_playbooks_status_check check (
    status in ('generating', 'draft', 'published', 'retired', 'failed')
  ),
  constraint knowledge_playbooks_origin_check check (origin in ('generated', 'edited')),
  constraint knowledge_playbooks_document_check check (
    (document is not null) = (status in ('draft', 'published', 'retired'))
  ),
  constraint knowledge_playbooks_error_check check (
    (error_code is not null) = (status = 'failed')
  ),
  constraint knowledge_playbooks_error_code_check check (error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint knowledge_playbooks_published_check check (
    published_at is not null or status not in ('published', 'retired')
  ),
  constraint knowledge_playbooks_tokens_check check (tokens >= 0),
  constraint knowledge_playbooks_attempts_check check (attempts >= 0),
  constraint knowledge_playbooks_document_size check (octet_length(document::text) <= 262144),
  constraint knowledge_playbooks_brief_size check (octet_length(brief::text) <= 4096)
);
create unique index knowledge_playbooks_published_idx
  on platform.knowledge_playbooks (segment) where status = 'published';
create unique index knowledge_playbooks_generating_idx
  on platform.knowledge_playbooks (segment) where status = 'generating';
-- The generation runner looks for rows whose lease has run out.
create index knowledge_playbooks_lease_idx
  on platform.knowledge_playbooks (status, lease_until);

-- The published playbook of one segment: its version and document, nothing else (no draft, no
-- brief, no staff id); no row for a segment without one. Published playbooks are platform data of
-- no tenant, read by segment, the same for every caller.
create function platform_api.knowledge_playbook_published(p_segment pg_catalog.text)
returns table (version pg_catalog.int4, document pg_catalog.jsonb)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.version, p.document from platform.knowledge_playbooks p
   where p.segment = p_segment and p.status = 'published'
$fn$;

revoke all on function platform_api.knowledge_playbook_published(pg_catalog.text) from public;
grant execute on function platform_api.knowledge_playbook_published(pg_catalog.text)
  to erp_client, erp_admin;
