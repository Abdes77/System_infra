# Spec of track TFIN1: the financing calculator and which plan fits

Part 53 (`docs/design/part-53.md`; read section 2 (D1 to D6), section 3 (TFIN1), 4.1 and 10.3). One calculation of cash, loan and lease for the offer and the website, and rules for which plan fits which unit. No supplier, no money moved. Needs: TIP2 (the unit's facts; only steps S08 and S09 use it). Migrations 5300 to 5304 (tenant). Feature keys `financing.core`, `financing.public`. Branch `claude/final-build-tfin1`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Nothing calculates a loan today. `@erp/formula` has no annuity function and its `POWER` stops at 100.
- Pattern of a pure package: `packages/stock` (`"sideEffects": false`, one entry, no workspace dependency, `imports.test.ts`, tests in browser and node, a slow reference model). A new package is added to `.dependency-cruiser.cjs` and `tools/checks/layout.mjs`.
- Conditions: `Expr`, `parseExpr`, `evaluate(expr, record, scope)` in `packages/records/src/contract.ts` and `packages/records/src/expr/`; pure, safe in the browser. A condition names fields of a `RecordTypeDef`.
- Country packs: closed objects in `packages/country-packs/src/format.ts`, rules in `validate.ts`, lists in `vocabulary.ts`, data in `packages/country-packs/packs/<id>/`.
- The unit record (part 48) may be missing: then the port's stand-in is used and steps S08, S09 wait.

## Reuse

The condition language, `newId`, `commitChange`, the settings registry, `@erp/money` (`roundHalfAway` for display only). Looked at and not used: `financial` 0.2.4, `financejs` 4.1.0, `node-irr` 2.0.5 (all MIT): floating numbers, no stated rounding, no fees, no residual. New: `packages/financing`, about 300 lines.

## Requirements

- **Q53.1 The package.** `packages/financing` (`@erp/financing`) exports `calculate`, `schedule`, `planToInput`, `sameResult`, `planTermsIssues` and the types of design 4.1. No reading, no clock, no dependency.
- **Q53.2 Exact numbers.** The payment is an exact `bigint` fraction rounded once, half away from zero, to `roundTo` minor units; monthly interest is rounded to one minor unit; the last payment takes what is left and the balance ends exactly at the residual. For payments at the start of the month the rest after the last payment is `round(residual / (1 + i))` and the last month's interest is the residual less this rest (design D2); 20,000 random leases end at the residual. The six cases and the two deposit steps of design 4.1 are tests to the cent.
- **Q53.3 Effective yearly rate.** By the European formula (design D3): sums and products only; the interval is halved until both ends round to the same two decimals, with no rounding in between (the first loan of design 4.1 is 6.1149638 % and shows 6.11 %, not 6.12 %); `null` for cash. The step compares the formula with Annex III of Directive (EU) 2023/2225 at the official source and records the result; until then `financing.public` cannot be switched on.
- **Q53.4 Refusals.** `amount_invalid`, `deposit_too_small`, `deposit_too_large`, `months_not_offered`, `residual_too_large`, `rate_invalid`, `usage_unknown`, `payment_too_small`; each names the member.
- **Q53.5 One change, everywhere.** A changed deposit gives, for the same plan and input, the same new rate, payment and total in the offer function and in the public function (acceptance check of 11.01). A plan's deposit step with the highest `fromPercent` not above the deposit's share gives the rate; a residual row is found by months and yearly usage.
- **Q53.6 Plans and versions.** Tables 5300 and 5301; procedures `financing.plans.list`, `.get`, `.save`, `.publish`, `.archive`. A published version cannot be changed by anybody, database included; only `valid_to` may be set once.
- **Q53.7 Which plan fits.** `fitOf(version, facts)` answers fits, or not with the fact that failed. A fact that the rule names and that is unknown means "does not fit" (`fact_unknown:<name>`). A plan with `fallback` appears only when no other plan of its kind fits. A unit that a restricted plan excludes never gets it: not in `financing.offers`, not in `publicFinancing`, not by giving the plan's id to `financing.calculate` with that unit (`plan_does_not_fit`) (11.02). Answers never name the lender's funding rate or a commission: they do not stand in the plan.
- **Q53.8 The public function.** `publicFinancing(db, { unitId, price, deposit, months, yearlyUsage })`, feature `financing.public`; it returns plans, results and the terms text; `disclosure_unverified` when the pack of the unit's legal entity has no `consumerCredit` section with `checkedOn`.
- **Q53.9 Offer equals website.** For the same input the saved `Snapshot` and the public answer are equal member by member (22.03); `sameResult` finds a snapshot made by another engine number.
- **Q53.10 Country data.** `consumerCredit?: { checkedOn, source, validFrom, mustShow: ('effective_rate' | 'total_cost' | 'total_paid' | 'months' | 'lender_name' | 'commission_exists' | 'warning_text')[], texts? }` in the pack format, validated; no pack ships it filled.
- **Q53.11 Text of this track** in the catalog, terms for unit, seller and buyer.
- **Q53.12 Screens.** Plans: list, tiers, residuals, fees and rule, publish, older versions. Calculator: price, deposit and months, the fitting plans side by side while typing, the reason for each plan that does not fit; it can stand on an offer. Blocks `financing.plan`, `financing.calculator`; the browser and the server show the same numbers.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN1 against a slow reference with exact fractions | 0 differences in 100,000 random cases | `pnpm test packages/financing` |
| KFN2 offer, website and server, browser and node | 0 differences in 10,000 cases | `pnpm test packages/server/test/financing/same.test.ts` |
| Time of `calculate` | at most 2 ms at p95 for 180 months | printed by the package's test |
| Time of `financing.offers` with 200 plans | at most 50 ms at p95 | `pnpm test packages/server/test/financing` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off.

## Independent review

S12, on Opus at high effort: nothing here moves or limits money, or changes a right.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `financing` of the block runtime, with a `- CONTRACT` line.

## Out of scope

Applications and commission (TFIN2); tax on lease payments; credit checks; a loan the company gives itself; the website page (TSHO1); the offer (TSAL2).

## Decisions taken by default

- At most 180 months. A year is twelve equal months.
- The deposit may be a sum or a share; the package gets the sum.
- The value of a unit taken in part payment is given by the offer as part of the deposit; the calculator does not know it.
- A plan without rule fits everything.

## Assumptions about part 48 used here

A48-1, A48-2 (class, usage, first use, branch, legal entity), A48-5 (the pack section `financing` with plan templates and programme words), A48-6, A48-7. All through `packages/server/src/sale-money/ports/unit.ts` and `ports/pack.ts`. Another decision there changes these two files. **S01 to S07 need nothing of part 48**; the track stays held by the owner's order 61.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Financing plans, for admins | `financing.plans.*` | S10 |
| Calculator with plans side by side | `financing.offers`, `financing.calculate` | S11 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02, S03; S04, S05; S06 and S07 after S03; S08 after S05 and S06; S09; S10 after S05; S11 after S08; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN1S01 | The calculation | build | Q53.1, Q53.2, Q53.4: package, slow reference, KFN1. `pnpm test packages/financing`, `pnpm check` | sonnet, medium | opus, high | Q53.1, Q53.2, Q53.4 |
| TFIN1S02 | Effective yearly rate | build | Q53.3, with cases checked by hand and the comparison with the directive in the report. The same suite | opus, high | opus, high | Q53.3 |
| TFIN1S03 | Plan terms | build | `planToInput`, `planTermsIssues`, `sameResult`. The same suite | sonnet, medium | opus, high | Q53.1, Q53.5 |
| TFIN1S04 | Tables and keys | build | 5300, 5301, trigger, Drizzle, factories, feature keys. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.6 |
| TFIN1S05 | Plans over the API | build | `financing.plans.*`, matrix rows, assistant classes. `pnpm test packages/server/test/financing`, `pnpm kpi:k2 --gate` | sonnet, medium | opus, high | Q53.6, Q53.11 |
| TFIN1S06 | Facts and rules | build | `facts.ts`, `fitOf`, fallback. The same suite | opus, high | opus, high | Q53.7 |
| TFIN1S07 | Country data | build | Q53.10: format, validator, vocabulary, tests; empty in every pack. `pnpm test packages/country-packs` | opus, high | opus, high | Q53.10 |
| TFIN1S08 | The unit port and `financing.offers` | build | `ports/unit.ts`, `ports/pack.ts` with stand-ins; `financing.offers`, `.calculate`. The financing suite | opus, high | opus, high | Q53.5, Q53.7 |
| TFIN1S09 | The public function | build | `publicFinancing`, KFN2. `same.test.ts` | sonnet, medium | opus, high | Q53.8, Q53.9 |
| TFIN1S10 | Screen: financing plans | build | Block `financing.plan`, page and menu line in the template, hook member `financing`. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q53.12, Q53.6 |
| TFIN1S11 | Screen: calculator | build | Block `financing.calculator`, loaded only where used. One path in `e2e/financing.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.12, Q53.5 |
| TFIN1S12 | Review, acceptance and documents | review | An agent that did not see the work tries to get a restricted plan and a wrong cent; findings repaired with a case each. `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add a financing plan rule fact"), `docs/DECISIONS.md` | sonnet, medium | opus, high | all |
