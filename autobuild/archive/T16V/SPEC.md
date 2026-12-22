# Spec of track T16V: the stock valuation library

Part 16 of `docs/plan/BUILD_ORDER.md`, the pure arithmetic of work group M3 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-16.md` (D5 to D9, D14, sections 4.1, 9,
10); it holds the exact names and this spec points at them. Step ids are `T16VS01` to `T16VS08`.
No migration, no online step. Branch `claude/final-build-t16v`. Needs: nothing; the track starts
on `main` as it is.

Words: a *quantity* is a decimal with at most 6 digits after the point, held as a `BigInt` scaled
by 10^6. A *value* is whole minor units of one currency (öre, cents) as a `BigInt`. A *rate* is
minor units per unit with 12 digits after the point, a `BigInt` scaled by 10^12. A *state* is the
quantity, value and last rate of one product in one warehouse. An *entry* is one signed change of
quantity and value. *Moving average*: goods going out are valued at value ÷ quantity of the state.

## Where the track starts

- `main` holds the MVP and track T00. No package `packages/stock` exists. New packages are listed
  in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see how `packages/permissions` or
  `packages/i18n` are listed). `@erp/tax` (T15T) and `@erp/money` (T14P) are designed the same way
  and may be on `main` by the time this track runs; this package imports neither.
- Rounding half away from zero is the rule of `docs/contracts/records.md` §6.7.
- Nothing in the workspace uses the package yet: T16C will (server posting, the lines block).

## Requirements

- **Q16.1 The package.** `packages/stock` (`@erp/stock`), entry `src/index.ts`, no dependency,
  `"sideEffects": false`, browser-safe (no Node module). The layout check lists it; the dependency
  rules let it import nothing of the workspace. (T16C adds `server` and `blocks` as importers.)
- **Q16.2 Quantities.** `quantity.ts` with `QTY_SCALE`, `QTY_LIMIT`, `StockMathError`, `parseQty`,
  `formatQty`, `qtyToNumber` (design 4.1): a number is read through its shortest decimal form
  (exponent forms such as `1e-7` handled), more than 6 decimals is `too_precise`, size at or above
  10^9 is `out_of_range`, `NaN`, infinities and non-numeric text `not_a_number`; `formatQty` gives
  the shortest decimal without exponent; `qtyToNumber(parseQty(x)) === x` for every number within
  the limits.
- **Q16.3 Cost arithmetic.** `cost.ts` with `RATE_SCALE`, `parseRate`, `formatRate` (always 12
  decimals), `roundDiv` (half away from zero, both signs), `valueOf`, `valueAtRate`, `rateOf`,
  `rateFromUnit` exactly as design 4.1 defines them.
- **Q16.4 Applying entries.** `state.ts`: the out rule (rule 1), the in rule (rule 2), applying an
  entry with the rate rule and the zero rule (rule 3) and the bounds (rule 5) of design 4.1;
  `stockKey(warehouse, product)` = `${warehouse}|${product}`.
- **Q16.5 The plan of a move.** `planMove(input)` (`plan.ts`) for the five kinds with every issue
  code of design 4.1 (`insufficient_stock` with `available`, `no_cost`, `quantity_required`,
  `quantity_positive`, `quantity_nonzero`, `counted_required`, `cost_required`, `same_warehouse`,
  `to_warehouse_required`, `out_of_range`): lines applied in order on the state earlier lines left;
  a transfer writes the out entry at the source and an in entry of the same value at the
  destination; a count computes `delta` and `expected` from the state when its line applies and
  writes no entry for a zero delta; costs for stock coming in without a receipt value follow the
  order line cost, rate, fallback rate (D9); the result has entries in application order, every
  touched balance, each line's `delta`, `value` (signed effect on the move's warehouse) and
  `expected`, and `total` = Σ entries' value. With any issue the result still lists every issue
  found (all lines checked), so a screen can show them at once.
- **Q16.6 The plan of a reversal.** `planReversal(input)`: each given entry with both signs
  turned, last first, revaluation entries of the original included; the rate rule after each;
  the negative-stock check and the zero rule once per key, on its state after all its turned
  entries (design 4.1, rule 6), so turning a revaluation entry never triggers a new one midway.
- **Q16.7 Proof.** `packages/stock/test/`: at least 80 fixed cases covering every rule and issue
  (a full issue leaves value 0; partial issues; negative stock allowed and refused; receipt into
  negative stock reaching exactly 0 with the revaluation entry; transfer value equality; counts
  up, down and equal; costs from line, rate, fallback and none; bounds), run in the `browser`
  project of `vitest.config.ts` and in a file marked `// @vitest-environment node`; 5,000 generated
  sequences of moves and reversals against a slow reference written with exact fractions (KV1),
  checking equal states, `Σ entries = V_end − V_start` per key, quantity 0 implies value 0, and
  that a reversal posted right after its move returns the quantity and value of every key it
  touches to what they were before the move.
- **Q16.8 Documents.** `docs/ARCHITECTURE.md` (the package in the package list, one paragraph),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KV1 valuation arithmetic | 100 % of fixed and generated cases | `pnpm test packages/stock` |
| K6 bundle | not worse than at the start (nothing imports the package yet) | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The package is used by stock in warehouses (T16C).

## Frozen clauses changed

None.

## Out of scope

- Tenant tables, procedures, blocks (T16C). Currency conversion (the server converts with
  `@erp/money` before calling the package).
- FIFO layers, standard cost, landed cost, lots and serial numbers.

## Decisions taken by default

- Moving average per product and warehouse; the last unit takes the whole remaining value
  (design D5).
- At most six decimals in a quantity, below 10^9 (design D6).
- A warehouse that reaches quantity 0 with a value gets a revaluation entry (design D7).
- Goods going out beyond what is on hand (when allowed) are valued at the last rate, then the
  fallback rate (design D8).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step
leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T16VS01 | Package skeleton | build | `packages/stock` with `package.json`, `tsconfig`, entry, the layout and dependency lines; an empty test. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q16.1 |
| T16VS02 | Quantities and costs | build | `quantity.ts`, `cost.ts` and their tests (both environments). Proven by `pnpm test packages/stock` | opus, high | opus, high | Q16.2, Q16.3 |
| T16VS03 | Applying entries | build | `state.ts` and its fixed cases. Proven by `pnpm test packages/stock` | opus, high | opus, high | Q16.4 |
| T16VS04 | Plans | build | `plan.ts` with `planMove` and `planReversal`, the fixed cases of Q16.7. Proven by `pnpm test packages/stock` | opus, high | opus, high | Q16.5, Q16.6 |
| T16VS05 | Generated cases | test | The reference with exact fractions and the 5,000 generated sequences (KV1), seeded and reproducible. Proven by `pnpm test packages/stock` | opus, high | opus, high | Q16.7 |
| T16VS06 | Harden | harden | Edge cases the reviews left open; the public surface exported from `src/index.ts` only. Proven by `pnpm test packages/stock`, `pnpm verify` | opus, medium | opus, medium | Q16.1 to Q16.7 |
| T16VS07 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KV1 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T16VS08 | Documents | docs | The lines of Q16.8. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q16.8 |

Order: T16VS01 first; T16VS02, then T16VS03, then T16VS04; T16VS05 after T16VS04; T16VS06 to
T16VS08 last, in that order.
