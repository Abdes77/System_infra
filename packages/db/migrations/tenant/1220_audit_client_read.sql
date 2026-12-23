-- T12GS03a: the client role reads its own tenant's audit rows (tenancy §1.4, §5.3). Row-level
-- security still binds every read to the tenant set in the transaction; the log stays
-- append-only (no UPDATE, DELETE or TRUNCATE). The parts in tenant_time are read through the parent.
grant select on tenant.audit_log to erp_client;
grant select on tenant.audit_log_v2 to erp_client;
