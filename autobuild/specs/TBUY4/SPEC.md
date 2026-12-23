# Spec of track TBUY4: consignment

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D21, D22, 3.4, 4, 5, 13.5). The company sells a unit for its owner: agreed return or commission, term, notice, renewal, costs, loan, and a final statement of what was agreed and what came of it.
Needs: TBUY3 (settlement, payees, country rules) and TSAL4 (signed agreements; only events and functions, no migration). Migrations 4960 to 4969 are this track's. Step ids `TBUY4S01` and on. Branch `claude/final-build-tbuy4`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only. No screen is built.

## Where the track starts

- From TBUY3: `rt_buying_settlement` with `consignment_id`, `settlements.*`, payees, the pack section `buying.consignment` (closed format, empty), `recordPaymentInChange` and the others, `buying.agreement`.
- From TBUY1: a case of kind `consignment`, intake (the unit exists, its ownership period names the owner), the guards, the stop.
- `localDay` gives the day in the entity's time zone. Schedules: `defineSchedule`, at least 60 s.
- Part 52 owns the sale. It asks `consignmentOf(ctx, unitId)` before selling and calls `consignmentSold`.

## Requirements

- **Q49.61 Terms and days.** Pure functions: last day = start + days − 1; renewal adds `renewal_days` to the last day; notice on day X ends it on X + notice days. Defaults 45 days, notice 14, renewal on with 45; all settings, all changeable per agreement. The dates of design 13.5 and leap years, month ends and both changes of the clock are tests.
- **Q49.62 Return and commission.** `percent` with a minimum, `fixed_commission`, `fixed_return`; owner's costs and loan taken off; a return below zero is no payout but an amount the owner owes, billed like the difference of TBUY3. Numbers of design 13.5 are tests.
- **Q49.63 Never ours.** The unit counts as own stock in no list, total or value; no purchase cost and no purchase facts are written (in `own_name` the facts are written at the sale, when the company becomes the buyer, if S02 confirms that rule); the examples of TBUY2 count its sale like any other sale, with the sale price.
- **Q49.64 Activation.** From the signature event with the same terms hash, or by a person with the signed paper; once. Afterwards no term can be changed, by nobody and through no way; `amend` makes new terms that count when signed. One live consignment per unit.
- **Q49.65 Notice, renewal, end.** `giveNotice` by either side, with who and why; `renew`; `end`. The job `buying.consignments.daily` renews or ends what is due in the entity's time zone and reminds once before (setting, 7 days). It moves a date only from the value it read; two runs, or 90 missed days, give the same as one run a day. A unit with a signed sale does not end.
- **Q49.66 Sold.** `consignmentSold(ctx, { unitId, saleDocumentId, amount })` or `consignments.sold`: sale price, day, commission and expected return are stored once. Under the lowest price it is refused unless the owner's consent is attached. A credited sale takes it back while nothing is settled.
- **Q49.67 Settlement.** Only when the sale invoice is paid (setting, on). `own_name`: a bill of the owner over the return. `owner_name`: the buyer's document and the owner's bill over the clearing item, an invoice for commission, costs and tax, set off. Then the lines, approval and payments of TBUY3, unchanged. The clearing account ends at zero.
- **Q49.68 The statement.** Shows agreed and actual sale price, commission, each cost, return, loan, payouts and **every difference**, on the procedure and as a print template; the figures equal the posted documents.
- **Q49.69 Per country.** Which way of selling is allowed and its tax codes are pack data. The Swedish text (sale in own name for another counts as purchase and sale; selling in the owner's name is a service) is from memory: S02 reads the official source, lists it and fills only what it confirms. Without a rule the function is off (`country_rule_missing`). Tax on the margin of an `own_name` sale comes from TFIN5; until then the sale carries ordinary tax and the answer warns `margin_tax_unknown`.
- **Q49.70 Papers.** Attachments of the terms and own words of an agreement (`terms_files`, `note`); they are part of the terms hash.
- **Q49.71 Isolation.** Attack cases 1 and 12 of design 5; commission hidden with `buying_margin`; an owner's data hidden from other branches.
- **Q49.72 Documents.** Assistant rows, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Allow consignment in a country"), `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `docs/plan/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY9 terms | 10,000 random agreements against a day-by-day model, 0 differences; 90 missed days caught up in one run | `pnpm test packages/server/test/buying/consignments.test.ts` |
| KBUY12 5,000 tenants | a due hour of the job for 5,000 tenants with 20 consignments each ends within 10 minutes on one worker | `node tools/perf/buying.mjs --tenants 5000` |
| KBUY8 settlement | as TBUY3, for both ways of selling | `pnpm test packages/server/test/buying/settlement` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; on again, missed days are caught up | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements | `pnpm kpi:k3`, `pnpm kpi:k6` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: `buying.consignment` is off and no screen exists.

## Reuse

Settlement, payees, invoices, bills, print, notices, schedules. From npm nothing: the date arithmetic is a few lines on calendar days. Written new: terms, the daily job, the two ways of selling.

## Assumptions about part 48 used here

A48-1 to A48-3 (a unit of somebody else is a unit and never own stock), A48-4 for costs charged to the owner, all through `ports/unit.ts`. S01 and S02 need nothing of part 48.

## Independent review

S11, Fable at high effort, before the merge: it moves other people's money. It examines both ways of selling with their entries, the frozen terms, the job under two workers, and the pack's rules against their sources.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new table) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`consignments.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

The sale, its offer and agreement (part 52); the tax on the margin (TFIN5); a page on which the owner follows the sale (portal, later); storage fees (TRNT5).

## Decisions taken by default

- 45 days, renewed by itself, notice 14 days, reminder 7 days before; settings.
- The owner is paid after the buyer has paid.
- Off in every country without a verified rule, the United States included.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Agreement: terms, papers, activate, amend | `records.*`, `buying.consignments.activate`, `.amend` |
| What ends soon; notice, renew, end | `records.list`, `buying.consignments.giveNotice`, `.renew`, `.end` |
| Sold, settle, statement | `buying.consignments.sold`, `.settle`, `.statement` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY4S01 | Days and commission | build | `lastDay`, `nextTerm`, `consignmentReturn`. `pnpm test packages/buying` | sonnet, medium | opus, high | Q49.61, Q49.62 |
| TBUY4S02 | The country rule | build | Pack data with sources. `pnpm test packages/country-packs` | opus, high | opus, high | Q49.69 |
| TBUY4S03 | Table, type, key, settings | build | `4960`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.64 |
| TBUY4S04 | Activate and amend | build | By signed paper; `consignmentOf`. `consignments.test.ts` | opus, high | opus, high | Q49.63, Q49.64, Q49.70 |
| TBUY4S05 | Notice, renewal, end | build | Procedures and the daily job; KBUY9. The same suite | opus, high | opus, high | Q49.65 |
| TBUY4S06 | Sold | build | `consignmentSold`, taking back. `sold.test.ts` | sonnet, medium | opus, high | Q49.66 |
| TBUY4S07 | The signature event | build | `buying.agreement` for terms and amendments, against TSAL4. `agreement.test.ts` | opus, high | opus, high | Q49.64 |
| TBUY4S08 | Settlement in own name | build | `settlement/own-name.test.ts` | opus, high | opus, high | Q49.62, Q49.67 |
| TBUY4S09 | Settlement in the owner's name, statement | build | `settlement/owner-name.test.ts`, print template | opus, high | opus, high | Q49.67, Q49.68 |
| TBUY4S10 | Isolation, off, measuring | test | Attack cases, assistant rows; KBUY12. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/perf/buying.mjs --tenants 5000` | opus, high | opus, high | Q49.71 |
| TBUY4S11 | Independent review | review | Design 5 for TBUY4; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY4S11` | opus, high | **fable, high** | all |
| TBUY4S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.72 |

Order: S01 to S03 first (independent); S04 after S01 and S03; S05 and S06 after S04; S07 after S04; S08 after S02 and S06; S09 after S08; S10 to S12 in order.
