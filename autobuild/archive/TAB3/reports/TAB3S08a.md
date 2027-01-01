STATUS: DONE

A version of a platform thing is put into use and taken back in one transaction with its record, its test and the kind's own change (`packages/server-admin/src/experiments/apply.ts`), and a stop of a watched test takes the winner back first.

Verify: exit 0 in 1245 s

## Done when

- **`needs`, the stories.** `node autobuild/steps/tab3-checks.mjs needs TAB3S08a` → "has what it needs (TAB7, TAB1S08c)". `... told platform list,start,arm,touch,apply packages/server-admin/test/experiments/platform-guard.test.ts` → "42 stories passed for platform"; `told platform apply` alone → "9 stories passed for platform".
- **The migration.** 4325, 4326 and 4327 ran for dev, test and split; a second run applies 0 files. `pnpm check:migrations` → "migrations ok: 160 migration files". `pnpm test packages/db` → 113 files, 3278 tests passed.
- **What TAB3S05 could not test.** The two cases named "TAB3S05 left it" in `apply.test.ts`: an apply with a `never` touch, and with `recheck` under a new list, two real sessions, both orders.
- **`apply.test.ts`.** `... passed 20 packages/server-admin/test/experiments/apply.test.ts` → "62 tests passed"; three more runs in a row gave 62 of 62, and it passes with the split databases. Where each item of the brief stands:
  - who may apply, by origin, verdict and measure; dropped versions; a list saved in between; an apply without a test: "who may put which version into use"
  - an old `rev` for apply, wait, decline, end, stop and undo: "the rev a caller decided on"
  - two at once in both orders, a start of another test, and the 200 rounds with kinds whose `facts` read the platform: "two sessions at once, in both orders"
  - a kill after each write, for ten moves: "a process that dies"
  - an `apply` or `undo` that throws, or that wrote and then answers `changed_since`: "a kind that does something wrong"
  - undo twice, and after staff changed the thing: "an undo"; each outcome of a stop: "the ways out of `watching`"
  - the verdict seam outside a software test: "the figures"
- **Rules package.** `pnpm test packages/experiment-rules` passes; `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` → target met, 0 of 100,000 broken; `--plant all --gate` → 24 of 24 found.
- **Suites.** `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/experiment-rules` → 49 files, 1404 tests passed. The phases typecheck, lint and check each exit 0. The full verify is the line at the top.

Rule 14: nothing generic. Locks, records and moves of this platform only; no package was searched for or added.

Deviations:
- **Three migration files, not one.** `check:migrations` refuses an index on an existing table without `concurrently`, and such a statement needs a file of its own: 4325 has the two checks, 4326 and 4327 one index each. The next free number is 4328. I dropped and rebuilt the five local databases while I changed them, as TAB3-common.md allows.
- **The order of `rev` and the repeat.** The brief answers a repeated apply before it compares `rev`; the frozen story GS35 wants the second of two staff refused. So a given `rev` is compared first; without one the same id is answered.
- **A file the brief does not name**: `packages/server-admin/src/experiments/applies.ts` (the SQL of the records, the registry, the inner undo), because `store.ts` and `apply.ts` need both and must not import each other.
- **`packages/server/test/experiments/gates.test.ts`**: its list of exports has one more name, `useRefusal`, the check of one version that the brief wants shared. It lets nothing pass.
- **`experiment-policy-tables.test.ts`**: the comparison of the tenant's table with the platform's leaves out the two checks of 4325 by name until TAB3S08b adds them there.
- **`docs/KPI_LOG.md`**: my first KTB 6 run wrote its row under the wrong step name. I put the file back with `git checkout -- docs/KPI_LOG.md` (it held no other change) and measured again with `KTB_STEP=TAB3S08a`.

Settled details:
- **`leftToStaff`** is a new rule in `packages/experiment-rules`: nobody but staff applies a winner that waits, whatever the mode says by now (GS38).
- **`applyRefusal` takes `watchedBy`** (optional). A kind may go without a verdict only for a test it watches itself; without this a process that says nothing of its origin could apply an engine-watched test without figures. Left out it means the kind's own test, because the frozen reference home does not pass it.
- **`applied` is refused with `wrong_state` while a return is wanted**, for `endApplied` and for the stop. The brief does not say this; otherwise a winner that touched a limit would stay for good.
- **An apply does not compare what is in use with version `a`.** The reference home in memory refuses `changed_since` there; the brief's order of checks has no such step. If staff changed the thing during a test, the AI may put its winner over that, and an undo brings the staff's change back. TAB3S14 may want to look at this.
- **Names.** Events `applied`, `returned`, `finished`, `waits`, `declined`; audit actions `experiments.decide` (applied, declined), `experiments.undo`, `experiments.finish`, `experiments.waits`. Codes: `watched` for `endApplied`, `by_staff` or `not_decided` for a decline, `staff` for an undo by staff.
- **Event detail.** The event of a stop has `undone: true` or `false` when a winner was in use; a kind's stop then leaves an audit row too. An undo after the test ended has no event; its audit row has the target `experiment_apply:<id>`.
- **Undo codes.** An undo code may end in a currency (`price_floor:EUR`), and the code that stands as `return_wanted` is taken as it is, whatever its spelling.
- **`recheck` that loses to an apply** changes nothing in that tick: the test stays under the old list, for which the guard does not give the winner, and the next tick wants it back.
- **Staff apply without the verdict being read**, so figures that cannot be read do not hold them up.
- **Locks.** No transaction outside the table of TAB3-common.md; `waitForStaff` takes the row alone, `declineWinner` the subject first.

For later steps:
- **TAB3S08b** reuses from `@erp/server/experiments`: `applyRegistry`, `applyReason`, `versionWithoutTest`, `repeatedApply`, `versionToApply(kind, asked, run)`, `putBack` (savepoint), `mustAllowUndo`, `undoMark`, `undoMarkOf`, `blockedStop`, `applyMove`, `returnMove`, `finishMove`, `waitMove`, `declineMove`. `endPlatformTest` in store.ts shows the order of a stop. Its migration repeats the two checks of 4325; then take `PLATFORM_APPLY_CHECKS` out of the tables test and merge `BAD_PLATFORM_APPLIES` into `BAD_APPLIES`.
- **TAB3S08b, stories**: `StoredGuardHome` has the whole group `apply`; a home answers `applyMoves()` (`ApplyMoves`). The things in use are rows of `things_of_tests.in_use` in the **platform's** test database, with rights for `erp_admin` only. A tenant's kind needs the table in the tenant's database; a right for `erp_client` breaks the frozen list of that role, so open the tenant with `getTenantDb(id, 'admin')` there.
- **TAB3S09a**: `undoApply` answers `changed_since` and leaves the test open; the stop by the watch then ends it as `stopped`, `undo_blocked`. The caller must let the transaction of a refused undo commit.
- **TAB3S10a**: `decide` calls `applyVersion` with `rev`, or `declineWinner`; the stop's `undone` is in the detail of its event.
- **TAB2, or this track's closing**: one line in `verdict.ts` (`fromReport`) connects `reportOf`; until then only staff, and a kind that watches itself with a `share` or `rate` goal, put a version into use.

Skipped: none.
