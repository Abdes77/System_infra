# Spec of track TRNT5: storage agreements, exchange, goods that fit

Part 55, rental and storage (`docs/design/part-55.md`; read D20 to D22, D25, D26, D28, sections 3.6, 4 (E1 seasons), 5.6, 5.7, 6, 7, 11). A customer's goods are stored under an agreement billed once per season; one stored set is exchanged for another in one step with its job;
an own set that fits a unit is added to an offer and, when the offer is accepted, leaves its place once and its cost goes to the unit, or, for a customer's unit, is sold by itself. Needs: TRNT2, TRNT4, TWRK1, TSAL2, TSAL4, and of part 48 TIP1, TIP2, TIP3, TIP8, TIP9, TIP10, TIP14. Migrations 5570 to 5584. Step ids `TRNT5S01` and on. Branch `claude/final-build-trnt5`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code.

## Where the track starts

- TRNT2: rule `season`, `terms.*`, `createBillingAgreement`, `recurring.run`; one draft per period is proven there (KRS1).
- TRNT4: `rt_storage_place`, `rt_storage_placement` with its unique keys, `storage/writes.ts`, the module and the pack section `storage`.
- Every method of the record store is its own `commitChange` (`packages/records/src/store/write.ts`); one change can write many typed system rows (T15D). The exchange therefore touches only such rows (design D22).
- TWRK1: a work order is a record; `work.orders.open`, event `work.order.moved` (`claude/part-54-design`, not reviewed when this was written); TSAL2 (part 52, 5.3): `addOfferLine` on a draft, `offerForLine`, `line_key`, the event `sale.offer.accepted` with `lineKeys`; TIP3: `addUnitCost` with a key and a `holdingId`; it refuses the kind `purchase`, which has its own writer. S01 compares the names.

## Reuse

Billing, signing, availability, offers, jobs and costs are called. New: the agreement record, the exchange, the test of fit.

## Requirements

- **Q55.105 The agreement.** `5570`; record types `storage_agreement`, `storage_agreement_unit` in the module `storage`, with their pages and rules under `when: ['unit', 'billing']` (without `billing` a company stores goods and bills them otherwise); the tables `storage_exchanges` and `storage_uses` under `tables`; terms of `kind: 'storage'` (price per season or per set and month, renewal, notice, liability text, own clauses); offer, PDF and signing through `ports/agreements.ts` as TRNT1's, with the kind `storage` this track defines (`defineAgreementKind`, `runs: true`); the customer is a company or a contact; the sets it covers, one live agreement per set.
- **Q55.106 Once per season.** Signing makes a billing agreement (`closes: 'source'`) with the seasons of the section `storage` (of the pack the first set's class comes from; a person can change them), `none` for proration unless the terms say `days` (E1: 80.00 or 77.80). Running the billing again, by the job and by hand at once, skips what is billed.
- **Q55.107 Drafts for the season.** `agreements.due { season }` lists signed agreements not yet billed for it with the reason when something stands in the way; `recurring.run` with up to 200 ids makes them.
- **Q55.108 Renewal.** `renews`: `ask` (default), `auto`, `no`. Daily job `storage.renewals`: one notification `notice_days` before the end; `ask` without an answer **ends nothing and drafts nothing** (the default of C55-3): the agreement stays `signed`, gets `unanswered_since` (a system column of 5570) and stands in `agreements.due` under `no_answer_goods_here` while one of its sets has an open stay, else under `no_answer`, every day until a person decided, with one notification to the responsible person; `storage.checkout` and the handing out of a set answer the open question (`agreement_unanswered`, with the season not billed) before the goods go; `agreements.billUnanswered { id, terms: 'old' | 'new', commandId }` (action `bill`) drafts the time that passed at the old terms or at the renewed ones, `renew` and `end` close the entry. The job is `account: 'waits'` (Q49.99 of TBUY6). KRS13: agreements with goods here, no billed period of the running season and no open list entry = 0. Tests: no answer with a set in its place: `signed`, **no draft**, listed, one notification, and listed again the next day without a second notification; a test that finds a draft or the state `ended` after the job fails; checkout shows the question; `billUnanswered` with `old`: one draft of 80.00 and the entry gone; without `bill`: refused; KRS13 over 1,000 agreements with 50 unanswered counts 0, and counts 1 when the test takes one entry off the list by hand; 400 agreements whose end falls into three weeks of `shut`: none ended, none drafted, all listed once afterwards; `agreements.renew` moves the end by one season for up to 200, each its own change, the answer says which failed.
- **Q55.109 Ending.** `end` stops the billing at a day through `makeBill { settle }` with a new `settlement_id`: a season billed ahead and not begun is credited in full, the running one stays unless the terms say `days`. Called again while a paper of it is gone, it makes only that one (D17). `close` needs every set checked out, nothing "to decide" and `settlementState` `posted`; with a reason by a holder of `bill` also when a paper is gone. The change that ends the last season calls part 52's `endAgreement(c, { agreementId, on })`, once.
- **Q55.110 Planning an exchange.** `5571`; `exchange.plan` with the job, the unit, the set that goes out, the set that comes in and its place; reserves the place until the end of the planned day plus 7 days; the same place as the outgoing set needs no reservation.
- **Q55.111 In one step.** `exchange.make` as design 5.6: outgoing set out of its place and on the unit, incoming set off the unit and into its place, exchange `done`, one change, one event; through `storage/writes.ts`, so with its lock order (places, then stays) and its repeat on `40P01`.
- **Q55.112 All or nothing.** Killed after each of its statements, refused by each of its checks, sent twice, two exchanges for one place at once: owners, places and the reservation are as before, or everything is done (KRS7). Ownership is never written.
- **Q55.113 The incoming set is new.** It is taken in first with `storage.intake` (its unit and pieces), standing "on the unit"; the exchange then only moves it. An exchange that fails leaves a set on the unit, which is true.
- **Q55.114 The job.** The work order is read through the caller's store and must be for that unit; done and cancelled exchanges are shown on it (`exchange.list { workOrderId }`); a cancelled exchange, or a cancelled work order, frees the place. After `make`, `labels` names the pieces to print.
- **Q55.115 What fits.** `fits(rule, unit, pieces)` in `@erp/storage` from `fits` of the section `storage` for the set's class: pairs of a field of the unit and a field of the piece with one word of a closed list (`same`, `at_most`, `at_least`, `within`), judged by our code; this track adds the member to the section and lines to `vehicles` and `boats`. A value that is missing, or a field the caller may not see, answers "unknown", never "fits". `fit.find` for a unit: sets of the caller's branches, our own that are in stock (`inStock`) or, for looking up, customers', with place and pieces.
- **Q55.116 Added to an offer.** `fit.addToOffer`: own sets only (`not_own`), here (`not_arrived` while ordered), readable, not held; a line through `addOfferLine` (only on a draft: `offer_frozen` otherwise) with price and, for those who may see it, cost; its `lineKey` is the key of the row in `5572`; the set is held through TSAL1 until the offer ends, with `purpose: 'offer'`, `source: { typeId: 'offer_line', id: lineKey }` and `saleId`, all in one change. A new version of the offer keeps `lineKey`, so row and hold stay. Two offers for one set: one wins. The offer's unit is `own` or `consigned`: the line says that the set goes into it (`into`). Who may not see whose the unit is: `holder_unknown`. Else (a customer's unit, or none): `own_sale`, an ordinary line for the set, and the answer says so.
- **Q55.117 Accepted, once** (D26). On the event `sale.offer.accepted` (its `lineKeys`), job `storage.use` (reads with `unitsJobCtx`) stores the day of acceptance and asks whose the set was on that day (part 52 may have handed it over since): not ours: nothing moves, issue `not_own`, a notification.
  `own_sale`: the stay ends with reason `sale`, no `goods` entry, no archiving; the set, its cost and its hold are part 52's from then on.
  Else it stores the holdings **of the day of acceptance**, not those of the day it runs: the set's own one, the unit's `own` or `consigned` one; the unit has none: nothing moves, issue `unit_not_ours`, a notification. Then three changes, each remembered: (1) stay ended with reason `sale`; (2) the cost; (3) TSAL1's hold released (`releaseUnit`, the same source) and the set `archived` by `moveUnitState`, so its holding ends and it is in no stock; `moved: false`: issue with the reason, a notification.
  **The cost**, `moveSetCost`: lock the row, `lockUnits` with both, add up what the set's holding stands at (`totalsOf` its entries); not 0: two `addUnitCost` of kind `goods` on the two stored holdings, minus on the set, the same amount and currency plus on the unit (part 48 converts when the unit's company has another), both with the source `{ typeId: 'storage_use', id: <the line key>, line: <cost_moves + 1> }`, keys from it with `out` and `in`, `cost_moves` counted up. The set's purchase cost is not touched. An entry without a rate: issue `no_rate`, tried again daily.
  **Late bills**: our outbox handler on `unit.cost.added` finds a used set by its holding and calls `moveSetCost` again, so a bill, a credit note or a replaced purchase cost reaches the unit; at 0 it does nothing, so our own entries start no circle.
  Tests, with a unit of 10,000.00 cost sold at 12,000.00 net and a set of 400.00: margin 1,600.00, set at 0; the same when the stop holds the job until after the unit was handed over; a bill of 50.00 for the set a week later: 1,550.00, set at 0; an offer for a customer's unit: no `goods` entry, the set still at 400.00; the event twice, the job killed anywhere and repeated: once each; the two entries of a pair have one source, which TFIN12 reads to move the value in the ledger.
- **Q55.118 Not accepted.** Offer refused, ended, or the line removed (`sale.offer.line_removed`): the hold ends, part 52 releases it and our row becomes `released`, the set stays where it was.
- **Q55.119 Hidden cost.** The cost of a set is absent from find, offer and answers for a role that may not see it (`canSeeUnitCosts`), never 0, and nothing is added up with an absent one.
- **Q55.120 Isolation**: inputs, cases 1, 4, 5, 11; matrix with `bill` on `storage_agreement`, also for `recurring.periods.skip`, `.link` and `recurring.charges.waive` on a storage agreement (design 5.1: refused without `bill`); assistant's rows by design 5.6 (all changes ask).
- **Q55.121 A walk**: take in, sign, plan, exchange, bill the season, count: each set is found with its owner and place at every point.
- **Documents** (part of Q55.121): `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md` (lawyer: renewal for private customers), `docs/DECISIONS.md`.

Screens: Q55.122 to Q55.124.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KRS7 | 0 sets in two places, 0 places with two sets, 0 half exchanges in 300 | `pnpm test packages/server/test/storage/exchange.test.ts` |
| KRS13 | never a free season unnoticed: agreements with goods here, no billed period of the running season and no open entry on the list "no answer" = 0 | `pnpm test packages/server/test/storage/renewal.test.ts` |
| Season for 2,000 agreements, run three times, by job and by hand at once | 2,000 drafts | `pnpm test packages/server/test/storage/season.test.ts` |
| 100 accepted sets, killed after each part | 1 stay ended, 1 pair of entries, sums unchanged; the same after a late bill | `pnpm test packages/server/test/storage/use.test.ts` |
| KRS6, KRS9, K1, K2, K4 | their gates | `pnpm kpi:k5`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release (`storage.agreements`, `storage.fit` are off).

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (four tables).

## Independent review

S15 on Fable, high (money): the price a signature fixes for each season, the credit at an earlier end, the cost moved between units, the exchange.

## Out of scope

A charge for the exchange (a line of the job, TWRK2); telling customers that the season begins (TWRK5's reminder); an accepted sale that falls through later (a person takes the set in again and takes the pair of `goods` entries back); selling a customer's set; products by quantity that fit (TSAL2's own lines).

## Decisions taken by default

- One price per season however late it starts. Renewal asks.
- The work order is not finished by the exchange; its people finish it.

## What this track uses of part 48

The unit: `unitHolder`, `unitHoldings`, `unitsJobCtx`, `lockUnits`, `moveUnitState` to `archived` (TIP2); `addUnitCost`, `canSeeUnitCosts`, `unitCostEntries`, the event `unit.cost.added` (TIP3), in `storage/ports/units.ts` and `costs.ts`; `inStock`, `totalsOf` (TIP9). `packSection` (TIP8): the last track of the module, so S02 makes `storage/pack.ts` call it if TRNT4 could not, and proves it (`…/storage/pack.test.ts`: a company with `vehicles` active and `boats` offered; each set gets the positions and seasons of the pack its class comes from, a class without a section the neutral value). The module's layer (TIP8), the section and the packs (TIP1), `CodeReader` (TIP10), panels (TIP14).

## Screens

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- **Q55.122 Agreement and season**: block `storage.agreement` on the agreement's page `storage_agreement_page`, with `recurring.billing` beside it (sets, terms, offer, seasons billed, renew, end, close) and the page `storage_season` ("Season"): not billed yet with the reason, choose many, make drafts; renewals to ask about.
- **Q55.123 Exchange at the job**: block `storage.exchange` for a phone, registered as a panel on `work_order` (design 5.7) and opened from the agreement's page too, with `CodeReader`: open or choose the job, scan what goes out, what comes in (or take it in first) and the place; one button; a refusal says what is there; afterwards the labels to print. Typed codes work too.
- **Q55.124 Sets that fit**: block `storage.fit`, registered as a panel on `unit` and `offer` (feature `storage.fit`, order 66, needs the type `storage_piece`): what fits, "unknown" kept apart, place, price, cost only for those who may see it, add to the offer.
- Browser path `e2e/storage-agreements.spec.ts`: sign on paper, exchange, make the season's draft.

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT5S01 | Neighbours compared | check | merged names of TWRK1, TSAL2, TSAL4, TIP2, TIP3, TIP14 against the ports; rules on renewal for private customers at official pages | opus, high | opus, high | Q55.108 |
| TRNT5S02 | Tables, types, ports | build | `5570` to `5572`, the types under `when`, stand-ins, the real `packSection` in `storage/pack.ts` with `pack.test.ts`; `pnpm check`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.105 |
| TRNT5S03 | Agreement and signing | build | `…/agreement.test.ts` | opus, high | opus, high | Q55.105 |
| TRNT5S04 | Seasons, drafts, ending | build | `season.test.ts`, `…/end.test.ts` | opus, high | opus, high | Q55.106, Q55.107, Q55.109 |
| TRNT5S05 | Renewal | build | `…/renewal.test.ts`; no answer ends nothing and drafts nothing, `billUnanswered`, KRS13; the account rule | sonnet, medium | opus, high | Q55.108 |
| TRNT5S06 | Planning an exchange | build | `…/exchange-plan.test.ts` | sonnet, medium | opus, high | Q55.110, Q55.113, Q55.114 |
| TRNT5S07 | The exchange | build | `exchange.test.ts`, KRS7 | opus, high | opus, high | Q55.111, Q55.112 |
| TRNT5S08 | Fit | build | `packages/storage` `fits`, the member of the section, `fit.find`; `pnpm test packages/storage packages/industry-packs` | sonnet, medium | opus, high | Q55.115 |
| TRNT5S09 | On an offer | build | `…/offer.test.ts` | opus, high | opus, high | Q55.116, Q55.118 |
| TRNT5S10 | Accepted, late bills | build | `use.test.ts` | opus, high | opus, high | Q55.117 |
| TRNT5S11 | Screens: agreement and season | build | block `storage.agreement`, page; `pnpm test packages/blocks/test/storage.agreement`, `pnpm test:a11y` | opus, high | opus, high | Q55.122 |
| TRNT5S12 | Screen: exchange at the job | build | block `storage.exchange` and its panel; `pnpm test:e2e e2e/storage-agreements.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.123 |
| TRNT5S13 | Screen: sets that fit | build | block `storage.fit` and its two panels, absent without the right; `pnpm test packages/blocks/test/storage.fit` | opus, high | opus, high | Q55.124 |
| TRNT5S14 | Isolation, rights, the walk | test | cases, matrix, Q55.121 | opus, high | opus, high | Q55.119 to Q55.121 |
| TRNT5S15 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT5S15` | opus, high | **fable, high** | all |
| TRNT5S16 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | documents |

Order: S01, S02; S03, S04, S05; S06, S07 beside S08, S09, S10; S11, S12, S13; S14; S15; S16.
