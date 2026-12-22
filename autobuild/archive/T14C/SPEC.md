# Spec of track T14C: the country-pack format and registry

Part 14 of `docs/plan/BUILD_ORDER.md`, work group L1 of `docs/plan/ROADMAP.md`, added by the country
packs re-cut of 9 December 2026 (`docs/DECISIONS.md`, the two OWNER lines of 9 December 2026,
afternoon; `docs/REQUIREMENTS.md` section 7). The design is `docs/design/part-14.md`, section
"Country packs re-cut (9 December 2026)" (P1 to P9, the format P3, the lookups P4); it holds the exact
names and this spec points at them. Step ids are `T14CS01` to `T14CS10`. No migration, no online step.
Branch `claude/final-build-t14c`. Needs: nothing that is not merged (`@erp/money` of T14P and `@erp/tax`
of T15T are on the trunk).

Words: a *country pack* (a pack) is the data one country's accounting and invoicing need: starter chart
of accounts, tax codes and their dated rates, tax reports, invoice legal mentions and numbering rules,
e-invoice formats, exports, fiscal-year default, date, number and currency defaults. A *layer* is a pack
that is only extended by others (`eu`: the EU member states' rates for distance sales, the EU legal
mentions, the EC sales list). The *registry* is the list of packs the platform ships. A *regime* is the
tax logic a pack uses (`eu_vat` or `us_sales_tax`); regimes are code, packs are data. *Minor units* are
whole cents.

## Where the track starts

- `@erp/money` (`CURRENCY_CODES`, `isCurrency`, `isTimeZone`) and `@erp/tax` (`TAX_CATEGORIES`,
  `EXEMPTION_CODES`, `isEuCountry`, `RateClass`, `TaxCategory`, `TaxCodeInfo`, `DetermineInput['find']`)
  are merged. New packages are listed in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see how
  `money` and `tax` are listed; T15X `einvoice`, T18P `ledger` and T17P `purchasing` add lines in the same
  two files: whichever merges later keeps every line).
- Plain `node` loads package sources by type stripping (see the header of `packages/tax/src/index.ts`):
  only erasable TypeScript.
- Conditions and filters are JSON, never code (`CLAUDE.md`). Language maps are `{ en: string, … }`.
- No pack content exists yet: T14S (Sweden and the EU layer) and T14U (United States) add theirs, one
  line each in `src/registry.ts`.

## Requirements

- **Q14.60 The package.** `packages/country-packs` (`@erp/country-packs`), `"sideEffects": false`,
  exports `"."` and `"./testing"`, browser-safe, workspace dependencies `@erp/money` and `@erp/tax` only.
  The layout check lists it; the dependency rules let it import `money` and `tax`, and let `server`,
  `blocks`, `runtime` and `builder` import it. A test proves `src` imports nothing else.
- **Q14.61 The format.** `src/format.ts` with every type of design P3 (`CountryPack`, `TaxSection`,
  `PackTaxCode`, `DatedRate`, `NexusRule`, `ChartSection`, `ReportDef`, `BoxDef`, `FigureSelector`,
  `InvoiceSection`, `Condition`, `PackFacts`) and `PACK_FORMAT = 1`.
- **Q14.62 The vocabulary.** `src/vocabulary.ts`: `ACCOUNT_KINDS`, `REPORT_LINE_KEYS` (each key of
  `docs/design/part-18.md` 4.1 "Report lines" with its allowed kinds), `ACCOUNT_ROLE_KEYS` (every key of
  part 18 4.1 "Account roles"), `VAT_ROLES`, `PURCHASE_KINDS` (the six kinds of part 17 D16 and D24),
  `REGIMES`, `ENGINES`, `PROVIDERS` (`stripe_tax`), `EINVOICE_FORMATS` (`peppol-bis-billing-3`),
  `EXPORT_FORMATS` (`sie4`), `NUMBER_TOKENS` (`{ENTITY}`, `{FY}`, `{FYY}`, `{YYYY}`, `{YY}`, `{MM}`,
  `{seq:n}`), `FACT_KEYS`, `US_REGIONS` (the 50 states, `DC` and `PR`, with names).
- **Q14.63 The validator.** `validatePack(data: unknown): PackIssue[]` (`{ path, code }`, codes of design
  P3 "Validation"), no dependency, every rule of P3: shapes; days real; dated rates in increasing
  `validFrom`, decimal percent texts from 0 to 100 with at most four decimals; rate 0 for every category
  but `S` and `L`; an exemption code from `EXEMPTION_CODES` on `E`, `AE`, `K`, `G`, `O`; a code of a
  `provider` engine has no rates and a code of a `pack` engine has at least one; chart numbers unique,
  kinds fitting report lines, every role of `ACCOUNT_ROLE_KEYS` mapped to an account of the chart, tax
  accounts naming codes and accounts of the pack; report boxes unique, formulas naming boxes, no cycle;
  selectors and conditions using only the vocabulary; patterns using only `NUMBER_TOKENS`; the data plain
  JSON (no function, no class, no `undefined`, no cycle: `not_plain_data`).
- **Q14.64 The schema.** `packages/country-packs/schema/country-pack.schema.json` (JSON Schema 2020-12)
  describing the same format; a test validates every fixture (valid and invalid, at least 40) with both
  the schema (through `ajv`, MIT, a dev dependency of this package only) and `validatePack`, and fails
  when they disagree on valid or not.
- **Q14.65 The registry.** `src/registry.ts` (`PACKS`, empty of content in this track), `createRegistry
  (packs)`, `packFor(country)` answering `{ ok: true, pack }` or `{ ok: false, reason: 'no_country' |
  'no_pack' }` (no fallback pack: owner, 9 December 2026), `resolvePack(id)` merging `extends` layers as
  P3 says (the pack's own values win; codes and reports by key), `listPacks()`. A layer is never answered
  by `packFor`. A registry refuses at creation a pack that has issues, two packs serving one country, an
  unknown or cyclic layer.
- **Q14.66 Lookups.** `src/lookups.ts` as design P4: `taxCodesOn(pack, day, appliesTo?)`, `findTaxCode
  (pack, day)` (the `find` that `determineTax` takes, foreign codes from the layer for OSS), `rateOn(code,
  day)`, `legalMentions(pack, facts)` (JSON conditions evaluated by `src/conditions.ts`), `nexusRule(pack,
  region, day)`, `reportOf(pack, id | kind)`, `form1099Threshold(pack, year)`, `defaultsOf(pack)`.
- **Q14.67 Tax report arithmetic.** `src/report.ts` `evaluateTaxReport(def, figures)` (design P5): sum
  boxes with their sign, formula boxes from the rounded boxes, rounding of the definition (whole units
  toward zero, with the currency's digits from `@erp/money`), boxes in definition order.
- **Q14.68 Test fixtures.** `./testing` exports `FIXTURE_PACKS` (`xa`: country `XA`, regime `eu_vat`,
  engine `pack`, a 20-account chart, three codes, one return of five boxes; `xu`: country `XU`, regime
  `us_sales_tax`, engine `provider`, a 20-account chart, three regions with nexus rules, the two US-style
  reports) and `fixtureRegistry()`; the codes `XA`, `XU` are ISO user-assigned codes, never real
  countries. Server tests of later tracks use them when a real pack is not needed.
- **Q14.69 Proof and documents.** `packages/country-packs/test/`: the validator (at least 80 cases, one
  per issue code at least), the schema agreement, layers, lookups at rate-change days, conditions, 40
  report cases computed by hand; the fixed cases run in the `browser` project of `vitest.config.ts` and in
  a file marked `// @vitest-environment node`. `docs/HOWTO.md` gains "Add a country pack" (design P9);
  `docs/ARCHITECTURE.md` lists the package; `docs/BUILD_REPORT.md` records the track.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KC1 pack validation | 100 % of validator, schema and lookup cases; schema and validator agree on every fixture | `pnpm test packages/country-packs` |
| K6 bundle | not worse than at the start (nothing imports the package yet) | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The package is read by T14K (packs in a workspace) and the tax, invoicing and ledger tracks.

## Frozen clauses changed

None.

## Out of scope

- Pack content of real countries (T14S, T14U). Tenant tables and procedures (T14K).
- A rule language: regimes are code (`@erp/tax`, T15J); packs only choose and parameterize them.
- Loading packs from the database or from staff screens: packs ship with the code and change by a
  reviewed commit with its tests (design P2).

## Decisions taken by default

- Pack data lives in JSON files under `packages/country-packs/packs/<id>/` imported with
  `with { type: 'json' }`. T14CS01 proves the toolchain takes it (tsc, vitest in both environments, the
  client build, dependency-cruiser, Node 22 type stripping); if one refuses, the data files are `.ts`
  files holding one `export default` object literal and nothing else, and a test asserts that form
  (design P3). The step report says which.
- The validator is our own code; `ajv` is used only in a test to keep the schema honest.
- No fallback pack; an unknown country answers `no_pack` (owner, 9 December 2026, correction).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14CS01 | Package skeleton | build | `packages/country-packs` (`package.json`, `tsconfig.json`, `src/index.ts`, `testing.ts`), the layout and dependency lines, `test/imports.test.ts`, one JSON data file loaded in both test environments and the client build (the decision above). Proven by `pnpm verify`, `pnpm check:imports` | sonnet, high | opus, medium | Q14.60 |
| T14CS02 | Format and vocabulary | build | `format.ts`, `vocabulary.ts`, a test that the vocabulary equals the lists of part 18 4.1 and part 17 D16 as written in the design. Proven by `pnpm test packages/country-packs` | sonnet, high | opus, medium | Q14.61, Q14.62 |
| T14CS03 | Validator | build | `validate.ts`, `conditions.ts` (shape part), the 80 cases. Proven by `pnpm test packages/country-packs` | opus, high | opus, high | Q14.63 |
| T14CS04 | JSON Schema | build | `schema/country-pack.schema.json`, `ajv` as a dev dependency, the agreement test. Proven by `pnpm test packages/country-packs`, `pnpm check:licences` | sonnet, high | opus, medium | Q14.64 |
| T14CS05 | Registry and layers | build | `registry.ts`, `resolve.ts`, tests (no pack, no country, layer merge, refused registries). Proven by `pnpm test packages/country-packs` | opus, high | opus, high | Q14.65 |
| T14CS06 | Lookups and conditions | build | `lookups.ts`, `conditions.ts` (evaluation), tests at rate-change days and for every fact. Proven by `pnpm test packages/country-packs` | opus, high | opus, high | Q14.66 |
| T14CS07 | Tax report arithmetic and fixtures | build | `report.ts`, the 40 hand-computed cases, `FIXTURE_PACKS`, `fixtureRegistry`. Proven by `pnpm test packages/country-packs` | opus, high | opus, high | Q14.67, Q14.68 |
| T14CS08 | Harden | harden | Edge cases the reviews left open; the public surface from `src/index.ts` and `testing.ts` only; both test environments. Proven by `pnpm test packages/country-packs`, `pnpm verify` | opus, medium | opus, medium | Q14.60 to Q14.68 |
| T14CS09 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KC1 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T14CS10 | Documents | docs | The lines of Q14.69 (`docs/HOWTO.md` "Add a country pack" as design P9). Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.69 |

Order: T14CS01 first; T14CS02 after it; T14CS03 after T14CS02; T14CS04 and T14CS05 after T14CS03;
T14CS06 after T14CS05; T14CS07 after T14CS06; T14CS08 to T14CS10 last, in that order.
