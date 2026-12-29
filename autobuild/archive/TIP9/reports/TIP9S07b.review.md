# TIP9S07b: review

The suite follows the design and the track's decisions, and the stand-in passes it. I found five problems in the
suite and fixed them, each with a case or a test. The stand-in, the rule files, `src/types.ts` and `src/api.ts`
are unchanged. The suite had 163 cases and now has 176: 89 `unit`, 84 `money`, 3 `checks`.

## Found and changed

1. **High: a case that correct functions of the server would fail.** `10.2 unitClass` compared `required` of the
   class with the *id* of the required field. A pack names the fields of a class by key
   (`"required": ["veh_fuel"]`, design 4.1), and the id is a uuid. In the stand-in's harness id and key are the
   same text, so it did not show. The case now compares the key. A new test in `faults.test.ts` runs the whole
   suite on a harness whose field id is not its key.
2. **Medium: a comparison that could not see an absent value.** In a list, `JSON.stringify` writes `undefined` and
   `NaN` as `null`. So a harness that leaves out empty fields passed `sale_price`, `sold_on` and `days_held`, where
   the bench promises `null`, never absent. `textOf` in `desk.ts` tells them apart now; a planted fault proves it.
3. **Medium: rules of the design or the decisions that no case held.** I changed the stand-in and the rule files
   automatically, one place at a time (938 changes, in a scratch copy), and read those the suite did not notice.
   New or extended cases:
   - **Security:** `unitHolder` names no owner to a caller from whom the holder is hidden (D16), with a planted fault
   - `closeSalePeriod` with `withdrawn` and `other`, which nothing called, with a planted fault
   - `orderUnit` of a new unit writes class, title and branch; the use in a profile becomes a reading
   - the day two holdings share, for `unitHolder` and for a cost; a unit taken in and handed over on one day
   - a unit that is here and `sold`, and is bought, becomes `received`; a reserved one that never came
   - `undoesSale` with two sales on one holding: the last one only; a credit of the earlier one leaves the unit alone
   - an internal sale closed after the unit went on, also when `delivered`, and never past a customer
   - `back` from a state that has none; `sold_internally` emptied by `back`
   - an import of the purchase cost beside other costs; the event of a taking back
   - `unit.sale.changed` for a period opened, sold and undone; the first and last asked price
   - an empty title made from the maker and the rest; `usage_measure`; `asked_price_changed_on`; `state_since`
   - whole lives also compare title, branch, identifier, use and asked price
4. **Medium: cases TIP2 would not have run.** Every case on `bringInUnits` was marked `money`, but the function
   comes with TIP2 and only its purchase cost with TIP3 (their specs, 211 and 311). The limit of 200 and the same
   command are now `unit` cases, and there is a new `unit` case on existing stock (state, holder, days, identifier,
   event). The variants with a cost stay `money`.
5. **Low: cases that leaned on an empty workspace and on one name.** Fixed identifier values (`ab-12 c`, `LOCK 1`,
   `HIDE 1`) would be `identifier_taken` in a second run in the same workspace, and the kind `serial` was
   written into the cases although the bench does not promise it. Values now come from `newId()` and the kind from
   the class. A new test runs each case twice on one bench. `harness.ts` says what the classes need.

`docs/DECISIONS.md` has two new lines (the lists of a `UnitClass` hold keys; how `bringInUnits` is split).

## Looked at and left

- **The two decisions the builder asked about.** Both hold. The margin of a unit bought back or passed to a sister
  entity is of the asked price and the new holding (10.2: "sold: `sale_price`, else `asked_price`"). A lower
  reading does not become `usage_amount` (track spec, line 61).
- **The gaps the builder names** are gaps in the design too, so they have no case. The changes that are still not
  noticed, as far as I read them, are of that kind, belong to functions of a person or a pack that the suite does
  not call, or change nothing that can be seen.
- `suite/` as a folder of its own beside `suite.ts`: a sensible split, inside the step's subject.
- No frozen contract file changed, no file was copied from elsewhere, no dependency was added.

## Checks after the changes

- `pnpm vitest run packages/units` (after `node tools/db/ensure.mjs`): 19 files, 768 tests passed, about 3 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not repeated, as the brief says. The builder's `Verify: exit 0` is from before these
  changes, which touch only `packages/units/src/testing`, `packages/units/test/testing` and `docs/DECISIONS.md`.
