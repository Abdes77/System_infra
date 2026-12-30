# TS10B.merge2: two merges of origin/main (60cd040ec, then b069e2035) into claude/final-build-ts10b-e

All 21 conflicts of the first merge and the two of the second are resolved with both behaviours kept. Git merged some things without a conflict that were wrong
together; they are listed below with their repairs. No migration was needed. The review of both will be
`autobuild/reports/TS10B.merge2.review.md`.

- First merge: `4b94dc7b5` (parents `7d32646e9`, `60cd040ec`). The full `pnpm verify` ran on it: **exit 0**, first run,
  3,349 s (the limit in `tools/accept/suites.json` is 1,000 s).
- Second merge: `73e7bb21d` (parents `4b94dc7b5`, `b069e2035`). No full verify, as told: no product code needed a repair.
- Everything from "The conflicting product files" to "For the later steps" is about the first merge, but for the section
  "The second merge".

## The conflicting product files

| File | How it was resolved, and why both sides survive |
|---|---|
| `packages/records/src/store/write.ts` | Our refactor (`splitValues` and `columnOf` are gone, `row-values.ts` holds the one mapping) with main's change at that place, which was only `export const asJson`. Main never changed the old mapping itself. Its legal-entity checks merged without a conflict. |
| `packages/records/src/store/computed.ts` | Two imports, both kept. `writeComputed` writes through our mapping and then switches off the stored totals of the changed fields (main). |
| `packages/server-admin/src/restore/swap.ts` | Only the comment of step 3 conflicted: main's lock of the `lockBeforeSwap` tables, then our description of the rule and of `storage_state`. Main's locks and its rebuild of totals merged into the code. |
| `packages/jobs/src/run.ts` | Main numbers a continuation (`againOf`, `loop`); our wait for a moving type is a third reason for one. It takes number `n + 1`, as main's `TENANT_BUSY` does. |
| `packages/server/src/inbox/ai/reply/job.ts` | `giveUp` takes main's `features` and our `error`: on a last attempt it names the live booking in the handover, but does nothing of that when the type only moves. |
| `packages/server/src/middleware/errors.ts` | Our table of codes (each with its own status) and main's reading of the plain body of `/api/v1`. |
| `packages/server/src/middleware/rpc.ts`, `packages/server/src/portal/rpc.ts` | Main's files. Main moved the error mapping to `middleware/procedure-errors.ts`; our `RECORD_TYPE_MOVING` is carried there, and that file uses the one `reportable` of `errors.ts`. |
| `packages/server/src/procedures/records.ts` | Main's file; `mapped` moved to `packages/server/src/store-errors.ts`, and our comment with it. |

Tests: `run.test.ts` and `snapshot.test.ts` keep the cases of both sides. `functions.test.ts` keeps our list, taken from
the rule: main's sort for `ai_messages` and `ai_proposals` is not needed, because the rule refuses both.
`object-order.test.ts` has main's query and our `types: {}`. `definer-temp-types.test.ts` has main's copy for
`feed.expire` and our repeat after a lock wait.

Documents and generated files: `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FINDINGS.md` and `docs/API.md` hold
every line of both parents (compared line by line), but for one record line changed on purpose (below).
`docs/contracts/tenancy.md` §2.5 has our sentences, then main's. `autobuild/kpi.json`, `docs/acceptance/suites.json`,
the security line and `autobuild/tracks/` equal main's; this branch had changed none of them. The lockfile is main's.

## Merge problems git did not show

| Found | Repair |
|---|---|
| Main's public API document stood at 299,755 of 300,000 bytes; our error code made it 310,257, and `public-api` failed. | `tools/api/openapi.mjs` names the error answers that operations repeat as components: 153,325 bytes. Compared by script: with the references put back, the paths are main's plus the new code. |
| `/api/v1` is a new way to write records. | Covered by `procedure-errors.ts`; new case in `packages/server/test/records-moving/api.test.ts`. |
| `packages/records/src/store/owner.ts` (`setRecordOwner`) is a new writer of record rows and chose `data` or `extra` itself. | It uses `rowValues` and `columnSets`. The recording `write-statements.json` has a case for it, recorded with main's code; the changed code sends the same statements. |
| The assistant's booking tools write a record during the model turn. A refusal there would have been tried again after 5 s, each time paying for a model call. | The turn waits 60 s, as for a refused reply; new case in `records-moving/jobs.test.ts`. |
| A booking for a lead or visitor refused with `RECORD_TYPE_MOVING` kept its hold, and the next try, a new command, was refused as `schedule_caller_booked`. | For such a caller the hold is given back (`packages/server/src/schedule/book.ts`); new case. A member's booking keeps its hold as before. |
| `write-statements.json` lacked main's statement on `totals_rollups` after a computed write. | Recorded again. Compared by script: that statement and the new case are the only differences. |
| `legalEntity` is a new field type. | `move/columns.ts` and `row-values.ts` take it from `FIELD_TYPES` and need no change; `columns.test.ts` got its row. |
| A frozen hash may be a merge parent once. Main's bundle 3 and our first merge line both named `3551e7cf…`. | Our line for `a7575f2f…` is a change line now, with the review its words had, as T12E, TAB1 and T11F did. |
| Two tests of `/api/v1` list the tables a request reads; our prologue reads `record_type_placements` in the statement of `storage_state`. | `unavailable.test.ts` and `attacks.test.ts` leave that table out there; in `attacks.test.ts` only for that one statement. |
| Main's restore test of the API keys (`packages/server-admin/test/restore/api-keys.test.ts`) shows that a swap took place by a row in `tenant.records`. Since 3812 a restore leaves that table alone for a tenant in the layout `split`, so the test failed every time. | It uses the record table of the tenant's own layout (`recordTablesOf`), every assertion as before. |
| `swap.test.ts` builds a job context by hand, without `remainingMs`. | Added. |
| `records-moving/api.test.ts` relied on a platform seed for `records.csv`; `jobs.test.ts` lacked main's `calendarBusy`. | Both given by the tests. |

Looked at, nothing to repair:

- **Restore rule.** Of main's 24 new tenant tables the rule refuses `ai_proposals`, `experiments` and
  `experiment_events` (kind `keep`; the last two have a trigger) and replaces the rest. The one of kind `restore`,
  `knowledge_playbook_overrides`, is among those. No migration 3815.
- **Purge in batches** (1135): it runs as `erp_migrator` and empties `record_type_placements` before `records_v2`, so the
  guard of 3302 finds no placement. The order is by reading; main's `purge-moved.test.ts` empties a generated table, its
  columns and its placement, and passes.
- **Tenant locks.** Main's new advisory locks (`erp.totals:` and others) use keys of their own; none takes the records
  lock, so none needs the helper. `lockTotals` is always taken inside a write, after the shared records lock.
- **Placements in every transaction.** Main opens tenant transactions only through `getTenantDb` and `snapshotTenantDb`.
- **Errors that writers catch.** The proposals of the assistant (`ai/actions.ts`) and the portal's data procedures hand
  the refusal on.
- **K1 fingerprint, fast-check, `postgres(`.** This branch added no table that names a tenant and no `fc.assert`. The
  constant for JSON types came with the second merge.

## The second merge (b069e2035, 70 files)

- `packages/db/src/generated/apply.ts`: our code. TS10BS11 had replaced the block in which main changed only a comment.
- `docs/DECISIONS.md`: both sides.
- `snapshot.ts` and `tenant-db.ts` merged without a conflict: main's `types: JSON_TYPES` beside our placements.
- The new check `json-types` passes: this branch opens no connection of its own in product code or tools (tests are exempt).
- Every connection of the migrator now encodes JSON with `JSON_TYPES`, so a text given for `$n::jsonb` is taken as JSON
  text. I read our four statements with such a parameter (three in `apply.ts`, one in `mirror.ts`): all give an object or
  null, which are stored as before. Two of their comments now say so in main's words. A later step may give
  `JSON.stringify(x)` for `$n::jsonb` on every connection.
- No migration, no frozen file and no change of the public API document came with it.

## For the later steps

- **Writers and readers of record rows new to this track.** `store/owner.ts` writes them (through `locked().write` and
  now the shared mapping). `store/rollup/maintain.ts` and `store/rollup/sync.ts` write no record row: they read them
  through `tableOf(type)` and `fieldSql` and write only `totals_rollups`, `totals_rollup_rows` and
  `totals_rollup_members`. `store/numbering.ts` has a new read (`numberableSql`, and a count of records without a number).
- **TS10BS14**: `store/totals.ts` was split; its SQL is in `store/totals-sql.ts`. The files above need the placed type too.
  `write.ts` now exports `locked`, `asJson`, `storedOf`, `idsOf`, `readAgain` and `expectedVersionIssues` for `owner.ts`.
- **TS10BS16**: `setRecordOwner` must refuse a moving type; it calls `locked(...).authorize`. `write-statements.json` has
  one case more.
- **TS10BS28, TS10BS34**: the export is no longer in `procedures/export.ts` but in
  `packages/server-admin/src/lifecycle/export.ts` (`exportTableNames`, `unusedRecordTable`), resumable, with its list of
  tables fixed when it begins; the deletion is in `lifecycle/delete.ts`. Both take their tables from the catalog, so
  they would name every `rt_m_` table.
- **Restore**: the swap rebuilds stored totals from the restored records (`rebuildTotals` in `swap.ts`); it must read a
  moved type's own table.
- **New API errors** go into `middleware/procedure-errors.ts`; the store's errors into `store-errors.ts`.
- **Jobs**: `drainOnce` has `minStartMs`, there is a seventh queue `webhooks`, and `JobResult` knows `loop: true` for a job
  without an end (of use for the mover's job, TS10BS27).
- A record line that asks for a review cannot name `TS10B.merge2.review.md`: `frozen.mjs` takes letters and digits only
  before `.review.md`. This merge needed no such line, only a merge line.

## Commands

First merge:

| Command | Exit | Result |
|---|---|---|
| `pnpm install` | 0 | lockfile unchanged against main |
| `pnpm api:openapi`, `pnpm contract:record` | 0 | one merge line, written |
| `pnpm db:setup`; `pnpm db:migrate`; `--target test`; `--target moved --no-generated` | 0 | all applied (the local cluster was fresh) |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, at the same time | 0, 0, 0 | 82, 13 and 98 s; lint had first failed on the layout of `write-statements.json` |
| `ERP_CONTRACT=1 vitest run` on `packages/` db, records, jobs, server, server-admin, api-contract | **1** | 28,870 passed, 2 failed, 59 skipped; about 2,590 s. Both failures are in the table above and repaired |
| the same on the two failed files and the tests changed since | 0 | 112 passed, and the restore test 1 passed |
| `pnpm test:legacy` | 0 | 8,686 passed, 4 skipped; 501 s |
| `node tools/checks/frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | after `git fetch --unshallow origin main` |
| `vacuumdb --full --analyze` on `erp_test` | 0 | before the long run |
| `pnpm verify` | **0** | 2,377 files and 96,717 tests passed, 34 files and 63 tests skipped by the suite; 3,349 s; no time limit reached |

`pnpm test:contract` was not run for the whole repository: `ERP_CONTRACT=1 vitest run` with the packages named is the same
command for those packages.

Second merge:

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile` | 0 | |
| `pnpm db:migrate`, all three targets | 0 | nothing to apply |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, at the same time | 0, 0, 0 | 82, 30 and 102 s |
| `node tools/checks/frozen.mjs --reviewed` | 0 | |
| `ERP_CONTRACT=1 vitest run packages/db packages/server packages/server-admin packages/tax packages/country-packs tools` | 0 | 1,409 files and 37,854 tests passed, 30 files and 52 tests skipped by the suites; 2,647 s |

## Not done

The full `pnpm verify` on the second merge (TS10BS13a runs one), the browser suites, `pnpm test:split` and the KPIs.
Nothing was pushed or deployed, no hosted database was used. The planner's worktree and its database `erp_crit_ts10b`
were not touched.
