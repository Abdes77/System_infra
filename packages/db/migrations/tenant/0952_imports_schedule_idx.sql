-- erp:no-transaction
-- The last runs of one scheduled import (docs/design/part-09.md §3.4). `tenant.imports` exists and
-- holds rows, so the index is built concurrently, outside a transaction.
create index concurrently if not exists imports_schedule_idx on tenant.imports (tenant_id, schedule_id, created_at desc) where schedule_id is not null;
