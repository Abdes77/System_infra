# TIMPS1S06c · Writing staging

> **Needs the packages.** This step imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

Any collector, for files, for a connected platform or for documents, writes its rows with the same three functions:
every row once, however often a page is read, in the caller's own transaction, and never past the project's limits.

## Read

- **autobuild/CORRECTIONS.md lines 1, 4, 5 and 9**; autobuild/SPEC.md Q40.106, Q40.115
- docs/design/part-40-core.md section 3 (`4001`, `4002`, "Keeping the same object across files"), 5.1 steps 3 to 6,
  section 10 (TIMPVW, TIMPU); docs/design/part-40.md 14.1, 14.3 "Columns" and "Fingerprints"
- autobuild/reports/TIMPS1S06b.md, `Contract differences:`; packages/server/src/intake/{store,collect}.ts,
  packages/server/test/intake/collect-job.test.ts (the made-up collector); packages/db/src/tenant-db.ts (the 5 s)

## Owns

- packages/server/src/intake/{stage,store}.ts, packages/server/test/intake/{stage.test.ts,support.ts}

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/test/isolation/intake-cases/**`.

## Interfaces

**`beginObject(db, actor, { projectId, runId, objectKey?, name, columns, bySignature?, sourceId?, empty })`** →
`{ objectKey, objectNo, done }`. Finds or makes the object: by key; and, **only when `bySignature` is true** (the reader
`tables` alone), an unknown name whose `signatureHash(tableSignature(…))` equals that of exactly one object of the
project takes that object's key (Q40.106). Two or none: a new object. Every other caller names its key and gets that
one, else ten photos of cards would leave one table. State `staging`; a new object's `object_no` is 1 plus the greatest `object_no` of the
project in `intake_objects`, `intake_rows` and `intake_writes` (by `project_id` or the project's runs), under the project's lock: no column more, and
no number that a row or ledger row still names. With `empty`, its old rows go 20,000 a commit; `done: false` says call again. The name is cut to 200
characters without making two keys one.

**`stagePage(tx, { projectId, runId, objectKey, table, readIds, changedAt?, places?, limits })`** → `{ rows, bytes }` or
`{ refused: 'too_many_rows' | 'too_many_bytes' }`. In the caller's transaction, so that rows and `progress` or `cursor` are saved
together; at most 5,000 rows a call.

- Locks the project. The run must be active and of the project, the object `staging`.
- `readIds` null (files and documents): rows are appended with the next `row_no`. Given: an upsert by `read_id`; a row that comes
  again replaces the old one in its place (`row_no` stays), also twice in one page, where the last wins.
- `places`: null, or a row's array in the order of its cells, each null or `{ place, from, unsure? }`, stored as given.
- `table.columns` may be longer than the object's: `columns` grows at its end only, in state `staging`; another order or
  a missing name is an error. A row may be shorter than the columns; it is stored short.
- A cell loses NUL and halves of surrogate pairs (`toWellFormed`), as do names; the answer says how many cells changed, for the
  notice `characters_removed`.
- `limits`: the workspace's resolved limits, `Readonly<Record<string, number>>`, handed in by the caller and read by `intakeLimitsOf`; `JobContext`
  has none, so the collect job reads them once a run as `tenantMailLimits` of packages/server/src/email/limits.ts does. Rows and bytes of **all** objects of the project, a replaced row counted once. Over: nothing
  of the page is written. `bytes` is the length of `cells` and `places` as text, kept in step with every change.

**`endObject(tx, { projectId, objectKey })`**: `profiles` from `detectColumns` over the first 1,000 stored rows, `signature`,
`rows` as counted, state `ready`: only from `staging`. An object that
became `stale` meanwhile (`markStagingStale`, review of S10a) stays so, and the sweep may already have emptied it: tell the caller, never make it `ready`. `sourceId` is the plan's business. **`addSourceInfo(tx, { projectId, runId, kind,
object, seq, items })`**: a page of `intake_source_info`, replacing the same page; the five kinds.

Any change of staging clears `preview_run_id` and moves `touched_at`. No cell reaches an audit entry, event, error or log: the
detail is the object number and counts.

**Rule 14.** `detectColumns`, `tableSignature` and `signatureHash` come from `@erp/intake`; insert with one `jsonb` parameter
and `jsonb_to_recordset` or arrays, as the store's code does; no package for it.

## Done when

- `pnpm test packages/server/test/intake/stage.test.ts packages/server/test/intake/collect-job.test.ts` passes. With the
  made-up collector through the real job: pages, one repeated, a pause, going on: every row once, with `places` and with
  rows shorter than the columns; a kill between any two commits
- Also there: same name; new name with a known signature; the same with `bySignature` false; two objects of one
  signature; a number not used again while a staged or ledger row names it; a grown column; a wrong order refused; both limits at the edge, over, and with
  a replaced object; NUL and broken pairs; a cancelled run writes no more; two calls at once
- `node autobuild/steps/timps1-gate.mjs cases 1` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Reading a file, `tables.get` (S06d); `source_key`, `intake_keys`, outcomes (the preview, TIMPS); a vendor (TIMPVW).

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S06c.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S06c` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S06c` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
