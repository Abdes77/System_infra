# Spec of track TSHO15: one settlement per deal

Part 56 (`docs/design/part-56.md`; read D24 to D32, D36, section 3 (rows 5622, 5624, 5625, 5636), 4.6, 4.8, 4.9 (a dispute), 5 (case 9), 12 and 13.4 screen 19). Two companies agreed on one listing, by an accepted offer or an auction. Each gets it into its own books once: the seller a sale with a draft invoice, the buyer a purchase case that is agreed, both the same confirmation. Nothing is posted, no money moves, the platform takes nothing. Needs: TSHO7 (deals, news, the door, the journal, the record type `market_deal`; brings TSHO18), TSAL10 (the invoice of a sale; brings TSAL2 with `openSaleInChange`, TSAL1 with holds), TBUY1 (the purchase case). Not TSHO14: an auction's deal is like any other. Migrations 5636 to 5641. No feature key of its own: `market.trade`. Branch `claude/final-build-tsho15`.

Rules that bind every step: `CLAUDE.md`; sections 10, 13 and 14 of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and reports `Verify: exit 0`; one full `pnpm verify` at the acceptance. Texts from the catalog in every language file, neutral words only. Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track.

## Where the track starts

- `main`: `storeSystemAttachment(db, actor, { bytes, name })` with its own change and `store_missing` (`packages/server/src/files/system-file.ts`); `renderPdf` through a browser (`packages/server/src/adapters/pdf.ts`), whose bytes differ each time and which may be missing; `packages/print`; one change is one tenant.
- TSHO7: `platform.market_deals` (unique per listing) with the frozen `terms` (`DealTerms` of TSHO18, both profiles inside) and `sha256`; `market_deal_get`, `market_deal_move` with `text`, `handed_over_at`, `ended_at`; news `deal_agreed`, `deal_changed`; `registerBindingGate` and `market.offers.release` (Q56.714, Q56.726); the empty hooks `platform.market_tidy_papers` and `platform.market_deal_moved`, the only functions of others this track replaces; `platform.market_note_flush`, the last statement of every function here. The hold of an accepted offer or an auction has the own `market_listing` as its source.
- Part 52 (5.3, 6.3, 6.7): `openSaleInChange(c, { origin, customer or buyer, legalEntityId, branchId, currency, lines, priceEntry, total, holdOf?, won, invoice, key })` → `{ saleId, repeated }`, one sale per origin, also from a job; any refusal throws and nothing is written (`total_changed`, `check_open` with `won`, the codes of 6.2); discounts are not judged there; its follower makes the draft invoice. `cancelSaleInChange(c, { origin, reason })`: an open sale is lost, a won one gets an undo that a person is asked for. Events `sale.undone`, `sale.delivered`.
- Part 49: `openCase`; states, `terms_hash`, `takeIn` as its D3 and D10. `openAgreedCase`, `completeAgreedCase`, `endAgreedCase` for the origin `market_deal` (its Q49.40).

## Reuse

Everything above; no package.

## Requirements

**Papers**

- **Q56.1501 Tables.** `5636`: `platform.market_deal_papers`, key `(deal_id, kind)`; `kind` `confirmation`, `handover`, `seller`, `buyer`; `doc text` (the bytes of `bytesOf`), `sha256`, `file bytea` null (at most 2 MB), `file_sha256`, `by`, `at`; `market_deals` gets `seller_booked`, `buyer_booked`. `5637`: system columns of `rt_market_deal` that TSHO7 did not make: `side`, `settle_state` (`waiting`, `settled`, `by_hand`, `blocked`, `undoing`, `undone`), `problem`, `told`, `party_type_id`, `party_id`, `sale_id`, `case_id`, `file_id`, `confirmation_sha256`, `handover_sha256`.
- **Q56.1502 Who reads and writes a paper.** `market_deal_paper_put(p_tenant_id, p_deal, p_kind, p_doc, p_sha256)`, `_file(…)`, `_get(…)`: only the deal's two parties, else `MARKET_NOT_AVAILABLE`. SQL computes the hash of `doc` and of `file` itself. **The first one stays**: the same again answers the same; `confirmation` with other bytes answers the stored one; `handover` with other bytes is refused (`paper_differs`). `handover` is written by the seller only, `seller` and `buyer` by that side only. The reader computes the hash again before it uses a paper.
- **Q56.1503 The confirmation.** `ConfirmationDoc` in `@erp/market`: `{ format: 1, dealId, terms: DealTerms, listing: ListingDoc }`, made from the frozen deal alone, so both sides make the same bytes; if not, the first stored one counts for both.
- **Q56.1504 One file.** The job `market.deal.file { dealId }` (queue `pdf`): is there a file, take it; else render it from the confirmation outside any transaction, in the listing's first language and in English when that is another one, hash and time of the deal printed on it, put it, and use what the platform then holds. So both sides have the same bytes. It is stored with `storeSystemAttachment` and hung on the sale or case and on the deal's record. **Settling does not wait for it**: without a renderer or a store the page says "The document is being made" and the job comes again.
- **Q56.1505 The handover paper.** `HandoverDoc`, strict: identifiers (at most 5, one main), class key and the seller's word for the class, maker, model, variant, colour, year, first use, usage with its day, facts (at most 100, the class's `publicFields` only), equipment, condition, where it stands. **No member for a cost, margin, purchase, holder, customer, note, record id or bank account.** Read with `unitsJobCtx`, written only when the unit is ours or on consignment and is held for this deal.

**Settling**

- **Q56.1506 The job.** News `deal_agreed` makes the record `market_deal` and queues `market.settle { dealId }` in the same change, on each side for itself. It reads the deal through the door, never from the news. Everything a side writes has the origin `{ kind: 'market_deal', id }` and the key `market_deal:<id>`. Twice, late or killed at any point ends the same.
- **Q56.1507 Order on the seller's side.**
  1. Read deal and confirmation; compare hashes.
  2. **One change**, locks in this order: the own `market_deal` row, the advisory lock of Q56.1509; **the unit is locked by `openSaleInChange` in part 52's order** (sale, customer, identifiers, unit), never before it: a sale that holds the customer and waits for the unit would block this job and be blocked by it. Customer found or made; `openSaleInChange` with `holdOf` the own `market_listing`, `won: true`, `invoice: true` and one line, the unit at the deal's amount; `settle_state` `settled`; `market.deal.file` queued. All or nothing.
     - The deal's `tax` decides `priceEntry` and the tax code: `without` → `net`; `with` → `with_tax`, both with the legal entity's sales code for this customer; `on_margin` → `with_tax` with the code for tax on the margin, only when part 53's `marginAllowed` says yes, else (also without an answer) `blocked` with `margin_not_possible`.
     - `total` is what `calculateDocument` gives for this one line with that code, never a sum of our own.
     - Tests: each of the three; a rate whose tax is rounded by one cent.
  3. At the platform: paper `handover`; `market_deal_booked` (`seller_booked` true); news `deal_changed`.
  4. `told` true. A stop after 2 is finished by the next run from 3.
- **Q56.1508 Order on the buyer's side.**
  1. As above; also the paper `handover`, when it is there.
  2. **One change**, locks: the own row, the lock of Q56.1509. Supplier found or made; `openAgreedCase`; identifier and facts when they are known; `settled`; the file's job.
  3. At the platform `market_deal_booked` (`buyer_booked`); then `told`.
  4. When the handover paper comes later (`deal_changed`), `completeAgreedCase` in a change of its own. Neither side waits for the other. Is it not there after 24 hours, the buyer reads "The seller has not confirmed the unit yet", with the seller's telephone number.
- **Q56.1509 The other company.** Nobody has checked what it says about itself. So a record is found only when registration number (letters and digits only, no case), country **and** `normName` of the legal name are the same; without a number in our record, tax number, country and name. A number that is the same with another name: a **new** record, `problem` `match_doubt` and a notice that names both; a person joins them, not the job. None found: made from the profile in the terms. A found record is never changed. Several that fit: the oldest live one, and a notice. The page says "These details are the other company's own words". An advisory lock on tenant, country and number lets two deals at once make one company. Companies without these fields: always a new record, and the notice.
- **Q56.1510 A case that begins agreed**, built by TBUY1 (Q49.40, TBUY1S20) in `packages/server/src/buying/cases.ts`; this track calls it and adds only what the merged code lacks: `openAgreedCase(c, { origin, sellerCompanyId, legalEntityId, branchId, price, currency, priceTax, profile, identifier?, agreedOn, by, files, key })` → `{ caseId, repeated }`: kind `purchase`, source `partner`, state `agreed`, responsible the person of the bid or offer while a member, else nobody. `completeAgreedCase(c, { origin, identifier?, profile?, classKey? })`: only while `agreed`, identifier and class each once and only when empty, else a notice; both compute `terms_hash` with part 49's own function. `endAgreedCase(c, { origin, reason })`: Q56.1514. Nobody calls them but this track (a test looks). `priceTax` `on_margin` → `purchase_tax` `margin` with `margin_seller`; else `deductible`. A price with tax inside is stored whole with a warning: no rate is guessed, the supplier's bill sets the cost. **A class the buyer's packs do not know stays empty**, with the seller's word in the note: part 49 refuses the intake without a class (`class_missing`), so the page offers *Choose the class* (`market.deals.chooseClass { dealId, classKey, commandId }`, a class of the buyer's own). Test with a class of another pack, up to the intake.
- **Q56.1511 The approval of part 49 is not stepped around silently.** The binding act was the offer or bid, with the right `bid` and its limit. The case says "Agreed on the market by …, within the limit of the role"; `assertCovered` treats this origin and no other as covered. Its test (KBUY2) gets the case. The limits hold where the company binds itself, by two gates of `registerBindingGate`:
  - **`buying`** (side `buy`: offers, bids, offers to private persons), while the module buying is on. An amount above `buying.amountLimit` (both in the base currency; empty counts as 0) is `ok` only when `releases` has one by **another** person, up to at least this amount, who still holds the approver's right of part 49 (role `buying_approver`; `mayRelease` asks the same). Holding the right oneself is enough only with `allowSelfApproval` on. Else, and without a rate, `approval_needed`.
  - **`sales_discount`** (side `sell`: accepting an offer, planning an auction), while the module sales is on. The discount from the unit's asked price as part 52 reads it (**not from the listing's price**, which may be low already; only without one from `askedAmount`), both with tax or both without, is judged by part 52's own function with the setting `discount_limit` of the user's roles. Above it only a person with the action `approve_discount` may do it; else `approval_needed`. Without either there is no discount, as in part 52.
  - Tests of each: at, below and above the limit; another currency; no limit set; the module off; for `buying` a release too low, 15 days old, by oneself, by somebody who has lost the right; for `sales_discount` a listing published far below the asked price.
- **Q56.1512 Blocked.** **Every refusal of `openSaleInChange`, known or unknown** (`unit_taken`, `on_hold`, `not_ours`, `claim_refused`, `below_lowest_price`, `not_allowed`, `fields_missing`, `check_open`, `total_changed`, …), `margin_not_possible`, or a unit of another legal entity than the profile's (`entity_differs`): the change is thrown back whole, then a small one writes `blocked` with the code and one notice. An unknown code is shown as "Your sales refused this" and reported as a fault. *Settle now* tries again, the job once a day, and at once on `customer.check.decided` after `check_open`. An error that is no refusal (the database is away) leaves `waiting`, and the queue repeats it. No handover paper leaves. The other side reads only "not in their books yet", never why.

**After the agreement**

- **Q56.1513 What each side says.** `market.deals.move { dealId, act, text?, commandId }`, action `settle`; states are TSHO18's `dealState`. Seller: `handed_over`. Buyer: `received` (also before `handed_over`). Both: `cancel`, `cancel_back` (while the other has not said it), `problem` with a text of 10 to 2,000 characters, `problem_back`. TSHO7's `market_deal_move` locks the deal, checks side and state, writes, sends news and calls the hook `market_deal_moved`, in which this track keeps the text. 14 days after `handed_over_at`, by the platform's clock, a deal without a problem is `done`; `market_deal_done`, which either party may call any number of times, writes it: by the job `market.deal.done` (`runAt`) or for whoever reads first. The pages of sale and case propose the press; they never press.
- **Q56.1514 Cancel** needs both; one alone changes nothing in any book, **except when the other is silent** (`no_answer`, TSHO18's `dealState`), else a deal would stay open for ever and count as turnover. The *Cancel* is told to the other side at once by notice and mail: "Say within 14 days that there is a problem, or the deal ends." Any word of theirs stops it, so nobody slips out of a binding deal unseen; after a handover it cannot happen. `market_deal_done` writes every state that time brings, `done` and `cancelled`, with `ended_at` and news to both; the job `market.deal.done` runs at that time, and `market.check` calls it for what was missed. Tests: the winner who regrets while the seller waits, a cancel after a handover, a problem taken back, an account closed. A seller who undoes the sale by hand in part 52 thereby says `cancel` for its side. TSHO17's `overview` counts `no_answer` per company that was silent. When the deal is `cancelled`, for whatever reason (both, `no_answer`, `party_gone`), each side's own job, from the deal's state: *seller* `cancelSaleInChange`: the sale gets its undo, a person decides it there, with a credit when an invoice is posted; `undoing`, and `undone` on `sale.undone`. The unit is free again by part 52's rules; no listing opens again. *Buyer* `endAgreedCase`: an `agreed` case becomes `lost`; one that is `ordered` or `taken_in` is not touched, and the page names *Undo the intake* (part 49). A settlement not made yet is never made. Settling and undoing at once end undone.
- **Q56.1515 There is a problem** (`disputed`) changes no sale, invoice, case or unit. It stops the 14 days and the deletion of papers. The text goes into that side's paper (at most 10 entries), read by the other side as their words, and by staff as a report on a deal (TSHO17; whichever of the two tracks merges second connects it). Staff change nothing. It ends when the side takes it back, or by *Cancel together*.
- **Q56.1516 How long.** Papers go 90 days after `ended_at` (done or cancelled) by the hook `market_tidy_papers` in the hourly call for every company (TSHO7's `clean_old`), also when both parties are closed; the companies' own files stay.
- **Q56.1517 No fee, no money.** `fee_minor` is 0 in every deal and in no line; there is no pay button; the page says "You pay the seller directly, by their invoice".

**When something is missing**

- **Q56.1518 One side lacks part 52 or 49** (no module, no key, stopped): that side ends `by_hand`; the other is settled as always and is not told. *Seller without sales*: no customer, no sale; the hold stays until *Handed over*, when the unit is moved by hand; the handover paper is sent all the same. *Buyer without purchase cases*: the deal's page shows confirmation and handover paper, with *Enter this unit* when units are on. When the module is there later, *Settle now* (`market.deals.settle { dealId, commandId }`) does Q56.1507 or Q56.1508 with the same key; nothing starts by itself. A module stopped for all is waited for, not `by_hand`.
- **Q56.1519 The market is off, or the company stopped, after the deal.** Deals go on: `market_deal_*`, papers and the news of deals answer to a party whatever `trade_on` and `stopped_at` say, for this deal only (Q56.709); the news of a company that is off still wakes its job; the jobs run with the feature `core`. Without the key the page of the deal stays, for reading and `move`. In a stop of `market` for all, settling waits and nothing is lost. A company that is deleted: the other keeps deal and papers for their time and may end the deal alone: one `cancel` with the other party null makes it `cancelled` (`party_gone`).
- **Q56.1520 After a restore** sales, cases and holds are as at the restore point, the deals as now. TSHO7's `registerRestoreReplay` `market` queues `market.check` in the swap itself. After the open moves it takes the holds of agreed deals again, then compares each deal of the last year with its sale or case: what is not there is settled again under the same origin, what was cancelled since is undone again. A test sells the unit right after the swap: the deal is `blocked` with `unit_taken`, never a second sale of one unit.
- **Q56.1521 Transport.** An order of part 50 needs a unit. So the page offers *It is on its way* (part 49's `takeIn` with `here: false`, the confirmation as its paper) and then *Order a transport* (part 50, both addresses filled in) while its key is on. Nothing is ordered by itself.
- **Q56.1522 Who may.** `settle` on `market_deal` for every act; a person of the company, no support session, preview, key or workflow; assistant always; `market.deals.get` read. The job writes as the system. Events `market.deal.agreed`, `.changed` `{ dealId }`, to no webhook. Notices `market.deal_new`, `market.deal_blocked`, `market.deal_said`.
- **Q56.1523 Screen** (design 13.4, 19): page and panel `market_deal` (order 60) on `sale` and `purchase`: the other company with contact, the confirmation with its hash, what each side has done, the next step as one button; *Choose the class* when it is missing; *Cancel together* says what it will undo, and that the other must agree or be silent for 14 days. Also `blocked`, `by_hand`, `disputed`, "The other company has left".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO12: 2,000 deals settled with kills after every write, repeats, news twice and out of order, cancels in between | 0 sales or cases beyond one a side; 0 papers or files that differ; 0 left `waiting` after all jobs ran | `node tools/kpi/market.mjs --only KSHO12 --gate` |
| Deal to both books, with a worker, p95 | 3 minutes | the same |
| 500 deals with one side off, stopped, without a module or restored | the other side settled in all; nothing twice after *Settle now* | `pnpm test packages/server/test/market/deals/missing.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: `market.trade` is off and in no plan.

## Independent review

S12, on **Fable at high effort** (money, and what leaves a company): anything booked twice or after a cancel; the case that begins agreed and `assertCovered`; both gates and every way to bind without them; `HandoverDoc` and how it is read; papers of others; deals of a company that is off.

## Frozen clauses changed

`docs/contracts/tenancy.md` 3: rows for `market_deal_paper_put`, `_file`, `_get`, `market_deal_booked`, `market_deal_done`; `docs/contracts/permissions.md` 6.2 when TSHO7 did not name the folder; each with a `- CONTRACT` line.

## Owns and shared files

Registers the settlement and both gates in `market/ready.ts` (Q56.711). Whichever of TSHO15 and TSHO17 merges second removes `tools/e2e/market-ready.ts` and its line in `tools/dev/stack.mjs`; the browser suites then run without it.

Owns `packages/server/src/market/deals/`, the block `market_deal`, `tools/kpi/market/ksho12.mjs`. Adds to `market/door.ts` (at its end), the contract `market.ts`, `packages/market` (two documents), `packages/print` (one layout), `packages/server/src/buying/{cases,cover}.ts` (part 49's tests unchanged), the two gates in `packages/server/src/market/deals/gates.ts`, `templates/modules/market/`, the lists of design section 11. **Browser time**: one file, one flow, at most 30 seconds.

## Out of scope

Posting, paying, payouts, financing; signatures; a fee; messages between the companies beyond the problem's text; staff pages (TSHO17); ratings.

## Decisions taken by default

- The buyer's identifier comes only when the seller's side holds the unit for the deal.
- A cancelled deal undoes nothing that is posted, delivered or taken in without a person.
- *Received* closes the deal; a claim after that is between the two companies. A lawyer confirms it (12.TSHO-2).

## Screens

Look: `autobuild/designs/vanyre/` (`BlockDetail`); every state of design section 13, as component tests; the page in `pnpm test:a11y`; data through the hooks of `@erp/blocks`, rights from the server's `can`.

| Screen | Procedures | Step | Test file |
| --- | --- | --- | --- |
| A deal: page, and panel on sale and purchase | `market.deals.get`, `.move`, `.settle`, `.chooseClass` | S10 | `e2e/market-deal.spec.ts` |

## Step outline

Models by section 13. Order: S01 and S02 side by side; S03; S04; S05 and S06 side by side; S07; S08; S09; S10; S11; S12; S13. Reviews by an agent that did not see the work.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO15S01 | The two documents | build | `ConfirmationDoc`, `HandoverDoc`, member list. `pnpm test packages/market` | sonnet, medium | opus, high | Q56.1503, Q56.1505 |
| TSHO15S02 | A case that begins agreed | build | Part 49's three functions and `assertCovered` compared with Q56.1510 and tried with a deal, KBUY2 again, both gates (`gates.test.ts`), registered in `market/ready.ts`. `pnpm test packages/server/test/buying` | opus, high | opus, high | Q56.1510, Q56.1511, Q56.711 |
| TSHO15S03 | Papers and columns | build | `5636`, `5637`, the functions, `market_deal_booked`. `pnpm db:migrate` twice, `pnpm test packages/db/test/market/papers.test.ts`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.1501, Q56.1502 |
| TSHO15S04 | What each side says | build | The two hooks, `market_deal_done`, `market.deals.get`, `.move`, 14 days, cleaning. `packages/server/test/market/deals/move.test.ts` | opus, high | opus, high | Q56.1513, Q56.1515, Q56.1516, Q56.1522 |
| TSHO15S05 | One file | build | Layout, `market.deal.file`, no renderer, no store. `file.test.ts` | sonnet, medium | opus, high | Q56.1504 |
| TSHO15S06 | The seller's side | build | The job, the company, the sale with its three kinds of tax, the handover paper, every refusal blocked; the settlement registered in `market/ready.ts`. `seller.test.ts` | opus, high | opus, high | Q56.1505 to Q56.1507, Q56.1509, Q56.1512, Q56.1517, Q56.711 |
| TSHO15S07 | The buyer's side | build | The supplier, the case, the later paper, a class of another pack. `buyer.test.ts` | opus, high | opus, high | Q56.1506, Q56.1508 to Q56.1510 |
| TSHO15S08 | Cancel together | build | Both undos, races with settling. `cancel.test.ts` | opus, high | opus, high | Q56.1514 |
| TSHO15S09 | Missing, off, restored | build | `by_hand`, *Settle now*, off, stop, deletion, a restore, `market.check`, notices, roles. `missing.test.ts`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q56.1518 to Q56.1520, Q56.1522 |
| TSHO15S10 | Screen: a deal | build | Block and panel, every state, transport. `e2e/market-deal.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q56.1521, Q56.1523 |
| TSHO15S11 | Attack and failure cases | test | Case 9 of design section 5; marked secrets in every field of the unit against both papers; KSHO12. `pnpm kpi:k1 --gate` | opus, high | opus, high | all |
| TSHO15S12 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO15S12` | opus, high | **fable, high** | all |
| TSHO15S13 | Acceptance and documents | accept | when the other of TSHO15 and TSHO17 is in `main`: `tools/e2e/market-ready.ts` and its line removed before the suites run; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,market --strict`; `docs/HOWTO.md`, `docs/RUNBOOK.md` (a deal is blocked), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
