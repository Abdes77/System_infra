# Plan review, track TIMPS2

Round 1, 29 December 2026: three critics (architecture, steps and gates, cost and models), none on Fable. `node autobuild/ab.mjs validate`: 0 errors; its warnings only name case files that S01 creates and later steps protect.
9 steps: S01, S02, S02b, S03, S04, S05, S05b, S06, S07. Each finding was checked against the code first.

## A. Architecture

1. MUST, applied (S03): `settleRun` answers `done: true` beside rows of an import still at work (`settle.ts`, `unsettledOf`; `settle.test.ts` holds it). Phase 1 ends only when no `open` or `handed` row is left, asked again under the lock of the last commit; an import that ended otherwise than `done` gets `IMPORT_SETTLES_SECONDS`. Two tests.
2. MUST, applied (S03, S04): `getMany` and `allows` throw for a type that left the schema (`typeOf`). Such a record is `gone`, without a call. A test in both steps.
3. MUST, applied (S02b): `schema/tenant.ts` and `intake-tables.test.ts` both name the indexes; the step with the migration owns one entry in each.
4. MUST, applied (S02): new `writesSince` in `@erp/records`: later versions with action, cause and field ids, never a value. `store.history` hides entries, `changedSince` is private and gives one set for a whole range.
5. MUST, applied (S03): two tests with a hook between the reading of a page and the turn of a row; P is never read again before the delete.
6. SHOULD, applied (S03): `isPointedAt` is asked in `beforeWrite`, inside the delete's transaction. Added: `beforeWrite` runs before the command id is looked at (`withCommand`), so writes already carried out must be known first. What is left goes to DECISIONS.
7. SHOULD, applied (S02, S04): new `liveAmong`; an old reference whose target is gone keeps the row as `cannot_restore`. The store does not check targets when it writes (header of `links.ts`).
8. SHOULD, applied (S01, S04): one order of reasons: `gone`, `forbidden`, `rights_changed`, `changed`, `in_use`, `cannot_restore`.
9. SHOULD, applied (S03, S04): writes of cause `number` are nobody's change; cause `link` counts.
10. SHOULD, applied (S03, S05b): the undo's last commit goes through `moving`; the sweep's two ends as `failed` send the notice too. The end by a restore sends none (staff side, a DECISIONS line).
11. SHOULD, applied (S04, S05): the capture of case 18 also has a load cut by the restore; one restore case starts through `intake.undo.start`.

## B. Steps and gates (`autobuild/steps/timps2-gate.mjs`)

1. MUST, applied: `run` takes a hash of all files (tracked or not) before and after; `verify` asks for a passed run of exactly the files of now. Times of files are gone. Not in the hash: `autobuild/`, `tools/test/count-baseline.json` and the documents the steps write.
   Of those documents tests read ARCHITECTURE and HOWTO: when they changed since the run, `verify` runs these three test files itself.
2. MUST, applied: `verify` is the first check of every gate (10,800 s) and waits while any process of a run lives; runs hold one lock (`flock`), which an orphaned `pnpm verify` still holds.
3. MUST, applied (S07): the capped suite `verify` is left out of `accept:run`; the uncapped run is judged by the gate script. DECISIONS line, SPEC corrected.
4. MUST, applied: every `verify` runs `tools/test/count.mjs --compare` against the baseline; no fixed number of tests.
5. MUST, applied: `fences` compares the files of now with the merge base. By the chain session only 4007 is accepted, in any build or review state.
6. MUST, applied: `green` (it replaces `cases`) runs the matrix file too and asks for passing `case`, `matrix` and `mark` tests without the switch.
7. MUST, applied: `green mark` in the gates of S02b, S03 and S04.
8. MUST, applied: the block for fresh modules and `ownDatabase()` stand in every brief that adds such tests; `fences` asks vitest.config.ts itself about each new test file.
9. SHOULD, applied: the result lies in `.tmp/timps2/<hash>.json`; the gate writes the report line, so a new attempt loses nothing and nobody types it.
10. SHOULD, applied: `red … list` writes the titles into S01's report; `green` misses each one that is gone without a line `- was: <title>` in a later report.
11. SHOULD, applied (S01): the helper is named by file for each group.
12. SHOULD, applied: the list of shared files is complete, with what each track may do there; `mounted` judges this track's cases only.
13. SHOULD, applied in part: S02b and S05b are steps of their own. **Not applied**: one shared whole run for split steps; the coordinator decided that each keeps its own.

## C. Cost and models

1. MUST, applied: `fable` is out of `models`.
2. MUST, applied in the other form (B3): S07 does not run a whole verify again when the files are still those of S06; after a merge of main it does.
3. MUST, applied (B2).
4. MUST, applied as opus, high: S02 now reads the version history on the database.
5. MUST, applied: the review of S07 is opus, high.
6. SHOULD, **not applied**: a review that changed code keeps its own whole run (coordinator: no check is run less often). An unchanged tree is never run twice: the reviewer always starts `run`, which ends at once when these files passed.
7. SHOULD, applied (S06): the narrow list; the rest of `test/intake` runs in the whole run of the same files.
8. SHOULD, applied: command `beside`, typecheck, lint and check in one lane beside one narrow `pnpm test`, directly after the cheap checks. The wait for the run comes before them, since a failed gate would else start a new builder beside a live run.
9. SHOULD, applied (S05b): no real sleep, exactly 30 stops asserted, drawn from the work left, three kinds, seconds printed.
10. SHOULD, applied: S05b.
11. SHOULD, applied (S03): the parts of store.ts are named.
12. SHOULD, applied: `K6_STEP=TIMPS2S07`; the start reading is the row `TIMPS2START` (103.7 ms, 344.84 kB); no "within 5 %".

## Tried in a scratch repository with a stub `pnpm`

`run`, `verify`, `report`, `red`, `green`, `mounted`, `fences`, `deleted`, `beside`, `prepare`, `baseline`. Refused as they should be: no run; files changed during the run, during it and put back, after it, after it and committed; a file added, deleted or with another mode; a run that died; a red run; a lost test.
Waited for: a live run, and a `pnpm verify` whose starter was killed. Two starts at once made one verify. In this repository only `prepare`, `fences`, `green`, `mounted`, `deleted`, `owed` and `verify` (without a run) were tried; no real whole run was made.
