-- Validates the two checks 4540 added `not valid` (track TWS5). A file of its own because each
-- file is one transaction: here the scan holds a lock that blocks neither reads nor writes,
-- inside 4540 it would run under that file's exclusive lock.
alter table tenant.knowledge_items validate constraint knowledge_items_audience_check;
alter table tenant.knowledge_items validate constraint knowledge_items_origin_check;
