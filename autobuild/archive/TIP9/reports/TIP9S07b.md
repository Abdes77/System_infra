STATUS: DONE

# TIP9S07b: the shared suite

`unitsSuite(harness)` gives 163 cases, written from design part 48 and the track's section of
`docs/DECISIONS.md`; the stand-in passes all of them. No file of the stand-in and no rule file was changed.

Verify: exit 0

## Done when

1. `test/testing/pretended.test.ts` has the `describe` `TIP9-K2 shared suite on the stand-in` with the loop and
   the last case `at least 60 cases`: 164 passed (163 cases and the count), none skipped, the slowest 5 ms.
2. `test/testing/faults.test.ts`: each of the three planted faults fails the case that is there for it, by name
   (the key ignored: two cases; a hidden price as `null`: one; late costs with the buyer: checked by name and by
   message). The cases pass in reversed order, and a second time. It also proves that a bench is closed when its
   case fails, that names are unique and begin with their source, and two promises of the stand-in's bench.
   The planted third fault changes what `unitCostEntries` answers, because the stand-in refuses to book on the
   buyer's holding.
3. `node tools/db/ensure.mjs && pnpm vitest run packages/units`: `Test Files 19 passed (19)`,
   `Tests 750 passed (750)`, under 3 s.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The first `lint` failed
   on `.vitest/json/output.json`, a report my own timing run had written; I removed it and lint passed.
5. One full `pnpm verify`, in the background, to its end: `verify: pnpm test ok in 2930.5 s`,
   `verify: ok in 2930.7 s`, `exit 0`.

Beyond the brief: 33 more faults planted one at a time in a copy outside the repository; each failed at least
one case. That script is not part of the repository.

## Where a case and the stand-in differed

The first run had 4 failures. In none was the stand-in shown to be wrong; the four cases were changed, for
these reasons:

| Case | It said | The stand-in | Who was right |
| --- | --- | --- | --- |
| Margin of a unit bought back (whole life) | the margin of the old sale | that of the new holding | The stand-in: 10.2 uses `sale_price` when sold, else `asked_price`, and D22 converts by today's rate while a unit is not sold. The decision of S07a can be read both ways, so a new line says which. The case now sets an asked price and checks the new holding's figures |
| Margin after a unit went on to a sister entity (whole life) | the margin of the old sale | that of the new holding | The same |
| `usage_amount` after a lower reading | the lower value | the value before | The stand-in: the track's spec says a lower reading does not change the stored one. 3.2 alone ("the last accepted reading") does not tell, so a new line in the decisions says it |
| `changeUnitHolder` to the holder it has, with a new key | `repeated: false` | `repeated: true` | Neither the design nor a decision says it; the case compares only the holding, and this is a gap below |

**For the reviewer:** the first three rest on my reading, so the two new decision lines (margin, lower reading)
deserve a look; TIP2 and TIP3 will be bound by them.

## Gaps: nothing says it, so there is no case

- `repeated` of a call with a new key that changes nothing (`changeUnitHolder`, `setUnitPurchaseCost`,
  `openSalePeriod` while a period is open). The stand-in answers `true`.
- More than 200 ids for `unitCostEntries` and `unitSales`: the limit is written only for `unitHoldings`,
  `unitHolders` and `bringInUnits`, which have their cases.
- The reason told when two apply (`expected` to `delivered`; `back` from `sold` after the holder changed; an
  archived unit without a holding): the cases check that nothing moves.
- When `closeSalePeriod` answers `closed: false`; the `endReason` of a period ended by archiving; `for_sale_since`
  once a unit is sold.
- The code for an unknown unit, an impossible day or an amount that is too large, and `reverseUnitCost` of a
  purchase entry (the design refuses it for `units.cost.reverse`).
- The choices marked "stand-in only, for TIP2 to confirm" in the decisions, such as a new identifier that
  releases the earlier one: no case holds them, so `released: true` of `findUnits` is not covered.
- `unitsJobChange`: the bench of the brief gives no `db`, so no case calls it itself. `unitType` answers an opaque
  type and has no case either.

## Deviations

- Repairs of `pretended.ts` and the rule files of S02 to S06: none.
- The cases are in `packages/units/src/testing/suite/` (eight files by subject and `desk.ts` with the shared
  helpers); `suite.ts` puts them together. One file would have had about 2,800 lines.
- For the harnesses of TIP2, TIP3 and TIP7, also in the comments of `harness.ts`: both legal entities have the
  currency `currency`; `withRate` needs another rate on each of the last 40 days; an owner is on (`true`),
  registered and off (`false`) or not registered (absent); `change` keeps what was written when `work` caught a
  refusal, which is how a refused call is shown to write nothing.
- The members of each `unit.*` event are compared exactly with 10.2 after every case. For `unit.hold.opened` the
  design names none; the suite expects those of `unit.hold.decided`.
- `docs/DECISIONS.md`: five lines at the end of the track's section.

Existing code: nothing searched (the brief: cases of this product's own rules). No dependency added.

## Skipped

None.
