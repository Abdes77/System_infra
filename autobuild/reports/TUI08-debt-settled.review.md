# Review of the server repair "the overdue clock stops only when nothing is owed", 24 December 2026

The repair is right: no other payment opened a customer who owes. Three faults repaired, all on the side that matters more: customers who paid.

## Findings

1. **Serious, repaired.** After a payment that found something owed, nothing asked again before the next payment. A customer
   who paid by a corrected invoice, whose original staff voided afterwards, stayed read-only or shut until then (a yearly plan: up to
   a year), and sending the event again does nothing. The same when Stripe changes the subscription a moment after its invoice
   while a newer draft exists. Now `invoice.voided` is heard, and a `customer.subscription.updated` after which Stripe calls the
   subscription `active` or `trialing`; both ask about everything of the customer, only while the clock runs. This reverses one
   decision of the builder (DECISIONS, new line). `packages/server/src/billing/events.ts`.
2. **Moderate, repaired.** Only the first hundred invoices or subscriptions were judged; an owed one beyond them was not seen, and
   the customer was opened. Every page is read now. One page, so three reads, for every normal customer.
3. **Moderate, repaired (documents).** What staff must do stood only in DECISIONS. Now in plain words in `docs/HUMAN_TODO.md` 1.TUI08-8,
   with the rights of the Stripe key, and with every state in `docs/RUNBOOK.md`, "A customer paid and is still read-only".
   `invoice.voided` added to the events of item 5.3 and to `docs/ARCHITECTURE.md`.
4. **Small, repaired (comments).** The stand-in pays older open invoices with a paid renewal; Stripe does not. Said there now.

## States in which a customer who paid stays read-only

An older open invoice, or one written off since the debt began (Stripe's own status says active: our rule is stricter); an `unpaid`
subscription with later drafts; a one-off payment while an ended subscription still has an open invoice; a bank debit still
under way; a payment under another customer at Stripe; an event that failed for three days (a key without the right to read);
an endpoint without `invoice.voided`. Way out: void, pay or "Paid" in Stripe; a later lock date opens at once.

Open again by itself: lost answer, Stripe down for an hour, last debt of an ended subscription, out of band, credit note to zero
(Stripe makes it paid), written off and paid later, a new subscription (its invoice told before or after the Checkout), drafts not yet
tried. A zero invoice and a partly paid one behave as they should: the first only asks, the second is still owed.

## The questions

- "Written off since this debt began stays owed": true in the code. Stripe itself counts a write-off by hand as settled; staff are told to void.
- "A subscription's paid invoice asks only about that subscription": true, so a failed one-off does not keep a customer closed.
- No lock and no transaction is open while Stripe is asked; the save is refused when the clock changed meanwhile (tested with a failure
  in that moment). The order by event time and the conditional saves of S12c and S13b are unchanged.
- `trials.extend`: an earlier or equal shut date is cleared and named in the audit row, a later one stays. The triggers of 5985 act on
  `past_due_since` only, which an extension does not write: neither undoes the other. The locks keep their order.
- No test became weaker: the dying server of `events-again.test.ts` now also dies at the invoice reads.

## Run

Own database `erp_rev_iv`, one worker, dropped. 46 files, 699 tests passed (billing, billing-stage, stand-in, overrides, trials, credits).
`debt-settled.test.ts` went from 20 to 30 tests, and `invoice.voided` joined the kinds of `events-again.test.ts` (twice, at the same moment,
the server dying at every step). Nine parts of `nothingOwed` and the new code taken out one by one: seven turn a test of `debt-settled.test.ts` red. The
other two: asking only after a save that held (harmless without it), and the time noted for a late event (unchanged from S12c; no
other file was run against that removal). Seven repo checks, types of `packages/server`, lint: passed.

Only read: the credit note, the bank debit, the zero and the partly paid invoice (code against Stripe's pages); Stripe's pages on subscription statuses and invoices (docs.stripe.com, 24 December 2026), the stage form. Not run: a live Stripe,
the browser suites, the full verify. The rights of a restricted key are from the calls in the code, not tried. No page changed.
No frozen contract file was changed.

## Second look

By a reviewer who did not write any of it, at `invoice.voided`, the question after a subscription update,
and the paging (commits `59e3704c8` and `c61b55d14`). Three faults found and repaired in `events.ts`, each
with a test in `debt-settled.test.ts`; nothing committed.

1. **Must. A void could open a customer who still owes.** A signup paid twice has a second customer at
   Stripe. A voided invoice of that one was led to the workspace by its signup, and the question went to the
   second customer, who owes nothing: the clock stopped. Now a void counts only for the customer the
   workspace has. The same for an update of the second subscription was right already (`saved` only), but no
   test showed it; one does now.
2. **Should. A void told before its failed payment.** Without a clock the void left nothing behind, and the
   failure, delivered late, started a clock that nothing stopped before the next payment. Now the void is
   noted for its subscription as a payment is. Limit left: an invoice without a subscription has no such note.
3. **Should. Many pages.** Each page had ten seconds of its own, so three slow ones could take the 30 seconds
   of the function, which is then stopped without a note. Now all pages of a list share ten seconds; over
   that the event fails with a 500, is noted and is delivered again, and the clock runs on.

The questions:

- **The rules of S13b.** Kept: the save names the clock it was decided on; no lock or connection is held while
  Stripe is asked; an event dropped as older needs no question, because the newer one asked; a failure of the
  question leaves the event unrecorded; repeated events do nothing.
- **Opening a customer who owes, or whom staff shut.** Apart from fault 1, no: the update asks about everything
  of the customer. A shut date of staff goes only when a running clock stops, so when nothing is owed, as after
  a payment (migration 5985). Without a running clock no date is touched.
- **Cost without a clock.** No question at Stripe about the debt; two small reads of our own database.
- **An endpoint without `invoice.voided`.** As safe as before. A void that makes the subscription active is still
  noticed by its update; fault 2 stays possible there.

Runs, on a database of my own (dropped): events-order, events-again, debt-settled, change-race, fixed-dates,
as found 177 of 177; after the repairs, with webhooks and stripe-calls, 210 of 210. Twelve parts taken out one
by one, each red, all put back. Two were green at first (ask only when paid up, ask only when saved) and are red with the tests
added. `tsc` of `packages/server` and `packages/db`, and `pnpm check`: ok. Not run: the full `pnpm verify`.
