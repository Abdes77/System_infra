# Plan review of track T15T

Three read-only critics, as `autobuild/CHAIN.md` step 4 prescribes, read `autobuild/PLANNING.md`,
the spec, design part 15, the plan and the briefs, and looked for problems only:

- completeness and architecture: `fable` at `high`;
- step design: `opus` at `high`;
- model, effort and cost: `opus` at `high`.

The coordinator merged their findings and decided each one. All of them were applied in round 1;
none was dropped. The first plan had 8 steps, following the spec's outline. After round 1 it has 10:
two build steps of the spec were split into a tests-only step and a code step, and every step was
renumbered in build order. `node autobuild/ab.mjs validate`: valid, no errors, one warning
(answered below).

## Round 1

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | MUST: `plan.models` must not include `fable` | Applied: `["haiku","sonnet","opus"]`. The retry ladder of `ab.mjs` would send third and fourth attempts, rescues and review retries to Fable. CHAIN.md says "Fable builds nothing", and no step touches tenant isolation, sign-in or permissions, so no step needs an independent Fable review. Track T14P set the same precedent (its PLAN_REVIEW item 1). |
| 2 | Answer the validator warning | Applied: see "Warnings". |
| 3 | T15TS01: `LanguageMap` must be `Record<string, string>` | Applied. The type is exactly `LocalizedText` of `packages/config` (`en` always present, stated in a comment), so T15K and T15I need no casts. It is fixed now because `types.ts` is protected after T15TS01. |
| 4 | T15TS01: no folder count in the `.dependency-cruiser.cjs` header | Applied. The first line becomes "…generated from one list of all app and package folders." with no count, because parallel tracks (T15X) edit that line. A plan check greps for it. |
| 5 | T15TS01: review opus/medium | Applied: the reviewer is now stronger than the sonnet builder. |
| 6 | `export *` grep must not trip on comments | Applied. Builders are told never to write the text in `src`, and the export check now skips comment lines (`grep -vE '^\s*(//|/?\*)'`). |
| 7 | T15TS02: cap web lookups, name the rule-14 candidates, fix line references, plain-node note | Applied. There is one fetch of the VIES formats page (it is client-rendered and may return an empty shell); otherwise the shapes are written from memory and reported under `Sources:`. The candidates are npm `jsvat` and `validator` (`isVAT`). The references are 550–551. Design section 8 has no VAT-shape line, so the brief says the `HUMAN_TODO` line for shapes is the plan's own addition. Case and sample files are loaded by plain `node`: erasable TS, `.ts` extensions, no value import from vitest or `src`. The same note is in T15TS04 and T15TS06. |
| 8 | T15TS03: depend on T15TS02 and import `EU_COUNTRIES` | Applied. `depends_on` is T15TS01 and T15TS02. `countries.ts` is in Read, a plan check requires the import from `./countries.ts`, and T15TS02's files are protected. |
| 9 | T15TS03: fresh objects all the way down | Applied in the brief and tested: the name, the exemption text, the rates and each rate row are fresh on every call. |
| 10 | T15TS03: starter code names repeat across states while T15K keeps codes unique per tenant | Applied. The design's names are kept. There is a DECISIONS line and a `Settled details:` entry. T15TS10 writes one sentence for T15K (qualify a taken code, e.g. `DE_S19`) in the ARCHITECTURE section and the BUILD_REPORT paragraph, and both are checked. |
| 11 | T15TS03: line references, VATEX candidate, one fetch per source | Applied: 361–383, 552–553, 788–792. The CEF VATEX code list is the named candidate. |
| 12 | MUST: split the calculation into tests, then code | Applied. **T15TS04** (kind `test`, opus/high, review opus/high, re-deriving the reference rules and a `Review sample:` of 20 cases) writes `calc-cases.ts`, `calc-reference.ts`, `calc-generate.ts` and `calc-table.test.ts`. Nothing there imports `src`, so `pnpm verify` stays green and no `skip_verify` is needed; a check requires that `src/calculate.ts` does not exist yet. **T15TS05** (build opus/high, review opus/medium) writes `calculate.ts`, `calc-run.ts`, `calc.test.ts`, `calc.node.test.ts` and `calc-generated.test.ts`, with T15TS04's files protected. |
| 13 | `lineNet` takes `Pick<CalcLine,'quantity'\|'unitPrice'\|'discountPercent'>` | Applied. The spot check covers `lineNet({quantity:2,unitPrice:100}) === 200` and that a bad rate throws only from `calculateDocument`. There is a DECISIONS line (T15TS05). |
| 14 | The error order is fixed now | Applied, in T15TS04's rules and T15TS05's spot check. All lines are validated first, in line order, and the first failing field wins with its `line`. Then nets are computed in line order (with `line`), then rows in breakdown order, then totals (`line: null`). |
| 15 | `calc-generated.test.ts` runs in node; comment-safe greps | Applied. Its first line is `// @vitest-environment node`, and the fixed cases still run in both environments. The `calc.test.ts` check now looks only for the directive form. The ban in the reference side covers string literals; comments are removed first (perl). |
| 16 | One npm and one gh api search, then write | Applied in T15TS04, T15TS05 and T15TS07. |
| 17 | SHOULD: split the VAT rules the same way | Applied. **T15TS06** (kind `test`, opus/high, review opus/high, `skip_verify` because `determine.test.ts` imports `src` and fails until the code exists; checked by case counts and biome) writes `determine-cases.ts` and `determine.test.ts`. **T15TS07** (build sonnet/high, review opus/medium) writes `determine.ts` with the table protected. T15TS06 depends on T15TS02 only, and the example codes are written inline in the brief. |
| 18 | Country codes not matching `^[A-Z]{2}$` throw `RangeError` | Applied in T15TS06's rules and table (at least 2 cases) and T15TS07's spot check. The harden step only tests it. There is a DECISIONS line. |
| 19 | Rule 1 `AE`/`K` to a non-EU buyer; rule-3 prefix different from `buyer.country` | Applied with these decisions. `AE`/`K` to a buyer in another country who is not EU for the line answers `vat_number_invalid` (VIES can never confirm the number). In rule 3, a number of a third member state is accepted (`buyer.country` decides), while a number with the seller's own prefix is refused (`vat_number_invalid`). Each has table and spot cases. |
| 20 | Northern Ireland | Applied. A buyer with country `XI` or VAT prefix `XI` is EU for goods in rules 1, 3 and 4 (`K` for a business with a valid number) and non-EU for services (like GB). There are at least 3 table cases (counted by the plan), spot cases for goods and services, and a DECISIONS line. |
| 21 | Invoice-changing rule choices go to `Not verified` | Applied. T15TS10's `Not verified` paragraph names XI, `vat` registrations and non-EU businesses for the accountant check of design section 8, and the plan checks `XI` in the section. |
| 22 | Harden: opus/high with review opus/high; protect test files; timing test | Applied (T15TS08). Every existing test file of the package is protected, and new probes go into `edge.test.ts` and `edge.node.test.ts`. The 1,000-line timing probe is in the node file with a 5,000 ms bound. Lower-case countries only test the `RangeError`. |
| 23 | Acceptance: the CHAIN list replaces the spec outline's | Applied. T15TS09's brief states it, and T15TS10 writes the DECISIONS line (checked). |
| 24 | KPI id KT1 collides with part 32 (TS9B "answer time") | Applied. The spec's id is kept, and KT1 goes to `docs/KPI_LOG.md` only, not to `autobuild/kpi.json`. The T15TS09 report carries a `For the chain session:` line (checked), and T15TS10 writes a DECISIONS line naming KT1 (checked). |
| 25 | Docs: review opus/medium, re-check settled details | Applied. T15TS10's brief tells the reviewer to compare the `Settled details:` list with the reports and reviews of T15TS02 to T15TS08. |
| 26 | "none" and "open" in one sentence | Applied. The brief prescribes "the track adds no security finding", a plan check refuses the pattern in the T15T section, and `node tools/checks/findings.mjs --report` runs as a check. |
| 27 | K2 missing from the docs check | Applied: the check loop is `K1` to `K7`, and so is "Done when". |
| 28 | Line reference of design section 8 | Applied: 1111–1113. |
| 29 | Renumber sequentially | Applied: see "Renumbering". |

## Renumbering

| Spec outline | This plan |
| --- | --- |
| T15TS01 Package skeleton | T15TS01 |
| T15TS02 Countries and VAT numbers | T15TS02 |
| T15TS03 Categories and starter codes | T15TS03 (now also depends on T15TS02) |
| T15TS04 Exact calculation | T15TS04 (tests only) and T15TS05 (code) |
| T15TS05 VAT rules | T15TS06 (tests only) and T15TS07 (code) |
| T15TS06 Harden | T15TS08 |
| T15TS07 Acceptance | T15TS09 |
| T15TS08 Documents | T15TS10 |

Order and dependencies: T15TS01 comes first. T15TS02 depends on T15TS01, and T15TS03 on T15TS01
and T15TS02. T15TS04 depends on T15TS01, and T15TS05 on T15TS04, immediately after it. T15TS06
depends on T15TS02, and T15TS07 on T15TS02 and T15TS06, immediately after it. Then T15TS08 (after
T15TS02, T15TS03, T15TS05 and T15TS07), T15TS09 and T15TS10. T15TS10 records the renumbering in
docs/DECISIONS.md and docs/BUILD_REPORT.md.

## Steps after round 1

| Step | Kind | Build | Review |
| --- | --- | --- | --- |
| T15TS01 Package skeleton, shared types, layout and import rules | build | sonnet/medium | opus/medium |
| T15TS02 Countries and VAT-number shapes | build | sonnet/high | opus/medium |
| T15TS03 Tax categories, exemption codes and starter codes | build | sonnet/high | opus/medium |
| T15TS04 Calculation tests (tests only) | test | opus/high | opus/high |
| T15TS05 Exact document calculation | build | opus/high | opus/medium |
| T15TS06 VAT-rule tests (tests only, `skip_verify`) | test | opus/high | opus/high |
| T15TS07 VAT rules: `determineTax` | build | sonnet/high | opus/medium |
| T15TS08 Harden | harden | opus/high | opus/high |
| T15TS09 Acceptance | accept | sonnet/medium | none |
| T15TS10 Documents | docs | sonnet/medium | opus/medium |

## Why Fable is not in `models`

Fable builds nothing in a track (CHAIN.md step 3). It is reserved for design steps with a written
reason and for the independent reviews of changes to tenant isolation, sign-in or permissions.
This track has neither: it is a pure package with no tenant data, procedure or sign-in code. With
`fable` listed, the retry ladder of `ab.mjs` would move a third or fourth attempt, a rescue or a
failed review's retry onto Fable. Listing only `haiku`, `sonnet` and `opus` stops the ladder at
opus.

## Warnings

- "the last step should be kind "accept"": deliberate. CHAIN.md step 3 orders "the acceptance run
  of the track …, then the refresh of the documents that describe what is now built". The
  documents step needs the readings the acceptance gate writes (`docs/acceptance/suites.json`,
  `autobuild/kpi.json`, the KPI_LOG rows) and compares against the acceptance commit, so it must
  come after it. T14P's plan has the same order and the same warning.
