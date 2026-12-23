# TIMPKS11 review

The readings, verdicts and tables are right; no figure changed. The new sections of docs/ARCHITECTURE.md and docs/HOWTO.md did not match the code in five places. All five are corrected; only those two documents changed.

## Problems found and corrected

1. **Ambiguous dates described the wrong way round (medium), docs/ARCHITECTURE.md 6j.** It said that day or month first "is left out, not guessed". `detectColumns` gives `format.date` day first with `dateAlternatives`, and `proposePlan` maps it that way and lists `date_order` as open. A later track that trusted the text would import guessed dates without asking. The section now says so at both functions.
2. **The 95 % rule claimed for every kind but `text` (low), same place.** It does not hold for `longText`: one cell over 255 characters or with a line break is enough. Now stated for the kinds it holds for.
3. **`loadOrder` promised that every reference points to an earlier level (low).** Objects in a cycle, and those that point to them, are one last level without that. Added.
4. **A new dictionary language needs two more places (medium), docs/HOWTO.md.** Without its entry in `FILES` of `test/dictionary.test.ts` the rules D1 to D3 are not checked on the new file; without its bare word for a name in `BARE_NAMES` of `src/propose.ts` that word alone can decide a table's type. Added.
5. **A transform that reads a second column (low), docs/HOWTO.md.** It also needs `namedColumns` in `src/plan.ts` and `src/apply.ts`. Added.

Also corrected: there are 61 fixture tables, not 60.

No code changed, so there is no new test.

## Checked

- The public functions in section 6j against the source: 13 exports, the limits of O1, the plan limits, the match scores, the given types.
- KIMP2a, KIMP2b (all, held-out and fresh), KIMP9 and K6 agree between `autobuild/kpi.json`, docs/KPI_LOG.md, docs/BUILD_REPORT.md and the report. The step's check measures the KIMP readings again and got the same. KIMP2b is called missed everywhere.
- The figures quoted from TIMPKS09E and the TIMPKS10 review, and the two wrong fields.
- Three of the four foreign tables that got a type (payments and short invoices in English, short stock list), run with made-up rows: all still get `sale`, the stock list with nothing open. The Swedish payments table was not run.
- `.tmp/timpk-verify.log` ends with `verify: ok in 1006.3 s` and `exit 0`, as the report says.
- The added `kpi:ai` row agrees with docs/acceptance/suites.json.

After the last change all 17 checks of the step exit 0. The full `pnpm verify` was not run again, as the brief says; the builder's run was before these document changes. K6 was not measured again. No frozen contract file changed, no file was copied, no package added.
