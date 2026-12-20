-- Knowledge base (track TKNW, docs/design/part-37.md section 3): the crawl's frontier and the
-- state of each page of a source. `url_hash` is the sha256 (lower-case hex) of `pageKey(url)`.
-- `content_hash` is the hash of the page text last read: a fresh hash that differs, or a null
-- one, means the page changed; the extraction clears it when the facts of that text could not be
-- stored, so the next crawl reads the page again. `error_code` holds a crawl code (such as
-- `http_error`) or an extraction code (such as `knowledge_extract_failed`).
create table tenant.knowledge_crawl_pages (
  tenant_id uuid not null,
  source_id uuid not null,
  url_hash text not null,
  url text not null,
  state text not null default 'queued',
  depth smallint not null default 0,
  fetched_at timestamptz,
  content_hash text,
  error_code text,
  primary key (tenant_id, source_id, url_hash),
  constraint knowledge_crawl_pages_url_hash_check check (url_hash ~ '^[0-9a-f]{64}$'),
  constraint knowledge_crawl_pages_url_len check (char_length(url) between 1 and 300),
  constraint knowledge_crawl_pages_state_check
    check (state in ('queued', 'read', 'unchanged', 'disallowed', 'off_site', 'failed')),
  constraint knowledge_crawl_pages_depth_check check (depth between 0 and 3),
  constraint knowledge_crawl_pages_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'),
  constraint knowledge_crawl_pages_error_len check (char_length(error_code) <= 64)
);
create index knowledge_crawl_pages_state_idx on tenant.knowledge_crawl_pages
  (tenant_id, source_id, state);
select tenant_fn.protect('tenant.knowledge_crawl_pages');
