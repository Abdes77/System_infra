# TSI1S04 · Units

## Outcome

Each tenant has one row per case unit and version in `tenant.automation_units`: how often it ran, failed and touched a limit, and its finished figures. No text, no personal data.
A restore leaves the rows alone; another tenant can never see them.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md section C
- docs/HOWTO.md, "Add a tenant table" and "Add a migration"
- packages/db/migrations/tenant/0824_workflow_usage.sql and 3702_knowledge_crawl_pages.sql (the model); packages/db/src/schema/tenant.ts lines 777 to 792
- packages/db/src/tenant-tables.ts lines 90 to 200; packages/db/test/tenant-rows.ts lines 1 to 60 and 687 to 697; packages/db/test/tenant-tables.test.ts; packages/db/test/knowledge-tables.test.ts (the model of the test)

## Owns

- packages/db/migrations/tenant/4402_automation_units.sql
- packages/db/src/: `schema/tenant.ts` (the table), `tenant-tables.ts` (one entry `keep` with its reason in a comment)
- packages/db/test/: `automation-units-table.test.ts`, the factory in `tenant-rows.ts`, one line `SELECT, INSERT, UPDATE, DELETE on tenant.automation_units` in `client-role.extras.json`, the count in `tenant-tables.test.ts`

## Do not change

- packages/db/migrations/platform/4400_automations.sql, 4401_automation_api.sql, packages/server/test/automations/**, packages/automations/**

## Interfaces

- As section C of the contract. The grants to `erp_client` and `erp_admin` follow what the newest tenant migrations do (look at 4630_assistant_files.sql).
- `number` ≥ 1 is a check: what the base of a process does (number 0) is never recorded.
- The factory gives `key` `k1.unit`, a fresh `unit`, `number` 1, zero trial.

## Done when

- `pnpm db:migrate` succeeds twice; `pnpm exec vitest run packages/db/test/automation-units-table.test.ts` passes: every check refuses a bad row (unit of 0 and 121 characters, number 0, an arm with the zero trial, a third quiet reason, negative counts), `last_run` may be null, the unique rule for arms, two rows of one unit with different numbers, the row is invisible and unwritable for another tenant and without a tenant set
- `node autobuild/steps/tsi1-checks.mjs tests packages/db/test/automation-units-table.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/contract/sql-isolation.test.ts packages/db/test/contract/rls-catalog.test.ts` passes, the two frozen files unchanged; the whole of `packages/db`, `packages/server-admin/test/restore` and `packages/server-admin/test/export-delete` **(gate)**
- `node autobuild/steps/tsi1-checks.mjs split packages/db/test/automation-units-table.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0 **(gate)**
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

Judge the primary key and the unique rule against docs/design/part-44.md lines 471 and 678 to 684 ("Which version a unit gets"; a tenant that moves has two rows): can TSI3 work on it without a changed migration? Do the indexes serve a tenant with
a million rows for: the rows of one UTC day of one key, the newest row of one unit, the days of the rows written in the last 15 days, the rows older than 180 days? What is missing goes into 4402 itself (common rules, "An applied migration that has to change").

## Out of scope

- Writing rows (S06), deleting old ones (S07).
