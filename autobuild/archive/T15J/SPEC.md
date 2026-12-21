# Spec of track T15J: tax by seller, buyer location and item type

Part 15 of `docs/plan/BUILD_ORDER.md`, work group L2, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-15.md`, section "Country packs re-cut (9 December 2026)" (R2 "One
determination for every regime", R3); it holds the exact names and this spec points at them. Step ids
are `T15JS01` to `T15JS08`. No migration, no online step. Branch `claude/final-build-t15j`. Needs:
nothing that is not merged (it extends `@erp/tax` of T15T).

Words: the *seller* is the legal entity issuing the invoice, with its country, its pack's *regime*
(`eu_vat` or `us_sales_tax`) and its registrations; the *buyer location* is the buyer's country and, in
the US, state (*region*) and postal code; the *item type* is the line's supply (`goods`, `services`) and
its *tax class* (a pack-defined class such as electronically supplied services). *OSS* is the EU
one-stop shop; *nexus* is defined in `autobuild/specs/T14U/SPEC.md`.

## Where the track starts

- `packages/tax` (merged): `determineTax` with rules 0 to 6 (`src/determine.ts`), `DetermineInput`,
  `DetermineResult`, `TaxCodeInfo`, `isEuCountry`, `calculateDocument`. Its cases
  (`test/determine-cases.ts`) stay unchanged.
- The package imports nothing of the workspace and is browser-safe; only erasable TypeScript.

## Requirements

- **Q15.110 The determination.** `src/sale.ts` `determineSaleTax(input: SaleTaxInput): SaleTaxResult`
  as design R2: for regime `eu_vat` it calls `determineTax` unchanged (a tax class whose supply is
  `services` counts as services; an electronically supplied service to a consumer in another member
  state follows rule 4, OSS) and answers `{ ok: true, engine: 'pack', code, reason }`; for regime
  `us_sales_tax`: a buyer outside the US answers `engine: 'none'`, reason `us_export` (code `US_NT`
  through `find`); a buyer in the US without a region is `buyer_region_required`; a region without
  sales tax answers `none`, `us_no_sales_tax`; a region where the seller holds no `us_sales_tax`
  registration answers `none`, `us_not_registered`; otherwise `{ ok: true, engine: 'provider',
  jurisdiction: { country: 'US', region, postalCode }, taxClass, reason: 'us_destination' }`. A seller
  of regime `us_sales_tax` selling to a buyer in the EU answers `none`, `us_export` (EU import VAT is
  the buyer's; selling digital services to EU consumers is out of scope and answers the issue
  `regime_not_supported`).
- **Q15.111 Input checks.** `RangeError` and `TypeError` as `determineTax` does for malformed input;
  a region must be a two-letter code; a postal code at most 10 characters.
- **Q15.112 Nexus arithmetic.** `src/nexus.ts` as design R3: `nexusPeriod(rule, day)` for the periods
  `current_or_previous_calendar_year`, `previous_calendar_year`, `rolling_12_months`,
  `previous_four_quarters` (one or two date ranges to measure); `nexusStatus(rule, totals)` with
  `totals` per range (`sales` in minor units, `transactions`), `combine` `or` or `and`, a `null`
  threshold ignored; answers `{ reached: boolean, range }` naming the range that reached it.
- **Q15.113 Exports.** `determineSaleTax`, `SaleTaxInput`, `SaleTaxResult`, `nexusPeriod`,
  `nexusStatus`, `NexusRuleInput` from `src/index.ts` by name.
- **Q15.114 Proof.** `packages/tax/test/sale-cases.ts` with at least 80 cases: every EU reason through
  the new function equals `determineTax`'s answer; each US branch; mixed sellers (a Swedish seller to a
  US buyer is `G` or `O` by supply; a US seller to a Swedish buyer is `us_export`); and 40 nexus cases
  (each period, both combinations, null thresholds, a threshold reached in the previous year only). Fixed
  cases run in the `browser` project and in a file marked `// @vitest-environment node`.
- **Q15.115 Documents.** `docs/ARCHITECTURE.md` (the paragraph of `@erp/tax` gains the two functions),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KT2 sale determination | 100 % of the 80 determination and 40 nexus cases; T15T's cases unchanged and passing | `pnpm test packages/tax` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. Invoicing (T15I, T15U) and nexus tracking (T15N) call these functions.

## Frozen clauses changed

None.

## Out of scope

- Calling the provider (T15P, T15U). Rates of any kind. EU non-Union OSS for non-EU sellers, US use
  tax, marketplace-facilitator rules, sourcing rules inside a state (the provider decides them).

## Decisions taken by default

- The EU rules stay in `determineTax`; the new function chooses the regime and adds the US branches,
  so T15T's tested rules are reused as they are.
- A US sale is taxed only where the seller holds a registration; reaching a threshold without one is
  reported by T15N, never guessed into a tax.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15JS01 | Types and checks | build | `sale.ts` types and input checks, their cases. Proven by `pnpm test packages/tax` | sonnet, high | opus, medium | Q15.111 |
| T15JS02 | EU branch | build | The `eu_vat` branch over `determineTax`, the equality cases. Proven by `pnpm test packages/tax` | opus, high | opus, high | Q15.110 |
| T15JS03 | US branch | build | The `us_sales_tax` branch and mixed-seller cases. Proven by `pnpm test packages/tax` | opus, high | opus, high | Q15.110 |
| T15JS04 | Nexus arithmetic | build | `nexus.ts` and the 40 cases. Proven by `pnpm test packages/tax` | opus, high | opus, high | Q15.112 |
| T15JS05 | Cases in both environments | test | `sale-cases.ts` complete (80), the node-marked file, exports. Proven by `pnpm test packages/tax` | sonnet, high | opus, medium | Q15.113, Q15.114 |
| T15JS06 | Harden | harden | Repairs the reviews left open. Proven by `pnpm test packages/tax`, `pnpm verify` | opus, medium | opus, medium | Q15.110 to Q15.114 |
| T15JS07 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KT2 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T15JS08 | Documents | docs | The lines of Q15.115. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.115 |

Order: T15JS01 first; T15JS02 and T15JS03 after it; T15JS04 after T15JS01; T15JS05 after T15JS02 to
T15JS04; then T15JS06 to T15JS08 in order.
