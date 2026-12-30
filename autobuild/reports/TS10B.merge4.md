# TS10B.merge4: merge of origin/main (3e7bada16) into claude/final-build-ts10b-e-a

Merge commit `bb55015c0` (parents `9c3aadcce`, `3e7bada16`; merge base `f4948a84c`; 5,825 files, among them T15D and T15K,
TS10S, the intake, the assistant and the restore repairs KR3 and F12). All 18 conflicts are resolved with both behaviours kept.
Then `753fc65a1` (one clause of tenancy.md), `7c04b4236` (a sentence for the refusal, two test cases of T15D), and the commit with this report (two test files). One new migration, 3815.

**A reviewer who did not see this work must look at migration 3815, `guardTableRewound` and the readers below** (docs/REQUIREMENTS.md section 12).
Its report is `autobuild/reports/TS10Bmerge4.review.md`: the record line of `docs/contracts/tenancy.md` names it, and
`node tools/checks/frozen.mjs --reviewed` is red until it is there. It must hold the full path `docs/contracts/tenancy.md`.

## The conflicted files

| File | How it was resolved |
|---|---|
| `packages/records/src/store/write.ts` | Main's `insertRows`, `written`, `locked` with documents and its system fields; our one mapping of values to places. Main's exported `splitValues` is gone: `insertRows` and `documents.ts` call `rowValues`. `refuseWhileMoving` stays first in `locked().authorize`. |
| `packages/records/src/store/condition.ts` | Our placed target and main's `targetConditions` (branches with an action). |
| `packages/records/src/store/counts.ts` | Our counts by placement; main's new `fieldsWithValues`, repaired (below). |
| `packages/records/src/store/{links,owner,numbering}.ts` | Imports of both; in `numbering.ts` the condition is built inside each read (ours) and leaves out fixed documents (main). |
| `packages/db/src/tenant-db.ts` | Main's mark `waiting` around the lock statement, our third statement with the placements. Statements and their order as before. |
| `packages/db/test/write-path/exports.test.ts` | Both entries. |
| `packages/server-admin/src/restore/swap.ts` | Only the head comment conflicted: main's steps, and what our rule replaces, compares and leaves. |
| `packages/server/src/jobs/workflows-step.ts` | Imports of both. |
| `packages/server/src/middleware/procedure-errors.ts` | Main's `busyRefusal` and our refusal are one function, `retryRefusal`; `reportable` stays in `errors.ts` alone. |
| `packages/server/src/middleware/rpc.ts` | The comment of both. |
| `packages/api-contract/openapi/v1.json` | `pnpm api:openapi`: 145,909 bytes (main's 292,339: our generator names the error answers once). |
| `docs/contracts/records.md` §6.1, `docs/contracts/tenancy.md` §2.5 | Main's sentences with ours put in at their places. |
| `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` | Both sides. By line against both parents: nothing is lost but one record line changed on purpose (below) and the rewritten line of `JobContext`. |
| `tools/contract-frozen.json` | `pnpm contract:record`. |

`autobuild/kpi.json` and `docs/acceptance/suites.json` are main's; the run files of this track are unchanged.

## Conflicts git did not see

| Found | Repair |
|---|---|
| **Every restore of every workspace would have failed** as `invalid_table`: `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders` (T15D, kind `guard`) may not be written by `erp_admin`, so the rule of 3814 refused them. `rule.test.ts` found it. | Migration `packages/db/migrations/tenant/3815_restore_rule_documents.sql`: the function of 3814 with the four at `compare`. Not `replace`: the functions run as `erp_migrator`, whom the guards of 1510 let pass, so `erp_admin` could have written a posted invoice through them. |
| **The same end by a second way:** main's `guardTableRewound` counts the deleted rows of each `guard` table. A table the rule compares or leaves has zero, so a workspace with a row in `storage_state` (or a placement) was refused `changed_since:storage_state`. | The count is asked only of a table the swap wrote; the rows are compared before and after as main does. New case in `guard-prints.test.ts`. With the old form put back, 21 of the 32 cases of `swap.test.ts` failed. |
| Two cases of T15D (`packages/db/test/documents/tables.test.ts`) said that `restore_swap` writes damaged invoices back. | They now say: equal rows stay, any others are refused with nothing written. **Main's intent was changed here**; the product never restored over a difference. |
| `fieldsWithValues` read `data` of a moved type. | It asks the `live` columns and `extra` of the own table. New case in `test/move/lists.test.ts`. |
| `recordTables` and `untouchedSince` (`store/written.ts`) read the shared table and not the generated ones, so a moved record was judged by the row left behind. | Each table is answered with the types that left it. `restore/intake.ts` uses the same. New case. |
| `databaseRefusal` (`store/system-fields.ts`) knew the primary keys of the shared tables only: a taken id on a moved type would have been a 500. | It asks the placed type. The case "create again" of `placed.test.ts` covers it. |
| The system writes on documents (`store/documents.ts`) are new writers. | `refuseWhileMoving` in all four functions; the scan of `refused.test.ts` lists them, without an exception. |
| The assistant runs procedures without the request path and answered the refusal as `INTERNAL`, with a report. | `retryRefusal` in `assistant/run.ts`; new case. |
| The offline app repeats a send only for codes it knows when the status is lost; a queued save would have been dropped as refused. | `RECORD_TYPE_MOVING` in `offline-app/binding.ts`; new cases. The import dialog and the inbox and meeting sentences know the code too. |
| Main had two more texts of the records lock (`db/src/purge.ts`, `restore/versions.ts`). | Both take `recordsLockKey`. |
| `JobContext.remainingMs` was missing in two typed helpers. | Added. About 35 test files that build a context by hand and are not type checked still lack it; no job reads it yet. |
| T15K's merge line and our second one both named main's hash `3c8c2417…`, and a hash can be a merge parent once. | Our line for `5277fb62…` is a change line now, with the review its words had. |

`write-statements.json` was recorded again: only the two number fills differ. **Main's own code records the very same file** (run in a worktree of main), so an unmoved type gets the statements main sends.

Looked at, nothing to repair: no code of main swallows the refusal. `calendly-events.ts` (`writeRecord`), `send/unsent.ts` (`endUnsent`, a job's `dropped`), the workflow steps, `failStepForGood` and the CSV import hand it on. `discardDraft`, `mirrorHold` and `mirrorAiState` still swallow it, as TS10BS02 decided. `holdReadable`, `checkWrite`, the document locks and the branches with an action name tables through `tableOf` inside their transaction. The other new tenant tables of main are replaced, kept or refused as their kind asks (`rule.test.ts`). `insertSystemRows` and its like take only types of the registry, which never move.

## New readers and writers that belong to a later step (not built)

| Where | What is wrong for a moved type | Step |
|---|---|---|
| `server-admin/src/restore/deleted.ts`: `countDeleted`, `countTaken`, `deletedToKeep`, `keepDeleted`, `knownDeletions`, `filesNotNamed`, `dropDeletedIndex` | They name `records` or `records_v2`: deletions of a moved type are not found, so a restore would bring them back unasked; the write on a row left behind raises `RECORD_TYPE_MOVED` (3302, as `erp_admin`). | TS10BS28 |
| `server-admin/src/restore/versions.ts`: `versionedTables`, `raiseVersions`, `RECORD_TABLES` | The generated table gets no new versions, so a save from before the restore can win; the update of the shared table meets the same trigger. | TS10BS28 |
| `server-admin/src/restore/replay.ts` | `guardTableChanged` of the brief is now `guardPrints`, `guardsChanged`, `lockedGuardPrints` and `guardTableRewound`. The swap asks `guardsChanged` again: the rule by state must hold there too, or a type in `ready` refuses every restore. | TS10BS28 |
| `server-admin/src/restore/swap.ts` | The order of the locks is written down (KR3-13) and the swap holds the records lock exclusively: the second look at the states goes behind `LOCK_WRITERS`, not under the shared lock. | TS10BS28 |
| `server-admin/src/lifecycle/export-columns.ts` | Main names every exported column and already has a rule for `rt_m_` tables; the brief does not know the file. | TS10BS28 |
| `server/src/procedures/csv.ts` (`importCsv`) | Rewritten: a row is tried again when the configuration moved, writes run behind `beforeWrite`. `TS10BS16a-work.patch.gz` does not apply (also `records/src/index.ts`, `docs/DECISIONS.md`); the code must be fitted by hand. | TS10BS16a |
| `packages/records/test/documents`, `test/written.test.ts`, `fields-with-values.test.ts` | New suites that name record tables by themselves. | TS10BS17, 18 |
| the list of files to review | Add 3815, `store/{documents,document-locks,system-fields,written,counts}.ts`, `assistant/run.ts`. | TS10BS19, 34 |
| `docs`, `TS10BS33a`, `35`, `36` | "3811 to 3814" is "3811 to 3815". TS10S is in main, so the second hold of `PLAN_REVIEW.md` ends. | TS10BS33a to 36 |

`plan-next.patch.gz` still applies but for `docs/DECISIONS.md`, where both sides are kept by hand, as its hand-over says.

## Migrations and frozen contracts

No file of main was edited and no file of ours; 3811 to 3814 are byte for byte those of `9c3aadcce`. No two files share a name. 3815 is applied on `erp_dev`, `erp_test`, `multi` and `moved`.
Frozen: `docs/contracts/records.md` and `docs/contracts/tenancy.md` have a merge line each; tenancy.md §2.5 then a change line for 3815. Every other frozen file is main's or ours alone.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm install`; `pnpm api:openapi`; `pnpm contract:record` | 0, 0, 0 | lockfile is main's |
| `pnpm db:setup`; `pnpm db:migrate`; `--target test`; `--target moved --no-generated` | 0 | 266 files, then 3815 |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, at the same time, on the last code commit | 0, 0, 0 | |
| `ERP_CONTRACT=1 vitest run` (one process), see below | **1** | 942 files and 27,593 tests passed, 3 tests in 2 files failed, 10 skipped; 2,632 s |
| the two failed files after the repair, with `packages/db/test/{documents,restore}`, `packages/i18n` and the inbox and meetings of the blocks | 0 | 403 passed, then 109 (`inboxConversation`) |
| `node tools/checks/frozen.mjs --reviewed` | **1** | the review named above does not exist yet |
| `vacuumdb --full --analyze` on `erp_test`; `pnpm verify` on `7c04b4236`, once | **1** | 3,223 files and 143,804 tests passed, 4 tests in 2 files failed, 86 skipped; 5,392 s; it stopped at `pnpm test` |
| `leaving.test.ts` with its folder, after the repair | 0 | passed (112 tests in the run; the 3 other failures of it were `index-use.test.ts`, not yet repaired) |
| `index-use.test.ts` alone: before the repair five more times, after it eight times | mixed, then 0 | failed 4 of 5; then passed 8 of 8 |

**No full `pnpm verify` with exit 0 exists on this merge.** After the red one only the two test files below changed, no product code.

The four failures of the full run, both of this merge, neither a limit or a shared table:

- `packages/server-admin/test/intake-profiles/leaving.test.ts`, 3 cases (main's file): it shows that a restore took place by a row in `tenant.records`, which a restore leaves alone in the layout `split` (3812). It asks the table of the tenant's layout now, as `api-keys.test.ts` does since the second merge; every assertion as before.
- `packages/db/test/generated/index-use.test.ts` (ours): main's `db:setup` now runs the local server with `synchronous_commit=off`. A vacuum right after the inserts then marks no page as visible to all, and the planner leaves the index. The set-up makes one commit that waits for the log first; no assertion changed. `lists.test.ts` repeats its vacuum already.

The wide run held `packages/db`, `records`, `jobs`, `api-contract`; of `packages/server/test` isolation, records-moving, request-path, workflows, portal, inbox, limits, assistant, intake, schedule, background, record-jobs, finance, api-keys, csv; of `packages/server-admin/test` restore, lifecycle; the offline app, list and inbox of the client; `test/contract` of `config` and `permissions`.
Its three failures were all of this merge: the two cases of T15D above, and the missing sentence for `RECORD_TYPE_MOVING`.

## Not done

- The independent review `autobuild/reports/TS10Bmerge4.review.md`.
- `pnpm test:legacy`, `pnpm test:contract:indexed`, `pnpm test:split`, browser suites, KPIs.
- The briefs and the plan were not changed (table above); `ab.mjs` was not run. No deploy, no hosted database.
