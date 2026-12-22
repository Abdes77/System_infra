# TADVS02A · [free] The database: a run may be started by an event

- Mark: free. `tenant.workflow_runs` is in `main`; nothing of advertising is touched.
- Requirements: Q41.2007. Print it: `node autobuild/steps/tadv-checks.mjs req Q41.2007`

## Outcome

`tenant.workflow_runs` takes rows with `trigger_kind = 'event'`, and a large table gets there without stopping anybody who writes.

## Read

- autobuild/steps/TADV-contract.md
- packages/db/migrations/tenant/0820_workflow_runs.sql lines 15 to 62; 3723_schedule_connector_calls_source.sql (the form)
- packages/db/src/schema/tenant.ts lines 478 to 532
- packages/db/test/workflow-tables.test.ts lines 1 to 130
- packages/db/src/migrate.ts lines 1 to 60 (`lock_timeout`, retries); packages/db/test/dated/scratch.ts and
  `createFromScratchTemplate` of packages/db/src/testing.ts (a scratch database)
- docs/HOWTO.md, "Add a migration"

## Owns

- packages/db/migrations/tenant/4190_workflow_event_trigger.sql, 4191_workflow_event_trigger_valid.sql
- packages/db/src/schema/tenant.ts (the one check), packages/db/test/workflow-tables.test.ts (added cases)
- packages/db/test/workflow-event-trigger-migration.test.ts

## Do not change

- 0820 and every other applied file. The columns of the table: the event's topic is in the workflow's body, its id in the trigger
  key.

## Interfaces and what is settled

- 4190: `drop constraint workflow_runs_trigger_kind_check`, then `add constraint` of the same name with the five kinds,
  `not valid`. 4191: `validate constraint`. Two files because each runs in its own transaction: the first holds its strong lock
  for a moment only, the second reads the whole table under a lock that lets writers through. Each file starts with a comment that
  says so.
- Provides to TADVS05A: the kind `'event'` is accepted; `input` keeps its limit of 65,536 bytes; `event` (the column for record
  events) stays null.

## Done when

- `workflow-tables.test.ts`: a row of kind `event` is taken; an unknown kind is still refused by
  `workflow_runs_trigger_kind_check`; the check is `convalidated` in the catalog
- `workflow-event-trigger-migration.test.ts`, in a scratch database: the table as 0820 left it, filled with at least 20,000 rows;
  while 4191 is open in one session, another inserts and updates a row under a `lock_timeout` of one second; after both files the
  old rows are unchanged
- `pnpm db:migrate` and `pnpm db:migrate --target test` run twice, the second time without a change
- `pnpm kpi:k4 --gate` passes, and its reading names 4190 and 4191 as held and applied under load (run it in the background)
- `node autobuild/steps/tadv-checks.mjs tests packages/db/test/workflow-tables.test.ts
  packages/db/test/workflow-event-trigger-migration.test.ts packages/db` passes (one run: the two files and the whole package)
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS02A`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- Who writes such a row (TADVS05A). The switch for all tenants, migration 4192 (TADVS02B).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. The lock of each statement (`pg_locks`); what an old build does with the new check (it never writes
`event`); a second run after a failure between the two files.
