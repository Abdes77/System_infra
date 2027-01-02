-- erp:no-transaction
create index concurrently if not exists records_x_idx on tenant.records (tenant_id, staff_reach.staff_role());
