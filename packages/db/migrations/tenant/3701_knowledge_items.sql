-- Knowledge base (track TKNW, docs/design/part-37.md section 3 and M3): the facts of the
-- tenant's business, module rows and not records. `source_id` is null for manual and imported
-- facts; a website fact carries its source, the quote it rests on and its stable `key`.
-- `edited_by` is set when a person edits or archives a fact; a crawl never changes such a fact.
-- `search` is the full-text vector over title and content (`simple` configuration). The cap of
-- 500 active facts per tenant is kept in code.
create table tenant.knowledge_items (
  tenant_id uuid not null,
  id uuid not null,
  source_id uuid,
  origin text not null,
  category text not null,
  title text not null,
  content text not null,
  quote text,
  page_url text,
  key text,
  pinned boolean not null default false,
  archived_at timestamptz,
  edited_by uuid,
  position int not null default 0,
  search tsvector generated always as (to_tsvector('simple', title || ' ' || content)) stored,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (tenant_id, id),
  constraint knowledge_items_origin_check check (origin in ('manual', 'website', 'import')),
  constraint knowledge_items_category_check check (category in ('services', 'service_area',
    'hours', 'licenses', 'warranties', 'financing', 'team', 'brands', 'reviews',
    'differentiators', 'pricing', 'policies', 'faq', 'other')),
  constraint knowledge_items_title_len check (char_length(title) between 1 and 200),
  constraint knowledge_items_content_len check (char_length(content) between 1 and 4000),
  constraint knowledge_items_quote_len check (char_length(quote) <= 500),
  constraint knowledge_items_page_url_len check (char_length(page_url) <= 300),
  constraint knowledge_items_key_len check (char_length(key) <= 160),
  constraint knowledge_items_website_check
    check (origin <> 'website' or (source_id is not null and quote is not null and key is not null))
);
create index knowledge_items_search_idx on tenant.knowledge_items using gin (search);
create index knowledge_items_category_idx on tenant.knowledge_items
  (tenant_id, category, position) where archived_at is null;
create unique index knowledge_items_key_idx on tenant.knowledge_items
  (tenant_id, source_id, key) where key is not null;
select tenant_fn.protect('tenant.knowledge_items');
