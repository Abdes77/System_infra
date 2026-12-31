STATUS: DONE

The age of a stored total read on the reporting copy counts from the later of the copy's clock and `tx.asOf`, for the 120 seconds of a pending total and for the one hour of `trusted`. The gaps in the proofs of TS9CS05b (findings 3 and 4 of the Fable review) are closed, and row ST-4 of the threat model says which standby it means.

## Done when

- `pnpm test packages/records/test/rollup packages/server/test/reports packages/server/test/print`: `Test Files 40 passed | 2 skipped (42)`, `Tests 926 passed | 2 skipped (928)`. This step added no skip; the two skipped are tests that run only under their own command.
  - `computed-at-copy-clock:` in `store-answer.test.ts`, two cases on both storages. Pending, pass 100 s ago: `asOf` 200 s ahead of the database's clock is live without `computedAt`; `asOf` equal to the clock is stored with the time of the pass. Nothing pending, pass 100 s ago: `asOf` 3,550 s ahead is live, 3,400 s ahead is stored.
  - `stored-each:` in `export-reporting.test.ts`, for the sales member (plain), `LEADS_ROLE` (a condition) and `EXPORT_WON_ROLE`, each as xlsx and PDF: exactly four `totals` answers in the build (two grouped, two total rows), each with `computedAt`. With the feature off none has one.
  - `print-stays-live:` in the new `packages/server/test/print/stays-live.test.ts`: a control, a server PDF, an e-mail, and the reading of every source file that calls `exportAccess`.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each, exit 0.
- Also run: `pnpm test:replica` (the copy's statement on a real hot standby), exit of the last file `Tests 6 passed (6)`; `packages/server/test/totals` with `test/isolation/reports-copy.test.ts`, 86 passed.

No full `pnpm verify` was run, as the brief says.

Red first: `computed-at-copy-clock:` on the old code, 4 of 4 failed (2 cases, both storages):
```
× computed-at-copy-clock: on a copy whose clock is slow the age of a total with a change pending counts from the time of the copy
AssertionError: expected '2026-12-25T03:49:39.979Z' to be undefined      (asOf 200 s ahead)
× computed-at-copy-clock: the hour in which "nothing pending" is believed counts from the time of the copy too
AssertionError: expected '2026-12-25T03:51:20.048Z' to be undefined      (asOf 3,550 s ahead)
```
The other two tags close gaps in proofs, not faults of the code, so they passed at once. Each was shown to fail with its fault put in for a moment and taken out again:
- total rows (no `groupBy`) forced live: all 6 `stored-each:` fail, all other `stored-*` cases pass, which is finding 3 of the review. The same with only the two-key total forced live.
- `{ rollups: true }` added in `print/render.ts`: the PDF case and the source case fail; in `print/email.ts`: the e-mail case and the source case; in `procedures/print.ts`: the source case.

Reused: `buildAll`, `definition`, `horizonPast`, `runPass`, `startRollup` (`packages/records/test/rollup/support.ts`); `both`, `copyOf`, `caughtUp`, `world`; `printWorkspace`, `pageWithRoot`, `printBlock`, `dealField`, `grantFeatures`, `accessOf`; `runJobsUntilIdle`; the mock of `@erp/records` in `export-reporting.test.ts`, which now also notes each totals answer. New in the product code: only `laterOf` (`directory.ts`). No generic piece, so no package search.

Deviations:
- `print-stays-live:`: no block of a print template asks the record store for `totals`. `print.totals` prints fields and formulas, a formula there refuses `SUM(relation.field)` (`not_allowed_here`), and report blocks are not registered for `print.document`. A PDF alone would therefore read no stored total even with `{ rollups: true }`. So the template prints two stored formula fields over the related deals (right figures: 2 and 1,234.75), and then every store the document was built with is asked for the same totals, which the live rollup holds: live, and no statement on the stored totals' tables during either. The control shows that a store with the option answers that query from the rollup.
- An existing assertion changed: `computed-at-copy:`, "a copy whose clock is ahead", used an `asOf` 3,600 s ahead and expects a stored answer. Under the hour rule of Interfaces 1 that total is now too old to be believed, so the case uses 3,000 s; what it asserts is unchanged.
- `directory.ts` changed too, as `trusted` compares in SQL with the copy's clock. The other text (`greatest(now(), $4)`) and the fourth parameter are sent only with `tx.asOf`; on the database itself the statement and its parameters are the old ones.
- "A person with a condition" in `stored-each:` is `LEADS_ROLE`. The condition of `CONDITIONAL_ROLE` is on the probability, which is no dimension of the rollup, so its totals are rightly live.

Skipped: none.
