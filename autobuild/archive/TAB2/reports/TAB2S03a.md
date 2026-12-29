STATUS: DONE

# TAB2S03a: Results of units, on the platform

New: `packages/server/src/experiments/measure.ts` (what both homes share), `packages/server-admin/src/experiments/measure.ts` (the platform's SQL: `measurePlatformSlice`, `dueTests`), and in `packages/server-admin/test/experiments/`: `figures-platform-home.ts`, `platform-figures.test.ts`, `measure.test.ts`. No migration. Tree check before the work: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7` printed `TAB1S07, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'platform FS01..07: ' packages/server-admin/test/experiments/platform-figures.test.ts`
   printed `tab2-checks: 7 tests passed, every asked name among them`.
2. `measure.test.ts`, 22 cases, all passed. The list of the brief and the case that shows each:
   - two slices at once over 1,000 units, 20 rounds: "two over 1,000 units count each unit once, in 20 rounds without a deadlock" (two goals due at the same moment, two stages)
   - 20 overlapping slices of 10 units: "20 of 10 units that overlap"; it counts the units asked for in vain and demands at least 20
   - a cut connection: the backend is ended with `pg_terminate_backend` after the totals were written; neither totals nor units remain, and the next slice counts each unit once
   - a kind that throws (rejects, throws at once, answers no map), one that is too slow and answers later, one that names strangers
   - a takeover: committed while the kind is asked (the kind answers only after the signup is through, so a signup that waited would fail the test), while the slice writes (the signup is seen blocked, then gets the settled row), and not yet committed (passed by); one result each time
   - a test that ends while the kind is asked, while a slice writes, and in a transaction not committed yet
   - 100 open tests of kinds without `measure` or not registered do not keep the measurable one out of `dueTests` with `limit` 10
   - the plans of `dueTests` and of the slice's own query use `experiment_units_due_idx` with 100,000 rows
   The tests bite: with each of these taken out of the code at least one case failed: the compare of `due_at`, the compare of `goals_done`, the whole compare, the lock on the test, `skip locked`, the lock on the units, the filter by kind.
3. `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: `Test Files 20 passed (20)`, `Tests 460 passed (460)` in 7 of 9 runs. The other two failed at one test that is not of this step, see `Flaky:`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

Verify: exit 0 in 1199 s

Flaky:
- `packages/server-admin/test/experiments/baseline.test.ts`, "the stored forecast knows hitShare and challengers" (TAB2S06b): failed in 2 of 9 runs of the two folders, passed in 3 of 3 runs alone and in the full verify. The output I captured (the second failure) was `daysFor50` 203 instead of 202. The test uses nothing of this step. Likely cause, not proven: the stored forecast works out its units per day from the running clock, the expected one from exactly 7, and the result lies at a rounding edge. Not repaired here, and not run on the code before this step. It can fail a later full verify.

Rule 14: nothing generic, nothing searched outside. Reused: `settle`, `goalOrder`, `badGoalKeys` (reading.ts), `within` (start-forecast.ts), `throttledReport` and `reportableError`.

Deviations:
- `addsOfSlice(settled)` has no `goals` argument: the fixed order is that of the key (goal, stage, version), which needs no goal.
- `askKind` has a fifth, optional argument `limitMs` (default 10,000), so that both homes have one time limit.
- Outside "Owns": `canBe` (reading.ts) and `within` (start-forecast.ts) are now exported, instead of a second copy; the list of public names in `packages/server/test/experiments/kinds.test.ts` got the seven new ones.
- The write also takes the test's row `for share`, which the brief does not name; see below.

Skipped: none.

Settled details:
- The test's row is held `for share` during the write. Without it a test could end between the look at its state and the commit, and an ended test's totals would change. A stop waits for one short transaction; slices share the lock; a signup does not ask for it.
- `due_at` is compared as text, because a `Date` loses the microseconds. `counted`, `goals_done` and `due_at` are compared after the lock, in `settleUnits`; version, stage and `seen_at` come from the locked row.
- A unit whose row another transaction holds is passed by and comes again in the next slice. `asked` counts it, `settled` and `postponed` do not.
- A failing kind: `ExperimentError` `measure_failed` or `no_answer`, `detail: { kind }`. The kind's own message is dropped (it may hold data), its stack frames stay.
- Bad values are reported by the code `bad_value` through `throttledReport`: at most once in ten minutes per kind and process, which stands in for "once per tick" (F5). Strangers in an answer are ignored and not counted as bad.
- A test with a goal key that cannot be measured is skipped and reported (`goal_key`). `dueTests` still names it, so it takes one place of the `limit`; such a test is refused at its start since TAB2S06b.

For later steps:
- TAB2S03b reuses from `@erp/server/experiments`: `measuringKind(test, scope)` (F8 and F2: the kind, or null), `SLICE_UNIT_COLUMNS` and `sliceUnitOf` (read and lock with the same columns), `askKind`, `settleUnits(goals, read, locked, values, now)`, `addsOfSlice(settled)`, `measuredKinds(scope)`. A home adds only its SQL. In a settled unit an empty `adds` means postponed.
- For its tests: `meeting(count)` and `dbWith(wrap)` in `figures-platform-home.ts`.
- TAB2S07a: `measurePlatformSlice` throws when the kind fails; give that test to `except` of `dueTests` for the rest of the tick. `more` says only that the slice was full, so also stop when a slice settled and postponed nothing.
