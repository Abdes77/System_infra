# TIMPDWS01 · What exists, and its tests first

## Outcome

Two new test files say exactly what a stored import line with `version` must do, before any code knows it. Every case for `version` runs and fails today by an assertion of its own; every control case (what must not change) passes today. Your report names the lines S02 will change and says which unmerged branches change the two import files. No product code changes.

## Start check (T09F)

T09F (chain B) is being built on `origin/claude/final-build-t09f` and will add its match branch to the same two files. The chain session decided: **TIMPDW lands in `main` second, after T09F.** Never push to, merge, check out or change that branch; no step depends on it being merged. Run first:

```sh
git fetch origin main claude/final-build-t09f; t=origin/claude/final-build-t09f
f="packages/server/src/jobs/records-import.ts packages/server/src/procedures/csv-import.ts"
if git merge-base --is-ancestor $t origin/main; then echo "in main"; git diff HEAD...origin/main -- $f
else git diff $(git merge-base origin/main $t) $t -- $f; fi
```

Report line: `T09F: <commit>, <what it changes in the two files, "changes neither file", or "in main: …">`. At 82fc9a38 it changes `parseCsv` in `csv-import.ts` (an optional `maxRows`) and nothing in `records-import.ts`. Say in the report which of the lines you name for S02 it touches.

## Read

- `autobuild/SPEC.md`: Q40.600 to Q40.602, the KPI "No lost edit"
- `docs/design/part-40-changes.md`: D10, and section 9, case 10 (where it and the spec differ, the spec wins)
- `packages/server/src/jobs/records-import.ts` (`Line`, `lineOf`, the row loop of `runImport`), `packages/server/src/procedures/csv-import.ts` (`ParsedRow`, `writeRow`, `writeCommandRow`, `rowErrors`)
- `packages/server/test/limits/import-job.test.ts`, lines 1 to 235 (harness, crash hook on `recipientAccess`); `packages/server/test/isolation-jobs/limits.ts`, lines 130 to 175 (an import and its chunks inserted directly); `packages/server/test/procedures/support.ts`; `packages/server/test/isolation/limits.test.ts` (`createWorld`, `fingerprint`, `changed`)
- `docs/HOWTO.md`, "Write a test that runs beside the whole suite" and "Keep pnpm verify under its limit"

## Owns

- `packages/server/test/csv/import-version.test.ts`, `packages/server/test/isolation/import-version.test.ts`

## Do not change

- `packages/server/src/**`
- What the plan's `protect` and `node autobuild/steps/timpdw-checks.mjs untouched` name: every import test of T06C and pull request 103, `procedures/csv.ts`, `procedures/connections.ts` and its tests, the API contract, the record store, `@erp/config`, `@erp/workflow`, migrations, frozen contracts, `autobuild/steps/`. If one of them seems needed, stop: `STATUS: BLOCKED` with the reason.

## Interfaces

The stored line is JSON in `tenant.import_chunks.lines`: `{ commandId, cells, version? }`. `importStart` never writes `version`, so the tests insert `tenant.imports` and `tenant.import_chunks` directly and run the job. S02 adds an optional `version` to the `row` parameter of `writeRow` and `writeCommandRow`; where a case calls them directly, put the row in a `const` first (no fresh object literal), so that typecheck passes before and after S02.

Every case asserts something itself: the gate wants at least as many `expect(` in a file as cases. A case's title starts with its id and a space (`it('IV-01 the same field …')`); several cases may carry one id. The gate wants every id below and no other.

**Must fail today** (`csv/import-version.test.ts`; row errors are `{ row, field, message }`, `field` null unless said):

- `IV-01` the field the line carries was changed since the version: `conflict`, the person's value stays, no new version
- `IV-02` the record was deleted since: `not_found`, nothing created, the record still deleted (today: `id_taken`)
- `IV-03` the record exists but the importer cannot read it: `not_found`, nothing created or changed
- `IV-04` `version` is 0, -1, 1.5, "1", null, true, [], {} or 9007199254740993: `invalid_row` each, nothing written
- `IV-05` a version on a line with an empty id cell, and in a file without an `id` column: `invalid_row`
- `IV-06` a version in an import of mode `create`, with and without an id: `invalid_row`
- `IV-07` a version newer than the record's: `conflict` (the store refuses it as stale)
- `IV-08` a record 51 versions ahead of the line, the line's field untouched: `conflict` (the store merges at most 50)
- `IV-09` another field was changed since: merged; both values stand and the history row's `base_version` is the line's version
- `IV-10` the KPI: 500 cases from a seeded generator of what happens between decision and write (same field, other field, both, deleted, nothing); an oracle in the test says each outcome. Fast, because every later verify of every track pays for it: set up once, all 500 lines in one import or a few, the edits after the versions were taken and before the job runs, one job run per import. Aim under 20 s, state the seconds in the report, never fewer cases. Before it asserts, it prints from its own counters `KLOST: 500 cases, seed <n>, 0 edits lost, 0 records created` (`console.log`); the gate reads that line from S02 on
- `IV-11` 2147483648 is a whole number of 1 or more, so the store refuses it: field `expectedVersion`, `out_of_range`, nothing written
- `IV-12` `writeRow` with a version and an id that is not readable rejects with `NotFoundError`, with `dry` and without
- `IV-13` a line with a version whose cells are all blank: `invalid_row` (without a version it is skipped)

**Must pass today and later** (same file):

- `IVC-01` a line without `version` updates at the record's present version, over a change made since, and creates when the id is unknown
- `IVC-02` a line with the record's present version updates it once
- `IVC-03` a crash after a row's write and before the progress commit, lines with a version: the next run writes nothing again and counts it once
- `IVC-04` the same crash, and the record is deleted or made unreadable before the next run: counted as written, no error, no second write
- `IVC-05` `writeCommandRow` twice with one command id and the same old version: no second write and no `conflict` (`updated` while readable, `written` when not)
- `IVC-06` `records.importStart` stores lines with exactly `commandId` and `cells`, also when its input holds a `version`
- `IVC-07` an id cell that is no UUID answers `invalid_id` with and without a version

**Isolation** (`isolation/import-version.test.ts`, tenants A and B of `createWorld`): must fail today: `II-01` a line with a version in A that names B's record id: `not_found`, nothing created in A, B's fingerprint unchanged; `II-02` design case 10: an edit between decision and write stays, and a deleted record is not created again. Must pass today: `IIC-01` an importer who may read but not change the record writes nothing with a version, with the same answer as without; `IIC-02` an importer who is no member any more: the import fails, nothing written.

Each file makes its own tenants, switches `records.csv` on itself with `grantTenantFeature` of `@erp/db/testing` (the test plan lacks it on a fresh database), looks only at its own rows, and closes with `closeJobsHarness`. No `.skip`, `.todo`, `.only` or `.fails` anywhere: the failing cases stay plain, so that S02 has to make them pass.

## Speed

Typecheck and lint may run in one tool call at the same time. No test or check is dropped to save time.

## Reviewer

This holds for you too: a full `pnpm verify` cannot pass after this step, whatever your prompt says. Do not run it and never make a red case pass. Your proof is `version red`, typecheck, lint and check.

## Done when

- `node autobuild/steps/timpdw-checks.mjs version red` says ok: every `IV` and `II` case fails by an assertion of its own (`AssertionError`, or the plain `Error: promise resolved …` and `Error: expected …` of `.rejects`), every `IVC` and `IIC` case passes, none is skipped
- the report has one line per failing id, exactly `- IV-01 fails: <what it saw instead>`
- the report has the line `Unmerged: …`: the branches looked at, and which carry an unmerged change of the three files, from the loop below and the open pull requests. On 22 December 2026, of 130 branches: t09f (`csv-import.ts`), and t02b, t07c and tfx2 (`connections.ts`), which stem from before the history was cut and are merged; 31 have no merge base, which means older than the cut
- the report names the lines of the two files S02 will touch
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report is written as a draft, `node autobuild/steps/timpdw-checks.mjs report TIMPDWS01` says ok, and only then you write it a last time as your last action (`version red` reads the report too)

```sh
git fetch origin main '+refs/heads/claude/final-build*:refs/remotes/origin/claude/final-build*'
for r in $(git for-each-ref --format='%(refname:short)' 'refs/remotes/origin/claude/final-build*'); do
  b=$(git merge-base origin/main $r) || { echo "$r: no merge base"; continue; }
  f=$(git diff --name-only $b $r -- packages/server/src/jobs/records-import.ts packages/server/src/procedures/{csv-import,connections}.ts); [ -n "$f" ] && echo "$r: "$f
done
```

A full `pnpm verify` **cannot** exit 0 after this step, because the new cases fail on purpose. Do not run it and do not claim it; say so in the report.

## Out of scope

- Any product code (S02); anything about `connectionUses`: its cases, the isolation case too, come with its module in S03, because a file that imports a missing module would break S02's verify.
