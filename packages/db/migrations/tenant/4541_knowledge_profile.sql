-- The business profile (track TWS5, docs/design/part-45.md section 6, Q45.502): one row per tenant
-- with what is always asked about a business. `fields` holds per field `{ value, from, url, at }`:
-- the value, where it came from (`website`, `public`, `answer`, `person`), the address it was read
-- at and when. A field a person cleared stays with a null value, so no reading of the web fills it
-- again. Which origin may replace which is decided in code, by the one writer
-- (`saveProfile`, packages/server/src/knowledge/profile.ts).
create table tenant.knowledge_profile (
  tenant_id uuid primary key,
  fields jsonb not null default '{}',
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint knowledge_profile_fields_object check (jsonb_typeof(fields) = 'object'),
  constraint knowledge_profile_fields_size check (octet_length(fields::text) <= 65536),
  constraint knowledge_profile_version_check check (version >= 1)
);
select tenant_fn.protect('tenant.knowledge_profile');
