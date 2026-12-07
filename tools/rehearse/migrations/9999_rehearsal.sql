-- The rehearsal migration of `pnpm rehearse:upgrade` (tools/rehearse/upgrade.mjs): one additive,
-- nullable column without a default on the busiest tenant table, applied while the rehearsal's
-- load reads and writes records. It never belongs in packages/db/migrations; `pnpm db:migrate
-- --extra tenant=<this file>` applies it to the rehearsal database only.
alter table tenant.records add column if not exists rehearsal_note text;
