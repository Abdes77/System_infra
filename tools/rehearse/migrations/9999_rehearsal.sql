-- The rehearsal migration of `pnpm rehearse:upgrade` (tools/rehearse/upgrade.mjs): one additive,
-- nullable column without a default on the busiest tenant table, applied while the rehearsal's
-- load reads and writes records. It never belongs in packages/db/migrations; `pnpm db:migrate
-- --extra tenant=<this file>` applies it to the rehearsal database only. `tenant.records_v2` (the split
-- record table) gets the same column, so build B's schema is the same in both layouts.
alter table tenant.records add column if not exists rehearsal_note text;
alter table tenant.records_v2 add column if not exists rehearsal_note text;
