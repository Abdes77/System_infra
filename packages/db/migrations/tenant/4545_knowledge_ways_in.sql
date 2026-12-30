-- Facts from other sources than the own website (track TWS11, docs/design/part-45.md, Q45.1106,
-- Q45.1107, Q45.1112). Additive: every column is null, so app code that does not know them goes on
-- writing. The checks are `not valid`: every new row is checked, no old row is read, so the lock of
-- this file is held for a moment only. 4548 validates them.
-- A source may be one public page (`public_page`) beside the website. `confirmed_at` and
-- `confirmed_by`: when, and who said, that it is the business's own; `found_by`: who proposed it
-- (its website, the tenant, a search); `declined_at`: when the tenant said that it is not theirs.
-- The unique index on the host becomes one per kind: 4546 and 4547 build them, 4548 drops the old.
alter table tenant.knowledge_sources
  add column confirmed_at timestamptz,
  add column confirmed_by uuid,
  add column found_by text,
  add column declined_at timestamptz;
alter table tenant.knowledge_sources drop constraint knowledge_sources_kind_check;
alter table tenant.knowledge_sources add constraint knowledge_sources_kind_check
  check (kind in ('website', 'public_page')) not valid;
alter table tenant.knowledge_sources add constraint knowledge_sources_found_by_check
  check (found_by in ('website', 'tenant', 'search')) not valid;

-- The file of a fact and the page in it, counted from 1 (written for TWS16).
alter table tenant.knowledge_items
  add column file_id uuid,
  add column file_page int;
alter table tenant.knowledge_items add constraint knowledge_items_file_page_check
  check (file_page >= 1) not valid;

-- What a page gives for the business profile, its candidate pictures and what became of them, and
-- the facts of the source it states now.
alter table tenant.knowledge_crawl_pages
  add column found jsonb,
  add column pictures jsonb,
  add column says uuid[];
alter table tenant.knowledge_crawl_pages add constraint knowledge_crawl_pages_found_size
  check (octet_length(found::text) <= 65536) not valid;
alter table tenant.knowledge_crawl_pages add constraint knowledge_crawl_pages_pictures_size
  check (octet_length(pictures::text) <= 32768) not valid;
