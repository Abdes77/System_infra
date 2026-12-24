# Review of TADPS07b

Two problems in the code, one in a test and one in a document; all four are mended. No frozen contract file was changed.

Changed after the full run: packages/server/src/advertising/policies/findings.ts, packages/server/test/advertising/policies/findings.test.ts

## Found and changed

1. **Medium: an unknown parameter of a stored rule was dropped without a word.** `paramsOf` leaves a name nobody knows with the signal's parameters so that the signal throws and the subject is `bad_input` (`docs/DECISIONS.md`, TADPS06a). `findings.ts` picked the known names for `waste`, `pacing`, `fatigue` and `anomaly`, so such a rule was judged as if the name were not there. The set now goes to the signal whole; for `waste` only `minSpendMinor` is converted. New test for each of the four signals.
2. **Low: a difference of exactly 3 leads could give no finding.** Leads have parts, and 4.1 - 1.1 is a little below 3 in floating point, so `notify_anomaly` left the finding out. It is now compared at 6 decimals. New test with 4.1 and 4.099999 against a median of 1.1.
3. **Low, test: "rows in another order give equal bytes" turned the rows of campaigns only.** The waste and fatigue signals read the rows of ad groups, keywords and ads. The test now turns those too; the code passed as it was.
4. **Low, document: a reason that does not hold.** The step's decision says the day cases ask that an ad group above a keyword or an ad is old enough too. I took that check out for keywords and ads, and all 187 tests still passed. The brief names only the object and its campaign. I kept the check: it is the careful side, and nothing in a group is older than the group. A line in `docs/DECISIONS.md` corrects the reason.

Against the code as it was, the five tests of points 1 and 2 that show the faults fail; with the mend all pass.

## Checked, nothing to change

- **What must not be judged**: no counted result, goal `visits`, ages 6 and 7, an open change on the object or above it, a paused parent, an object of a person. The code matches the brief, and A-17 and A-19 prove it.
- **Windows**: 28 and 90 days end with the last settled day; `figuresMissing` is at the right day; fatigue and anomaly get the full window their signal reads.
- **Month**: null for an unread day, a broken row or two rows of one day; before `minDay` or in the month before there is no finding.
- **Money**: `usdToMinor` and the cost per lead are exact and round up.
- **The builder's four readings**: 1, 3 and 4 agreed; 2 is point 4 above.
- Scope, secrets, licences: pure functions and tests, no new package, nothing copied, no stub.

## For later steps

- **TADPS08b**: `results_not_measured` can come up to three times a day (both waste rules and `move_budget`); `decideDay` must make one of it.
- **TADPS07c**: `usdToMinor` throws `RangeError` for US cents that are not whole, and that stops the day. `checkRule` allows only whole ones for `targetUsdCents` and `minSpendMinor`, so it needs a rule stored past the check.

## Commands, after the last code change

- `node autobuild/steps/tadp-checks.mjs tests` with both test files: 187 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `tsc` over `findings.test.ts` with a temporary config (removed): no error.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen`, `attacks --step TADPS07b`: ok.
- The full `pnpm verify` was not run (contract section 1); `TADPS07b.verify.json` records the builder's run, which is older than the changes above.
