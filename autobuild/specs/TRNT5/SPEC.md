# Spec of track TRNT5: storage agreements, exchange, goods that fit

Part 55, rental and storage (`docs/design/part-55.md`; read D21, D22, D25, D26, sections 3.6, 4 (E1 seasons), 5.6, 6, 7, 11). A customer's goods are stored under an agreement billed once per season; one stored set is exchanged for another in one step with its job;
an own set that fits a unit is added to an offer and, when the offer is accepted, leaves its place once and its cost goes to the unit. Needs: TRNT2, TRNT4, TWRK1, TSAL2, TSAL4. Migrations 5570 to 5584. Step ids `TRNT5S01` and on. Branch `claude/final-build-trnt5`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** The track is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2, and TIP3) is in `main` or in the lane. TIP3 and TSAL1 come with TRNT4.

## Where the track starts

- TRNT2: rule `season`, `terms.*`, `createBillingAgreement`, `recurring.run`; one draft per period is proven there (KRS1).
- TRNT4: `rt_storage_place`, `rt_storage_placement` with its unique keys, `storage/writes.ts`, the pack section `storage`.
- Every method of the record store is its own `commitChange` (`packages/records/src/store/write.ts`); one change can write many typed system rows (T15D). The exchange therefore touches only such rows (design D22).
- TWRK1: a work order is a record; `work.orders.open`, event `work.order.moved` (`claude/part-54-design`, not reviewed when this was written); TSAL2: an offer has lines and an event when accepted; TIP3: one function adds a cost entry with an idempotency key. S01 compares the names.

## Reuse

Billing, signing, availability, offers, jobs and costs are called. New: the agreement record, the exchange, the test of fit.

## Requirements

- **Q55.105 The agreement.** `5570`; record type `storage_agreement` in `templates/modules/storage/objects/`; terms of `kind: 'storage'` (price per season or per set and month, renewal, notice, liability text, own clauses); offer, PDF and signing through `ports/agreements.ts` as TRNT1's; the customer is a company or a contact; the sets it covers, one live agreement per set.
- **Q55.106 Once per season.** Signing makes a billing agreement (`closes: 'source'`) with the pack's seasons, `none` for proration unless the terms say `days` (E1: 80.00 or 77.80). Running the billing again, by the job and by hand at once, skips what is billed.
- **Q55.107 Drafts for the season.** `agreements.due { season }` lists signed agreements not yet billed for it with the reason when something stands in the way; `recurring.run` with up to 200 ids makes them.
- **Q55.108 Renewal.** `renews`: `ask` (default), `auto`, `no`. Daily job `storage.renewals`: one notification `notice_days` before the end; `ask` without an answer ends the agreement; `agreements.renew` moves the end by one season for up to 200, each its own change, the answer says which failed.
- **Q55.109 Ending.** `end` stops the billing at a day through `makeBill { settle }` with a new `settlement_id`: a season billed ahead and not begun is credited in full, the running one stays unless the terms say `days`. Called again while a paper of it is gone, it makes only that one (D17). `close` needs every set checked out, nothing "to decide" and `settlementState` `posted`; with a reason by a holder of `bill` also when a paper is gone.
- **Q55.110 Planning an exchange.** `5571`; `exchange.plan` with the job, the unit, the set that goes out, the set that comes in and its place; reserves the place until the end of the planned day plus 7 days; the same place as the outgoing set needs no reservation.
- **Q55.111 In one step.** `exchange.make` as design 5.6: outgoing set out of its place and on the unit, incoming set off the unit and into its place, exchange `done`, one change, one event; through `storage/writes.ts`, so with its lock order (places, then stays) and its repeat on `40P01`.
- **Q55.112 All or nothing.** Killed after each of its statements, refused by each of its checks, sent twice, two exchanges for one place at once: owners, places and the reservation are as before, or everything is done (KRS7). Ownership is never written.
- **Q55.113 The incoming set is new.** It is taken in first with `storage.intake` (its unit and pieces), standing "on the unit"; the exchange then only moves it. An exchange that fails leaves a set on the unit, which is true.
- **Q55.114 The job.** The work order is read through the caller's store and must be for that unit; done and cancelled exchanges are shown on it (`exchange.list { workOrderId }`); a cancelled exchange, or a cancelled work order, frees the place. After `make`, `labels` names the pieces to print.
- **Q55.115 What fits.** `fits(rule, unit, pieces)` in `@erp/storage` from the pack's `fits` (`eq`, `lte`, `gte`, `within`); a value that is missing answers "unknown", never "fits". `fit.find` for a unit: sets of the caller's branches, own or, for looking up, customers', with place and pieces.
- **Q55.116 Added to an offer.** `fit.addToOffer`: own sets only (`not_own`), readable, not held; holds the set through TSAL1 until the offer ends; a line with price and, for those who may see it, cost; a row in `5572`. Two offers for one set: one wins.
- **Q55.117 Accepted, once** (D26). On the event, job `storage.use` asks `unitHolder` again: not own any more: nothing moves, issue `not_own`, a notification. Else: stay ended with reason `sale`; the set's cost entry taken off the set and added to the unit through `addUnitCost` with fixed keys (sum unchanged, margin of the unit lower by the cost); set marked as sold with the unit; each part remembered; killed anywhere and repeated: once each.
- **Q55.118 Not accepted.** Offer refused, ended, or the line removed: the hold ends, the set stays where it was.
- **Q55.119 Hidden cost.** Cost of a set in find, offer and answers only for roles that may see it.
- **Q55.120 Isolation**: inputs, cases 1, 4, 5, 11; matrix with `bill` on `storage_agreement`; assistant's rows by design 5.6 (all changes ask).
- **Q55.121 A walk**: take in, sign, plan, exchange, bill the season, count: each set is found with its owner and place at every point.
- **Documents** (part of Q55.121): `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md` (lawyer: renewal for private customers), `docs/DECISIONS.md`.

Screens: Q55.122 to Q55.124.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KRS7 | 0 sets in two places, 0 places with two sets, 0 half exchanges in 300 | `pnpm test packages/server/test/storage/exchange.test.ts` |
| Season for 2,000 agreements, run three times, by job and by hand at once | 2,000 drafts | `pnpm test packages/server/test/storage/season.test.ts` |
| 100 accepted sets, killed after each part | 1 stay ended, 1 cost moved, sums unchanged | `pnpm test packages/server/test/storage/use.test.ts` |
| KRS6, KRS9, K1, K2, K4 | their gates | `pnpm kpi:k5`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release (`storage.agreements`, `storage.fit` are off).

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (four tables).

## Independent review

S15 on Fable, high (money): the price a signature fixes for each season, the credit at an earlier end, the cost moved between units, the exchange.

## Out of scope

A charge for the exchange (a line of the job, TWRK2); telling customers that the season begins (TWRK5's reminder); selling a customer's set; products by quantity that fit (TSAL2's own lines).

## Decisions taken by default

- One price per season however late it starts. Renewal asks.
- The work order is not finished by the exchange; its people finish it.

## Assumptions about part 48 used here

A48-1 to A48-5, A48-55-1, A48-55-3.

## Screens

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- **Q55.122 Agreement and season**: block `storage.agreement` on the agreement's page (sets, terms, offer, seasons billed, renew, end, close) and the page "Season": not billed yet with the reason, choose many, make drafts; renewals to ask about.
- **Q55.123 Exchange at the job**: block `storage.exchange` for a phone: open or choose the job, scan what goes out, what comes in (or take it in first) and the place; one button; a refusal says what is there; afterwards the labels to print. Typed codes work too.
- **Q55.124 Sets that fit**: block `storage.fit` for the page of a unit or an offer: what fits, "unknown" kept apart, place, price, cost only for those who may see it, add to the offer.
- Browser path `e2e/storage-agreements.spec.ts`: sign on paper, exchange, make the season's draft.

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT5S01 | Neighbours compared | check | merged names of TWRK1, TSAL2, TSAL4, TIP3 against the ports; rules on renewal for private customers at official pages | opus, high | opus, high | Q55.108 |
| TRNT5S02 | Tables, types, ports | build | `5570` to `5572`, stand-ins. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.105 |
| TRNT5S03 | Agreement and signing | build | `…/agreement.test.ts` | opus, high | opus, high | Q55.105 |
| TRNT5S04 | Seasons, drafts, ending | build | `season.test.ts`, `…/end.test.ts` | opus, high | opus, high | Q55.106, Q55.107, Q55.109 |
| TRNT5S05 | Renewal | build | `…/renewal.test.ts` | sonnet, medium | opus, high | Q55.108 |
| TRNT5S06 | Planning an exchange | build | `…/exchange-plan.test.ts` | sonnet, medium | opus, high | Q55.110, Q55.113, Q55.114 |
| TRNT5S07 | The exchange | build | `exchange.test.ts`, KRS7 | opus, high | opus, high | Q55.111, Q55.112 |
| TRNT5S08 | Fit | build | `packages/storage` `fits`, `fit.find` | sonnet, medium | opus, high | Q55.115 |
| TRNT5S09 | On an offer | build | `…/offer.test.ts` | opus, high | opus, high | Q55.116, Q55.118 |
| TRNT5S10 | Accepted | build | `use.test.ts` | opus, high | opus, high | Q55.117 |
| TRNT5S11 | Screens: agreement and season | build | block `storage.agreement`, page; `pnpm test packages/blocks/test/storage.agreement`, `pnpm test:a11y` | opus, high | opus, high | Q55.122 |
| TRNT5S12 | Screen: exchange at the job | build | block `storage.exchange`; `pnpm test:e2e e2e/storage-agreements.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.123 |
| TRNT5S13 | Screen: sets that fit | build | block `storage.fit`; `pnpm test packages/blocks/test/storage.fit` | opus, high | opus, high | Q55.124 |
| TRNT5S14 | Isolation, rights, the walk | test | cases, matrix, Q55.121 | opus, high | opus, high | Q55.119 to Q55.121 |
| TRNT5S15 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT5S15` | opus, high | **fable, high** | all |
| TRNT5S16 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | documents |

Order: S01, S02; S03, S04, S05; S06, S07 beside S08, S09, S10; S11, S12, S13; S14; S15; S16.
