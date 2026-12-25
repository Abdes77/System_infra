STATUS: DONE

# TIP9S07a: `@erp/units/testing`, the stand-in

`createPretendedUnits()` is in `packages/units/src/testing/`: the whole `UnitsApi` in memory, asking the rule
files of S02 to S06 and copying none of their rules.

Verify: exit 0

## Done when

1. A case for every behaviour, for `snapshot`, `restore`, `onEvent`, `decideHold` and each option.
   `packages/units/test/testing/stand-in.test.ts` (helpers in `stand-in-kit.ts`), run by the command of item 4:
   `Test Files 17 passed (17)`, `Tests 572 passed (572)`. The cases on leaving and coming back compare
   `state`, `holding`, `received_on`, `in_stock_since`, `acquired_on`, `disposed_on`, `days_held` and
   `cost_total` together (`view()`).
2. `test/types/parts.ts` assigns `createPretendedUnits<ServerLike>()` to the server-like `UnitsApi` without a
   cast: `node tools/verify.mjs --only typecheck` exit 0.
3. `src/pending.ts` is deleted; `grep -rnw pending packages/units/src` finds nothing (exit 1).
4. `node tools/db/ensure.mjs && pnpm vitest run packages/units`: 572 passed, duration 2.49 s.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
6. One full `pnpm verify`, in the background, to its end: `verify: pnpm test ok in 2928.5 s`,
   `verify: ok in 2928.7 s`, exit 0.

## Deviations

Repairs of S02 to S06:
- `src/costs.ts`, `expectedCosts`: starts from `totals.total` and adds what the expected sum of a kind exceeds
  the real one by, so a taking back listed without its entry is in the outlook. Fixed case in
  `test/costs.test.ts` (outlook -50, expected margin 1050); the generated lists of
  `test/costs-generated.test.ts` now make such entries too.
- Fixed cases for rules that no test held (no code change): `undoSale` with one party id under two `typeId`s
  (`holdings-cases.test.ts`); `mixed_holdings`, `other_currency` for a taken back entry and `is_reversal` for
  an entry that is both (`costs.test.ts`); `netOf` answers the reader's scheme (`margin.test.ts`); day 32
  (`readings.test.ts`); the 1,000 counts UTF-16 units (`identifiers.test.ts`).
- `src/states.ts`: the sentence of `sold_waiting` as the comment of `SaleNow`.

Other:
- `test/surface.test.ts` holds the entry `./testing` and its names; the case on the package's exports now
  expects both entries.
- The stand-in is split over several files beside `pretended.ts`; `test/testing/stand-in-kit.ts` is a test
  helper beside the test file.
- Choices the brief did not settle (also in `docs/DECISIONS.md`; TIP2 and the writer of S07b should know the
  first four):
  - A new value of an identifier kind releases the unit's earlier one; without that no unit could "once have
    had" a number through the api.
  - `holder_company` is taken when the party's `typeId` contains "compan", else `holder_person`.
  - `openSalePeriod` without a holding of ours is `holding_unknown`; `closeSalePeriod` with a price of zero or
    less is `amount_invalid`.
  - A sold period without a price gives no margin (`null`).
  - The owners' `isOn` is asked with a caller of the stand-in's own, since a change is opaque.
  - A known unit keeps its branch in `receiveUnit`; a class key that no class has counts as one without a
    measure and without required fields; `type: null` changes what `unitType` answers and nothing else.
  - A refused row of `bringInUnits` answers an issue with the refusal's code (`day_invalid` with the path of
    the day); `ctx()` with hidden fields is not judged there.

Existing code: nothing searched (rule 14: a double of this product's own interface). Used: the rule files of
`@erp/units`. No dependency added.

## Skipped

None.
