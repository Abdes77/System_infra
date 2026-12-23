No wrong case and no error in the runner or the reference was found. Seven cases were added for rules that a wrong `src` could have broken unseen. `src` was not touched and no existing case was changed.

## Problems found

All medium: the cases are the specification of S03, and each of these mistakes passed all 181 of them. Each was tried as a single wrong change in an own version of the functions. The first five now fail; the two for `forecast` got their cases in the same way.

1. `n · squares` compared with `sum²` without the allowed part in 10⁹ (section 2). Such code refuses sound totals: 320 units of 0.1 are short by 2 parts in 10¹⁴ from rounding alone. Added to `lead.json`: "50/50, amount: every unit of the challenger has the same value, its squares are short by rounding only".
2. `uncutLead`: only the sum of the units of both versions compared, not each version [S8]. Added to `lead.json`: "uncut: null, because one unit stands with the other version in uncut, although the sum of both is the same".
3. `c` taken from the shares only, not the larger of the two numbers [S4]. Such code judges with too large an error and drops a version that is not proven worse. Added to `verdict.json`: "the same totals beside a second challenger that has no share yet: c is 2, not worse".
4. `complete` asked before the winner (section 3, order of lines 4 and 6): no winner case had `complete` true. Added: "ahead with all results in: the winner, complete changes nothing".
5. `complete` asked before `no_difference` (order of lines 5 and 6). Added: "both ends inside the band and all results in: no difference, not undecided".
6. `forecast` with `hitShare` 0 or `challengers` 0 ([S2], [S29]) accepted. Added to `forecast.json`: one refused case for each.

Low: the brief's "4 on each side of 50 units, 15 expected and 100 hits" was read over the three thresholds together (7 and 7) without saying so. The reading is sound, since every threshold has both sides; recorded in `docs/DECISIONS.md`.

The numbers in `TAB7S02a.md` are from before this review. Now: lead 73 (57 with figures, 16 that throw), verdict 69 (54 with units, 15 of rates), split 22, forecast 24, together 188.

## What was checked

- All 66 original answers of `verdict.json` were worked out by hand from the rules and the printed figures before `expect` was read: all agree.
- An own version of `leadOf`, `verdictOf`, `verdictOfRates`, `splitIsBroken` and `forecast`, written outside the repository from the rules (formulas over totals, bisection, chi-square by integration), agrees with every case, before and after the additions.
- About 20 single wrong changes to it. One is still not caught: `c` taken from the stages of a guard goal instead of `stages`. It differs only when a guard goal has other shares than the test itself, so no case was added.
- The runner fails for a wrong figure, a changed input, a missing function, too few cases and a fourth disputed entry. The disputed entries follow section 13.
- No file was copied, no dependency added, no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.

## Commands

- `run-cases.mjs --self lead verdict split forecast`: exit 0, `73 of 73`, `69 of 69`, `22 of 22`, `24 of 24`
- `run-cases.mjs lead`: exit 1, `the function leadOf is missing`
- `pnpm test packages/experiment-rules`: 4 files, 72 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full `pnpm verify`: section 12 of the track's rules puts this list in its place for S01 to S06b and their reviews.
