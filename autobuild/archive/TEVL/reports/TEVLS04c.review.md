# TEVLS04c review

## Problems found

1. **Minor (correctness, a test the port dropped): an errored scenario had no line in the
   "Scores by scenario" table.** In the source's grid, a scenario that was not played or judged
   shows "no result", and the source test checks for it. The port's table listed only scenarios
   that had rows, so an errored scenario showed up only further down under "What failed". The
   port also dropped that test assertion.
   Change: `packages/ai-evals/src/report/html.ts` (`scenariosBlock`) now adds one line per
   scenario that has errors and no row: a neutral row, dashes in the label columns, and
   `status('warning', 'no result')`, all escaped. The errors case in
   `test/report.test.ts` now checks that `demo.slow` and `no result` appear in the scenario table.

2. **Minor (correctness): `writeReports` let bad dates through.**
   - It took impossible days such as `2026-02-30`, because `Date.parse` rolls them over.
   - An invalid `Date` threw a raw `RangeError` instead of `EvalConfigError`.

   Change: `packages/ai-evals/src/report/write.ts` now does a round-trip check on the calendar
   day and rejects an invalid `Date`. `test/report.test.ts` now covers both cases, plus a `Date`
   value that is turned into its UTC day.

3. **Minor (honest tests): ported cases had lost assertions the source made.** These assertions
   apply without the source's fixtures, so I restored them:
   - the judge's summary is escaped; the count of escaped places goes back to 6, as in the source
   - `n/a` is shown for a criterion the judge did not score
   - the stand-in run shows "Conversations without a broken rule" and no `cell-good`
   - the Markdown criterion line shows `–` when there is no baseline, and the mean score is a
     number

   The test rows gained a third row (`demo.quiet`) for these cases, so the expected counts
   became `2 of 3` and 3 scenarios.

## Checked, no change needed

- Escaping: every interpolated string in `html.ts` goes through `escapeHtml` of
  `@erp/print/html` (`esc` is a one-line wrapper over it). Numbers and fixed text are the only
  values that are not escaped. The `<style>` block holds only fixed text.
- The gate grep over `src/report/html.ts` (physical directions, bare `left:`/`right:`,
  `<script`, `http(s)://`) finds nothing.
- `grep -rn "function esc\b\|&amp;" packages/ai-evals/src` prints nothing.
- Exports in `src/index.ts` are additive only.
- No frozen or "Do not change" path was touched: `src/run/**`, `ports.ts`, `packages/print/**`,
  contract files.
- The how-to example uses only the public exports of `@erp/ai-evals` and
  `@erp/ai-evals/testing`, has `// howto:start` and `// howto:end` markers, and is 29 lines
  between them.
- `THIRD_PARTY.md` has rows for `markdown.ts`, `html.ts` and `report.test.ts`. There are two
  `docs/DECISIONS.md` lines.
- Nothing was copied from a disallowed source, and no screen or route was added.
- The Markdown summary does not escape text, the same as the source. It is developer output
  for a pull request or a log, and GitHub sanitizes the HTML in it.

## Frozen contract files changed

None.

## Commands

- `pnpm test packages/ai-evals/test/report.test.ts packages/ai-evals/test/howto-example.test.ts`:
  2 files, 12 tests passed.
- `pnpm --filter @erp/ai-evals typecheck`: clean.
- `pnpm verify`: exit 0 (905 files passed, 32601 tests passed, 30 skipped, 865 s). The
  tenant-restore test the builder saw fail as a flake passed in this run.
