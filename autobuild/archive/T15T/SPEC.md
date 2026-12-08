# Spec of track T15T: the tax rules library

Part 15 of `docs/plan/BUILD_ORDER.md`, the pure tax code of work group L2 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D11, D14, sections 4.1, 8, 9,
10 "Tax"); it holds the exact names and this spec points at them. Step ids are `T15TS01` to
`T15TS08`. No migration, no online step. Branch `claude/final-build-t15t`. Needs: nothing; the
track starts on `main` as it is.

Words: a *tax category* is a letter of the EU list UNCL5305 (`S` standard, `Z` zero, `E` exempt,
`AE` reverse charge, `K` intra-EU supply of goods, `G` export, `O` outside the scope, `L`, `M`
Canary Islands and Ceuta). A *rate class* says which of a country's rates a code uses
(`standard`, `reduced` …). *Minor units* are whole cents (öre for SEK).

## Where the track starts

- `main` holds the MVP and track T00. No package `packages/tax` exists. New packages are listed
  in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see how `packages/permissions` or
  `packages/i18n` are listed); `@erp/money` and `@erp/formula` are designed the same way
  (`docs/design/part-14.md` D2) and may be on `main` by the time this track runs.
- Money is whole minor units plus an ISO 4217 code (`docs/contracts/records.md` §2.2). Rounding
  half away from zero is the rule of records.md §6.7.
- Language maps are `{ en: string, … }` (`packages/config`, `LocalizedText`); this package defines
  its own `LanguageMap` type of the same shape and imports nothing.

## Requirements

- **Q15.1 The package.** `packages/tax` (`@erp/tax`), entry `src/index.ts`, no dependency,
  `"sideEffects": false`, browser-safe (no Node module). The layout check lists it; the dependency
  rules let `server`, `blocks`, `runtime` and `builder` import it and let it import nothing of the
  workspace (design 4.1).
- **Q15.2 Countries and VAT numbers.** `countries.ts` and `vat-number.ts` with the exports of
  design 4.1: 27 EU states, `EL` for Greece, `XI` for Northern Ireland; one shape per state;
  `normalizeVatNumber` removes spaces, dots and hyphens, upper-cases, splits the prefix, and
  answers `invalid_format` or `unknown_country`; `swedishOrgNumberOk` checks ten digits with the
  Luhn digit. Shapes are written from the European Commission's VIES page on number formats when
  it can be reached; otherwise from memory, with a line for `docs/HUMAN_TODO.md` (design section 8).
- **Q15.3 Categories and starter codes.** `categories.ts` and `starter.ts` (design 4.1): Sweden's
  full set (`S25`, `S12`, `S6`, `Z`, `E`, `AE`, `K`, `G`, `O`) with Swedish and English names and
  legal texts, every other EU state's standard rate and its `AE`, `K`, `G`, `O`; exemption codes on
  `E`, `AE`, `K`, `G`, `O`; `STARTER_CHECKED_ON`. Rates are read from Skatteverket and the European
  Commission's VAT rates table when reachable (a dated rate row where a change applies, for
  example a temporary reduced rate); otherwise from memory with the HUMAN_TODO line.
- **Q15.4 The VAT rules.** `determineTax(input)` with the five rules in the order of design D11
  and the result shape of 4.1: a chosen non-`S` code is kept (`AE` and `K` need a valid buyer
  number: `buyer_vat_required`, `vat_number_unchecked`, `vat_number_invalid`); domestic; intra-EU
  business buyer (`K` for goods, `AE` for services); intra-EU consumer (seller's code, or the
  buyer country's code of the same rate class with an `oss` registration, else
  `no_code_for_country`); outside the EU (`G` for goods, `O` for services to a business, the
  seller's code for services to a consumer); a missing code for a needed category is
  `no_code_for_category`.
- **Q15.5 Exact calculation.** `calculateDocument`, `lineNet`, `toDecimalString` (design 4.1, D14):
  `BigInt` throughout; a line's net is quantity × unit price × (100 − discount) / 100 rounded half
  away from zero; tax per category and rate on the sum of nets (EN 16931 BR-CO-17); breakdown
  ordered by category, then rate; `TaxCalcError` codes `too_precise`, `out_of_range`, `empty`.
- **Q15.6 Proof.** `packages/tax/test/`: shapes with valid and invalid samples for every state; at
  least 60 `determineTax` cases covering every rule and issue; at least 150 fixed
  `calculateDocument` cases and 5,000 generated cases against a slow reference written with
  decimal strings (KT1); the fixed cases run in the `browser` project of `vitest.config.ts` and in
  a file marked `// @vitest-environment node`.
- **Q15.7 Documents.** `docs/ARCHITECTURE.md` (the package in the package list, one paragraph),
  `docs/HUMAN_TODO.md` (the starter-rate line of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KT1 tax arithmetic and rules | 100 % of fixed, rule and generated cases | `pnpm test packages/tax` |
| K6 bundle | not worse than at the start (nothing imports the package yet) | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The package is used by the tax setup (T15K) and invoices (T15I).

## Frozen clauses changed

None.

## Out of scope

- Tenant tables, procedures, pages (T15K). VIES (T15V, T15K). Base-currency amounts (T15I, with
  `@erp/money`).
- US and Canadian sales tax; OSS returns; any filing.

## Decisions taken by default

- Rules are code, rates are tenant data (design D11).
- VAT per category on the sum of nets, half away from zero (design D14).
- At most six decimals in a quantity, four in a discount and a rate.
- Starter sets: Sweden in full, other EU states their standard rate only.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step
leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15TS01 | Package skeleton | build | `packages/tax` with `package.json`, `tsconfig`, entry, the layout and dependency lines; an empty test. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.1 |
| T15TS02 | Countries and VAT numbers | build | `countries.ts`, `vat-number.ts` and their tests. Proven by `pnpm test packages/tax` | sonnet, high | opus, medium | Q15.2 |
| T15TS03 | Categories and starter codes | build | `categories.ts`, `starter.ts`, tests that every state has its set. Proven by `pnpm test packages/tax` | sonnet, high | opus, medium | Q15.3 |
| T15TS04 | Exact calculation | build | `calculate.ts`, the fixed cases in both environments, the generated cases with the reference. Proven by `pnpm test packages/tax` | opus, high | opus, high | Q15.5, Q15.6 |
| T15TS05 | VAT rules | build | `determine.ts` and its table of cases. Proven by `pnpm test packages/tax` | opus, high | opus, high | Q15.4, Q15.6 |
| T15TS06 | Harden | harden | Edge cases the reviews left open; the public surface exported from `src/index.ts` only. Proven by `pnpm test packages/tax`, `pnpm verify` | opus, medium | opus, medium | Q15.1 to Q15.6 |
| T15TS07 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KT1 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T15TS08 | Documents | docs | The lines of Q15.7. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.7 |

Order: T15TS01 first; T15TS02 to T15TS04 in any order after it; T15TS05 after T15TS02 and
T15TS03; T15TS06 to T15TS08 last, in that order.
