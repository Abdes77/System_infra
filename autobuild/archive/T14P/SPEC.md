# Spec of track T14P: the money library

Part 14 of `docs/plan/BUILD_ORDER.md`, first piece of work group L1 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-14.md` (D1, D2, D6, D8, D10, section 4.1 "`@erp/money`", section
9); it holds the exact names and this spec points at them. Step ids are `T14PS01` to `T14PS06`.
No migration, no online step. Branch `claude/final-build-t14p`. Needs: nothing; it starts on
`main` as it is (the MVP and track T00).

Words: *minor units* are the smallest unit of a currency (cents); a *rate* is a decimal string,
"1 of this currency is worth `rate` of that one"; *rounding half away from zero* rounds 2.5 to 3
and -2.5 to -3.

## Where the track starts

- Money values are `{ amount, currency }` in whole minor units (`docs/contracts/records.md`
  §2.2); `packages/records/src/model/values.ts` accepts any code of three capital letters.
- The digits of a currency come from the browser's `Intl` in `minorDigits`
  (`packages/blocks/src/fields/format.ts`). Nothing converts between currencies.
- `tools/checks/layout.mjs` allows exactly 2 apps and 14 packages; `.dependency-cruiser.cjs`
  lists the allowed imports per package. Other running tracks add packages too (T07B `formula`,
  T10P `print`, T02A `jobs`): whichever merges later keeps both lines.
- No workspace package imports the new one in this track. T14E and later tracks do.

## Requirements

- **Q14.1 The package exists and stands alone.** `packages/money` (`@erp/money`): `package.json`
  with `"sideEffects": false`, `exports` `"."` only, no dependency; `tsconfig.json` like the other
  packages; entry `src/index.ts` exporting everything of design 4.1. `tools/checks/layout.mjs`
  lists `money`; `.dependency-cruiser.cjs` has `packages/money` in `folders` with no allowed
  target, and `T('money')` added to the allowed lists of `records`, `config`, `blocks`,
  `runtime`, `builder` and `server`. `pnpm check:imports` and the layout check pass; a test
  proves that `packages/money/src` imports nothing but relative files.
- **Q14.2 Currencies.** `CURRENCY_CODES` (the active ISO 4217 codes, sorted, unique), `isCurrency`,
  `currencyDigits` (from a map of the codes whose digits are not 2; 2 for any other code, also an
  unknown one). A test compares `currencyDigits(code)` with
  `new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits`
  of Node 22 for every code and fails on a difference, except for codes listed in a commented
  exception list in the test (expected empty; any entry says why). The builder checks the list
  against the ISO 4217 maintenance agency's published list when it can be reached; otherwise it
  keeps the list from Node's `Intl.supportedValuesOf('currency')` and the step report says so.
- **Q14.3 Rates.** `Rate`, `RATE_DIGITS = 12`, `isRate`, `normalizeRate`, `invertRate`,
  `crossRate` as design 4.1. All in `BigInt` on scaled integers; results rounded half away from
  zero to 12 fraction digits; `isRate` refuses an empty text, a sign, an exponent, more than 12
  digits before or after the point, and zero.
- **Q14.4 Conversion.** `roundHalfAway(n, d)` and `convertAmount(amount, from, to, rate)` as
  design D10 and 4.1. Exact for every case of a fixed table of at least 60 cases (currencies with
  0, 2, 3 and 4 digits; negative amounts; exact halves both ways; rate 1; the largest safe
  amounts); `RangeError` for an amount or a result that is not a safe integer. The same table
  passes in the `browser` project of `vitest.config.ts` (happy-dom, where a new package's tests
  land) and in a file marked `// @vitest-environment node`. 2,000 generated cases (fixed seed) agree
  with a slow reference written with decimal strings in the test.
- **Q14.5 The rule that picks a rate.** `RateCandidate`, `pickRate`, `isStale` as design D8 and
  4.1: latest day not after the asked day; on the same day manual before `ecb`, direct before
  reversed; `null` without a candidate; stale after more than 7 days. Tested case by case.
- **Q14.6 Converting money totals.** `MoneyEntry` and `convertEntries` as design 4.1, for `sum`
  and `avg`: the target entry first, then the entries without a rate unchanged in code order;
  `used` and `missing`; an entry already in the target needs no rate; with no rate at all, no
  converted entry is added. Tested with groups of one to five currencies.
- **Q14.7 Fiscal years and days.** `fiscalYearOf`, `localDay`, `isTimeZone` as design 4.1; tested
  for every start month, the last and first day of a fiscal year, leap years, and `localDay`
  around the daylight-saving changes of `Europe/Stockholm` and `America/New_York`.
- **Q14.8 Documents.** `docs/ARCHITECTURE.md` §2 names the package and its allowed importers;
  a short section "Money library" lists its exports; `docs/BUILD_REPORT.md` records the track.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KM1 exact conversion | 100 % of the fixed table in both environments; 100 % of 2,000 generated cases | `pnpm test packages/money` |
| K6 navigation and shell size | not worse than at the start (nothing imports the package yet) | `pnpm kpi:k6 --gate` |
| K1, K2 | unchanged (no tenant table, no procedure) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Nothing. The package is not used by the app until track T14E.

## Frozen clauses changed

None.

## Out of scope

- Any use of the package in the app (T14E, T14F, T14N).
- Number patterns: they are T07D's grammar, extended by T14N in the record store.
- Parsing the ECB's files (T14R, in the server adapter).
- Currency names: the app uses `Intl.DisplayNames`.

## Decisions taken by default

- A new package rather than a subpath of `@erp/records`, because `@erp/blocks` may import
  `@erp/records` only through `/expr` and `/model` (design D2).
- The six importing edges are added now, so later tracks do not edit the import rules.
- Digits follow Node 22's `Intl` so that every stored amount keeps its meaning (design D6).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions, so no step
has a Fable review. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14PS01 | Package and currencies | build | `packages/money` (`package.json`, `tsconfig.json`, `src/index.ts`, `src/currencies.ts`); `tools/checks/layout.mjs`; `.dependency-cruiser.cjs` (folder and six edges); `test/currencies.test.ts`, `test/imports.test.ts`; `pnpm install` and the lock file. Proven by `pnpm check`, `pnpm check:imports`, `pnpm test packages/money` | sonnet, high | opus, medium | Q14.1, Q14.2 |
| T14PS02 | Rates and exact conversion | build | `src/rates.ts`, `src/convert.ts`; `test/convert-cases.ts` (the fixed table), `test/convert.test.ts` (the `browser` project, happy-dom), `test/convert.node.test.ts` (`// @vitest-environment node`, the same table), `test/reference.ts` (the slow decimal-string reference) and the 2,000 generated cases; `test/rates.test.ts`. The table is written from the arithmetic, not from the code's output. Proven by `pnpm test packages/money` | opus, high | opus, high | Q14.3, Q14.4 |
| T14PS03 | Picking a rate and converting totals | build | `src/pick.ts`, `src/totals.ts`, `test/pick.test.ts`, `test/totals.test.ts`. Proven by the tests | sonnet, high | opus, medium | Q14.5, Q14.6 |
| T14PS04 | Fiscal years and local days | build | `src/fiscal.ts`, `test/fiscal.test.ts`. Proven by the test | sonnet, high | opus, medium | Q14.7 |
| T14PS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; `node tools/accept/run.mjs --floor`; KM1 from `pnpm test packages/money` written into the step report | sonnet, medium | none | all |
| T14PS06 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (§2 and the section "Money library"), `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md` only if Q14.2's list could not be checked (design section 8). Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.8 |

Order and dependencies: T14PS01 first. T14PS02 after T14PS01. T14PS03 after T14PS02 (it uses
`convertAmount`). T14PS04 needs only T14PS01. T14PS05 after every build step; T14PS06 last.
