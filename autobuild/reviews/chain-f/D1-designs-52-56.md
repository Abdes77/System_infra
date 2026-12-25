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
