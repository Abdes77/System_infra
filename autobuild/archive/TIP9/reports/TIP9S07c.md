STATUS: DONE

# TIP9S07c: the shared suite as the real server meets it

"Old suite" below: the new `test/testing/faults.test.ts` run against `packages/units/src` of HEAD in a scratch copy. 10 of its 23 tests failed there (every new one); all pass now.

## Done when

### Every point

1. **`checks` cases need no TIP3 function.** `withMoney` is `needs === 'money'` (`suite/desk.ts`). Before: with the money functions throwing, the `checks` cases failed with "not there yet". Now held by the test `need no function of costs, prices or sale periods`: every `unit` and `checks` case passes.
2. **Key against id.** The comparison with the key was found done (TIP9S07b review). New: the stand-in's harness gives the required field an id (`id-of-needed`) that is not its key (`needed`) and turns it back in `profile.fields`; no rule of the stand-in changed. Before: a `unitClass` that names the required field by id slipped through on this harness. Held by `10.2 unitClass: known or unknown`.
3. **200 units.** The case counts only `unit.*` events, and `harness.ts` says `events()` gives only those. Before: a correct harness with an event of its own per change failed ("is 4, should be 3"). Held by `D26 at most 200 units: bringInUnits` and the test `whose changes write events of their own`.
4. **`days_held`** stays in the `unit` cases (they compare it in `place`); decision line added.
5. **Order of rows.** Decision line added. Before: costs sorted by day and periods by first day slipped through. New cases `10.2 unitCostEntries: in the order the rows were written` and `10.2 unitSales: ...`, both across two units. The stand-in grouped by the order of the ids asked: repaired (see Deviations).
6. **Third legal entity** `foreignEntity` (its currency is `USD` in the stand-in). Before: a `base` converted for who bore the cost slipped through. Held by `D21 borne by another entity: the holding's entity has the currency`.
7. **One purchase cost per holding.** Before: a server that keeps one per unit slipped through. `D19 a whole life: bought back, then undone` now gives the first holding a purchase cost before its sale, and checks that both stand. `soldUnit` takes an optional step before the sale for this.
8. **Hidden holder.** `unitHolder` naming no owner was found done (TIP9S07b review). New: both `unitHolder` and `unitHolders` must answer exactly `{ kind: 'unknown' }`. Before: a `unitHolders` that ignores hidden fields, and a `unitHolder` answering `own`, slipped through. Held by `D16 hidden: the party of a holding ...`.
9. **Two holds.** Before: a decision that ends every hold of the unit slipped through. New case `D23 a hold stops while one of two is open`, each of the two decided first in turn.
10. **Margin's price.** The TIP9S07b decision line is reworded, and a new line reads TIP9S07a's the same way. `D19 undoesSale for a unit that came back before without it` checks the margin when the unit is on sale again (before the undoing, and again after it): the asked price. Before: a margin of the old sale's price passed this case.
11. **Archiving empties `received_on`**: decision line added.

`faults.test.ts` has the faults of 1, 6, 7, 8 and 9, and also of 2, 3, 5 and 10.

### Commands

- `node tools/db/ensure.mjs && pnpm vitest run packages/units`: 19 files, 782 tests passed, none skipped, 3.3 s. Reversed order: the test `pass in reversed order, and a second time` passes.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pg_ctlcluster 16 main start; pnpm verify`, run once, in the background, after all changes:

Verify: exit 0

Deviations:
- The stand-in was wrong by point 5 for several units: `unitCostEntries` and `unitSales` answered unit by unit in the order of the ids asked. `store.ts` now notes when each entry and period is written, and `read.ts` sorts by that. No rule file changed.
- `docs/DECISIONS.md`: the new lines are at the end of the track's section (as the brief says), not at the end of the file.
- Builder rules 14 and 15: this product's own rules, so nothing was searched for or copied.

Skipped: none.
