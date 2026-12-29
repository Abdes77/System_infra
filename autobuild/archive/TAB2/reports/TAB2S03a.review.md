# Review of TAB2S03a

No changes needed.

## Checked by reading

- **Twice or never.** The write reads the units again under their lock and compares `counted`, `goals_done` and `due_at`
  with what was read. `due_at` is compared as text, so microseconds count. Goals, version, stage and `seen_at` of a
  started test or unit do not change, and version and stage come from the locked row. A postponed unit gets a `due_at`
  after `now`, so it cannot look like the one that was read. A unit that is passed by keeps its `due_at` and comes again.
- **Two goals due at the same moment.** `goals_done` tells them apart. Units with equal `due_at` at the edge of two
  slices stay due and are read again.
- **A commit whose answer is lost.** The totals and the units are in one transaction, so the next slice sees both or neither.
- **A test that ends in the middle.** The test's row is held `for share` before any unit is locked. A slice that waits for
  a stop holds no unit meanwhile, and an ended test gets nothing more.
- **Circles of locks.** The order is always test, units (never waited for), totals in the order of their key.
- **Visitors.** A new visitor needs no lock of a slice. A signup that takes a visitor over waits at most for the write
  transaction, never for a kind. `experiment_unit_note` does not lock the test's row. I read its version in 4304, the
  one in force, not only 4303.
- **A failing kind.** Its message is dropped, a late answer is lost without an unhandled rejection, strangers are ignored.
- **`dueTests`.** The filter by kind stands in the SQL.
- **Scope.** No file of another track, frozen test or migration was changed. No code was copied, no key is in it. The two
  new exports (`canBe`, `within`) avoid second copies.
- **Deviations.** `addsOfSlice` without `goals`, and the fifth argument of `askKind`: harmless and recorded. The brief of
  TAB2S03b quotes neither signature.

## Checked by running

- `node autobuild/steps/tab2-checks.mjs named 'platform FS01..07: ' …/platform-figures.test.ts`: 7 tests passed.
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 20 files, 460 tests passed, in 2 of 2 runs.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again: TAB2-common.md leaves it out for reviewers, and no file of the step changed.
- Five parts were taken out of the code one at a time, then restored. `measure.test.ts` failed each time: the lock on the
  test (2 cases), the compare of `due_at` (1), the compare of `goals_done` (1), `skip locked` (4), the filter by kind (1).
  The report's other two claims of this sort (the whole compare, the lock on the units) were not repeated.

## Low, left as they are

1. The comment above `ExperimentError` (packages/server/src/experiments/errors.ts, a file of TAB1) lists the codes of the
   engine; `measure_failed` and `no_answer` are not in it.
2. An open test with a goal key that cannot be measured stays at the head of `dueTests` and takes one place of its
   `limit`. Its slice answers `asked: 0` and does not throw. TAB2S07a should put a test in `except` for the rest of the
   tick also when its slice asked for nothing.
3. The unsteady test the report names (`baseline.test.ts`, "the stored forecast knows hitShare and challengers", of
   TAB2S06b) did not fail in my two runs. It was not looked into and can still fail a later full verify.
4. `erp_test` on this machine holds four tests without units, of kinds `standin.measure.r…`, made between 16:59 and 17:03
   UTC, before the step's full verify. They probably come from the builder's trials with broken code. One such row of my
   own trials was deleted; these four were left. No measured kind has their names, so `dueTests` never names them.
