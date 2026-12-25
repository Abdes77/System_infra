# Review: the payment webhook after the second reading (640fabfcf, migration 5987)

Result: good to join, with the repairs below (in the working tree, not committed). No frozen file changed, nothing copied.

## Found and repaired

1. **SHOULD. A customer who had paid stayed locked, up to a year (S-1).** A workspace runs on two subscriptions and one is unpaid.
   The customer pays his own: the clock rightly runs on. Then staff cancel the unpaid one, and nothing asked again before
   the next payment. Now the end of one of several (`customer.subscription.deleted`, or one that Stripe does not have) is an occasion
   to ask about those that are left (`settledByTheRest`). When none is left the clock runs on.
2. **SHOULD. A row behind Stripe locked him too.** A subscription beside the paid one that has ended at Stripe held the clock with
   its old invoice; one that Stripe does not have made every payment event fail (500). Neither is asked for a debt any more. No answer
   from Stripe is still a failure that comes again, never "settled".
3. **SHOULD. A payment link with our metadata copied onto it (session and subscription) made the workspace** when price and seats fitted,
   also a free one. A session with `payment_link` set is refused now (`other_reference`). Our pages are made with the key.
4. **NOTE. The alert** did not say that it has to be closed, nor that next month raises no new one. Said now.
5. **NOTE. Missing test:** nothing with a real subscription showed that a stored page is trusted. Added: the plan's price is of another product since.

Texts written: RUNBOOK ("Close by hand", "A customer paid and is still read-only", with the query), HUMAN_TODO 9.TUI08-1 (9) and (10),
ARCHITECTURE, DECISIONS (three lines). The release order was left alone.

## Answers

1. **Who really paid.** Each `signup.start` makes a new signup, and nothing updates its plan or seats, so an older page cannot disagree
   with its signup. A page of this server is stored and counts as it is: price raised, lookup key moved, product changed, plan retired,
   trial. A page of the code before the release counts by our metadata, the plan's price (lookup key, or the same product) and the seats;
   tax adds no line, and neither code allows promotion codes or changes of quantity.
   One honest payer can still be refused, WITH the alert: a page opened before the release whose price was then replaced by one of another
   product, or whose lookup key was renamed. Do not touch prices in Stripe on the day of the release.
   With tui08-e (read, not run together): a page is replaced only after it was expired at Stripe, so at most one can be paid; if it was
   paid in that moment, the stored id is still its own and it counts.
2. **Another's payment.** Refused with the alert: reference alone, reference of another signup, copied link, other plan, 1 or 51 seats for 50,
   a second line, unknown signup, subscription of another signup. An unpaid session does nothing until the money is there.
   Not compared: the currency or interval of a price WITHOUT lookup key of the same product. Only somebody with our key can make such a page.
3. **The alert is enough**, since nothing says that the subscription is ours to cancel. One per session, brought up to date on repeats,
   closed for good per reason. One whose metadata names a signup that has its workspace is cancelled as a second one at its next paid invoice.
4. **Still locked, by design:** who owes on another subscription that is current, or pays by a one-off invoice while anything of the customer is open.
5. **5987.** Run beside a writer that held its transaction: the migration waited for it, a reader took 12 ms, a second writer waited until the migration
   was through (2.2 s, as long as the first writer held on). One table is locked, so no deadlock was found. It applied after the later files, too.
   Owner `erp_migrator`, `search_path` with `pg_temp` last, execute for `erp_client` and `erp_admin` only. The alert takes ids of a
   narrow alphabet and a closed list of reasons, no sentence or address. A caller could still write false alerts (THREAT_MODEL says so).

## Planted faults

28, one at a time, in `events.ts`, `alerts.ts` and the database (trigger off, `past_due` left out of the function): all red at the end.
Two were not at first and got a test: the stored page not trusted (red only by a fixture without subscription), and one missing at Stripe as no occasion.
The new cases for 1, 2 and 3 were seen red before the repair.

## Run

- Own database, one worker, dropped: billing, signup, isolation, db platform and contract, fleet, stripe-mock: 149 files, 6093 tests, 0 failed.
  After the last change of `events.ts`: billing, signup, isolation, fleet text: 104 files, 4124 tests, 0 failed.
- `tsc` of db, server and server-admin before, of server after the last change; biome (no errors); `node tools/checks/run.mjs`: ok.
- NOT run: `pnpm verify` (one run covers all after the join), browser tests, 5987 together with 5988, anything against Stripe itself.

## Open

- That `payment_link` is null on our own pages is from the types of Stripe's SDK, not seen live. Were it wrong, no signup would get its workspace:
  do check 9.TUI08-1 (10) in the test mode before the release.
- A one-off (not subscription) payment link with a signup's id makes nothing and tells nobody, as before.
- The text of the alert is English only, like all of them.
