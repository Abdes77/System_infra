STATUS: DONE

Step TIP9S01: package `@erp/units`: types, `UnitsApi`, `SIDE_FIELDS`, every export fixed.

Verify: exit 0

## Done when

1. `pg_ctlcluster 16 main start` (already running), `node tools/db/ensure.mjs && pnpm vitest run packages/units`:
   `Test Files 4 passed (4)`, `Tests 114 passed (114)`, 336 ms.
2. `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 0 (`check ok: layout, pins, licences, imports, ...`).
   `test/types/parts.ts` is compiled (`tsconfig.json` includes `test/types`). I compiled a copy without its nine
   `@ts-expect-error` lines: nine errors, each for the reason its comment names. The copy is deleted.
3. Signatures: a throwaway script (not in the repository) compared every `type` and `function` declaration of the four
   "Interfaces" blocks (S02, S03, S04, S06) with the source, blanks left out: `55 declarations compared, 0 missing`.
   The constants were not part of that script; `test/surface.test.ts` holds their values. `index.ts` exports each name;
   `test/surface.test.ts` lists all values and types and compares them with the clauses of `index.ts` and with the module at run time.
4. One full `pnpm verify`, in the background to its end: `Test Files 2370 passed | 34 skipped (2404)`,
   `Tests 96915 passed | 63 skipped (96978)`, `verify: ok in 2944.3 s`, exit 0. It took 49 minutes on this machine, not the four of the
   rules. No test file of this step skips anything. No file but this report changed after it.
5. Bodies that still throw, and types the design left open: the next two sections.

## Bodies that still throw (this step's agreed product, not finished work)

Each has its final signature and the body `return pending('TIP9S0n', ...)`.

- TIP9S02, `states.ts`: `canMove`, `backState`, `forSaleOf`, `saleOnMove`. `UNIT_MOVES` has its final type and is an **empty** frozen
  value, cast, with the comment `pending: TIP9S02`: reading a state from it gives `undefined` until then.
- TIP9S03, `identifiers.ts`: `normaliseIdentifier`; `check-digit.ts`: `checkDigit`; `readings.ts`: `measureUnitFits`, `normaliseReading`,
  `compareReadings`, `judgeReading`.
- TIP9S04, `days.ts`: `isDay`, `daysBetween`; `holdings.ts`: `applyHolding`, `holderAt`, `holdingsOn`, `lastOwnHolding`, `holdingFor`, `holderOf`,
  `inStock`, `inStockSince`, `onItsWay`, `daysHeld`, `arrivalOf`, `orderRefusal`, `stateAfterArrival`, `comingIn`, `stateAfterHolder`,
  `callOffOrder`, `undoSale`.
- TIP9S06, `costs.ts`: `totalsOf`, `expectedCosts`, `stands`, `reverseOf`; `margin.ts`: `netOf`, `marginOf`. While it throws, `netOf` throws at once
  and gives no rejected promise.

Finished here: `types.ts`, `api.ts`, `refusal.ts`, `side-fields.ts`, and the constants `SALE_NET_ORDER`, `CHECK_DIGITS`, `IDENTIFIER_LIMIT`,
`UNIT_MEASURES`, `MEASURE_UNITS`. The word `pending` stands in `src` only in `pending.ts` and the rule files, as TIP9S07a needs.

## Members where the design left a type open

- `unitReadings(ctx, unitId, { from? })`: `from` is a `Date`, as `at` in its answer. The third argument itself is required, as section 18 writes it.
- `moveUnitToBranch`: `orgUnitId` is `string`, not `null`.
- `title`, `maker`, `model`, `variant` of `UnitProfile`: `string`, as `colour`. `key` of `UnitClass`, `id`, `unitId`, `holdingId`, `legalEntityId`: `string`.
- `unitsJobChange`: `why` and `requestId` are `string`. The three registrations answer `void`.
- `UnitRefusal`: the brief gives its members, not its constructor. It is `new UnitRefusal(code, unitId?)`; the message is the code.
- `SIDE_FIELDS`: the brief gives the table, not the shape. An entry is `{ field, members }`; `field` is a text, for `unit_prices`
  `{ asked, sale }`; `members` maps a member to the fields that must all be visible. The type is exported as `SideField`.

Deviations:

- `test/imports.test.ts` and `test/pure.test.ts` read the source with the token reader `packages/ads-signals/test/source-tokens.ts`, as
  experiment-rules and other packages do. The brief names the import test of `packages/purchasing`, whose reader is a regular expression; the token
  reader also tells `import type` from `import { type X }`, which the rule on `test/reference-*.ts` needs. No such file exists yet, so that
  rule is shown on written samples.
- `test/types/parts.ts` also has `MEMBERS`, a list of all members of `UnitsApi`, so that one that goes missing is a compile error, and four
  `@ts-expect-error` cases beyond the kinds the brief asks for. It covers with a call only what the brief lists.
- `autobuild/state.json` was changed in the working tree before I began; I did not touch it.

Existing code (rules 14 and 15): nothing generic here, so no search. Reused from this repository: `mulberry32` (packages/stock/test/generate.ts), the
surface test of purchasing, the purity test of experiment-rules, the token reader of ads-signals. No new dependency.

Skipped: none.
