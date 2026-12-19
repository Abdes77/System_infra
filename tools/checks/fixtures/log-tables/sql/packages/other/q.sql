-- the log is read here
select id from tenant.outbox_v2 where id = $1;
