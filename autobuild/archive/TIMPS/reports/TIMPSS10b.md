STATUS: DONE

# TIMPSS10b: The way from a file to the report, in one test

`load-path.test.ts` goes from the workbook to the report as a salesperson, only through the API and the real jobs. Two rules the coordinator added while the step was being built are in it too ("a load that has ended is closed", under Seams). `pnpm verify` was not run: S13's run covers it.

## Done when

**1. `pnpm test packages/server/test/intake/load-path.test.ts`**: `Test Files 1 passed (1)`, `Tests 3 passed (3)`, 11 s.

| Asked for | Where |
| --- | --- |
| Exact records, references, defaults, money in EUR and SEK | "writes exactly the rows it showed, once": all records from the database with `toEqual`, each link, each ledger row with its mode and state, each command id once in the history |
| Preview, report, counts, sums, skipped file, notice | the same test and "comes from the file to a finished preview …"; the skipped rows are compared as text |
| Silence | the import: 0 runs, 0 deliveries, 0 calls at the receiver; one ordinary save by the same person while the load waits: exactly one of each |
| The person's choice | "writes new and changed rows of one table …" with `setsOff: ['workflows','webhooks']`: one run, one delivery, one call for each of the 4 records |
| The run keeps its copy | The API refuses the change while a load runs (`CONFLICT run_active`, asserted). It is therefore made in the database behind the run (`chooseBehindTheRun`), before the jobs run |
| Both modes | `tenant.imports`: People 2 `create`, 1 `upsert`; Deals 1 `upsert` |

**2. `packages/server/test/intake` and `isolation/intake.test.ts`**, in one vitest call with `isolation/jobs`, `jobs/accounts`, `procedures/audit` and `server-admin/test/restore/intake`: `Test Files 143 passed (143)`, `Tests 7902 passed (7902)`, 648 s, exit 0. After it only the helper `stall` of `load.test.ts` was made stricter and lines were added to `docs/DECISIONS.md`; then `load`, `load-end`, `sweep` and `packages/server/test/support` again: `Test Files 8 passed (8)`, `Tests 163 passed (163)`.

**3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS10b`: `timps-gate owns: ok`.

**4.** `Seams:` and `KIMP7:` are below.

**5. Faults**, planted one at a time and removed (the diff afterwards was the one before):

| Fault | Red |
| --- | --- |
| One reference (key 1) lost without a word | `load-path`, the first load |
| `isQuiet` false for workflows / for webhooks | `load-path`, the first load, each |
| "No hash, no lost default" off | `rows`, and `load` for `stalled` and `no_access` |
| No notice from the sweep | `load-end` |
| The sweep does not ask a load that waits with `records.csv` off | `load` |
| The sweep's end does not close the load | 6 tests of `load`; the first try stayed green, since the same sweep closed it a commit later, so `stall` now refuses that later commit |
| `batch_import_id` kept | 9 tests of `load` |
| The sweep does not find a load by its state; `settleEarlier` does not close; staging of another run used | `load`, each |
| A row without its end does not stop the closing | `load`, only when taken out of both the search and `closeLoad`; each alone is covered by the other |

KIMP7: 3 decisions up to the finished preview: the file (`files.start`), the help of the model (`plan.propose` with `useAi`), one correction of the plan (`plan.save`). What counts stands at `decisionsOf` in `path-support.ts`: a call that carries a choice, not one that only names what to start. `load.start`, the confirmation, comes after the preview and would be the fourth.

Seams: what did not fit, and the repair
- An empty cell of a field with a default cleared that default when an earlier end (`stalled`, `no_access`) had left the link without a hash. `prepareRow` now leaves it alone in the first pass of such an update. Tested through both ends.
- A load whose import waited while `records.csv` was off stood for up to 7 days. The daily sweep now sends it its event, and its own turn ends it as `imports_off` through `finishLoad`, rows settled.
- A load the sweep ended as `stalled` told nobody. `loadNotice` is now called in the commit that ends it; `load-end.test.ts` asserts one notice, in that commit, and none from later sweeps. A load ended by its own job is tested beside it.
- A restore ends a run by itself (`stopIntake` in `packages/server-admin/src/restore/intake.ts`), with no job of ours. It sends no notice and is left as it is.
- A load that has ended is closed (the coordinator's rule, final version): with no ledger row in `open` or `handed` it has `counts.objects` for each table of its plan and `batch_import_id` null, in one update; before that neither. One function, `closeLoad`, is called by the job's end and the sweep's end in the ending commit, by `settleEarlier` after the last row, and by a new part of the sweep that finds such loads by their state. Doing it twice writes the same.
- Who reads `batch_import_id` of an ended run: nobody needs it. The sweep's two joins, `loadOfImport` and `settleImport` ask for active runs only; settling an ended run goes by the ledger's own `import_id`; the restore only leaves the column alone; the export copies the column.
- Tests of that rule in `load.test.ts`, "a load that is over and settled": cancelled before the first turn, in mid-batch, after a turn cut off between the import's write and the settling, and ended by the sweep then; stalled with nothing, some and all written; an update; a restore settled later; a worker that dies before the counts, closed by the sweep and by the next preview. The restore is set up as `stopIntake` leaves a run, not run through the real restore; that suite (`server-admin/test/restore/intake`) passes.

Outside Owns: packages/server/src/intake/rows.ts, "no hash, no lost default" (S08's review)
Outside Owns: packages/server/src/intake/report.ts, `closeLoad` and `unclosedLoads`, the one place that closes a load
Outside Owns: packages/server/src/intake/settle.ts, `settleEarlier` closes the loads whose last row it settled
Outside Owns: packages/server/src/jobs/intake-load.ts, the job ends through `closeLoad`; `importsOn` is exported for the sweep
Outside Owns: packages/server/src/jobs/intake-sweep.ts, the notice, the load that waits with the import off, and the closing
Outside Owns: packages/server/test/intake/rows.test.ts, a test of the rule in `rows.ts`
Outside Owns: packages/server/test/intake/load.test.ts, tests of both ends without a hash, of `imports_off` through the sweep, of closed loads; `stalled` now expects its notice
Outside Owns: packages/server/test/intake/load-end.test.ts, the notice in the ending commit; the workspace needs `notifications.inbox` for one
Outside Owns: packages/server/test/intake/hand-over.test.ts, the test that empties fields gives its links a hash, since without one the new rule keeps a default
Outside Owns: packages/server/test/intake/sweep.test.ts, the workspace has `records.csv`, which its "import at work" means; settled loads made by hand have counts, as real ones have; one commit more, the closing, is counted
Outside Owns: docs/DECISIONS.md, three lines: `imports_off` through the load's own turn, first pass only, the closed load

Deviations:
- `imports_off`: the sweep does not end the load itself, it wakes it. Only the load's own turn can cancel the import and wait for its last write.
- The unused column (`Legacy code`) is taken out of the plan by the person's correction. It is asserted in `noHome` of preview and report; `unusedColumns` is then empty by design, so `confirm_columns` is not on this way.
- `foreignCurrencies` is not on this way either: the currency comes from a column. The foreign money is SEK beside the workspace's EUR.
- Once the staged rows are not the load's any more, a report tells `created` and `updated` only; `rows` is their sum and `skipped` is 0, because the ledger knows no more.

Not closed, for whoever plans next:
- A self-reference field that itself has a default can still lose it after an end without a hash; the preview shows it in `clears`. By reading, not tested.
- If `records.csv` goes off and on again while an import waits, its event is already gone and it stands until the import's own sweep. By reading.
- A load that ended before this change and whose ledger the 30 days already removed would be told as 0 created. The feature is new, so no such load is expected.

For S13a: three DECISIONS lines are written. `tools/test/count-baseline.json` was not touched; this step adds 18 tests and removes none: `load-path.test.ts` 3 (new file), `load.test.ts` 14 (61 now), `rows.test.ts` 1.

Existing code (rule 14): nothing searched, nothing copied; the step is about this platform's own parts.

NOT FROM BLOCKS: none, no screen.

Skipped: none.
