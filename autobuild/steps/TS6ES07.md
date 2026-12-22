# TS6ES07 · A restored copy from request to ready, whatever stops it

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

`runCopy(copyId, deps)` (`tools/db/restored-copy/run.ts`) takes a requested copy to `ready` with its report, goes on after any
stop, and never leaves a branch, a snapshot or a half-made database that nothing will remove (Q30.82, Q30.83).

**What a run finds, and what it does.** The row keeps everything: `cursor.source` (the `RestoreSourceRef`: ids only),
`cursor.copy` (the engine's progress), `cursor.compare` and `cursor.report` (the walk of TS6ES02); the keys are listed in
packages/server-admin/src/restored-copies/rows.ts.

| State | Next | Work |
| --- | --- | --- |
| `requested` | `branching` | `pastSourceFor`; `assertCanMakeCopy` (missing keys refuse before anything exists); `window([source_database_id])`: earlier than it is `at_too_old`; `onlineStepsSince`; then `cursor.source = { kind }` in the same update as the state: a source is about to be opened |
| `branching` | `copying` | `source.open({ runId: copyId, at, databaseIds: [source_database_id], platform: false })`: the same id finds its branch again; its ref saved at once; `makeCopyDatabase` with `restore_database_id` saved in `onRegistered` (the column references the registry row, so not earlier); `closeToApps(id, tenantId)` |
| `copying` | `reporting` | `loadPast` between `openPastSide` and the copy's own side |
| `reporting` | `ready` | `onlineStepsSince` again; `compareRecords(copyTenantDb(…), live)` page by page with `addToReport`; `report`; `expires_at = now() + 14 days` |

- **Host and region of the copy**: the region of the source database's registry row; the host by the source that opened,
  not by the row, because `main` stands as `postgres` until an operator changes it: Neon source: `neon`; fake: `local`; the
  operator's URLs: `postgres`. A region that host lacks is refused (`checkRegion`) before anything exists.
- **One runner per copy**: a session advisory lock `erp:restored-copy:<id>` on the platform database, held for the whole run;
  a second one ends with one line. Every change of the row is an update guarded by the expected state and writes only
  its own key of `cursor`.
- **The past is closed in a `finally`**, on success, refusal, error and signal: lanes ended, `source.close(ref)`, or
  `source.closeRun(copyId, [source_database_id])` while no ref is stored; then `cursor.source.closed = true`. A run that is
  resumed takes that mark away **before** it opens the same moment again, which gives the same rows, so the cursor stays
  right. A killed process leaves the branch: the next run of the copy closes it, `expire` (TS6ES09) does, and Neon removes
  it itself at its expiry. If closing fails the copy still ends `ready`; the mark stays away and `error` says
  `source_not_closed`, until a later run or `expire` closed it: so long the copy counts as living (`livingParts`), and a
  deletion waits. After a refusal the past is closed before the row says `failed`.
- **Refusal or error.** A refusal (a code that will be the same next time: those of TS6ES05 to TS6ES06b, `tenant_deleting`,
  `tenant_not_active`) ends the copy `failed` with `error` and removes its database at once (`removeCopyDatabase`, then
  `cursor.databaseRemoved = true`; if that fails, `expire` of TS6ES09 does it). Anything else (a lost
  connection, a full disk) leaves the state, writes `error` (a code, never a message) and throws; the next run goes on.
- Before each state and every 1,000 batches the run looks again: tenant active, no open deletion. A move of the tenant
  does not matter to it: the source is a snapshot, and the comparison reads the live tenant through `getTenantDb`,
  which follows the tenant; `TENANT_MOVING` cannot meet a read.
- **The report** compares by the live tenant's published record types (`defaultSchemaOf`) for the tables of typed types; ids
  and counts only. While the tenant works the live side moves on: the report says how it was within the minutes of the
  walk, and copying back looks again (TS6ES08).
- `deps`: `env`, `source` (tests), `urls` (host `postgres`: the restored instance's and the empty database's), `clock`,
  `signal`, `log`. Log lines hold copy id, database ids, table names and counts.

## Read

- docs/design/part-30.md 2.25; the Outcome of autobuild/steps/TS6ES05.md, TS6ES06a.md and TS6ES06b.md
- packages/server-admin/src/restored-copies/{requests,rows,source}.ts, packages/db/src/restored-copy.ts,
  packages/records/src/store/compare.ts
- packages/server-admin/src/restore/engine.ts lines 1 to 110 and its `advanceRun` (how TRST1 keeps position and lease);
  packages/db/src/migrate.ts (`withAdvisoryLock`); tools/jobs/rebuild.ts (`rebuildEnv`)
- packages/server-admin/test/restore/support.ts (captures); packages/db/test/copy/kit.ts (`scratchMulti`)

## Owns

- tools/db/restored-copy/{run,rows}.ts, tools/db/test/restored-copy/{run.slow.test.ts,kit.ts} (new)

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests tools/db/test/restored-copy/run.slow.test.ts:18` prints ok, on a scratch platform
  with two tenant databases, the past from captures of the test's own tag:
  - from `requested` to `ready` after the tenant changed, deleted and created records; the copy equals the capture; the
    report has exactly these ids; a marker value in every field of a record is nowhere in the row
  - stopped (a throwing seam) after each state and in the middle of each long one, and run again: the same end, one
    database, one branch at most at any time, none at the end; a stop inside `source.open` before
    its answer, then a refusal: no branch, nothing living; a stop between the registry row and the saved id
  - an error and a refusal in each state: branch and snapshot gone, the row says why; `source.close` that fails, then
    succeeds
  - a tenant in `main` with the registry's default columns; an online step done while the copy is made
  - two runners at once; two copies of two tenants at once; a deletion asked during the copying; a tenant that was
    switched to the other database after the moment, and one switched while its copy is made
  - with the Neon stand-in: the branch `erp-restore-<copy id>` is made once and deleted, also after a failure
- `node autobuild/steps/ts6e-checks.mjs leftovers` prints ok
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The command line (TS6ES10), copying back (TS6ES08), expiry (TS6ES09). Rule 14: no search.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.
