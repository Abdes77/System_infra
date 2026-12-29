# Review of the plan of track TIMPS

Round 1, 29 December 2026: three critics (architecture 15, step design 14, cost 15 findings). Every architecture finding was read against the code before it was applied; all 15 hold. "Tried" means on made-up inputs, not on the repository's suites.

## Rulings of the chain session

1. **Full verify.** Only steps that own different files, each reviewed, share one full `pnpm verify`, on the commit that holds them all (board order 159). The TIMPVJ precedent does not widen this. The full verify at acceptance on merged `main` stays.
2. **Two pull requests.** A is the server and lands alone, with its own acceptance, K1 and documents. B is the import page, after A, blocks first.
3. **The pause** before S11 stays until TIMPS2 is in `main`. If all else of A is done and TIMPS2 is not, the coordinator tells the chain session.

Effect: 19 steps in A, three full runs (at S05, S09b, S13) instead of 12 certain and 2 conditional ones. `SPEC.md`, "Steps, files and full runs", has the table; `timps-gate.mjs` (`groups`, `owns`, `owner`) enforces it.

## Architecture

| # | Result | Where, and what the code says |
| --- | --- | --- |
| 1 MUST | applied | `startIntakeRun` and `moveRun` never touch `preview_run_id`. S08a clears it in the commit of the run; test after done, cancelled, outdated; fault for the reviewer |
| 2 MUST | applied | The chunks go in each terminal commit and the ledger has no hash. S07 `known.ts`: run's own plan, a mark of options and collect run in the cursor, else hash null; the load prepares with the run's copy of the options; tests in S07 and S04 |
| 3 MUST | applied | `setLinks` takes the hash of pass 1 only. S03 hashes both passes, S07 stores null while pass 2 is open, dropped or refused, S04 judges both passes; the three tests |
| 4 MUST | applied | `slice()` and the last attempt end the run before `work`; `runIdIn` reads `runId` only. New step S08b owns `intake-run.ts`: lookup by `batch_import_id`, `beforeEnd` for all three ends, `finishLoad` |
| 5 MUST | applied | 5 s a transaction; `deleteRows` pages. Phase `clear` in pages in S04, test with a small page and a stop; size proof in S10 (250,000 rows) |
| 6 MUST | applied | `unusedTables` beside `unusedColumns`, both from `unusedOf` (S04); settled only by `plan_settled` (`column: null` is the table); refusal and test in S08a; line in B's Confirm |
| 7 SHOULD | applied | The gate asks `meta.quota` before the handler. `checkQuota` alone; S01, S08a, SPEC, DECISIONS changed |
| 8 SHOULD | applied | `endFailed` writes `{ row: from + 2, 'rows_missing' }` after up to 99 errors. `errorsOfImport` in S07 takes the ending entry out first |
| 9 SHOULD | applied | `setRefused` takes reason and issues; the new function is `settleImport` |
| 10 SHOULD | applied | C9 word for word, reason `not_written`, no counter |
| 11 SHOULD | applied | The rule and its four tests in S09 |
| 12 SHOULD | applied | `noteDropped('load')` finds the run by the import, S08b, test in `closed-account.test.ts` |
| 13 SHOULD | applied | Decided: a support session may not start a load |
| 14 SHOULD | applied | `settleEarlier` in S07, used by S04 and S08 |
| 15 SHOULD | applied | Second load with `setsOff` in S10b; the copy tested in S08a and S10b |
| extra | passed on | TIMPS2's SPEC names migration `4006`, which TIMPS1 has used: for the chain session |

## Step design

| # | Result | How |
| --- | --- | --- |
| 1 MUST | applied | Each file of cases and each part of the matrix always registers one ordinary test |
| 2 MUST | applied | `matrix preview [load]`, at least 100 passing tests a part. The flags became files a step adds (`ready/*.json`); `switched` checks in S12a that nothing of them is left |
| 3 MUST | applied | `cases preview:16 load:16`, matched on the group's title |
| 4 MUST | applied | `measured` passes on a miss only with a line `KIMP5 missed:` |
| 5 MUST | applied | `_common.md`, "The procedures, exactly"; S02, S05, S08a and S09b refer to it |
| 6 MUST | applied | A builder never edits a case: `STATUS: BLOCKED`; a reviewer may |
| 7 SHOULD | applied | `red` reads the failure texts (404 and the path), every TIMPS1 case, and the matrix |
| 8 SHOULD | applied | The run keeps commit and hash of every changed file: edits during or after it, new and deleted files are all seen |
| 9 SHOULD | applied, other figure | 90,000 is out of date: the count baseline at HEAD holds 145,460. The floor is 90 % of the baseline |
| 10 SHOULD | applied in another form | S10 and S10b claim no verify at all any more; `owns` proves that no file of theirs was changed by two steps before S13's run. A `Verify: not run` line is gone |
| 11 SHOULD | applied | S08 is now S08b (ends), S08a (start), S08 (turn) and S09b (procedures and cases) |
| 12 SHOULD | applied | The session makes the clone whole before S12a and S13; a shallow clone is `BLOCKED` |
| 13 SHOULD | applied | `_common.md`, Reviews, and one line in each brief |
| 14 SHOULD | applied | Three seeds inside the file; `KIMP4_SEED` for one |

## Cost

| # | Result | How |
| --- | --- | --- |
| 1 MUST | replaced by ruling 1 | Three runs by exact ownership, not four by the TIMPVJ precedent |
| 2 MUST | applied | `main` merged before S13; its run is the closing run |
| 3 MUST | applied | The builder starts the run and ends; `wait <id>` is the session's one command |
| 4 MUST | applied | Of the SPEC only named lines; what binds builders moved to `_common.md` |
| 5 MUST | **rejected** by the coordinator | The orchestrator's script runs one agent at a time, and the machine has 4 cores. No worktrees |
| 6 MUST | applied by ruling 2 | B is `autobuild/specs/TIMPSB/` |
| 7 MUST | applied | S01 on Sonnet, medium; review Opus, high |
| 8 SHOULD | applied | A mark of the load's code instead of a commit, so that a document commit asks for no new measurement |
| 9 SHOULD | applied | S12 is part of S11; review Opus, high |
| 10 SHOULD | applied | One line for the track |
| 11, 12 SHOULD | applied | See step design 11; S07a |
| 13 SHOULD | applied | B: only the download and a sentence; the block variant is one line, "stop and ask", which agrees with "blocks first" |
| 14 SHOULD | applied | All reviews at high |
| 15 SHOULD | answered by ruling 3 | The pause stays. That the contract is stable after S09b is told to the chain session |

## What was tried of `timps-gate.mjs`

In a made-up repository with a stand-in `pnpm` and database helper: 104 calls, good and bad, all as expected.

- `run-verify`, `run`, `wait`, `verify`: no record, no report, unknown step or run, green, red (names in the report, then gone after a green run), too few tests, no vitest report, a file edited during the run, the prune failing, a forged line, a file changed, added or deleted afterwards, in a build and in a review (unnamed, no `Rerun:`, named), `--final`, a dirty tree in the name of another step, detached, a second run beside it, a run killed.
- `owns`, `owner`, `groups`: own file, outside unnamed and named, a file of a later and of an earlier step of the group, free after a full run, a review's change stays open, an overlap planted in the lists, a brief that does not name its file.
- `measured`, `e2e`: never measured, green, red, missed with and without its line, no reading, the load's code changed, undo's file ignored.
- `red`, `cases`, `matrix`: half of case 16 missing, passing or failing for another reason, a red case of TIMPS1, 99 and 0 matrix tests, no report, wrong arguments. `report`, `owed`, `undo`, `untouched`, `deleted`, `switched`: one good and one bad each.

Not tried: a real `pnpm verify`, the real prune and vacuum, and the real vitest output of files that do not exist yet.

## Corrections after TIMPSS01

S01 compared the plan with the code (`reports/TIMPSS01.md`, `reports/TIMPSS01.review.md`). Changed in the briefs, 29 December 2026:

| What S01 found | Where it stands now |
| --- | --- |
| `upsert` refuses every row to a role that may create but not read (tried with the real job) | C4 changed: new rows `create`, updates `upsert`, one action a batch. `_common.md`, SPEC "Decisions", S02 (matrix, case 4), S04, S06, S07, S08, S09b, S10, S10b, S11, S12a; DECISIONS by S13a |
| A `create` with an id that exists | `id_taken`, read in `write.ts` and `system-fields.ts`. History first, then the errors; never `upsert`. S06, S07, S08 |
| Pass 2 is an update; the dry check would judge it as a create | S03 (role without update), S04 (`exists: true`) |
| An ending without a code; errors are entries, not rows | S07 (`code: null`), S08b (`import_failed`) |
| F5: which ends still write; a restore that takes import and ledger away | S07: rule and test; the limit is stated in SPEC, S07 and S13a |
| `writeImport` cannot be used, `prepareImport` judges no bytes | S06; `row_too_large` in S03; S12a |
| Lines of a document of the same import; `legalEntity` | S04 |
| `checkQuota` with 0 rows; needs `limits.enforce` | S08a |
| No event after a cancel, `expired`, `restored`; `records.csv` off strands an import | S08, S08b |
| `def.subject` has no version; no other noisy reader | S07a |
| Migrations | none planned; if needed 4008 (TIMPS2 has 4007) |
| The hash of the handed cells makes the same file again an `update` that clears defaults | the row as a create, plus the dropped columns: S03, S04, S07, S08, S12a, SPEC "Decisions" |

No file changed its owner; `timps-gate.mjs` and `plan.json` are unchanged.
