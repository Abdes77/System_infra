-- Knowledge base (track TKNW, docs/design/part-37.md section 3): one row per website the tenant
-- lets the crawl read. `url` is the start page, `host` its host in lower case as entered (one
-- source per host). `last_error_code` holds crawl errors only; extraction problems stay on the
-- page (`knowledge_crawl_pages.error_code`).
create table tenant.knowledge_sources (
  tenant_id uuid not null,
  id uuid not null,
  kind text not null default 'website',
  url text not null,
  host text not null,
  status text not null default 'idle',
  crawl_started_at timestamptz,
  last_crawl_at timestamptz,
  last_error_code text,
  pages_found int not null default 0,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (tenant_id, id),
  constraint knowledge_sources_kind_check check (kind in ('website')),
  constraint knowledge_sources_url_https check (url like 'https://%'),
  constraint knowledge_sources_url_len check (char_length(url) between 1 and 300),
  constraint knowledge_sources_host_lower check (host = lower(host)),
  constraint knowledge_sources_host_len check (char_length(host) between 1 and 253),
  constraint knowledge_sources_status_check
    check (status in ('idle', 'queued', 'crawling', 'ready', 'failed')),
  constraint knowledge_sources_error_len check (char_length(last_error_code) <= 64),
  constraint knowledge_sources_pages_found_check check (pages_found >= 0)
);
create unique index knowledge_sources_host_idx on tenant.knowledge_sources (tenant_id, host);
select tenant_fn.protect('tenant.knowledge_sources');
