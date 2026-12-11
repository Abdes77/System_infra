-- the index is read by the list view
select id from tenant.record_index where type_id = $1;
