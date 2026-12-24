-- The pictures of a website (track TWS1, docs/design/part-45.md section 4; autobuild/SPEC.md Q45.110),
-- each once per site under the SHA-256 of its content. `sizes` lists the stored files:
-- `{ width, fileId, bytes }`. `source` is a short code of where the picture came from.
create table tenant.site_images (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  sha256 text not null,
  width int not null,
  height int not null,
  sizes jsonb not null,
  source text not null,
  source_url text,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint site_images_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_images_sha256_key unique (tenant_id, site_id, sha256),
  constraint site_images_sha256_hex check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint site_images_width_check check (width >= 1),
  constraint site_images_height_check check (height >= 1),
  constraint site_images_sizes_check check (jsonb_typeof(sizes) = 'array'),
  constraint site_images_source_check check (source ~ '^[a-z][a-z_]{0,39}$'),
  constraint site_images_source_url_len check (char_length(source_url) between 1 and 2000)
);
select tenant_fn.protect('tenant.site_images');
