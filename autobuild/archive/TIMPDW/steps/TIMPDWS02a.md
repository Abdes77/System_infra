# TIMPDWS02a · The version on a line

## Outcome

A stored import line may carry the version its row was decided on. The job then writes at that version: the store merges it or refuses it, and it never creates a record. A line without `version` takes exactly today's path. The change is about ten added lines in two files.

## Start from the finished work

This step replaces TIMPDWS02, whose code was complete with a green full verify. Only the slow import test stopped it: `main`'s own file was too low in its passes, and pull request 105 has repaired it; `main` with that repair is merged into this tree. No check changed.

1. `git apply autobuild/failed/TIMPDWS02.patch` brings back the two import files; if it does not fit, `git apply --3way` with the same file (it leaves the files staged, which is fine).
2. The line `- TIMPDWS02: …` is still in `docs/DECISIONS.md`: keep it, write no second one.
3. Check both against this brief. Do not rewrite them; change only what is wrong and say what. `autobuild/reports/TIMPDWS02.md` tells what was built and seen.
4. Run every check below again, the full verify too: attempt 1's line cannot be taken over, because the tree has changed.

If the slow import test fails with this change and passes without it, that is a finding about our change: repair the change, or report `STATUS: BLOCKED` with both runs. Work around nothing and never touch that file.

## Start check (T09F)

T09F (chain B) is being built on `origin/claude/final-build-t09f` and will add its match branch to the same two files. The chain session decided: **TIMPDW lands in `main` second, after T09F.** Never push to, merge, check out or change that branch; no step depends on it being merged. Run first:

```sh
git fetch origin main claude/final-build-t09f; t=origin/claude/final-build-t09f
f="packages/server/src/jobs/records-import.ts packages/server/src/procedures/csv-import.ts"
if git merge-base --is-ancestor $t origin/main; then echo "in main"; git diff HEAD...origin/main -- $f
else git diff $(git merge-base origin/main $t) $t -- $f; fi
```

Report line: `T09F: <commit>, <what it changes in the two files, "changes neither file", or "in main: …">`. At 82fc9a38 it changes `parseCsv` in `csv-import.ts` (an optional `maxRows`) and nothing in `records-import.ts`. Keep your lines clear of its changes.

**Places T09F will change; put no line of ours in them:**

- `csv-import.ts`: `parseCsv` (done at 82fc9a38); the statement `const existing = mode === 'upsert' && …` in `writeRow` (it becomes a lookup by a match field), the `options` or a new parameter `match` of `writeRow` and `writeCommandRow`, a new answer `'unchanged'` just before `store.update`, all of `rowsToCreate`, and a new function `matchFieldOf`
- `records-import.ts`: `ImportRow` and `readImport` (`match_field_id`), the lines after `readHeader`, the call `writeCommandRow(…)` itself, and the `catch` below it
- It names neither `Line` nor `lineOf`. It moves `importStart` out of `procedures/csv.ts`

## Read

- `autobuild/SPEC.md`: Q40.600 to Q40.602; `docs/design/part-40-changes.md`, D10
- `autobuild/reports/TIMPDWS01.md` and the two test files it wrote: they are the specification
- `packages/server/src/jobs/records-import.ts`, `packages/server/src/procedures/csv-import.ts` (from `ParsedRow` on)
- `packages/records/src/store/merge.ts` (`mergePlan`) and `write.ts`, the update

## Owns

- `packages/server/src/jobs/records-import.ts`, `packages/server/src/procedures/csv-import.ts`
- lines `- TIMPDWS02a: …` at the end of `docs/DECISIONS.md`, only for a choice the saved line does not hold

## Do not change

- S01's two test files
- What the plan's `protect` and `node autobuild/steps/timpdw-checks.mjs untouched` name: every import test of T06C and pull request 103, `procedures/csv.ts`, `procedures/connections.ts` and its tests, the API contract, the record store, `@erp/config`, `@erp/workflow`, migrations, frozen contracts, `autobuild/steps/`. If one of them seems needed, stop: `STATUS: BLOCKED` with the reason.

## Interfaces

What the spec asks at each edge, and the shape of the saved work:

- `Line` gets `version?: number`. In `lineOf` a `version` that is present (null counts as present) and is not a safe integer of 1 or more makes the line unreadable: `cells` null, `commandId` kept, because `commandIdsOf` counts with it. Today's check then answers `invalid_row`.
- Two added checks in the loop; no existing statement moves, so a line without a version keeps today's order:
  - before `isBlankRow`: a version, and the import is not `upsert` or the line is blank: `invalid_row`
  - after `readRow`, before the check of `parsed.errors`: a version and `parsed.id === undefined`: `invalid_row`. An id cell that is no UUID sets `parsed.id`, so it keeps `invalid_id`
- `ParsedRow` gets an optional `version`; the loop sets it after `readRow`, so the `writeCommandRow` call does not change.
- In `writeRow`, on lines of their own after `existing` is found: with a version and no readable record, throw `NotFoundError`, before the dry branch and before any create. Then `expectedVersion: row.version ?? existing.version`.
- **Replay of a command id**: nothing new is needed. The store claims the id before it judges the version, so an old version never turns a replay into `conflict`; `writeCommandRow` answers `written` through `claimed` when the record is no longer readable. Do not change that order.
- **Dry run**: no caller passes a version with `dry`. If one does, a missing record answers `not_found`; a `conflict` is only found by the real write.
- **What the store does**: an older version is merged when no field whose sent value differs from the stored one was changed since, and refused otherwise, or when it is more than 50 versions behind; a version newer than the record's is refused as stale. Both reach the importer as `conflict`. Above 2,147,483,647 it answers `out_of_range` at `expectedVersion`.
- **Comments** that describe the stored line or the version must stay true: the header of `records-import.ts`, `Line`, `lineOf` ("anything else is kept null"), `writeRow` ("at its present version") and `writeCommandRow`. They say that `importStart` writes no version and who may (a later module of the server; nothing outside it).

## Speed

Typecheck and lint once, at the same time, as an early warning; then one full verify at the end, in the background with nothing heavy beside it. It contains typecheck, lint and check, so do not run those again. About 1,150 to 1,650 s:

```sh
mkdir -p .tmp; (s=$(date +%s); pnpm verify > .tmp/verify-own.log 2>&1; echo "Verify: exit $? in $(( $(date +%s)-s )) s" >> .tmp/verify-own.log) &
timeout 590 bash -c 'until grep -q "^Verify: exit" .tmp/verify-own.log; do sleep 10; done'; tail -1 .tmp/verify-own.log   # its own call; repeat until the line is there
```

Copy the last line into the report. Known flake, not ours, never edit it: `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 10" (it failed the planner's baseline verify on 22 December 2026 and passed alone). Also seen once, by a random request id that held its number: `packages/server/test/isolation/limits.test.ts`, "T06C attack 6". A failure only in a test this track does not touch: run it alone, then verify again, at most three runs, name each in the report. Test folders run one after another: they share the database. No test or check is dropped to save time.

## Reviewer

You changed no code or test: do not run the full verify, the builder's line stands. You changed one: run it once, as above, and write `Verify: exit 0 in <s> s` into `autobuild/reports/TIMPDWS02a.review.md`; the gate asks for it only then.

## Done when

- `node autobuild/steps/timpdw-checks.mjs version green`: every case of S01 passes, no line of its files changed, and the KPI line says 500 cases, 0 lost, 0 created
- `pnpm test packages/server/test/csv packages/server/test/limits packages/server/test/procedures/csv-audit.test.ts packages/server/test/procedures/reports.test.ts` passes, no file edited
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/limits/import-job.slow.test.ts` passes, on the file as `main` has it
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/limits.test.ts` passes
- `node autobuild/steps/timpdw-checks.mjs small` and `untouched` say ok (at most 30 added lines of code in the two files, the saved work has 20; no other file of `packages/server/src`)
- the full verify exits 0 and its line is in the report
- the report is written as a draft, `node autobuild/steps/timpdw-checks.mjs report TIMPDWS02a` says ok, and only then you write it a last time as your last action

## Out of scope

- Any matching in the writer (T09F); any code that writes a `version` (TIMPD2); `docs/ARCHITECTURE.md` (S05).
