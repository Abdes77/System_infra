# Spec of track TSHO14: auctions between companies

Part 56 (`docs/design/part-56.md`; read D24 to D31, D35, D36, section 3 (rows 5621 to 5630), 4.6, 4.7, 4.9, 5 and 13.4 screen 18). A company sells one unit to the company that bids most between a start and an end. Needs: TSHO7 (membership, listings, offers, deals, news, the door, the journal; brings TSHO18 with the pure rules, TSHO13 with the channels, TSAL1 with holds, TBUY6 with the stop for all). Migrations 5630 to 5635. Feature key `market.auctions`. Branch `claude/final-build-tsho14`.

Rules that bind every step: `CLAUDE.md`; sections 10, 13 and 14 of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and reports `Verify: exit 0`; one full `pnpm verify` at the acceptance. Texts from the catalog in every language file, neutral words only. Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track.

## Where the track starts

- `main`: one method per platform function (`packages/db/src/platform-api.ts`); jobs with `runAt` and `{ again }` (`packages/jobs/src/{enqueue,registry}.ts`); polling, no live connection. Without a worker jobs start up to a minute late (`docs/RUNBOOK.md`), so no job may decide an auction.
- TSHO18: `nextBid`, `checkAuctionPlan`, `checkBid`, `auctionEnd`, `auctionResult`, `textIssues`, the states.
- TSHO7: `platform.market_*`, `packages/server/src/market/door.ts`, `tenant.market_moves`, jobs `market.news`, `market.moves.finish`, `market.check`; `market_keys` and `market_key_close`; the empty hooks `platform.market_leave_auctions` (first act of `market_member_leave`) and `market_tidy_auctions`, and `market_listing_may_hold`, replaced here: false once the auction has begun; `registerBindingGate`, releases (Q56.714, Q56.726); the port `consignmentOf` (Q56.715). Every writing function here (`_plan`, `_cancel`, `market_bid`) is a **K** of Q56.705 with its `p_key`; every function and the trigger of Q56.1420 end with `platform.market_note_flush`, but not the hooks: their caller does it, once.
- TSAL1 (part 52, 4.1, 5.3): `holdUnit(c, { unitId, purpose, from, to, source, price?, expiresAt?, replaces? })`, `changeHold`, `releaseUnit`. A claim (sale, offer, online order, auction) refuses every other claim, and there is no way to override one.
- TBUY6: `platform.module_stops (key, reason, set_by, set_at)`, `defineModuleStop`.

## Reuse

TSHO7's market whole; `fast-check` (in the catalog), new for `packages/db`. One row, one lock, one clock: no package is needed.

## Requirements

- **Q56.1401 Tables.** `5630`: `platform.market_auctions` as design section 3, with checks (`ends_at > starts_at`, `reserve_minor >= start_minor`, `extended` 0 to 60); the state `outbid` and the column `noted` (null, `same_person`) of `market_offers` are there from TSHO7. `5634`: system columns of `rt_market_listing`: `starts_at`, `ends_at`, `start_price`, `reserve_price` (field tag `market_reserve`, hidden from `market_viewer`), `auction_state`, `result`; of `rt_market_offer`: `is_bid`. Lines in `RESTORE_OUTSIDE`, tenant deletion and the cleaning after 90 days (in `market_tidy_auctions`, only when called for every company).
- **Q56.1402 One clock.** `platform.market_now()` gives `clock_timestamp()`, or, while `market` or `market.auctions` stands in `platform.module_stops`, the earlier `set_at`: in a stop time stands still. It is read **after the last lock** and is an auction's only clock; no time of a server, job or browser decides. A test compares the shipped body.
- **Q56.1403 Locks**, one order: the caller's own row of `market_members` (`for share`; turning off `for update`), `market_listings` by ascending id, their auctions likewise (`for update`). The other company's membership is read after the locks, not locked: 200 bidders cannot hold up a seller who turns off.
- **Q56.1404 Planning.** `market.auctions.plan { listingId, startsAt | null, endsAt, start, reserve?, steps, commandId }`, for an own listing of kind `auction` without an auction (`already_planned`). `startsAt` null is now. `checkAuctionPlan` judges in the procedure, the same limits again in SQL by the platform's clock. The **lowest price that can win** is the reserve, else the start. Before the move is written every gate of `registerBindingGate` with side `sell` is asked with it as `amount` and the unit's asked price as `askedAmount`; not `ok`: `approval_needed`. For a unit on consignment it is not under the owner's lowest and the term covers the last possible end (`consignmentOf`): `below_lowest_price`, `term_ends_before`.
- **Q56.1405 Seen only when planned.** Search, listing and pictures show an auction listing without an auction row to its owner only. Rules never change after planning; the copy may until the first bid, then SQL refuses with `auction_has_bids`. For this, `5632` replaces `market_publish`, `_search`, `_listing_get` and `_picture_get`; no other track does.
- **Q56.1406 Hold first.** Planning writes in one own change: the right, `holdUnit` with purpose `auction`, `from` the start, `to: null`, `price` the lowest that can win (with tax, as TSHO7 gives an offer's), `expiresAt` the end + 2 hours + 7 days, `source` the own `market_listing`; the move `started`; the job of Q56.1416. `unit_taken`, `on_hold`, `not_ours`, `claim_refused` or any other refusal: nothing is sent. Then the platform, then the closing change; a refusal releases the hold in it. Claims have no end, so this refuses every other claim from the planning on; a loan that ends before the start stays possible.
- **Q56.1407 It ends with the auction.** No deal, or cancelled: `releaseUnit` in the change that writes the result. A deal: `changeHold` takes the `expiresAt` away; TSHO15 replaces the hold by the sale's. A moved end moves `expiresAt`.
- **Q56.1408 The unit goes all the same.** While the hold stands no sale, offer or order can take the unit, and the refusal offers *Cancel the auction*. What is left: a check stops the unit, a person takes it off sale, deletes it or moves it by hand in a company without the module of sales, a restore. TSHO13 then calls `close` of the channel `market`, which for an auction calls `market_auction_cancel` with `unit_gone`, with bids or without; bidders read "This auction is over" (Q56.728). Was the auction over before, the deal stands, `close` answers `closed`, the seller gets the notice "Sold by auction, but the unit is not free", and TSHO15 shows it as blocked. The channel `market` keeps on under an auction's hold (`keepsOn`, Q56.718).
- **Q56.1409 A bid from the app.** `market.auctions.bid { ref, amount, commandId, sure? }`: right `bid`, its limit tested on `amount_base` as Q56.714, own change with move and `market_offer` record, `market_bid`, closing change. It counts when the platform holds the lock, not at the press. Above twice the next amount it needs `sure: true` (`bid_far_above`).
- **Q56.1410 `market_bid(p_tenant_id, p_key, p_ref, p_amount, p_currency, p_user)`** checks under the locks in this order: key known (same content: the first answer; other: `key_reused`); caller on, listing an auction **that is not held or cancelled**, its seller on (else `MARKET_NOT_AVAILABLE`, one answer for every cause); `auction_paused`; then the codes of `checkBid` in its order: `not_open`, `too_late` (and the auction is finished), `own_listing`, `currency`, `too_low` (with the next amount), `too_high`. Then: `bidder_no` (1, 2, … by first bid in this listing, for good), the row `open`, the former highest `outbid`, `high_offer`, `high_minor`, `bids + 1`, the end, news.
- **Q56.1411 One rule in two languages.** The next amount, the edge of the end (`now >= ends_at` is late) and the extension (a bid in the last 120 s sets the end to `now` + 120 s if later, at most 60 times) are SQL in one place and equal `@erp/market` in 100,000 random cases.
- **Q56.1412 No bid by surprise.** `market.moves.finish` never sends a bid again. It calls `market_key_close`: a known key gives the stored answer; an unknown one is used up, so a call late on its way is refused with `too_late`, and the person reads "Your bid did not arrive". No function of our own is needed.
- **Q56.1413 Binding.** No function takes a bid back. An outbid bid stays valid until the end: when the highest becomes void, the next valid one is the highest again. The terms say so; a lawyer confirms it (12.TSHO-2).
- **Q56.1414 Same person.** Is `p_user` in `auth.member` of the seller too, the bid is taken with `noted = 'same_person'`. No company is told; the user's id is not stored at the platform.
- **Q56.1415 The end.** `platform.market_auction_finish`, reached by `market_auction_close`, a late bid and Q56.1417, acts under the locks and only when `market_now() >= ends_at`: the highest valid bid at or above the reserve makes the deal by `market_deal_make`, also when its company has left since. **Valid is a bid that is not `void`; membership is not asked again.** Then the listing is `agreed`, result `sold`; else listing `ended`, `not_reached` or `no_bids`. Winner `accepted`, others `expired`. A second call changes nothing; a closed auction never opens again.
- **Q56.1416 Who closes.** Whoever looks first; the seller's job `market.auction.end { listingId }` (`runAt` the end, again at a new end) when nobody looks; `market.check` what both missed. The jobs name `core`, no `stop`, and ask themselves. A day without the key cancels **planned** auctions (`key_off`, Q56.721); one that has begun runs to its end.
- **Q56.1417 Over before off.** Turning off, the stop of one company, deletion of a tenant, the closing of its account, terms that ran out (all through `market_member_leave`) and cancelling **first finish every auction with `ends_at <= market_now()`** that is their own or has a bid of theirs, then act: nobody leaves between end and closing, also not in a stop for all. It stands in the hook `market_leave_auctions`; what is over by time in `market_tidy_auctions`. `5632` replaces these two hooks, `market_listing_may_hold` and `market_auctions_lost`, not the functions that call them; TSHO7's comparison of a migrated and a new database runs with it.
- **Q56.1418 Off.** *The seller* turns the market off or is stopped: in that transaction planned and running auctions are `cancelled`, bids `void`, bidders get news; the company's own next change, or the job, releases the holds. *A bidder* does: their bids are `void`; the next valid bid is the highest again (`bid_high_again`); in the last 120 s the end moves as for a bid. A void bid keeps as `why` the reason of the leaving (`p_why`), with `high_` in front when it was the highest (`high_off`, `high_stopped`, …): TSHO17 counts those per company.
- **Q56.1419 Cancelling.** `market.auctions.cancel { listingId, reason?, commandId }` until the end; with bids a reason of 10 to 500 characters that passes `textIssues` (`reason_needed`), which the bidders read. Withdrawing an auction listing is the same act. Its feature is `core`.
- **Q56.1420 The stop for all.** `defineModuleStop({ key: 'market.auctions', features: [], … })`, asked by the door (TSHO17). In a stop nothing is bid, planned or finished, except by Q56.1417. A trigger on deletion from `platform.module_stops` moves the end of each auction not over at the stop's beginning, by (the other key's `set_at` if it stands, else now) less the later of this stop's `set_at` and `starts_at`, if positive; one that would have started meanwhile starts at that moment. `extended` stays; news `auction_moved`. **Setting a stop that stands never changes `set_at`**, else the frozen time would jump: the trigger of TSHO7's 5629 keeps the old value; a test here. In a stop `market.auction.end` runs all the same, each day, and moves the hold's `expiresAt` to at least now + 7 days: a long stop loses no hold.
- **Q56.1421 `market.auctions.state { ref }`** → `{ state: 'planned' | 'open' | 'paused' | 'closed' | 'cancelled', now, startsAt, endsAt, extended, currency, start, high, bids, next, reserve: 'none' | 'reached' | 'not_yet', last: { no, amount, at }[] /* <= 20 */, me: { no, highest } | null, result, why }`; to the seller also the reserve, by the field's right. To a company that has bid, a cancelled auction answers `cancelled` with `why` `listing_over` for every cause, also when the seller is no longer in `market_open`, and nothing else of the listing; only a reason that the seller typed (Q56.1419) is shown (Q56.728); to every other company it is `MARKET_NOT_AVAILABLE`, as a held one is. A test compares `state` and the answer to a bid, byte for byte, for a bidder and for another company, across all causes (a reason the seller typed left out of `state`). No name, country, tenant id, offer id or `ref` of a membership, here, in `market_offers_on`, in news or notices: a bidder is `bidder_no` and nothing else, until the winner's deal. K1 looks for A's `ref` in every answer about an auction. Over and not closed: the door closes it and reads again. **The reserve is never told** to others: by no code, news, error or time an answer takes.
- **Q56.1422 News**, added to TSHO18's list: `bid_outbid` (at most one a minute per company and listing), `bid_first` and `reserve_reached` (to the seller), `auction_over` (seller and every bidder), `auction_moved`, `auction_cancelled`. Each company's own job writes its records and the notices `market.outbid`, `market.auction_over`, `market.auction_cancelled`; no event has an amount.
- **Q56.1423 Who may.** Plan, cancel: action `publish`; bid: action `bid`, and every gate of `registerBindingGate` with side `buy` answers `ok` for the amount before the move is written, else `approval_needed`, and the page says who may release it (`market.offers.release`); only a person of the company: no support session, preview, key or workflow; assistant always; state read.
- **Q56.1424 Screens.** Time left counts from `now` of the answer with the browser's steady clock; asked every 3 s in the last 10 minutes, else every 15 s, and after an own bid. Two answers missing, or the last older than 10 s in the last 10 minutes: the bid field is locked, "Not connected". What was typed stays; the button names the amount; an extension is said in words and in a polite live region.
- **Q56.1425 After a restore** the holds are as at the restore point, the auctions as now. TSHO7's `registerRestoreReplay` `market` queues `market.check` in the swap itself, not a day later. It runs first the `started` moves, then compares every planned and running auction with its hold: takes it again, or cancels with `unit_gone`. A test sells the unit right after the swap: one of the two wins, never both. **After a restore of the whole database** (Q56.729) this track fills the hook `market_auctions_lost`: each `planned` or `open` auction whose `ends_at` lies between `p_since` and `market_now()` (`p_since` null: every one with `ends_at <= market_now()`) becomes `cancelled`, its listing ended by `market_listing_end(listing, 'cancelled', 'restored')` (bids `void`, news); listings locked by ascending id, then their auctions, **without being finished first**: the one exception to Q56.1417. It runs before any app starts and any membership is turned off; `restored` is added to `MARKET_WHY`; `market.check` frees the holds. Test: a highest bid before the restore point, a higher one after it, restore, `--hold --since`, a bidder turns off, `--finish`: no deal.
- **Q56.1426 Property tests** (`packages/db/test/market/auction-model.test.ts`, against a model the reviewer writes): random bids, repeats, on and off, stops, cancelling, closing, around start, end and the last 120 s. Always: one winner or none, with the highest valid bid in time; amounts taken rise, but after a void; the end never moves back and is at most 2 hours, plus stops, after `first_end`; closing often gives one deal; nothing changes after the end; bidder numbers are stable.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO10: 200 bidders on one auction; 1,000 ending in one minute | a bid 300 ms; end to news 90 s (p95, with a worker) | `node tools/kpi/market.mjs --only KSHO10 --gate` |
| KSHO11: 10,000 auctions, bids around the end, app clocks off by 5 s, kills, two at once | 0 wrong winners, late bids, early ends, reserves told | `node tools/kpi/market.mjs --only KSHO11 --gate` |
| 500 units that go in an auction | cancelled within 60 s; 0 holds left without a deal | `pnpm test packages/server/test/market/auctions/unit.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off and in no plan.

## Independent review

S13, on **Fable at high effort** (isolation, and who must pay): every function line by line; who wins; where the clock is read; locks; void bids; leaving between end and closing; the gates of both sides; the stop's triggers; what tells the reserve or a name.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.3: `market_bid` compares one user id with `auth.member` of the seller and returns nothing of it (sign-in data else only through `auth_*`). `docs/contracts/tenancy.md` 3: rows for `market_auction_plan`, `_cancel`, `_state`, `_close`, `market_bid`, with a `- CONTRACT` line; `packages/db/test/contract/platform-api.test.ts` if its list is exact.

## Owns and shared files

Owns `packages/server/src/market/auctions/`, the block `market_auction`, `tools/kpi/market/ksho10.mjs`, `ksho11.mjs`. Adds to `market/door.ts` (at its end), the contract `market.ts`, `packages/market`, `templates/modules/market/`, the lists of design section 11. Replaces with `create or replace`, TSHO7's tests unchanged, the four functions of Q56.1405 and the four hooks (Q56.1417, `market_listing_may_hold`, `market_auctions_lost`). **Browser time**: two files, one flow each, at most 60 seconds together.

## Out of scope

Settling (TSHO15); staff pages (TSHO17); public or automatic bidding; live video; selling below the reserve; several units in one auction.

## Decisions taken by default

- Cancelling is allowed until the end, also with bids; staff can count it.
- The screen proposes as step 1 % of the start price, rounded up to 1, 2 or 5 times a power of ten.
- Turning the market off ends a bid: off ends all.

## Screens

Look: `autobuild/designs/vanyre/` (`BlockDetail`); every state of design section 13, as component tests; both pages in `pnpm test:a11y`; rights from the server's `can`.

| Screen | Procedures | Step | Test file |
| --- | --- | --- | --- |
| Plan, watch, cancel (seller) | `market.auctions.plan`, `.state`, `.cancel` | S09, S11 | `e2e/market-auction-plan.spec.ts` |
| An auction (buyer) | `market.auctions.state`, `.bid` | S10 | `e2e/market-auction.spec.ts` |

## Step outline

Models by section 13. Order: S01; S02; S03; S04; S05 and S06 side by side; S07; S08; S09 and S10 side by side; S11; S12; S13; S14. Reviews by an agent that did not see the work.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO14S01 | Tables, clock, key | build | `5630`, `5634`, `market_now`, factories. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.1401 to Q56.1403 |
| TSHO14S02 | A bid | build | `5631`: plan, bid, state. `pnpm test packages/db/test/market/bid.test.ts` | opus, high | opus, high | Q56.1404, Q56.1410 to Q56.1414, Q56.1421 |
| TSHO14S03 | The end | build | Finish, close, cancel, the model. `auction-model.test.ts` | opus, high | opus, high | Q56.1415, Q56.1419, Q56.1426 |
| TSHO14S04 | Off, stops, visibility | build | `5632` (four hooks, four functions), `5633` (triggers), old and new database alike. `auction-leave.test.ts` | opus, high | opus, high | Q56.1405, Q56.1415, Q56.1417, Q56.1418, Q56.1420, Q56.1425 |
| TSHO14S05 | Planning and the hold | build | Door, `plan`, `cancel`, the gates of side `sell`, a kill after every write. `packages/server/test/market/auctions/plan.test.ts` | opus, high | opus, high | Q56.1404, Q56.1406, Q56.1407, Q56.1419, Q56.1423 |
| TSHO14S06 | Bidding from the app | build | `bid`, `state`, the gates of side `buy`, lost answers. `bid.test.ts`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q56.1409, Q56.1412, Q56.1421, Q56.1423 |
| TSHO14S07 | Jobs, news, channel | build | The job, news, notices, `close`, `market.check`, a restore, a stop of 9 days, K1 cases. `unit.test.ts`, `news.test.ts` | opus, high | opus, high | Q56.1407, Q56.1408, Q56.1416, Q56.1420, Q56.1422, Q56.1425 |
| TSHO14S08 | Layer and stop key | build | Fields, tag, roles, assistant, stop key. `pnpm check`, `layer.test.ts` | sonnet, medium | opus, high | Q56.1401, Q56.1420, Q56.1423 |
| TSHO14S09 | Screen: plan | build | The part "auction" of the publish drawer. `e2e/market-auction-plan.spec.ts` | sonnet, medium | opus, high | Q56.1404, Q56.1424 |
| TSHO14S10 | Screen: bid | build | Block, clock, polling, phone. `e2e/market-auction.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q56.1409, Q56.1424 |
| TSHO14S11 | Screen: the seller watches | build | Watch, cancel, result, state in TSHO7's lists. Component tests | sonnet, medium | opus, high | Q56.1419, Q56.1424 |
| TSHO14S12 | Attack and failure cases | test | Case 8 of design section 5, leaks of the reserve, KSHO10, KSHO11 | opus, high | opus, high | all |
| TSHO14S13 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO14S13` | opus, high | **fable, high** | all |
| TSHO14S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,market --strict`; `docs/HOWTO.md`, `docs/RUNBOOK.md` (a stop with running auctions), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
