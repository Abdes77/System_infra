# Review of TAS5S27

No changes needed.

Nothing under `packages/` was changed, so there is no full `pnpm verify` of this review (the brief asks for one only after a change). The builder's
run (exit 0 in 4136 s) was not repeated. No frozen contract file changed.

## Run in this review

- `pnpm exec vitest run packages/print/test packages/server/test/share packages/server/test/print packages/server/test/reports`: 1559 passed, 2 skipped,
  none failed. The two are the KPI measurements the builder names.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Six changes made by hand to see whether the tests notice. The files were put back and compared byte by byte.

| Change | Result |
| --- | --- |
| `chart` mapped to `report.chart` | red in `wired.test.ts` and `page.test.ts` |
| the types of the configuration handed in without the policy's hidden fields taken out | red in `copy.test.ts` |
| the end field not read in the "reaches into the period" condition | red in `copy.test.ts` and `page.test.ts` |
| groups without an amount kept when there are more than 50 | red in `screen.test.ts` |
| the total of a list not counted as a converted amount | red in `page.test.ts` |
| `convertsMoney` not set back when a block is left out | still green, see below |

The builder's other mutation, a calendar with no period, was not repeated.

## Found and left as it is

- **Minor, read in the code and not run.** An own filter of a calendar that already uses all 10 levels (`EXPR_MAX_DEPTH`) and is an `and` at the top works
  on the screen and is refused in the copy. The live block merges the arguments of the two `and`s (`andExpr` in `packages/blocks/src/blocks/list/query.ts`);
  the copy puts the filter whole inside a new `and`, one level deeper. So the builder's remark that the live calendar combines its filter as well does not
  make the two equal. The brief asks for exactly this form ("kept whole, in an `and` with the period"), and a refused list is counted as missing, not
  silent. Merging would be a small change if a filter that deep ever occurs.
- **Minor.** Setting `convertsMoney` back in `mapBlock` cannot be reached today: every block sets it after its last check. It is harmless and mirrors what
  is done for `notPart`.
- **Minor.** A block whose `visibleWhen` hides it still counts for the line about currencies, because `screenPage` does not evaluate conditions. The
  sentence says "where the screen shows", so it stays true.

## Checked by reading

- **`report.chart`:** the functions pulled out of `chartModel` and `printChart` do what the old code did; `chart.test.ts` is unedited.
- **`screen.chart`:** order of the currencies, the limit of 4, the lines for missing groups, a hidden measure (no value and no currency), a refused total.
- **The calendar:** the period of a week, a month and an agenda against the live block's rule; days and instants from `rangeFilter` and `periodOf`; the form
  of the own filter checked before it is wrapped; the first day of the week as `firstDayOfWeek` finds it; unbounded lists above the line of the period.
- **What the sender may see:** `exportAccess` comes before `screenPage`, and `hiddenFor` gets its policy, so a field hidden from the export alone is out of
  the filter too. `buildPrint` still reads with the same narrowed store and policy.
- **The line about currencies:** each of the five blocks against the brief, and against where the live blocks convert.
- **The builder's four deviations:** each is reasonable; points 2 to 4 have their lines in `docs/DECISIONS.md`. The gate's check on `money.currencies`
  is satisfied by a comment, as the builder says; the behaviour is proved by the case in `copy.test.ts`, with the feature and without it.
- **Tests of today that changed:** only those the brief names, and none was loosened.
- **Scope:** no protected path, migration, dependency or copied file; `THIRD_PARTY.md` needs no row.
