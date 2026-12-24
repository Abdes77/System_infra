# Spec of track TSHO5: one unit ordered online, held until approved or paid back

Part 56 (`docs/design/part-56.md`; read D3, D17 to D22, sections 3 (rows 5612, 5613), 4.5, 5 (case 14), 6, 10, 12 and 13 (P6, screens 2 and 9)). A visitor orders one unit on the company's website, pays a deposit or the price, and the unit is his to wait for: the company says yes, or everything is paid back. Needs: TSHO1 (page of a unit, `showroomPolicy`, the choice `online` per unit), TSHO13 (`registerUnitChannel`, `closeUnitChannels`), TSAL10 (from the sale to the invoice; brings TSAL1 holds, TSAL8 sales, TSAL2 `openSaleInChange`), TSAL13 (customer checks), TFIN10 (the rest of the price paid by link; brings TFIN6 money held, TWS9 payments, TBUY6 stop), TWS10 (withdrawal, `outsideMail`; brings TWS8 entries, TWS18 door). Migrations 5612 to 5617. Feature key `online_orders.core`. Branch `claude/final-build-tsho5`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`; one full `pnpm verify` in the acceptance step. Built-in texts come from the catalog in every language file, neutral words only (unit, seller, buyer, maker, model). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track. What a stranger causes leaves only ids and codes in audit rows and events. The right of withdrawal, the deposit and the words of the button are built the strict way; a lawyer confirms them (12.TSHO-1).

## Where the track starts

What TWS9 offers, read in its branch on 24 December 2026 (`packages/server/src/tenant-payments/`, not yet in `main`):

- `preparePayment(tx, input)` writes the payment in our change and calls nobody. It works only in the project `site` (`SITES_SIGNING_KEY`), for twelve currencies, at most 99,999,999 minor units, with addresses on the tenant's own site. The same `commandId` answers the same address.
- **The address makes a page for 60 minutes, and the page lives 35 minutes longer** (`pageEnd`, `rows.ts`): a buyer can pay 95 minutes after the press. A payment nobody opened ends after 65 minutes, else a look comes 5 minutes after the page's end (`look.ts`).
- Methods that pay days later are possible (`waiting`), and money after `expired` still comes as `paid`.
- The handlers of a purpose (`paid`, `waiting`, `expired`, `refunded`, `disputed`, `differs`) run in the transaction that stores the event, **with the payment's row locked**. A purpose is defined in every process that works off payments, here also in `apps/site`; nothing it imports there may import `tenant-payments/provider/`.
- `refundPayment(db, actor, …)` opens changes of its own and asks for a member; its callers check the sign-in. A refund that was `asked` is sent by the job `payments.refund.send`, which first looks whether the provider has it. **No function gives money back without a person, and none inside a caller's change.**
- **A refund can end without a handler of the purpose**: refused at the sending (`payments.refund_refused`); the account is closed and nobody will ever know (`leaveToAdmins`, `payments.refund_unclear`, the row stays `asked` with `account_closed`); no answer for 7 days (`refund_stuck` in the row, no event of its own); first seen as failed in a look (only `payments.checked`). A refund that a bank returned calls `refunded` with a sum below zero and raises `payments.refund_failed`.
- A repeat of `refundPayment` must come from the same member, so no job can go on with it.

From part 52 (`docs/design/part-52.md` 4.1, 5.3, 6.1, 6.3, 6.5, 6.7, 6.9, 6.11):

- `holdUnit(c, { unitId, purpose: 'online_order', from, to: null, source, price, expiresAt })` answers `{ held: true, … }` or `{ held: false, reason: 'unit_taken' | 'not_ours' | 'on_hold' | 'claim_refused' | 'other_times' }`; `other_times` means that our own hold stands with another end, and `changeHold` is the way; `changeHold(c, { source, expiresAt })`; `releaseUnit(c, { source, at })`; in our change, also from a job. The source is always `{ typeId: 'online_order', id }`. Part 52 has no procedure by which a person takes this hold away; S01 checks it. `registerHoldOwner({ typeId: 'online_order', ended(c, rows) })` is called when a hold lapses or is replaced, whoever ended it, **with the unit locked**: ours takes no lock, it only queues `online_orders.check { orderId }`.
- `openSaleInChange(c, { origin: { kind: 'online_order', id }, customer, legalEntityId, branchId, currency, priceEntry: 'with_tax', lines, total, holdOf, won: true, invoice: true, key })` answers `{ saleId, repeated }` (Q52.243): the sale is won, the hold becomes the sale's, the unit is `sold`; the draft invoice follows later. It throws, and nothing is written: `total_changed` when the lines do not add up to `total`; `check_open` when a check that stops `won` has not passed ("open" and "not passed" look the same to us, on purpose).
- `cancelSaleInChange(c, { origin, reason })` only **asks** for the undo of a won sale; it is done when the unit is back and a posted bill credited.
- Events `sale.delivered`, `sale.undone` and `sale.lost` `{ saleId, unitIds, on }`. The order keeps `sale`, so nothing more is asked of part 52.
- `customerChecksOf`, `askCheckInChange(c, { typeId, id, kind, source })` on a customer's record, event `customer.check.decided { checkId, kind, state }`.

From the others: `receiveAdvanceInChange`, `payBackAdvanceInChange`, `unapplyAdvances`, `applyAdvances` (part 53, 10.2; there is no `requestAdvance` inside a change yet); `storeEntry`, `releaseEntry`, `closeEntry`; `recordSiteOutcome`; `closeUnitChannels` (Q56.1313).

## Reuse

Payments of TWS9; door, entries, withdrawal and mail rules of part 45; money held of part 53; holds and sales of part 52. New is only the order between them and one narrow door for paying back. No package is needed.

## Requirements

**Data and what may be ordered**

- **Q56.501 Tables.** `5612`: `tenant.rt_online_order` (record type `online_order`, rows `system`, module layer `showroom`): `number` (`WEB-{seq:6}`), `unit`, `branch`, `state`, `money`, buyer (`buyer_name`, `buyer_email`, `buyer_phone`, `buyer_address`, `buyer_country`, `company_number`; name, address and country are required, `buyer_incomplete`, because a bill for an advance needs them), `email_hash` and `net_hash` (HMAC with a key of the company, as part 50 does; `net_hash` is emptied when the order is over), `total`, `to_pay_now`, `received`, `paid_back`, `paid_back_otherwise`, `delivery`, `terms` (JSON), `terms_sha256`, `payment_id`, `entry_id`, `command_id` (unique), `answer_by`, `approved_at`, `decided_by`, `reason`, `customer`, `sale` (unique), `advance_id`, `payback_move_id`, `check_id`, `checked_how`, `withdrawn_at`, `ended_at`. **A unique index on `(tenant_id, email_hash)` where the state is `paying` or `waiting`.** A trigger refuses a change of what was agreed (`unit`, `terms`, `terms_sha256`, sums, `command_id`) and any state not in the table of Q56.510. `5613`: `tenant.online_order_events`, insert only. `5614`: `tenant.online_order_starts` (transient; e-mail, unit, hash of the code, tries, ends) and `tenant.online_order_links` (`token_hash`, `order_id`, `until`). `5615`: Q56.512. `5616`: `online_pay` (`rule`, `deposit`, `whole`, `none`) on `tenant.showroom_choices`. 5617 is spare. Restore kind `keep` but for the starts.
- **Q56.502 Which units** (22.01). `onlineOrders.terms` and `.setTerms` (`config.edit.data`; always), for the company and per branch: on or off, payment (`deposit` 5 % by default in hundredths of a percent, `whole`, `none`), hours to answer (default 48, 1 to 120), days of withdrawal (14 to 60), collection, zones, the company's own terms (a page of the site), extras (products of the shop, at most 20). One function `orderable(db, unitId)` decides for page, press and list and names every reason: key or stop, choice of the unit, not `for_sale`, on hold, held, no price, no picture, currency, consigned without a valid `consignmentOf`, no address of a site, account not ready, mail to outsiders held, `sales.core` or `sales.offers` off, `advances.core` off while a payment is asked.
- **Q56.503 Sums.** Whole minor units: total = unit + extras + delivery, tax inside. **It is the sum the invoice will have**: lines go through `toInvoiceLines` and `priceFromTotal` of `@erp/sales` first. Where a tax rate leaves a gap at the asked price, the nearest reachable sum below it is taken, shown and frozen. Deposit = total by the percentage, rounded half up, at least the provider's `MINIMUM_MINOR`, at most the total. `whole` above `MAXIMUM_MINOR` becomes the deposit and the page says so; a deposit above it: not orderable (`deposit_too_large`). No sum, price or percentage is ever read from the request.
- **Q56.504 Delivery** (22.06). At most 50 zones: countries, beginnings of postal codes (at most 200, compared without spaces and case), a price or "ask us". The longest beginning wins, then the country. "Ask us" and no zone: collection only, with the form. `DistanceSource` is an interface with a stand-in, off (12.TSHO-6).

**Before and at the press**

- **Q56.505 The e-mail address first.** The buyer gives it on the form; a code of 6 digits comes by mail (made in the job, stored as a hash, 20 minutes, 5 tries, 3 codes a day and address by `countDoor`). `outsideMail` is asked before. **Until the code is right nothing is held.** The door: 10 an hour and address, 200 an hour and site, a sum to solve after 30. **One open order (`paying` or `waiting`) per e-mail address and company**, kept by the index of Q56.501, so that 20 presses at once give one; after two orders that lapsed in a day none for 24 hours. Open orders **without payment**: at most 3 per network address and 10 per site, counted in the change of the press under a lock of the site, taken first. The answers do not say whether an address is known; only who typed the right code reads "You have an open order already".
- **Q56.506 The press.** `POST /_s/order-unit` through the door (`usedBy: 'caller'`, command = `ticket.command`). The server reads the unit with `showroomPolicy` under its lock, builds the terms anew and compares their hash with the one the page showed; other: nothing is stored, the new terms are shown and asked again. Then in **one change**: entry (`order`, held), order with terms, `holdUnit` (`expiresAt` in 110 minutes), `preparePayment` (purpose `unit_order`, one line for the sum to pay now). Any refusal of the hold: nothing stored; `unit_taken` reads "Somebody is ordering this one right now", the others "This one cannot be ordered now". Without payment: `waiting` at once, with all that belongs to it. Sent twice: the first answer and the same pay address, before anything else is asked. The button has the words of an obligation to pay.
- **Q56.507 The frozen terms** (22.07). `OrderTerms` (strict schema, format 1; canonical JSON, SHA-256): seller's legal details, unit with title, facts shown and price, extras, delivery, total, what is paid now, how the rest is paid, until when an answer comes, that no answer means everything back, right of withdrawal, the text of the company's terms with its hash, language, time. The mail after the press holds all of it in full: it is what the buyer keeps.
- **Q56.508 Hold and page.** 110 minutes = 95 (the page's longest life) + 5 (the look) + 10. The payment's `expired` releases it earlier; so does *I do not want to order*. A test reads `PAY_MINUTES` and `pageEnd` from TWS9 and fails when they no longer fit. The hold on the payment page closes no other channel. **Every change that moves an order to `waiting`** sets the hold to `answer_by` + 24 hours. **It calls `closeUnitChannels` (`why` `ordered`) only when the money is here.** An order without payment holds the unit and closes nothing: a stranger could else take unit after unit off every place for nothing. *Approve* closes, through the hold of the sale.
- **Q56.527 The own website says "reserved"** for a unit that somebody has a claim on although its state has not changed. `registerShowroomClaims(read)` of TSHO1 gets our function: of the unit ids it is given, those with a live claim `sale`, `offer` or `auction`, or `online_order` whose order is in `waiting` or later (`paying` shows nothing: nobody has bought). `isOpen` of the own website as a `live` channel of TSHO13 uses the same function. A visitor may not read the state of a unit, and `availabilityOf` leaves out what the caller may not read (Q52.114), so the function reads as the showroom's system reader, and **a unit without an answer counts as claimed**. KSHO6 is then measured again with the real site.

**Money and states**

- **Q56.509 Order of locks**, everywhere: payment, order, sale, customer, invoice, consignments, purchases, identifiers and units, bookings, then channels, advance, entry: the order of parts 52 and 53 with ours around it. A test runs `payBack` against the posting and the crediting of the same bill. Nothing of part 15 is called while a unit is locked. A change that starts from the order reads `payment_id`, locks the payment by the new `lockPaymentFor(tx, paymentId)` and only then the order. Every handler reads the order under its lock and none may fail because of an order's state: else the event would come back for ever.
- **Q56.510 The table of events.** Each row is one change with a row in `online_order_events`; anything not named changes nothing. "Over" is `lapsed`, `declined`, `expired`, `lost`, `withdrawn`, `cancelled`.

  | Event | From | In one change | Money |
  | --- | --- | --- | --- |
  | press with payment / without | none | `paying` / `waiting`, `answer_by` = now + hours | `asked` / `none` |
  | TWS9 `waiting` (a slow method) | `paying` | stays `paying`; hold to now + hours; mail "we wait for your payment" | `on_its_way` |
  | `paid` | `paying` | `waiting`; `answer_by` = now + hours; `changeHold`; channels closed; mail, notice | `here` |
  | `paid`, late: hold gone, or the order `lapsed` | `paying`, `lapsed` | `holdUnit` again; held: as the row above; any refusal: `lost`, `refundWhole` | `here` or `going_back` |
  | `paid` for an order that is over in another way | over | state stays; `refundWhole` when never approved | `going_back` |
  | the same event, or a look beside it | any | nothing: TWS9 stores each fact once | |
  | `differs` (another sum or currency) | as `paid` | as `paid`, but *Approve* is refused (`payment_differs`); only decline or the deadline, which give back what came | `differs` |
  | `expired` (page over, slow method failed) | `paying` | `lapsed`, hold released; the entry stays held for 15 days, our own choice. Late money is found by the provider's event whenever it comes, and by TWS9's daily comparison for 3 days after the payment was made. After the 15 days late money only goes back (`refundWhole`) | `none` |
  | buyer stops before paying | `paying` | `withdrawn`, hold released | as it is |
  | *Approve* | `waiting`, before `answer_by` | Q56.513 | `held` |
  | *Decline* with a reason | `paying`, `waiting` | `declined`, hold released, entry closed, `refundWhole` | `going_back` |
  | deadline (job; the database's clock) | `waiting` | `expired`, the same | `going_back` |
  | the unit went: the hold ended and somebody else has it, it is no longer ours, a consignment ended (found first by `registerHoldOwner`, then by `unit.hold.changed` of our source, `unit.holder.changed`, *Approve* or the check) | `paying`, `waiting` | `lost`, `refundWhole` when money is here | `going_back` |
  | withdrawal before the answer | `waiting` | `withdrawn`, hold released, `refundWhole` | `going_back` |
  | withdrawal after it | `approved` | `withdrawn`; `cancelSaleInChange`; the undo goes its own way | `to_pay_back` |
  | withdrawal after the handing over, within the days | `sold` | `withdrawn`; `cancelSaleInChange`: the sale waits for the return; a person is told | `to_pay_back` |
  | `sale.delivered` / `sale.undone` or `sale.lost`, found by `sale` | `approved` / `approved`, `sold` | `sold` / `cancelled` | as it is / `to_pay_back` |
  | `refunded`, by whomever, up or down | any | `paid_back`; all back: `back`; Q56.514 | `back`, `partly_back` |
  | a refund that did not end well (Q56.528) | any | a person is told; `payBack` or `paidBackOtherwise` is offered | `to_pay_back` |
  | money given back outside the provider (Q56.529) | over | written down | `back`, `partly_back` |
  | dispute `open` / `won` / `lost` | any | *Approve* and paying back refused / the refund that waited is made / counts as paid back | `disputed` |

- **Q56.511 `refundWhole(tx, { paymentId, because, by }): Promise<{ state: 'asked' | 'nothing_left' | 'refused'; code? }>`** in `tenant-payments/refund-whole.ts`, which runs in `apps/site` too and so may not import the provider; `because`: `order_expired`, `unit_gone`, `order_declined`, `order_withdrawn`; `by` is the member for a decline, else null. It takes the payment's lock and, in the caller's change, after the order's new state is written, writes one row `asked` over **everything** that is here and not on its way back, with TWS9's own job to send it. Its guards, each with a test: purpose `unit_order` only; the order of the payment is over **and was never approved**; money came in; nothing was given back outside the provider; no dispute `open` or `lost` (`payment_disputed`: the order waits and `won` calls it again); at most one such row a payment, whatever became of it. Nobody can pass an amount or an account. A refusal is an answer, never an error that takes the event back.
- **Q56.530 The member's door inside a change.** `refundInChange(tx, { paymentId, amountMinor, commandId, by }): Promise<{ refundId, amountMinor, repeated, events }>`: the inside of the reserving step of `refundPayment` taken out, with every refusal it has (not paid, disputed, too large), the row `asked` with `created_by` the member, and TWS9's own job that sends it. `by` is a member in no support session; the same command with another payment, sum or member is refused. `refundPayment` calls it, and TWS9's tests pass unchanged. For this and for `refundWhole` the rows, the job's name and the step move from `refunds.ts` to `refund-rows.ts`, which does not import `provider/`; the test that walks the imports covers both files.
- **Q56.512 The database refuses it too.** `5615` adds `because` to `tenant.payment_refunds`, a unique index on `(tenant_id, payment_id)` where `because` is not null, and a trigger for the app's roles: a row without `created_by` needs `because`; with `because` the payment's purpose must be `unit_order` and its order over with `approved_at` null; `because` never changes. The guard of `4533` (never more than came in) stays as it is, and TWS9's tests pass unchanged.
- **Q56.513 Approve.** `onlineOrders.approve { orderId, customer: { id } | 'new', checked: { how: 'by_hand' | 'outside', note? }, commandId }`: action `decide`, a member, no support session. Refused: too late, other state, dispute, `payment_differs`, money already given back in part, buyer not checked; and what part 52 refuses (`check_open`, `total_changed`, `unit_taken`, `on_hold`: the whole change is taken back, the order stays as it was and the person reads why; for `check_open` only "the check of the buyer has not passed yet"). In one change: customer (records with the same address are proposed, a person chooses); `openSaleInChange` with origin `online_order`, unit, the frozen lines with prices entered with tax, `total` the total of the frozen terms, `holdOf` our source, `won`, `invoice`; for money that is here `requestAdvanceInChange` (kind by Q56.531, payer the customer, source the sale) and `receiveAdvanceInChange` (method `card`, `receivedOn` the day it was paid in the legal entity's zone, `bookOnFirstOpenDay`, origin `online_order_payment`); `releaseEntry` and `recordSiteOutcome` (`shop`, `sale`). All or nothing. **Before the yes nothing is in the books.** S06 adds `requestAdvanceInChange` by taking the inside of `requestAdvance` out; part 53's tests unchanged. The person needs `decide` alone: the functions of parts 52 and 53 run as the module, and the audit row names the person. So *Approve* makes a bill be posted for an advance without `pay` or `post`; the review looks at it.
- **Q56.531 Advance or held money** (part 53, D17 and 4.7). Kind `advance`, with `taxParts` from the frozen lines (the sum paid split by the totals per tax code, the last code takes the rest), where the country's pack taxes at receipt and every line allows it. Kind `security` when part 53 answers `advance_tax_case` (a line taxed on the margin, also when it is only one of several), `advance_rule_missing` or `advance_currency`. The choice is made before anything is written, by part 53's own checks, taken out as a function in S06; never by a rule of ours. The tax day is the day of the payment, booked at the yes; whether payment or approval is the moment, the accountant confirms (12.TSHO-3).
- **Q56.526 On the final bill** part 52's follower `invoice` uses the money: an `advance` on the draft, held money when the bill is posted (Q52.1006). No job of ours. **An advance cannot be used before part 53's job has posted its own bill**, minutes after the yes, and the draft may be there earlier: so the follower must look again at `advances.changed` with a sale as source (asked: A56-52-10). S12 tests both kinds and this order of events, from the press to a posted bill whose open sum is the total less what was paid.
- **Q56.514 Paying back after the yes** is a person's act: `onlineOrders.payBack { orderId, amount, commandId }` (always; `assertMoneyActor`: a sign-in of 15 minutes, no support session). It needs `decide` on the order **and** `pay` on the invoice type; the functions of part 53 then run as the module and the audit row names the person. First, outside our change, `lookFirst` of TWS9 (exported in S04) compares the payment with the provider, so that a refund made there by hand counts. Then **one change**: `payBackAdvanceInChange` `held`, `refundInChange` over **the sum that it answers** (an advance is given back in steps, part 53, D17a; the person sees the sum before the yes), and the order's event. TWS9's job sends it. So nothing can stand between the books and the refund, and nobody has to repeat the command. `refunded` books `sent`; when a refund that was `dropped` turns out to be made after all, it is booked anew, or told to a person when nothing is left.
  - Never above what the advance has left. **Held money** used on a posted bill is freed first by `unapplyAdvances`, a change of its own that may run twice. **An advance** used on a posted bill comes free only when that bill is credited in full (part 53, 4.7): until then `payBack` answers `credit_first` with the way there, and the reminder names it, because the days for paying back run on. One whose own bill is not posted yet: `advance_pending`, again in some minutes.
  - An order never approved whose own refund failed is paid back by the same procedure, without an advance. A refund made at the provider by hand is booked as `held` and `sent` together, or told to a person when the money was used. Orders `to_pay_back` stand on top of the list, with a reminder after 7 and 12 days.
- **Q56.528 No refund is lost.** `online_orders.check` reads the rows of `payment_refunds` of each order in `going_back`, and the events `payments.refund_refused`, `payments.refund_unclear` and `payments.refund_failed` start it at once. `failed`, `account_closed` or `refund_stuck` sets `to_pay_back` and tells a person, once for each row. The move of part 53 becomes `dropped` **only for `failed`**: with the other two the money may have left, so its sum stays held, and `payBack` has nothing to give until it is known. If a stuck refund comes through later, `refunded` sets `back`.
- **Q56.529 Paid back otherwise.** `onlineOrders.paidBackOtherwise { orderId, amount, method, on, note, looked?, commandId }` (always; `decide` and `pay`; `assertMoneyActor`): money given back outside the provider, for an order that is over. `method` is `bank`, `cash` or `other`; the note is required. Never above what is still owed: received less paid back, less refunds under way, less what was written here before. With an advance: `payBackAdvanceInChange` `held` and `sent` in one change. For a refund that is `account_closed` or `refund_stuck` the person must first say what the provider shows, `looked: 'it_left' | 'it_did_not'`: the first books that refund as `sent`, and it is not owed any more; the second frees its sum by `dropped`. If the refund is seen after all, the order shows "paid back twice" and a person is told.
- **Q56.515 Decline** asks for the same fresh sign-in, a reason from a list or in words, which the buyer reads.
- **Q56.516 Clocks and kills.** Each `answer_by` queues `online_orders.deadline`; `online_orders.check` runs every 15 minutes: orders past their time, holds without an order and orders without a hold, `closeUnitChannels` again for each order in `waiting` **whose money is here**, money here on an order that is over, refunds that did not end well (Q56.528). A job killed or run twice changes nothing more. The jobs name the feature `core`.

**The buyer afterwards**

- **Q56.517 The order's own page** behind a random token of 32 bytes, stored only as a hash; each mail makes its own, so none has to be kept. Two routes, one function: `/_s/order-unit/mine` on the site (a cookie `__Host-vs_o` set at the press; the return address names no token) and `/api/unit-order/:token` on the workspace's host, which works when the site is off, paused or the tenant restricted. State, until when, what was paid and is on its way back, the terms, *Withdraw*. A GET changes nothing; unknown, foreign and too old are one answer; logs name the pattern.
- **Q56.518 Withdrawal** (D20). TWS10's function gets `registerWithdrawal({ kind, find, withdraw, open })`; ours is the second kind, so number and e-mail address on every page of the site, and `openWithdrawals`, cover both. Pressing, confirming, a mail with content, date and time. It never fails because of a state; twice is once.
- **Q56.519 Mails**: code; order received with the terms; money late or slow; yes; no with the reason; no answer in time; the unit went; withdrawal; paid back. Each once per event, by a job, by the rules of `outsideMail`; refused: a person is told.
- **Q56.520 Who the buyer is** (D21). The address is proven by the code. The company ticks "checked by hand", or `onlineOrders.askCheck { orderId, customer: { id } | 'new', kind, commandId }` (always; `decide`) chooses or makes the customer and asks TSAL13's check with the order as source; `customer.check.decided` tells who may approve. *Approve* then keeps that customer. Its stand-in answers yes, no and never. No national number is asked for.
- **Q56.521 Off.** `defineModuleStop({ key: 'online_orders', features: ['online_orders.core'], reading: 'goes_on' })`; the public routes ask `moduleStopped` themselves. Key, stop, `restricted`: no new order; deadline, answers, withdrawals and paying back go on (`lockExempt`).
- **Q56.522 Erasing.** An order never approved loses its personal data after 12 months, an approved one after 7 years; it joins `eraseSitePerson` and calls `forgetPayer`.

**Screens**

- **Q56.523** The part `order_unit`: unit, extras, collected or brought with zone and price, contact, code, how to pay, terms, one button; works without a script; not shown in the frame of TSHO9, on a reserved or held unit, nor where `orderable` says no.
- **Q56.524** `online_orders` and the order: time left in words, what was paid and where the money is, the frozen terms, the buyer and how he was checked. *Decline* says "1,000 will be paid back". Without `decide` no buttons. *Signed in too long ago*: sign in, then back here with the reason kept.
- **Q56.525** The section *Orders* of `/settings/showroom`: Q56.502 and the zones, with what still keeps units from being ordered.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO5 2,000 orders with late, double, slow, differing and lost payments, refunds that fail, disputes, kills at every step, silence, two buyers, *Approve* against deadline, withdrawal and a lapsed hold; a refund whose account is closed, one stuck for 7 days, one first seen as failed | a unit promised twice 0; money of an ended order neither back nor on its way nor told to a person 0; paid back twice or above what came 0; a buyer without the final mail 0; holds left 0 | `node tools/kpi/showroom.mjs --only KSHO5 --gate` |
| One address, 50 units, without payment; one address, 20 units, 20 presses at once | 1 held and 0 channels closed; 1 order | the same |
| Charged other than shown; approved with other terms than frozen | 0; 0 | the same |
| From the deadline to the refund being asked, p95 | 60 s | the same |
| Tables of money held, order and payment after every history | equal to the minor unit | the same |
| K1 / K2 / K4 | 0 leaks / 100 % / 0 failed | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing while the key is off. With it and with the setting on: a button on the page of a unit, orders as notices.

## Independent review

TSHO5S20, a money review on **Fable at high effort** (`COORDINATION.md` section 13, points 1 and 2). It looks at: `refundWhole` line by line, its trigger and every way to reach it; *Approve* at the same moment as deadline, withdrawal, a lapsed hold and a refund; late and double payments; the order of locks; money that stands nowhere; a price from the request; tokens and codes; what `lockExempt` opens; that a stranger cannot hold the stock or close a channel; `refundInChange`; that *Approve* makes a bill be posted with `decide` alone (Q56.513); the kind of the money (Q56.531); what a person may write in `paidBackOtherwise`.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: importer `packages/server/src/online-orders/` (design section 6), with its line in `docs/DECISIONS.md` and a review. `docs/THREAT_MODEL.md` gets the public routes and `refundWhole`.

## Owns and shared files

Owns `packages/server/src/online-orders/`, `packages/showroom/src/order/` (pure), `packages/site/src/parts/order_unit/`, `apps/site/server/routes/order-unit.ts`, `packages/server/src/routes/unit-order.ts`, `packages/api-contract/src/contract/online-orders.ts`, `tenant-payments/refund-whole.ts`, `tenant-payments/refund-rows.ts`, 5612 to 5617. Adds to other tracks' files, with their tests unchanged: `tenant-payments/index.ts`, `tenant-payments/refunds.ts`, `advances/index.ts`, TWS10's withdrawal, `templates/modules/showroom/`. One line each in the lists of design section 11.

## Browser time

Four files, at most 55 seconds together; the settings section adds to `e2e/showroom-settings.spec.ts`.

## Out of scope

Several units in one order; a basket; trade-in on the page; a financing application (only the wish "financing" is noted); reserving on a card; paying the rest (TFIN10's link on the bill); the handover itself (TSAL8, TSAL5); accounts for buyers; a fee of the platform.

## Decisions taken by default

- A sum that differs is never accepted for a unit: decline gives it back.
- Hours to answer are plain hours, also over a weekend.
- The company may decline while the buyer is still paying: it is its only way to sell the unit to somebody at the desk. Money that comes afterwards goes back by itself, and the page and a mail say "please do not pay".
- An order without payment holds the unit too, until the deadline, but closes no channel.

## Screens

| Screen (design 13) | Procedures | Step | Test |
| --- | --- | --- | --- |
| P6. Order this unit | `/_s/order-unit` | S15 | `e2e/order-unit.spec.ts` |
| P6. The order's own page | `/_s/order-unit/mine`, `/api/unit-order/:token` | S16 | `e2e/order-unit-page.spec.ts` |
| 9. Orders from the web, one order | `onlineOrders.list`, `.get`, `.askCheck`, `.approve`, `.decline`, `.payBack`, `.paidBackOtherwise` | S17 | `e2e/online-orders.spec.ts`, `online-order-decide.spec.ts` |
| 2. Settings: showroom, section *Orders* | `onlineOrders.terms`, `.setTerms` | S18 | `e2e/showroom-settings.spec.ts` |

Every state of design 13 as a component test; each screen in `pnpm test:a11y`.

## Step outline

Order: S01, S02; S03 beside S04, S05 and S06, with S05 after S04; S07 to S14 one after the other; S15 to S18 side by side; S19, S20, S21. Tests lie in `packages/server/test/online-orders/` unless named.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO5S01 | Neighbours compared | check | ports and stand-ins for parts 45, 52, 53 against the merged names; `openSaleInChange` with a check that has not passed and with another total: nothing written; the own website as a `live` channel and `registerShowroomClaims`, one function for both; KSHO6 with the real site; the claims of orders follow with their table in S02. `ports.test.ts`, `claims.test.ts` | opus, high | opus, high | Q56.508, Q56.509, Q56.527 |
| TSHO5S02 | Tables and key | build | 5612, 5613, 5614, 5616, triggers, type, action `decide`, factories, matrices. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.501, Q56.527 |
| TSHO5S03 | Pure rules | build | terms and hash, sums, zones, table of states. `pnpm test packages/showroom` | sonnet, medium | opus, high | Q56.503, Q56.504, Q56.507, Q56.510 |
| TSHO5S04 | The member's door in a change | build | `refund-rows.ts`, `refundInChange`; killed, twice, two at once; the import test. `packages/server/test/tenant-payments/refund-in-change.test.ts`, TWS9's suite unchanged | opus, high | opus, high | Q56.530 |
| TSHO5S05 | The narrow door | build | 5615, `refundWhole`, `lockPaymentFor`; every guard, twice, killed, two at once. `packages/server/test/tenant-payments/refund-whole.test.ts`, TWS9's suite unchanged | opus, high | opus, high | Q56.511, Q56.512 |
| TSHO5S06 | Joins in advances and withdrawal | build | `requestAdvanceInChange`, the choice of the kind, `registerWithdrawal`; both suites unchanged | opus, high | opus, high | Q56.513, Q56.518, Q56.531 |
| TSHO5S07 | What may be ordered | build | settings, `orderable`, stop key. `orderable.test.ts` | sonnet, medium | opus, high | Q56.502, Q56.521 |
| TSHO5S08 | Code and press | build | door, code, limits, the one change, repeats, two buyers, one address 20 times at once. `press.test.ts` | opus, high | opus, high | Q56.505, Q56.506, Q56.508 |
| TSHO5S09 | What the payment says | build | the purpose `unit_order`, every payment row of the table in any order. `purpose.test.ts` | opus, high | opus, high | Q56.509, Q56.510 |
| TSHO5S10 | Clocks | build | deadline, check, unit gone, erasing. `clock.test.ts` | opus, high | opus, high | Q56.510, Q56.516, Q56.522 |
| TSHO5S11 | Yes and no | build | `askCheck`, `approve`, `decline`, `list`, `get`. `decide.test.ts` | opus, high | opus, high | Q56.513, Q56.515, Q56.520 |
| TSHO5S12 | After the yes | build | withdrawal in every state, events of the sale, both kinds of money on the bill. `after.test.ts` | opus, high | opus, high | Q56.518, Q56.526, Q56.531 |
| TSHO5S13 | Paying back | build | `payBack`, `paidBackOtherwise`, refunds that end badly or are made elsewhere, disputes; against posting and crediting the same bill. `pay-back.test.ts` | opus, high | opus, high | Q56.509, Q56.514, Q56.528, Q56.529 |
| TSHO5S14 | Mails and notices | build | nine mails, tokens, reminders. `mails.test.ts` | sonnet, medium | opus, high | Q56.517, Q56.519 |
| TSHO5S15 | Screen: order this unit | build | the part, without a script too. `e2e/order-unit.spec.ts` | opus, high | opus, high | Q56.523 |
| TSHO5S16 | Screen: the order's page | build | two routes, one function, every state. `e2e/order-unit-page.spec.ts` | opus, high | opus, high | Q56.517, Q56.518 |
| TSHO5S17 | Screen: orders from the web | build | block, order, decisions. `e2e/online-orders.spec.ts`, `online-order-decide.spec.ts` | opus, high | opus, high | Q56.524 |
| TSHO5S18 | Screen: settings | build | the section, zones, reasons. `e2e/showroom-settings.spec.ts` | sonnet, medium | opus, high | Q56.525, Q56.502 |
| TSHO5S19 | Attack and failure cases, KSHO5 | test | case 14 of design section 5; the 2,000 histories. `node tools/kpi/showroom.mjs --only KSHO5 --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO5S20 | Independent money review | review | the list above; findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO5S20` | opus, high | **fable, high** | all |
| TSHO5S21 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`, KSHO5; `docs/HOWTO.md`, `docs/RUNBOOK.md` (an order whose money is stuck), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
