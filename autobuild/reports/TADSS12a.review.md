# Review of TADSS12a: Rates, split, ceiling, reading the funds

One problem found and fixed. **It changes migration 4111 in place, so every other local database must be rebuilt once before the
next test run there** (`autobuild/steps/TADS-contract.md`, section 5): drop the databases of `tools/db/lib.mjs`, `pnpm db:setup`, both
`pnpm db:migrate`, then `pnpm test tools/seed/platform.test.ts`. Without it the global setup stops with `MigrationChangedError`. Done in
this lane. 4111 is not in `origin/main`, so nothing hosted has it.

## Problem 1: a rescale loses the accounts' shares (serious; the point the builder named)

- **What happened.** `rescaleLimits` made each limit from the last limit, rounded down. Limits 600, 390 and 7 of 1,000, then a total of 1,
  then 1,000 again: 0, 0 and 0, for good. A total of 3 left two accounts equal. Each change of a total could also take one unit more.
- **When.** Lead finding takes almost all of the budget, or staff set a very low ceiling for a while, and the share changes.
- **Does it break the brief?** Yes, although the code followed its formula. Q41.1131 says "limits keep their shares"; the brief keeps the
  limits at a total of 0 because "else the shares would be lost for good", and asks for "back again: the old shares". No money was at risk:
  the error was always downwards. The tenant's advertising would have stood still until somebody split again.
- **Fix.** `ads_limits.base_minor`: an account's limit as last set, and on the budget's row the total it was a part of. Every new total is
  divided from these two, so a limit is rounded once, however often the total changed. `setAccountLimits` writes the base of all accounts;
  an only account that gets all gets a new base. `split_minor` keeps its meaning and is written as before.
- **With it:** when the total falls and an account's rate is not known, no limit rises. Without this the new formula could raise one that a
  higher rate had made smaller.
- **Rejected:** writing nothing for a small total (the limits would stand above a budget that can be spent), and never below one unit (the
  shares would become equal). Both in `docs/DECISIONS.md`.
- **Tests.** Four new ones in `split.test.ts`, a remainder of one unit in the test of lead finding's share, and in the 1,000 generated splits
  the way back to the exact split. Four of the changed tests failed on the builder's code. Four planted mistakes in the new code were each found.

No existing assertion was removed or loosened.

## Changed files

- `packages/db/migrations/tenant/4111_ads_limits.sql` (column and check `ads_limits_base_min`)
- `packages/db/src/schema/tenant.ts`
- `packages/db/test/ads-accounts-tables.test.ts` (the new check refuses -1 and takes 0)
- `packages/server/src/advertising/limits/share.ts` (`BudgetRow.baseMinor`)
- `packages/server/src/advertising/limits/split.ts`
- `packages/server/test/advertising/limits/split.test.ts`
- `docs/DECISIONS.md` (one line), `autobuild/FABLE_OWED.md` (the line of the brief), `autobuild/reports/TADSS12a.review.md`

No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Checked and found right

- **Rounding.** Five amounts worked out by hand in each direction, other than the test's (EUR to SEK, JPY to USD, USD to JPY, KWD to EUR, EUR to
  KWD), and `rateUp` of 7 and 2: all as expected.
- **A currency without a rate** never reads as free: the split refuses with `no_rate`, the ceiling is 0, no limit is raised.
- **One euro promised twice.** The split fills only min(budget, ceiling) less what is claimed. Between lead finding's commit and
  `budgetShareChanged` the limits can stand higher; the guard's total (TADSS13) must bound that time, and it takes the same `budgetTotal`.
- **Two callers at once**: everything that decides holds the row of `ads_settings`; the order of the locks is the brief's.
- **Frozen rates**: a stored one always wins; another currency of the budget, a stale day and mixed days give null.
- **The peak, `shareMonths`, funds, port text, `look`, attack case A8-19**: as the brief says, and the tests prove it.
- **Tenants**: every query names the tenant; another tenant's account is `not_found`.

## For later steps, not changed

- **TADSS12b.** A change of the budget's currency now leaves both `split_minor` and `base_minor` of the budget's row in the old currency. Convert
  both on that row; the accounts' bases are in their own currencies and stay.
- **TADSS13, TADSS26a.** The ceiling is converted with the higher of the months' rates (the brief's signature), not with today's rate alone
  (Q41.1134). It can be a little above 5,000 US dollars at today's rate.
- After a rescale without a rate the limits can stay lower than their shares until the total changes again. That is the safe side.

## Commands run, all in the lane

- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0.
- `pnpm exec vitest run packages/server/test/advertising`: 12 files, 341 tests passed.
- `tads-checks.mjs tests` with the five files: 5 files, 149 tests passed. `free`, `scope`, `attacks --step TADSS12a`, `owed`: ok.
- `pnpm exec vitest run packages/db`: all 3,305 tests passed, but **the run ended with exit 1**: the clean-up (`afterAll`) of
  `packages/db/test/storage-default.test.ts` passed its 10 s limit while it dropped its databases beside the other lanes. Alone it passes
  (4 tests, exit 0). It does not touch these tables. If the full run shows it again, it belongs in `autobuild/FINDINGS.md`.
- Not run: the full `pnpm verify` and `tads-checks.mjs save`, as the task says.

This review was made in the second lane before the full verify; the orchestrator brought it in with the step. Code reviewed and code built are the same: `git diff 71330b9f1 HEAD -- packages tools` limited to the files of the step prints nothing.
