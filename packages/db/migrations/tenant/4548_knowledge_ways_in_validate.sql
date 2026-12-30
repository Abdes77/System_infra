-- Validates the checks 4545 added `not valid` (track TWS11), in a file of its own as 4543: here the
-- scan holds a lock that blocks neither reads nor writes. Last, because it does block them for a
-- moment: the old index on the host goes, now that 4546 and 4547 have built the two in its place.
alter table tenant.knowledge_sources validate constraint knowledge_sources_kind_check;
alter table tenant.knowledge_sources validate constraint knowledge_sources_found_by_check;
alter table tenant.knowledge_items validate constraint knowledge_items_file_page_check;
alter table tenant.knowledge_crawl_pages validate constraint knowledge_crawl_pages_found_size;
alter table tenant.knowledge_crawl_pages validate constraint knowledge_crawl_pages_pictures_size;
drop index tenant.knowledge_sources_host_idx;
