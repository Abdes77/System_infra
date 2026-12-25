-- The pictures of the business (track TWS5, docs/design/part-45.md section 6, Q45.502): what a
-- picture is and where its file lies, never the file itself. `object_key` names the stored file,
-- `sha256` (lower-case hex) is the hash of its bytes: a tenant has each picture once. `page_url` is
-- the page it was found on, null for an uploaded file. `role` says what it is used for (`logo` is
-- the one word known here), `hidden` keeps a picture from every reader.
create table tenant.knowledge_images (
  tenant_id uuid not null,
  id uuid not null,
  source text not null,
  page_url text,
  object_key text not null,
  sha256 text not null,
  width int not null,
  height int not null,
  role text not null,
  alt text,
  hidden boolean not null default false,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (tenant_id, id),
  constraint knowledge_images_source_check check (source in ('website', 'file')),
  constraint knowledge_images_page_url_len check (char_length(page_url) <= 300),
  constraint knowledge_images_object_key_len check (char_length(object_key) between 1 and 300),
  constraint knowledge_images_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint knowledge_images_width_check check (width between 1 and 20000),
  constraint knowledge_images_height_check check (height between 1 and 20000),
  constraint knowledge_images_role_check check (role ~ '^[a-z][a-z_]{0,31}$'),
  constraint knowledge_images_alt_len check (char_length(alt) <= 300),
  constraint knowledge_images_version_check check (version >= 1)
);
create unique index knowledge_images_sha256_idx on tenant.knowledge_images (tenant_id, sha256);
select tenant_fn.protect('tenant.knowledge_images');
