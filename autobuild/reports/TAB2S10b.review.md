# Review of TAB2S10b, and the money review of track TAB2

Model: fable

I did not see the work. First the rules (`autobuild/steps/TAB2-money.md`) and the product code alone (migration 4312, `revenue-amounts.ts`, `revenue-window.ts`, `revenue.ts`, `events.ts`, `daily.ts`, `backfill.ts`, `before-delete.ts`, `delete.ts`), then the generator, the runner and the tests, each only to answer a question.

**One rule was wrong, and the generator and the code were wrong with it.** Two smaller faults were repaired. Everything else holds; what I could not decide without the real Stripe is listed at the end.

## Problems found and what I changed

| # | Seriousness | Problem | Change |
| --- | --- | --- | --- |
| 1 | high | **M11 counted some currencies a hundred times too much.** A stored row is Stripe's number, and Stripe counts HUF, ISK, UGX, COP, IDR, PKR and others in hundredths. M11 said "digits of both currencies respected (`currencyDigits`)", and `currencyDigits` gives these currencies no decimals. So 5 000.00 Ft at 400 Ft for a euro counted as 1 250.00 EUR instead of 12.50 EUR. The generator had the same table, and its five currencies (EUR, USD, SEK, JPY, KWD) are ones where Stripe and the platform agree, so KTB 10 could not see it. | Rule M11 changed (line below). `countedMinor` reads a row by the new `stripeDigits` and gives the value in the platform's minor unit of the goal's currency; a row in the goal's own currency is turned too. Stories WS13 and WS14, worked out by hand. The generator has HUF as a sixth currency and a sixteenth fault, `the platform's decimals for what Stripe holds`. Unit test `reads a row in the unit Stripe counts its currency in (M11)`. |
| 2 | low | A refund that was canceled answered `not_final`. The daily reading kept its events open for 30 days and then reported them as lost, although nothing was missing (the builder named this under "For later steps"). | `putChargeRefunds` answers `canceled` when every refund of the charge was canceled; beside a refund still under way it stays `not_final`. Tests: `a refund that was canceled is not waited for; beside one under way it is` (webhook) and `a refund that was canceled is not kept open, nor reported 30 days later` (daily reading). |
| 3 | low | Nothing said in which unit a row is stored. | One paragraph in `docs/ARCHITECTURE.md`, the header of `revenue-amounts.ts` and of `revenue-window.ts`, two lines in `docs/DECISIONS.md`. |

Rule changed: M11, "digits of both currencies respected (`currencyDigits`)", "a row is in Stripe's smallest unit of its currency (`stripeDigits`: no decimals for BIF, CLP, DJF, GNF, JPY, KMF, KRW, MGA, PYG, RWF, VND, VUV, XAF, XOF and XPF, three for BHD, JOD, KWD, OMR and TND, two for every other, ISK and UGX included); the value is in the platform's minor unit of the goal's currency (`currencyDigits`); a row in the goal's own currency is turned from the one unit to the other too, without a rate", Stripe counts HUF, ISK, UGX, COP, IDR, PKR and others in hundredths while `currencyDigits` gives them no decimals, so such a row counted a hundred times too much in another currency

The paragraph "The row" of the rules file should say with it: "The amount is a signed whole number of Stripe's smallest unit of the currency, without tax."

Why the value is the platform's money and not Stripe's: every later reader (caps, figures, screens) reads a value with `currencyDigits`, and the Meta connector already turns its amounts at the border in the same way. Where Stripe and the platform agree, which is every currency of the old histories, no number changed.

Generator changed: every seed, HUF is a sixth currency (3 500.00 to 39 000.00 Ft a seat and month in Stripe's hundredths, a rate of its own), rows stay Stripe's numbers and a value in forints is whole forints; the working is that of WS13 and WS14 in `packages/server/test/billing/revenue-stories/windows.ts`: 12 500 Ft / 384.25 = 3253.0904 cents and 4 900 kr × 22 / 28 / 146.2 = 2633.3789 cents, together 5886; and 12 500.50 Ft × 13 / 28 = 5803.8036 Ft plus 19.25 EUR × 385.4 = 7418.95 Ft, together 13223. The product and the generator both give these two numbers. A sixth currency moves every random choice, so the histories of all seeds are other ones than those of the builder's readings.

## The frozen contract file

`packages/db/test/contract/platform-api.test.ts` was changed by TAB2S02a: the name `revenue_put` was added to its list `FUNCTIONS`, on the line the brief names, with the record line in `docs/DECISIONS.md` and the new hash in `tools/contract-frozen.json` (`pnpm check:frozen` passes). **Adding it is right.** The list is the inventory of what the client role may call, and the webhook runs in the client process. The function takes no tenant, user or signup id from its caller and answers two counts only. What it cannot do is check a row against Stripe: a client process that was taken over could write false rows for a subscription or invoice it knows. That changes figures of tests and no tenant's data, and it is the same trust the process already has for `billing_set_past_due`. This review changed no frozen file.

## TAB2S01a (the answers): right

Three stories of my own, worked out with one product and one quotient at a time, then compared with the product and with the generator; all agree.

- A negative line, a failed refund and a full refund (`in_h23c1i7`, old seed 23): weights −1978, 5274, 52744, 1883, 2826, sum 60749 = N. The failed refund of 36167 takes down −1178, 3139, 31401, 1121, 1682 (rests 23996, 53647, 12899, 2832, 28124; two units left, to the second and the fifth line): `refund` +1178, −3140, −31401, −1121, −1683, and `refund_failed` the same with the other sign. The full refund gives the weights back with the other sign.
- A balance that paid a part, then all of the charge back (`in_h23c1i9`): total 37674, paid 16821, N = 16821; shares 14718, 841, 1262 (rests 18333, 27783, 29232); the refund of 16821 leaves exactly 0.
- A tie on a negative line, tax on top (my own invoice): weights −50, 100, 100, 150, total 375, net 300, paid 200, N = 160: −27, 53, 53, 80 with rests 100, 100, 100, 0; the one unit goes to the first of the three, the negative line: −26, 53, 53, 80. A refund of 100 is 80 without tax: −13, 27, 26, 40, written +13, −27, −26, −40.

The rules against Stripe's types (tax, discounts, credits, the balance, money outside Stripe, disputes in parts): M2 and M3 count money that really arrived in every case I could build. A credit on the balance lowers what a later invoice counts; a debit on the balance raises it; a refund is taken off at the same share of tax, so a full refund of what the card paid leaves 0. Apart from M11 I found no ordinary invoice with a wrong amount.

## TAB2S02a (migration 4312, `revenue_put`, the readers): right, nothing changed

- **Another company's payment, or hiding one.** The owner of a row is never the caller's to name: the tenant is that of the subscription, the person that of the oldest signup, and a refund takes all three from a stored row of its invoice. A caller that lies about `invoice` or `subscription` can add a row to a company it names (see the frozen file above); it cannot read anything, and the row of an invoice cannot be moved once it is written.
- **Two calls at once.** One order for every caller, so equal rows wait and do not deadlock; the test `calls at the same moment with the same rows in other orders` covers it.
- **A company that is being deleted.** The deletion runs at read committed, deletes the tenant's row and then empties `tenant_id`. `revenue_put` takes a key-share lock on that row, so a row written first is seen and emptied, and a call that comes later finds no tenant: an invoice is `unknown`, a refund keeps the person. I found no order that leaves the id of a deleted company, and none that deadlocks.
- **Null and huge numbers.** Every key must be there with its type; an amount of 0, with a fraction or beyond 2^53 − 1, a time without zone or that is no time, and a payment more than a day ahead refuse the whole call before anything is written.
- **`revenue_of`.** Only `erp_admin` may run it and `revenue_workspaces_of`; `erp_client` is refused on the table and on both, and a test says so.

## TAB2S05a (the stand-in of Stripe): right, nothing changed

The list parameters the product sends (`events.list` with `types` and `created`, `invoicePayments.list` with `payment`, `status` and `created`, `refunds.list` by charge) exist in the SDK's types. Whether the real Stripe answers as the stand-in does stays an open check of that step.

## TAB2S05b (the arithmetic): right but for M11, repaired

`shareOut` gives M5 for weights of both signs (the rests add up to a multiple of the sum, so fewer units are left than lines). All sums are `BigInt`. `countedMinor` and `entriesOfUnit` are M10, M12 and M13. M11 is repaired as above.

One thing to know: the rate of a pair comes from `referenceRateOn` with 12 decimals, while M11 says fractions stay exact. The two can differ by one minor unit only when the exact sum lies within about a thousandth of a half. In 15,000 values of four runs it never showed. If KTB 10 one day reports a value that is off by exactly one on a crossed pair, this is the cause.

## TAB2S05c (the webhook): right; one fault repaired (2), one thing older than the track reported

A paid invoice of a company that is past due, line by line in `onBillingEvent`:

1. `keepRevenue`. It reads the subscription (one query), asks Stripe for the invoice and its lines (5 seconds together, no retry) and calls `revenue_put` (waits only for a deletion of that tenant or for the same rows). Everything is inside one `try`; the `catch` only builds a text and hands it to reporters that swallow their own errors. So it never throws. A process killed here leaves nothing or whole batches of rows, and the event is not marked: Stripe sends it again and the rows are completed.
2. `billing_event_once` marks the event.
3. `invoiceEvent` finds the tenant and calls `billing_set_past_due(tenant, null)`. **The company is unlocked here**, after at most about 5 seconds of Stripe and the database calls, whether revenue was stored or not.

**A process killed between 2 and 3 leaves the event marked and the company locked; the repeat is answered as seen and does nothing.** This order (mark, then apply) is the MVP's and no line of this track stands between the two, so I did not change it. It deserves a step of its own.

No order, repeat or old shape stores a wrong or a second row: the event only gives an id, the objects are read again in the pinned version, and the key is (source, id, line). The old shape of `invoice.subscription` is read. No call to Stripe writes: `revenue.ts` only retrieves and lists, and KTB 10 counts any request that is no GET as a difference.

## TAB2S05d (the daily reading): right; fault 2 showed here

- **A payment it never finds.** Only one whose event is older than 30 days at the first pass (the command of TAB2S05e reads those), and one paid after its company was deleted.
- **Open events.** The next pass begins at the oldest open event, at most 30 days back, at least 3 days back, and one hour before the pass before. Events made while a pass runs fall into the next one.
- **Two workers.** A lease in the cursor; a process that lost it stops at its next write. Both doing one event costs nothing, a row is written once.
- **The clock.** A clock that goes back makes the part wait until its day comes again; nothing is stored wrongly.
- The list of open events is written whole after every event. An account with very many invoices of subscriptions no company has would make it large; not so today.

## TAB2S05e (the past, and the last reading before a deletion): right, nothing changed

The last reading cannot fail a deletion (it never throws; `throttledReport` swallows), delays it at most 10 seconds, and what is still under way after that stores nothing for a company that is gone. Left behind is only what it could not read: such an invoice counts for nobody, and the reading reports that it was not whole. A payment that arrives during the seconds of the deletion itself is lost the same way.

## TAB2S10a (the generator): right; changed with M11

It shares no code with the product and shares out in another way. It had M11's table for five currencies on which Stripe and the platform agree, which is why fault 1 was invisible.

## TAB2S10b (the 1,000 histories)

- `Repaired:` `refund.created` among the events of revenue is right; a row is written once, so hearing it beside `charge.refunded` costs nothing.
- `Generator changed: seed 604`: I worked it out. Total 626608, taxes 95939 + 1683 = 97622, net 528986, all paid, so N = 528986; the weights 504942 and 24044 add up to N and are the rows. The event of 2026-05-09 18:48:23 was never delivered, and the last two readings stood on that same UTC day at 00:07:35 and 18:55:02. The product reads once a UTC day (brief of TAB2S05d), so the second read nothing. The correction moves a time and no amount. It is right.
- The change in `packages/db/test/revenue-entries.test.ts` asserts what it asserted; it only starts each refused call when it is awaited.
- The runner does what the brief says: a database of its own that it refuses to leave, one stand-in per history, companies set up at their moment, the cut at a write, the comparison both ways with `tenant_id`, `user_id` and `signed_up_at`, values through `revenue_of`, `entriesOfUnit`, `countedMinor` and `referenceRateOn`.

**What a wrong program would have to do to pass anyway:**

1. Be wrong where the generator is wrong in the same way. That was fault 1. What still rests on the rules alone is in the open checks below.
2. Be wrong outside what a history holds: more than 500 rows of one invoice, an invoice paid by two charges, a charge without a payment intent older than 60 days, amounts beyond about 10^9, a currency other than the six, a row older than 400 days, a dispute whose funds move three times.
3. Be wrong where the stand-in is not Stripe: real page sizes, error codes, time limits, an older shape of an event.
4. Be wrong only when two things happen at once: two workers on one pass, a webhook during a deletion. A history is played in order.
5. Fail in the webhook in two histories at the same moment with the same type and code: the report of the second is held back for some minutes, and the daily reading then stores the rows. This needs an exact coincidence and hides nothing that is stored wrongly.

## Commands, after the last change

- `node tools/kpi/revenue.mjs --gate`: exit 0, `0 of 1000 histories (seeds 1 to 1000) differ; 75487 rows (webhook 62591, daily reading 12347, before a deletion 549) and 3804 values compared; 200 deliveries cut off`, 60 s. It wrote its row into `docs/KPI_LOG.md` and `autobuild/kpi.json`.
- `node tools/kpi/revenue.mjs --gate --histories 999 --seed 30000` (not recorded): 0 differ.
- `node tools/kpi/revenue.mjs --fault all --histories 200`: exit 0 in 21 s, 16 of 16 faults found; the new one in 33 histories.
- `pnpm test tools/kpi/test/revenue.test.ts tools/kpi/test/revenue-histories.test.ts packages/server/test/billing packages/server-admin/test/revenue packages/db/test/revenue-entries.test.ts`: 26 files, 593 tests passed; `erp_revenue_kpi` is gone. `pnpm test tools/billing/test/revenue.test.ts tools/stripe-mock`: 45 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:frozen`, `node tools/checks/kpi-log.mjs KTB10`, `tab2-checks.mjs types` for the four typed files, `kept-out`, `verified TAB2S10b` and `report TAB2S10b …`: all pass.
- No full `pnpm verify`: the brief and `TAB2-common.md` leave it to the next step's run.

## Left as it is, for the track session

- **The unlock after a kill** (TAB2S05c above): older than this track.
- `docs/HUMAN_TODO.md` item 43-2 lists the webhook's events without `refund.created`. A step may only add a line there that its brief names. Nothing is lost without it, the daily reading asks for that type itself.
- For TAB2S06a and every screen: a stored row is in Stripe's unit, a value in the platform's. Whoever adds up or shows stored rows turns them with `stripeDigits`. The window stories are 14 now; `WS01..12` still pass by name.
- A refund of a charge whose invoice is still open (paid in parts) answers `not_paid` and is not asked again when the invoice is paid later. No subscription of this product is paid in parts.
- No file was copied; `THIRD_PARTY.md` needs no row. The two lists of currencies are facts of Stripe's documentation.

Open check: Stripe's lists of currencies without decimals and with three (https://docs.stripe.com/currencies), UGX and ISK in hundredths: taken from the documentation, not from a live answer. Point 3 of item 43-2 would show it with one invoice in HUF.
Open check: whether `amount_paid` holds what was paid outside Stripe (M2 takes `amount_paid_off_stripe` off it) and what was overpaid (`amount_overpaid`). If it does not hold the first, an invoice paid partly outside counts too little; the product has no such invoice today.
Open check: a dispute whose funds are withdrawn a second time after they came back would keep its `dispute_won` rows and count as won. I do not know that Stripe ever does this.
Open check: `dispute.amount` "can differ" from the charge "because of currency fluctuation" (the SDK's words); the code trusts that it is in the invoice's currency.
