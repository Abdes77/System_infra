# TADVS02A: review

No changes needed. No code, test or frozen contract file was changed by this review.

## Checked

- **The lock of each statement**, read from `pg_locks` in a scratch database of my own (3,000,000 rows, a cut-down table with the
  check of 0820; dropped afterwards):
  - 4190, `drop constraint`: `AccessExclusiveLock` on `tenant.workflow_runs`, 0.8 ms; `add constraint … not valid`: the same lock,
    0.4 ms. No other user table is locked and no row is read.
  - 4191, `validate constraint`: only `ShareUpdateExclusiveLock`, 235 ms for the 3,000,000 rows. It did not wait for an older
    transaction that had written and was still open. Three sessions with a `lock_timeout` of one second each inserted a run of kind
    `event` and updated an old one while it was open, every statement in under 1 ms.
  - Not avoidable, and the same for every such migration: 4190 waits behind a long open transaction, and writers queue behind it,
    for at most the runner's `lock_timeout` of 5 s per try; the runner then tries again (`packages/db/src/migrate.ts`).
- **A failure in or between the files**: the two statements of 4190 are in one transaction, and undoing it leaves the old check,
  validated. After 4190 alone the new check already holds for new rows, and the runner goes on with 4191 (the test proves it with
  the real runner). `validate` on a validated check does nothing.
- **An old build beside the new check**: the new check allows everything the old one did, and nothing in `packages/server/src`
  writes `event` yet. Reading is a matter for a later step, see below.
- **The tests**: they apply the real files and take the old check from 0820. The 4190 case proves that the writer notices a lock.
  The digest holds `ctid` and `xmin`, so a rewritten row would show. The three added cases of `workflow-tables.test.ts` assert the
  "Done when" items; nothing existing was loosened.
- **Schema and scope**: the drizzle check has the same five kinds as the migration; the columns are unchanged; `workflow_runs` was
  already in the restore list. No copied file, nothing for `THIRD_PARTY.md`.
- **K4**: `autobuild/kpi.json` names 4190 and 4191 as held and applied under load, 0 failed of 5102. I read this record and did not
  measure again. The builder's report says 5110, which is an earlier run; `docs/KPI_LOG.md` has both, the later one under the
  label `S083`, as 136 K4 rows there have.

## For the later steps

- The answers of the run history parse `triggerKind` with `workflowTriggerKindSchema`
  (`packages/api-contract/src/contract/workflows.ts`, line 58), which does not know `event` yet. TADVS03 adds it. A build older
  than TADVS03 would fail to list runs of this kind, so `advertising.workflows` must stay off until no such build serves.

## Commands

- `node autobuild/steps/tadv-checks.mjs tests packages/db/test/workflow-tables.test.ts
  packages/db/test/workflow-event-trigger-migration.test.ts packages/db`: 108 files, 2,981 tests passed, ok
- `node autobuild/steps/tadv-checks.mjs free` and `scope`: ok
- `node tools/verify.mjs --only typecheck`: ok (0.4 s, so from the cache); `--only lint`: ok in 3.8 s; `--only check`: ok in 63.1 s
- `pnpm db:migrate` and `pnpm db:migrate --target test`: `migrate: ok, 0 file(s) applied` each
- The full `pnpm verify` was not run: the brief and section 1 of the contract forbid it to the reviewer.
