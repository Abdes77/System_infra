# Merge 11 of main (30 December 2026, between T16CS01b and T16CS07a)

Main 4695771d6c: bundles 16 and 17, TIP10, TIMPUR, TUI19 and the keeper's repairs 25 to 27, among them both tests that measured time and turned this track's run red (`hostile.test.ts`, `text.test.ts`).

- Conflicts only in `autobuild/FABLE_OWED.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` (main's part first, then ours; compared by script, no line of either side lost) and `tools/test/count-baseline.json`: 3,708 files, 169,219 tests, 89 skipped. A file one side changed is that side's; the eight files both changed are taken from the complete green verify of this track's content on main 0a1f28e748.
- It touches no code of this track, so it has no review of its own.
- `autobuild/plan.json` and `state.json` are ours, unchanged; `autobuild/archive` equals main's (order 1205, point 4).
- Kinds of `platform.retained_archives` (orders 1190, 1205): main holds six, `4179_retained_stock_ledger.sql` holds those and `stockledger`. `payments` and `ledgeraccounts` are in no code of this tree yet. They go into 4179 with the merge that brings T15I and T18L; T16CS16 waits for T15I in main, so that merge comes before this track can land. The test in `autobuild/wip/kinds-of-retained-archives-test.patch` goes in with it and fails when a kind the code writes is missing in the list.

# Merge 12 of main (30 December 2026, the same pause)

Main 9a262aa7a4: the repaired `autobuild/ab.mjs` (orders 1162, 1199, 1216) and a repaired time test of `webhooks.test.ts`. No conflict, no code of this track; no review of its own.
