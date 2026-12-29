# Spec of track TFIN3: insurance and guarantees

Part 53 (`docs/design/part-53.md`; read D7 to D11, section 3 (TFIN3), 3.1, D32, 4.0, 4.3 and 10.3). Products matched to the unit, compared, accepted, and registered exactly once at delivery, through suppliers behind an adapter with a stand-in, or as the company's own guarantee. Needs: TFIN2 (shared supplier code, `sale_income`; through it TSAL2), TIP1, TIP2, TIP3, TIP8, TIP14 (the purpose `cover`, holdings, the cost entry, the module, the panel). Migrations 5315 to 5324. Feature keys `cover.core`, `connectors.cover_demo`. Branch `claude/final-build-tfin3`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- `packages/server/src/sale-suppliers/` (TFIN2): route, event store, reading job, the stop for all.
- `fitOf` and the fixed facts (`packages/server/src/financing/facts.ts`, TFIN1).
- `rt_sale_income` with source kind `cover` allowed (TFIN2); `storeSystemAttachment` in `packages/server/src/files/system-file.ts`.
- The delivery of a unit is TSAL5 (part 52); it calls `registerCoversForSale` through its follower `others.covers`, and asks what stands in the way through `registerDeliveryNeed`.

## Reuse

The supplier code, fit rules, states pattern and hidden income of TFIN1 and TFIN2. No npm package fits.

## Requirements

- **Q53.40 Products and versions.** Tables 5315, 5316; terms, add-ons, fit rule, price form (`fixed`, `per_month`, `quoted_by_supplier`), and for the company's own guarantees the own cost. Published versions never change.
- **Q53.41 Compare.** `cover.compare` answers every product that fits, with price, terms, what is left out, start, length and expiry; a product that does not fit is left out, with the reason for staff.
- **Q53.42 Expired.** A quote past `valid_until` answers `quote_expired` to every acceptance and purchase, online too; a new `compare` is needed (22.04).
- **Q53.43 Outage.** While the insurer does not answer, the cover is `pending` and says so; it is never `active`, never on a certificate, never counted as sold, and the sale can go on without it (11.05).
- **Q53.44 Registered once.** `registerCoversForSale(ctx, { saleTypeId, saleId, deliveredOn })` and `cover.register` register each accepted cover exactly once, also when called again, at the same time, or after a kill (11.06). `registering` is committed first; `find(ref)` is asked before a second try. This track also registers the need `cover` with part 52's `registerDeliveryNeed({ key: 'cover', on: 'cover.core', check })`, when TSAL5 is in `main` (else TSAL5 leaves the line and the later one adds it): `open` with its reason while an accepted cover of the sale lacks what its registration needs, `ok` otherwise; it reads and writes nothing more.
- **Q53.45 Active means a number.** The database refuses `active` without `policy_number`, `starts_on` and `registered_at`.
- **Q53.46 Evidence.** The certificate and the terms of that version can be fetched later from the cover, by staff and by the customer it belongs to (11.06). If the insurer sends the certificate later, the state is `active` with `certificate_waiting`.
- **Q53.47 Online facts.** `publicCovers(db, { unitId, yearlyUsage })` returns name, terms, eligibility, price and expiry for TSHO5; identification of the person is TSHO5's and TSAL5's.
- **Q53.48 Own cost and mark-up** stand in `sale_income` and `own_cost` and are hidden as in TFIN2 (Q53.28); who sees the own cost is part 48's `canSeeUnitCosts` (`canSeeCosts` of the port).
- **Q53.49 Own guarantee.** Active in the same call with a number of its own series (`autoNumber`), without supplier.
- **Q53.50 Cancel.** Before registration: at once. After it: through the insurer; the state changes when the insurer confirms.
- **Q53.51 Screens.** Products: versions, rule, price, own cost (only with the right). Covers of a sale: compare with what is left out, accept, pending and active told apart in words, certificate, cancel, as the panel `covers` on the sale; an expired quote offers a new comparison. The stop key is `cover`.
- **Q53.52 The cost entry of a cover.** When a cover with an own cost and a unit becomes `active`, exactly one entry of kind `cover` is written in the same transaction (`addUnitCost`, key `cover:<id>`, `holdingId` = the newest own or consigned holding, also when the unit is already the customer's); its id stands in `unit_cost_id`; for a cover of a supplier the entry is `expected`, because the real cost comes with the insurer's bill (part 49's split, kind `cover`, or by hand); for the company's own guarantee it is real; cancelling takes it back once, and goes on without an error when part 49's split of the insurer's bill has already taken it back (a test) (`reverseUnitCost`). The row of the cover is locked before the unit. A test sells, delivers and registers in both orders: the cost stands on the holding of the sale. Another adds the insurer's bill of 480.00 to an expected 500.00: the margin so far counts 480.00, the expected one 500.00, neither 980.00.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `cover.expire` and the registration at a supplier wait; a supplier's answer is recorded. Test: the account goes `restricted`, then `shut`, then open again; no cover expires or is registered while `shut`; an answer is stored.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN4 kills and lost answers at each point | 0 covers registered twice, 0 active without a number, 1,000 runs | `pnpm test packages/server/test/cover/register.test.ts` |
| KFN3 hidden numbers | 0 found | `pnpm test packages/server/test/sale-money/hidden.test.ts` |
| `cover.compare` with a silent supplier | answers within 5 s, others shown | `pnpm test packages/server/test/cover` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off.

## Independent review

S11, on Opus at high effort. The open route and the hidden type were reviewed on Fable in TFIN2; this track adds no new way in. If S11 finds that it does, the point goes to Fable.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/cover/covers.ts`. `packages/blocks/src/contract.ts`: the optional member `cover`.

## Out of scope

A real insurer (a later step per contract); claims; tax on premiums (the product names its tax code like any line); advice on insurance.

## Decisions taken by default

- Suppliers are asked beside each other, each with 4 s; who is late becomes `pending` and is read by the job.
- A guarantee is a cover of kind `guarantee`; there is no second module.
- The delivery is never blocked by a cover that is still `registering`; staff get a notice after one hour.

## What this track uses of part 48

The purpose `cover` of the section `suppliers` (TIP1), the facts and `unitHoldings` (TIP2), `addUnitCost`, `reverseUnitCost` and `canSeeUnitCosts` (TIP3), the module `sale_money`, to which this track adds the type `cover`, its rules and the page of products (TIP8), the panel on the sale (TIP14). Without units, products without a rule work for any sale and no cost entry is written. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Insurance and guarantee products | `cover.products.*` | S09 |
| Covers of a sale | `cover.compare`, `.accept`, `.register`, `.cancel` | S10 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03 and S04; S05; S06; S07; S08; S09 after S03; S10; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN3S01 | Tables and types | build | 5315 to 5317 with the database rule of Q53.45, the type and its rules in the module, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.40, Q53.45 |
| TFIN3S02 | States | build | Pure table of steps. `pnpm test packages/server/test/cover/states.test.ts` | sonnet, medium | opus, high | Q53.43, Q53.50 |
| TFIN3S03 | Products over the API | build | `cover.products.*`, versions, rules. `pnpm test packages/server/test/cover` | sonnet, medium | opus, high | Q53.40 |
| TFIN3S04 | Adapter and stand-in | build | `CoverAdapter`, `cover_demo` with outage, delay, loss of the answer. The same suite | sonnet, medium | opus, high | Q53.43 |
| TFIN3S05 | Compare and accept | build | Q53.41, Q53.42, the time limit. The same suite | opus, high | opus, high | Q53.41, Q53.42, Q53.43 |
| TFIN3S06 | Register once | build | Q53.44, Q53.49, the cost entry, the job, KFN4. `register.test.ts`; the account rule | opus, high | opus, high | Q53.44, Q53.45, Q53.49, Q53.52 |
| TFIN3S07 | Evidence and cancelling | build | Certificate, terms, late certificate, cancel with the cost taken back. The same suite | sonnet, medium | opus, high | Q53.46, Q53.50, Q53.52 |
| TFIN3S08 | Income and the public function | build | `sale_income` rows, `publicCovers`, `hidden.test.ts` extended | opus, high | opus, high | Q53.47, Q53.48 |
| TFIN3S09 | Screen: products | build | Block `cover.product`, page in the module. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.51, Q53.40 |
| TFIN3S10 | Screen: covers of a sale | build | Block `cover.compare` and its panel. One path in `e2e/cover.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.51, Q53.41 to Q53.43 |
| TFIN3S11 | Independent review | review | Outage, twice, expired, hidden numbers. `node tools/checks/findings.mjs --closed TFIN3S11` | opus, high | opus, high | all |
| TFIN3S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add an insurer"), `docs/RUNBOOK.md` | sonnet, medium | sonnet, medium | all |
