# D1: adversarial reading of the designs of part 52 and part 56

25 December 2026, on `fbf60c9f6`. Read by an agent that wrote none of it. Nothing was changed, built or run; races and gaps were found by reading. Findings already repaired in `docs/design/part-52-review.md` and `docs/design/part-56-review.md` are left out (among them: bids that scare and then vanish, a seller cancelling an auction with bids, a unit moved by hand while the sales key is off).

Weights: **MUST** = a unit promised twice, money or a binding answer lost or invented, or a promise of REQUIREMENTS broken. **SHOULD** = a way round a limit, a leak of small size, a text that two builders would build differently.

Counts: part 52: 1 MUST, 6 SHOULD. Part 56: 2 MUST, 4 SHOULD, 2 NOTE.

---

## Part 52

### 52-M1 (MUST). After a restore a stored yes is applied to other terms than the customer accepted, and an answer whose offer is a draft or gone is shown to nobody

Place: `autobuild/specs/TSAL2/SPEC.md` Q52.242 and Q52.239 (lines 68, 43), its test row TSAL2S13 "restored to before the answer" (line 164); design 4.6, second bullet.

What the text says: `offer_answers` is `keep`, unique on `(tenant_id, offer_id)`, no foreign key. "An offer that is `sent` while Q52.239 holds an answer to it: every new answer is refused with `offer_answered`; the page shows 'answered before the restore' with a button" that "applies the stored decision past `valid_until` too". The stored row has `terms_sha256`; nothing compares it.

Scenario. Monday 12:00 is the restore point; offer X (one record = one version) is a draft at 50,000. Tuesday the seller lowers it to 45,000 and sends it; the customer says yes by link (row: offer X, hash H45; letter "we have noted your yes"). Wednesday the company is restored to Monday. Offer X is a draft at 50,000 again.
1. The seller sends it as it is. It is `sent`, an answer for offer X exists, the button shows. One press: the sale is won at 50,000, the unit `sold`, `agreed_sha256` = H50. The customer accepted 45,000 and holds a letter that says so.
2. Without the press: the customer's link answers `offer_answered` for ever, because the unique index refuses a second row for X. The customer cannot say yes to what was sent.
3. The seller does not send it: the offer is a draft, no rule shows the answer to anybody. The same when offer X was created after the point and does not exist at all. The unit is free and can be sold to another buyer, while the first holds the letter. Agreements have this case (TSAL4 Q52.416 "listed for the admins as signed before the restore"); offers do not.

The acceptance test of line 164 passes in all three cases: it only tries the same terms.

Smallest repair, Q52.242: "…holds an answer to it **whose `terms_sha256` equals the offer's**. With another hash the button is not offered: the page shows the stored answer as 'answered before the restore, for other terms', and the seller makes a new version (a new offer id, so the index does not stand in the way). A line in `after-restore.ts` lists, for the seller and the sales leader, every row of `offer_answers` written after the point whose offer is a `draft`, is gone or has another hash (`sales.answer_before_restore`), once." Test: the three cases above.

### 52-S1 (SHOULD). The discount limit forgets the asked price between sales

Place: TSAL2 Q52.211 (line 52): "Over all versions **of the sale** the highest asked price ever recorded for the same source counts"; design section 13, row 5 ("a changed asked price counts as a discount").

Scenario: limit 5 %. Unit asked 40,000. A seller whose role may change the unit's `asked_price` (part 48 decides; nothing here forbids it to the role "seller" of `modules/sales`) sets it to 34,000, opens a sale, offers 34,000: discount 0, no approval. Sets it back afterwards. The same route feeds TSHO15's gate `sales_discount` and the price of an online order.

Repair, one sentence in Q52.211: "For a unit the asked price is the highest of part 48's price history in the 30 days before the offer's version was made (the history D8 of part 56 reads), not only what this sale recorded."

### 52-S2 (SHOULD). A reservation can be renewed for ever by a seller alone

Place: TSAL8 Q52.812 (line 80). `max_reserve_days` is said for `sales.reserve` only; `sales.reserveChange { until }` names no bound, and with one it would count from now each time.

Scenario: a seller with `reserve` only holds a unit 14 days, on day 13 changes `until` by 14 more, and so on: the unit is off sale, off the website ("reserved") and closed on every channel (part 56, D23) without `decide` ever being asked.

Repair: "`reserveChange` refuses an `until` later than `max_reserve_days` × 24 hours after the **first** reservation of this sale on this unit (`too_long`); longer needs `decide`."

### 52-S3 (SHOULD). An amount limit of a customer check is stepped under by two sales

Place: TSAL13 Q52.1303, Q52.1304, Q52.1306 (lines 39 to 41): the amount is that of one sale.

Scenario: rule `funds`, cash, from 10,000. Boat 9,000 and trailer with engine 6,000 are two sales to the same person on the same day: no check, 15,000 in cash.

Repair, Q52.1304: "For a rule with `from`, the amount is the sum of this sale and of the other sales of the same party (Q52.101, `sameParty`) decided or waiting in the last `linked_days` (setting, default 30), in the rule's currency."

### 52-S4 (SHOULD). The signing code can be guessed over the life of the link

Place: TSAL11 Q52.1113 (line 50): six digits, five tries a code, three codes an hour, no total; `default_days` 30, up to 90 (Q52.1119).

Figures: 15 tries an hour × 24 × 90 = 32,400 of 1,000,000: about 3 in 100 for who holds a forwarded letter (1 in 100 at 30 days). The signer gets three letters an hour, which may be seen or not.

Repair: "After 15 wrong tries in all the signer is `code_locked`; a member of staff sends the link anew."

### 52-S5 (SHOULD). The yes of an offer by link asks nothing but a typed name

Place: design 6.3 "The answer", 6.4; section 13 row 8 speaks of signing only. With `won_when` = `accepted` (the default, D6) the yes makes the unit `sold` and ends every other seller's chance.

Scenario: the letter is forwarded, or read in a shared mailbox; whoever opens it says yes; the unit is gone for all others until a person undoes a won sale (6.7). The letter "we have noted your yes" comes after.

Repair: the setting `link_code` of the module `signatures` also guards the yes of `sales.offer` (the code TSAL11 builds, which TSAL17 needs anyway); a no and a question stay free.

### 52-S6 (SHOULD). REQUIREMENTS section 24, last bullet, is covered for one automation only

Place: design 5.4, A44-52-1 (reminders of an offer and the letters of TSAL2, TSAL11, TSAL17). The sharing out of enquiries with its time limit (TSAL18), the letters of TSAL12, TSAL15 and the campaigns' own built-in texts have no line that gives them versions and tests (REQUIREMENTS 17, 18, 24: "the modules' automations have versions and are tested, their texts are tested").

Repair: A44-52-1 names them too, or section 22 says for each why it is no automation.

---

## Part 56

### 56-M1 (MUST). A restore of one company forgets an approved online order: the unit is sold twice and the deposit stands in no book

Place: `autobuild/specs/TSHO5/SPEC.md` Q56.501 (line 37, "Restore kind `keep`"), Q56.516 (line 92, the list of what `online_orders.check` repairs); design section 3 row 5612. TSHO5 has no word on a restore, no entry in `REPLAY_REQUIRED` and no hook (`packages/server-admin/src/restore/replay.ts:1-10` is the mechanism). TSHO15 has it for deals (Q56.1520), TSHO14 for auctions (Q56.1425), TSHO11 for bookings (Q56.1118).

Scenario. Monday 10:05 order WEB-000041 is paid (deposit 1,000), state `waiting`, hold until Thursday 10:05 (`answer_by` + 24 h). Tuesday 09:00 *Approve*: sale S won, unit `sold`, hold replaced by the sale's, advance booked, mail "yes". Wednesday the company is restored to Monday 12:00.
- `rt_online_order` (keep): `approved`, `sale` = S, `advance_id` set, money `held`.
- `rt_sale`, `sale_units`, `unit_bookings`, the advance (restore): S does not exist, the unit is `for_sale`, the old `online_order` hold is back with its end on Thursday, no advance.
- `online_orders.check` looks for "orders without a hold" among orders that wait; an approved order whose sale is gone is not in its list. Thursday 10:05 the hold lapses by reading. Friday the unit is sold at the desk. The first buyer has paid and has the yes; the company's books show neither sale nor money held; `payBack` finds no advance.

Repair, a new requirement in TSHO5 and one line in design 3: "**After a restore.** `REPLAY_REQUIRED` gets `rt_online_order: 'online_orders'`; the hook queues `online_orders.check` in the swap. The check then, for every order `approved` or `sold` whose `sale` does not exist: takes the hold again without an end and runs the change of Q56.513 again with the stored customer, `decided_by` and the same origin and keys (the customer made again from the buyer when its record is gone); refused for any reason: the order is `to_pay_back`, a person is told, nothing is paid back by itself. For an order `waiting`: the hold is taken again, else `lost` with `refundWhole`." Test, as in Q56.1520: the unit is sold at the desk right after the swap; one of the two wins, never both.

### 56-M2 (MUST). A company that closes its account keeps the deposits of orders that wait

Place: TSHO5 Q56.521 (line 95: "Key, stop, `restricted`: no new order; deadline, answers, withdrawals and paying back go on"), Q56.510 rows "deadline (job)" and Q56.511 (the refund is sent by TWS9's job). Code: `packages/jobs/src/run.ts:317` (`if (!runtime || runtime.status === 'closed') return { kind: 'skipped' }`), said again in `packages/server/src/billing/advance-job.ts:22` ("The job queue skips every job of a closed tenant").

Scenario: three orders are `waiting` with 1,000 each; the frozen terms (Q56.507) promise "no answer means everything back". The admin closes the account, or a trial ends and the company is closed (REQUIREMENTS 9). From that second `online_orders.deadline`, `online_orders.check` and `payments.refund.send` are skipped. No order expires, no refund is asked or sent, the buyers' page says "waiting", and 30 days later the company is deleted. A `paid` that comes late is stored by the webhook, and its `refundWhole` row is never sent either. The market has this case (Q56.704, a trigger on `platform.tenants`); orders do not.

Repair, Q56.521: "**Closing.** The change that closes a company (by its admin, by staff, by `billing_advance`) first runs the deadline's change for every order in `paying` or `waiting` (`expired`, hold released, `refundWhole`), and is refused with `orders_open` and the list while an order is `going_back` or `to_pay_back`; a closing by time waits a day and tells the admins and staff. Test: three paid orders, close: three refunds sent before the status changes; a late `paid` after closing is told to staff." (The other way, an exception in `run.ts` for these three jobs, changes a file every job of the platform runs through.)

### 56-S1 (SHOULD). The handover paper gives the winner facts the company did not publish, read as the system

Place: TSHO15 Q56.1505 (line 26): identifiers and "facts (at most 100, the class's `publicFields` only) … Read with `unitsJobCtx`", sent by a job after any deal. REQUIREMENTS 24: "Others see only a separate copy of the fields the company published for that listing." D32 builds the listing from the publisher's own view and choice; the handover paper asks neither.

Scenario: a company publishes 6 chosen facts and hides its name. A competitor wins the auction at the start price; without a person of the seller pressing anything it gets every identifier and up to 100 facts, among them those the publisher left out or may not read himself.

Repair: "facts: those of the listing's copy, no others; identifiers: yes, and the terms of D28 and the page *Publish* say that the buyer of a deal receives them."

### 56-S2 (SHOULD). Nothing says where the market's rows are, against REQUIREMENTS 3

Place: design D24, D38, section 3 (`platform.market_*`, `market_request_people`). REQUIREMENTS 3 (B1): business data of an EU company is stored and processed in Frankfurt; a North American region comes later. A member in the other region reads listings, and its job fetches a private person's contact details into its own database (D38).

Repair, one line in D24 and one in D41: "The market's tables stand in the platform database of the EU region. Until the design of the second region says otherwise, `market_open` holds only companies of that region; the terms name this."

### 56-S3 (SHOULD). REQUIREMENTS section 24, last bullet, has no step in part 56

Place: design 2.2 to 2.3, D30. D30 keeps the market out of tests, which is right. But the letters a visitor gets (alerts TSHO2, order TSHO5, booking TSHO11) and the automatic acts (deadline, closing of channels, alerts) are neither registered as automations with versions nor as tested texts; part 52 asked this of parts 43 and 44 in A44-52-1, part 56 asks nothing.

Repair: one need `A44-56-1` in section 12 in the words of A44-52-1, naming the three letters; or a line in section 16 that says why not.

### 56-S4 (SHOULD). A desk seller blocked by a stranger's unpaid order is not told how to free the unit

Place: D17 (up to 10 unpaid orders a site, 110 minutes each); TSAL8 Q52.812: `unit_taken` answers "`ask`: name and id of the seller of the sale in the way". An `online_order` hold has no seller. A company with 12 units can have 10 of them refused at the desk at one time; *Decline* frees one (Q56.510), but the refusal does not lead there.

Repair, Q56.508: "The clash of a hold `online_order` carries the order's id for who may read it; the sale's page offers *Decline the order* to who has `decide`."

### 56-N1 (NOTE). Design 4.5, row "paid": "hold until the deadline"; TSHO5 Q56.508: `answer_by` + 24 hours. The spec's value is the safe one; the design should say it.

### 56-N2 (NOTE). TSHO7 Q56.724: deleting a company "empties its side of deals". A buyer whose seller is deleted between the deal and the handover paper keeps an `agreed` case without an identifier; the page should say "the other company has left the platform" rather than "has not confirmed the unit yet" (Q56.1508, step 4).

---

## Looked at and found to hold

Two buyers in one second, a late lapse job, the clock read after the lock (TSAL1); negative lines, a discount split over versions, a draft invoice lowered by hand (TSAL2, TSAL10); a portal user of another customer, an old version, the customer changed under the lock (TSHO4); late, double and differing payments, a second order of one address, a refund that does not end (TSHO5 Q56.510 to Q56.529); the end of an auction against bids, off, stops and a restore (TSHO14); who turns the market on (D28, D29; `assertFreshAdmin` exists, `packages/server/src/procedures/signin-shared.ts:36`, 15 minutes); migration numbers (no number used twice across the 39 specs; platform and tenant numbers are separate folders in `packages/db/migrations`); step counts (242 and 231, equal in tracks and specs); needs in the track files equal the specs' own.

## Not read

- In full: only the two designs, the two track files, the project rules, TSAL1, TSAL12, TSHO4, TSHO5, TSHO9 and the requirement lists of TSHO14. By search and in parts: TSAL2, 8, 10, 11, 13, 17, TSHO7, 11, 13, 15, 16, 17, 18. Not opened beyond a search for numbers and needs: TSAL0, 3, 4, 5, 6, 7, 9, 14, 15, 16, 18, 19, 20, TSHO1, 2, 3, 6, 8, 10, 12.
- REQUIREMENTS: sections 3, 9, 12, 17 to 24 as text; the rest by search.
- The designs of parts 48, 49, 50, 53, 54 and 55, `docs/contracts/`, `docs/DECISIONS.md`. Most of what the two parts build on (units, links, payments, advances, purchase cases, module stops) is not in `main`; those joins could only be compared text against text.
- Code: only the files named above, `packages/db/src/tenant-tables.ts`, `packages/db/src/contract.ts`, and searches for the names the designs quote. No law, no licence, no figure of a KPI was checked.

---

## Second reading: the specs in full (same day, same commit `fbf60c9f6`)

All 39 specs were now read from "Requirements" to the step table, as they stand in `fbf60c9f6` (the repaired texts in another checkout were not looked at). Each was asked: what is false after a restore, in a closed or read-only account, when a job has failed for good, when two act at once, when a price, role or consent changes halfway; whether its test fails when the promise is missing; whether spec and design promise the same. Line numbers are those of `autobuild/specs/<track>/SPEC.md` in that commit. Nothing above is repeated.

Two facts of the code that several findings rest on:

- `packages/server/src/middleware/stage.ts:17-18`: a `shut` workspace refuses every procedure that is not `lockExempt`, a `restricted` (read-only) one every procedure that changes something. Jobs are not asked for the stage; only a closed tenant's jobs are skipped (`packages/jobs/src/run.ts:317`).
- The word `restricted` stands in TSHO4 (Q56.415), TSHO5 (Q56.517, Q56.521), TSHO6 (Q56.616), TSHO11 (Q56.1101) and TSHO12 (Q56.1219), and in no spec of part 52 and none of the market (TSHO7, 14, 15, 16).

Counts of this reading: part 52: 0 MUST, 4 SHOULD. Part 56: 1 MUST, 4 SHOULD, 1 NOTE.

### Part 52, second reading

#### 52-S7 (SHOULD). The customer of a sale can be changed after the customer said yes, and the sale is then won for somebody else

Place: TSAL8 Q52.804 (line 58): `customer`, `contact` are fixed only "once `state` is not `open`"; Q52.826 (line 103) lets them change on an open sale. TSAL13 Q52.1306 (line 42): "another customer asks the rules again by itself"; Q52.1308 (line 44): the follower is "wanted by … another customer" and then calls `decideSale` with the same units, prices and amount. TSAL2 Q52.240 (line 44): the customer is not part of `terms_sha256`.

Scenario: A says yes by link to offer S-000123/1, 180,000.00. A rule asks a credit check from 100,000.00; A's check ends "not passed". The seller sees only `open` (Q52.1317), the sale waits, the unit is held without an end. The seller sets `customer` to B, a company whose credit check passed last month. The follower runs: the gate is `ok`, the sale is `won` for B, at A's price, on A's yes; `offer_answers` names A, the letter "we have noted your yes" went to A, B never saw the offer, the invoice is drafted to B. No test has the case (TSAL13S08 changes checks, never the customer; TSAL8S07 changes the customer of a reservation only).

Repair: Q52.804, add "and from the moment the sale names an `accepted_offer`, or holds a unit without an end for a yes that waits"; Q52.826, add "after a yes another buyer is a lost sale and a new one". Take "another customer" out of Q52.1308. Test in TSAL13S08: waiting sale, customer changed: refused `sale_decided`.

#### 52-S8 (SHOULD). After a restore nobody can sign an open request by link

Place: TSAL17 Q52.1723 (line 69): "Links of part 50 never come back." TSAL11 Q52.1110 (line 46): the signing tables are `keep`, and `signatures.tell` asks the log of letters for the key `signature:<signerId>:<what>:<n>` "before a new link or code is made". Q52.1125 (line 63), after a restore: completed requests are announced again, requests without a source end; nothing about open ones. Q52.1133 (line 74) makes a new link only when the maker left.

Scenario: an agreement is out for signing on Monday; the company is restored on Tuesday to Sunday night: the request (kept) is `open` with its signer `asked`, the link in the customer's letter is dead, the log says the letter left, so `tell` makes no link. The customer reads the common 404 until `expires_at`; with `won_when` `signed` the sale and its unit wait for 30 days. The test of S09 has "completed after the point: announced again" only.

Repair: Q52.1125, add "for every request that is still `open`, each signer whose turn it is and whose link is ended gets a new link and one letter (the next `<n>`), as Q52.1133 does". Test in TSAL11S09: restored with a request open, the signer signs by the new letter, the old link stays dead.

#### 52-S9 (SHOULD). A merge moves rows of tables that a restore keeps; a restore to before the merge leaves one record with the other's consent and passed check

Place: TSAL6 Q52.611 (line 58) and Q52.625 (line 78): "A restore to a time before the merge? The tables go back with the records; the merge never was." TSAL15 Q52.1518 (line 67): the merger `contacts` moves the rows by record to the survivor; Q52.1527 (line 79): both tables are `keep`. TSAL13 Q52.1321 (line 58): a merger for `customer_checks`, which is `keep` (Q52.1301); Q52.1330 (line 70): "a 'not passed' is never forgotten".

Scenario: contact X (consent to campaigns on paper; identity check passed) is merged into Y on 3 March. On 5 March the company is restored to 1 March. X and Y are two records again, `record_merges` and `record_merge_moves` are gone, and the kept rows still carry Y's id: Y, who never consented, gets the campaign (basis `consent`), and a sale to Y from 100,000.00 passes the gate on X's identity check. X's "not passed", had it been one, would now be forgotten for X. `records.merge.undo` cannot help: its log went with the restore. The tests of TSAL6S08 ("restore to before and to the middle") look at the merge tables only.

Repair: Q52.611, add "a merger moves no row of a table whose restore kind is `keep`; such a table is read for the survivor with the ids of `expandMerged`, and the check `merge-tables` refuses a merger that names one"; say the same in Q52.1518 and Q52.1321. Test: consent and check on X, merge, restore to before: both are X's, none is Y's.

#### 52-S10 (SHOULD). A yes or a signature by link in a read-only or shut workspace: the specs of part 52 say nothing, the portal refuses the same yes

Place: TSAL17 Q52.1705 (line 44) and Q52.1722 (line 68, "the feature or the module is stopped"); TSAL11 Q52.1111 (line 48) and Q52.1134. TSHO4 Q56.415 (line 37): in a `restricted` workspace "answering and asking are refused with one sentence".

Scenario: the company has not paid and is read-only. The customer presses yes on the link: units are held without an end, the sale is won, the letter goes out; no member can hand over, invoice, call off or lose it (`stage.ts:18`). By the portal the same press is refused. Two builders will build the link's stage differently.

Repair: one sentence in Q52.1722 and in Q52.1134: "In a workspace that is `restricted` or `shut` the link shows the offer (the paper) and answers yes, no and signing with 'please speak to us'; nothing is written; the copy of a signed paper goes on." Tests beside "feature off".

### Part 56, second reading

#### 56-M3 (MUST). A deal on the market with a new partner who needs a customer check can never be settled

Place: TSHO15 Q56.1507, step 2 (line 31): "Customer found or made; `openSaleInChange` … All or nothing." Q56.1512 (line 50): on `check_open` "the change is thrown back whole, then a small one writes `blocked`", retried daily and on `customer.check.decided`. Against it TSAL2 Q52.247 (line 70): a module that gets `check_open` for a new buyer "calls [`customerFromBuyerInChange`] in a change of its own and keeps the id there, asks for the check with `askCheckInChange`, and calls `openSaleInChange` again with `customer`"; TSAL13 Q52.1309: a check needs `recordId`. The same hole was closed for the online order (finding A9 of `docs/design/part-52-review.md`; TSHO5 Q56.520), not here.

Scenario: seller A has one rule "company check, stops `won`". B, never a customer of A, wins A's auction at 240,000.00. `market.settle` makes B's company record and calls `openSaleInChange`; the gate is open, `check_open` is thrown, the whole change goes back, **the record with it**. The deal is `blocked`. No reviewer can ask or decide a check: there is no record to name. The daily run does the same again for ever; `customer.check.decided` never comes. B is bound and reads "not in their books yet"; A has a held unit and no sale. `seller.test.ts` promises "every refusal blocked", which passes.

Repair: Q56.1512, add: "After `check_open` the small change also keeps the partner: found, or made with `customerFromBuyerInChange`, its id in `party_id`, and asks `askCheckInChange` with the deal as source. Later runs pass `customer`. The deal's page shows 'waits for the check of the buyer' with the link for a reviewer." Test in `seller.test.ts`: a rule for every company, a new partner: blocked, check passed, settled by the event, one company record.

#### 56-S5 (SHOULD). A market member's own words decide which of the seller's customers the sale is booked on

Place: TSHO15 Q56.1509 (line 44) and design 56, 4.8 (line 285): the record is **found** when registration number, country and `normName` agree; "a found record is never changed"; a notice only when the name differs. C56-3 (design line 576): no staff looks at a company before it trades. TSAL13 Q52.1306: the newest passed check of the party counts.

Scenario: B writes into its profile the legal name, number and country of C, a long-standing customer of A (all three stand in the public register). B's offer is accepted. A's job finds C: the sale is won on C's record, C's passed credit check opens the gate for a stranger, the invoice is drafted to C, and the sale's page shows a customer A trusts. Nothing tells A that the member behind the deal is not C; the deal's page says only "these details are the other company's own words".

Repair: Q56.1509, add: "A found record is used only when a person of the company has confirmed once that this member (`ref`) is this record; until then the deal is `blocked` with `party_to_confirm` and one notice that shows the member's profile beside the record." Test: a copied profile: no sale on C, no check of C used.

#### 56-S6 (SHOULD). A deal can be left by waiting while the other side's workspace is read-only or shut

Place: TSHO15 Q56.1513 and Q56.1514 (lines 54, 55): `market.deals.move` is the only way to say `problem`; "any word of theirs stops it". TSHO18 Q56.1814 (line 38): `no_answer` when the other side "has never said anything" and 14 days have passed. TSHO7 Q56.721 (line 112): a `shut` workspace "stays `active`". No sentence makes `deals.move` `lockExempt`, as Q56.712 does for `consent.off`.

Scenario: A sells by auction to B on 1 March. A is read-only from 3 March (payment overdue). B regrets and presses *Cancel* on 4 March. A gets the notice and the mail, presses *There is a problem*, and reads `TENANT_READ_ONLY` (`stage.ts:18`). On 31 March the deal is `cancelled` (`no_answer`), A's sale gets its undo, and the overview counts A as the silent one.

Repair: Q56.1513, add "`market.deals.move` is `lockExempt` and passes a read-only workspace, as *Turn off* does"; or Q56.1814: "the days do not run while the silent side's workspace is `restricted` or `shut`". Test in `move.test.ts`.

#### 56-S7 (SHOULD). A private person's request that a company won is lost by a restore of that company

Place: TSHO16 Q56.1612 (line 33): the case is written by `openCaseInJob` with the key `market_request:<id>`, the pictures with `storeSystemAttachment`; "from then on they are the company's own data"; the platform's rows are `keep`, `taken_at` is set. TSHO15 Q56.1520 (line 64) repairs deals after a restore; no line of TSHO16 names a restore (its "Owns" lists `restore/outside.ts` only).

Scenario: on Monday the person picks company X, X's job takes name and telephone number and opens the case. On Tuesday X is restored to Sunday. Case and pictures are gone, the kept `market_offer` says `won`, `market_request_won` would still answer X, and nothing asks it. The person was told that X has the details and waits; X's binding offer stands in no book. After 30 days the request is deleted and the details cannot be had again.

Repair: Q56.1612, add: "`market.check`, after the deals (Q56.1520): for each own offer on a request that is `won` and has no case with its key, the job asks `market_request_won` again and writes the case; when the request is gone, one notice to the admins." Test in the restore case of TSHO16.

#### 56-N3 (NOTE). TSHO13 Q56.1306 (line 65) closes a place outside "without an end", by jobs. A closed tenant has no jobs (`run.ts:317`), and only the market has a trigger for closing (TSHO7 Q56.704). A listing at an outside supplier (TLST6) that is `open` when the account closes stays there; the runbook for closing an account should name `unit_channels`, as TSAL19 Q52.1921 does for rented numbers.

### Looked at in this reading and found to hold

- Restore: agreements against their signing (TSAL4 Q52.416), signed files (TSAL11 Q52.1106), campaigns half sent (TSAL7 Q52.727), checks, reports to a register, calls and marketplace enquiries (`keep`, each with its sentence), channels of a unit (TSHO13: the check every 15 minutes asks the rule anew), the whole database (TSHO7 Q56.729).
- Closed account: leaving the market by a trigger on `platform.tenants` (Q56.704), news of a closed tenant not asked for (Q56.705), a deal whose other side is closed or deleted (`party_gone`, `no_answer`), rented numbers (Q52.1921).
- A job that failed for good: followers (TSAL0 Q52.007, with the night for holds), `market.moves.finish` (the daily check closes the key), refunds (TSHO5 Q56.528), `signatures.complete` (the night).
- Two at once: the answer to an offer in a savepoint, invoice against undo (lock order sale, invoice, unit), two bids, pick against falling out, accept against withdraw, merge against merge.
- Halfway: a release whose giver lost the right (tested, Q56.1511), a role of the campaign's author (looked at before each run), consent refused between claim and letter (TSAL15 Q52.1509), the price of a consigned unit at the yes.
- Design against spec: the differences found are those named above and N1 of the first reading.

### Not read in this reading

- The step tables of TSHO7, 14, 15, 16 name test files, not cases; whether such a test fails without its promise could be judged only where a requirement lists its cases ("Tests: …").
- The sections "Screens", "Owns", "Early starts" and "Deploy" were skimmed; TSAL8's Deploy line names 5205 to 5207, 5209 and 5211 and not the platform migration 5210 of Q52.833, which is worth a look by its builder.
- Long requirement lines of TSAL3, 4, 14, 18, 19, 20 and TSHO1, 2, 10, 12 were read to about 700 to 2,600 characters each; their tails were not.
- The designs of the parts that parts 52 and 56 call (48, 49, 50, 53, 54) were not read; names taken from them were believed.

---

## Second reading: the answers (the repairs branch in `/home/user/designs2`, head `942d7e6e23`)

Read: `autobuild/reviews/chain-f/D1-answers.md`, the whole difference `fbf60c9f6..942d7e6e23` of the 39 specs of parts 52 and 56 (every added passage), `autobuild/tracks/part-52.json` and `part-56.json` (needs, step counts), and the places of the two designs the answers name (52: 5.4, 6.11; 56: D34, 5, 12). Nothing was changed there, nothing run. Asked of each finding: closed in design, spec and a step with a test; and whether the repair opened something new.

### Open

1. **56-M3, the repair has no need behind it.** TSHO15 Q56.1512 now calls `askCheckInChange` (TSAL13) and waits for `customer.check.decided`. `part-56.json`: TSHO15 needs TSHO7, TSAL10, TBUY1; TSAL10 needs TSAL2, T15Q, TFIN13. TSAL13 is reached by nobody on that path, and the spec names no stand-in. Repair: add TSAL13 to the needs of TSHO15, or the sentence "while TSAL13 is not in `main` no gate is registered, `check_open` cannot occur, and the later of the two connects the call, with the test". The test itself is named (rule for every company, new partner).
2. **Chain C's point 7 (limit per seller), one door left.** TSHO7 Q56.714: `party` is the seller's member `ref`. Q56.725 (unchanged): for a listing that hides the seller's name `seller_ref` is null, and in an auction too. Neither text says what `party` is then. Built as null: three offers of 60,000.00 on three listings of one seller with a hidden name pass a limit of 100,000.00 before the deals, and at the settling `above_limit` is "a note, never a refusal". Built as the true `ref`: the answer `approval_needed`, which "names the sum and how many", tells the buyer that anonymous listings share a seller, against D27. Repair: one sentence in Q56.714: with a hidden name the sum is taken inside the platform's function and the answer names no number; or say plainly that such a listing counts alone and D34 accepts it.
3. **52-S9, undo is not told to clear the mark.** TSAL6 Q52.628: a merger writes `merged_from`, `merged_at`; after a restore rows with `merged_at` later than the point "whose record `merged_from` is there again" go back and what allows is void. `records.merge.undo` (Q52.615) gives the rows back and is not told to empty the two columns. Merge on day 3, undo on day 4, restore on day 6 to day 2: X's own consent and passed check, already back with X, are voided. Safe side, but a wrong notice and a second asking. Repair: Q52.615 "the undo empties `merged_from` and `merged_at` of the rows it gives back"; one case in S08.

### Closed, with design, spec and a named test

| Finding | Where it is closed | New hole looked for |
| --- | --- | --- |
| 52-M1 | TSAL2 Q52.239 (key with `terms_sha256`), Q52.242 (`other_terms`), new Q52.252, S13; TSAL17 Q52.1723 | two rows for one offer only with two hashes; nothing applied by itself: none |
| 52-S1 | TSAL2 Q52.251, S05, S06 | a cut by a holder of `approve_discount` counts at once, by intent: none |
| 52-S2 | TSAL8 Q52.812 (counted from the first reservation of the same party, 90 days), S06 | second sale of the same contact tested: none |
| 52-S3 | TSAL13 Q52.1332, `lockBuyer` in TSAL8 Q52.809, S02, S03, S07 | lock stands at the customer's place in the order of locks, 200 rounds tested: none; a buyer entered anew each time is said to be unseen |
| 52-S4 | TSAL11 Q52.1140, S05 | a stranger can lock a signer (15 wrong codes); *Remind* frees it: accepted |
| 52-S5 | TSAL17 Q52.1729, 5231, S04 | a link by hand without any address takes a yes without a code, and the evidence says so: accepted |
| 52-S6, 56-S3 | A44-52-1, A44-56-1, TSAL17 Q52.1728 | none |
| 52-S7 | TSAL8 Q52.804, Q52.826 (*Another buyer* = lost and opened again), TSAL13 Q52.1308, S07, S08 | the old yes cannot win: tested |
| 52-S8 | TSAL11 Q52.1125, S09 (by a person's button, `terms_changed` looked at first) | none |
| 52-S10 | TSAL0 Q52.022 to Q52.024, 5212, S03; TSAL2 Q52.253; TSAL11 Q52.1134; TSAL17 Q52.1722; design 6.11 | jobs that give money back are `records`; a time limit that ends in a pause is not over: none. TSAL1 (holds that lapse by reading) is not among those that register `onReopen`; TSAL8 takes a lapsed reservation again, so the unit is not lost |
| 56-M1 | TSHO5 Q56.532, S14 (`restore.test.ts`) | a yes with an advance since the point refuses the restore; a refused re-run pays nothing back by itself: no money twice |
| 56-M2 | TSHO5 Q56.533, TSHO13 Q56.1306 (`whenClosed`), S14 (`closed.test.ts`) | `online_orders.closed` and the old deadline both call `refundWhole`, one row a payment: no money twice; after a yes staff are told (`orders_owed`) |
| 56-S1, S2, S4, N1 to N3 | TSHO15 Q56.1505, TSHO7 Q56.711, TSAL8 Q52.812 with TSHO5 Q56.524, TSHO13 Q56.1306 | none |
| 56-S5 | TSHO15 Q56.1509 (a member's words never find a record), S11 | the limit per seller follows `party_id` of the member: none |
| 56-S6 | TSHO15 Q56.1513 (`lockExempt`), new Q56.1524, TSHO18 Q56.1814, S04 | a locked side keeps its whole 14 days; a closed one is gone as before: none |
| 56-S7 | TSHO16 Q56.1612, S06 | none |

No circle of needs was found (TSAL0 now stands before TWRK1; `whenClosed` and `registerAccountClosing` are TSHO13's, which TSHO5 needs). Migration numbers 5212 and 5231 are used once; TSHO5 has 22 step rows and `steps_estimate` 22.

### Chain C's reader, points 3, 4, 6, 7 in parts 52 and 56

- **3 (command id of money on account): closed.** TSAL10 Q52.1006 and design 52 A53-52-3 use all that was ever received; S06 has the case 5,000, 10,000, 15,000.
- **4 (`marginAllowed` with the buyer): closed.** TSAL2 Q52.210 (`{ allowed, assumed }`, the page says "for a private buyer in this country", sending asks with the customer), TSHO15 Q56.1507, design 56 A56-53-2.
- **6 (the old margin rule in part 52): closed.** Design 52 A53-52-1 now says the lower of price and what is left of the line.
- **7 (limit per seller by the market): closed for listings with a name, open for hidden names** (point 2 above). Cases `ordered` and `taken_in` count (TSHO15 Q56.1511, test S02).
