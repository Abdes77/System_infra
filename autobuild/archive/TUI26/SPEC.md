# Spec of track TUI26: a cancelled workspace ends on its last paid day and is kept 90 days

Part 59, after TUI08 (pull request 232). It builds two answers of the owner of 26 December 2026 that TUI08 left out:

- **C6-1** (board order 974), the customer cancels properly: "B but we might offer a version of the app that is very
  limited for free". B was: "close at period end: access stops completely on the last paid day, no read-only time".
- **Order 976**: how long the data of a cancelled and closed workspace is kept: "90 days". The older rule of 30 days for a
  closed account (`docs/REQUIREMENTS.md`, section 9) gives way for it; invoices keep their legal period.

Branch `claude/final-build-tui26`, started from TUI08's head before it is in `main`; the track itself lands after 232.
This is money and access to a workspace: the required independent review (`autobuild/COORDINATION.md`, section 13) reads
the whole change before the merge; the chain session starts it. The spec was checked against the code at ede7e60d2 on
30 December 2026: section "What the spec had wrong" lists each correction with its proof, "Decisions" (D1 to D12) says each requirement is built, "For the owner" holds the one question that only he can answer. Corrected once more by the first review of the
plan (`autobuild/PLAN_REVIEW.md`; its findings are named A1 to C14 here) and by the second one (its nine findings: Z1 to Z9).

## What is so today

- `platform_api.billing_state` (its only body: `packages/db/migrations/platform/0641_billing_state.sql:33`; 0645 made it
  STABLE) computes the state on every call. Its last rule (0641:163-166) answers `active`, stage `ok`, for whatever no other rule
  fits: also a workspace whose subscription ended and that owes nothing. A customer who cancelled keeps the whole app for ever; so
  does a trial with a card that was cancelled before its first charge (`docs/OPEN_QUESTIONS.md:244`).
- Every reader takes the computed answer. `tenant_billing.state` and `state_since` are a copy for the sweep and the notices only.
  The request path reads it in `packages/server/src/middleware/runtime.ts:56` (cache of 30 s). Other readers: `middleware/allowance.ts`,
  `jobs/billing-notice.ts`, `jobs/intake-run.ts`, `provision.ts`, `share/send.ts`; `packages/jobs/src/{run,schedules}.ts`;
  `packages/server-admin/src/procedures/{overrides,reopen,tenants,tenant-config,trials}.ts`; in SQL 0644, 0670, 3110 and 5989. All
  others (portal, API keys, assistant, webhooks, workflows, imports, sharing) read the stage these hand on.
- A workspace whose status or computed state is `closed` answers NOT_FOUND on every request (`runtime.ts:62`), `/billing` too. One in
  stage `shut` still serves sign-in, `me.get` and `billing.*`.
- The lifecycle deletes only `tenants.status = 'closed'`, counted from `closed_at`, 30 days
  (`packages/server-admin/src/lifecycle/operations.ts:317-319`), and only where staff switched `lifecycle.auto_delete` on for that one
  workspace. It is on for nobody (`docs/RUNBOOK.md:4488`).
- The app has no button and no procedure to cancel; it says "To stop, write to us." (`packages/i18n/locales/en.json:1884-1885`).
- A cancellation to a day other than the period's end reads as paid: `cancel_at` has a column (0005:20) that no function may write.

## Requirements

- **R1 The end.** A workspace whose own subscription ended because it was cancelled is shut from the end of what was paid: no
  read-only time, for the app, the API, the portal, jobs and the assistant alike, by the one computed state that all of them read. The day
  comes from Stripe's own end of the subscription, never from our clock's guess.
- **R2 Who it is not.** It touches no workspace that never had a subscription (staff's own, a trial), none that runs on
  another subscription that is paid, none with a date that staff set by hand (that date wins), and none that owes: a debt
  keeps the stages of non-payment. Each of these is a test.
- **R3 Before.** Who cancels reads the last day, and what happens then and 90 days later, before confirming; the page and the shell
  say it until that day. Taking the cancellation back before that day is one press and changes nothing else.
- **R4 After.** The billing user of a shut workspace still signs in and reaches `/billing` and the export of the data that a closed
  account has today; everybody else reads plain words. Buying again opens the workspace at once with everything in it, until the deletion.
- **R5 90 days.** The data of a workspace that was a paying customer and was closed or cancelled is kept 90 days from the
  last paid day or the closing, whichever is later, then deleted by the lifecycle that exists. A trial that ended without payment keeps its 30 days
  (REQUIREMENTS, section 9). The number is one value in one place, and a longer time that a tenant or staff chose stays. Nobody who
  waits for a deletion today is deleted earlier than they were told. The notice before the deletion names the right day.
- **R6 Staff.** The tenant page says "cancelled, open until <day>", "ended on <day>" and "deleted on <day>"; staff can give a later end
  through what exists (`overrides`), with its right and its audit row.
- **R7 Existing data.** Workspaces whose subscription ended before this lands are not shut by surprise: the release lists them (a query
  in `docs/RUNBOOK.md`) and they get their notice first. Say in the plan how, and let the default be the safe one.
- **R8 The free version** (orders 974, 975, 977) is NOT built here. One place decides what an ended workspace falls to, so that a free
  plan can take the place of shutting later. No feature key, plan or page for it now.
- **R9 Documents.** `docs/REQUIREMENTS.md` section 9 gets the owner's words with the date; DECISIONS, ARCHITECTURE, RUNBOOK and the
  texts that say 30 days follow. The owner's words are quoted, not rephrased.

### Where a requirement cannot hold as worded, and the nearest safe form

- **R4, the export.** A closed account's customer has no export today: he gets NOT_FOUND, and `tenants.export` is a staff procedure
  (`packages/api-contract-admin/src/contract.ts:384`). Form built: `/billing` and the mails say that we send the data on request until the
  deletion, and staff make it with the export that exists, for a shut workspace too. A download by the customer: "For the owner".
- **R5, "then deleted".** While `lifecycle.auto_delete` is off nothing is deleted by itself, and the track does not switch it on. A
  workspace with posted invoices is never deleted by itself at all; staff do it by hand, from the day "kept until" on, not after 30 days. So every text says "kept until <day>, after that it can be
  deleted"; "is deleted on <day>" stands only in the lifecycle's own notice, which exists only once a deletion is really queued.
- **R2, staff's date.** A date that lies BEFORE the last paid day does not shut anybody earlier: he paid. The later day wins. Staff who
  want a workspace shut at once close it, as today.
- **R1, "from Stripe's own end".** Where Stripe no longer knows the subscription at all, `endedRow` writes the end by our clock. Then
  the paid period we stored, which came from Stripe, is still the least: nobody is shut before it.

## Decisions

The rule behind all of them: a wrong shut is worse than a day of free access.

**D1. The central one: an ended workspace is `shut`, not `closed`, until its deletion really begins.** `tenants.status` stays `active`;
`billing_state` answers the state and stage `shut` that exist, without `past_due_since`, with `shut_at` = the day access ended and
`close_at` null. Reasons: (1) `closed` answers NOT_FOUND, so closing at the end, or a week before the deletion, takes `/billing` away in
the very days in which R4 promises it. (2) `shut` is known to every reader and every running old server; a new state name would fail the
output check of old servers during a deploy (`billingStateNameSchema`). (3) `close_at` marks a card-less trial for `billing_advance`,
5989 and `trials.extend`; it must stay null here. The price: the lifecycle learns that a workspace can be "gone" without being closed.
It learns it from one function (D7), and every guard it has stays.

**D2. "Ended because cancelled"** is: at least one subscription row that ever began (status not `incomplete`, `incomplete_expired`), none
current (`active`, `trialing`, `past_due`), at least one `canceled`, and every other one `canceled` too, or a leftover `unpaid` or `paused`
one while no debt clock runs (A9: it charges nothing). An `unpaid` or `paused` one alone is no cancellation. Why Stripe cancelled does not
matter: whoever owed before the end falls under the debt's rule before this one. Its last paid day is, over all `canceled` rows, the greatest
of `coalesce(ended_at, cancel_at)` and `period_end`. While a subscription still runs, the planned last day is the greater of `cancel_at`
and `period_end`, or `period_end` alone with `cancel_at_period_end`; it is computed over all rows as if the running ones had ended on it, so
the day that is shown before is the day that counts afterwards (Z8):
- a row that was `unpaid` or `paused` when it ended was not paid for its period: that period gives no day. `auth_subscription_save` notes it
  at the moment of the change (`platform.billing_end_checks.period_unpaid`), because the row reads `canceled` afterwards. When a debt is paid
  after the end the note goes, in `billing_end_hold`: then the period was paid. Where no other day is known the period counts all the same.
- cancelled to the period's end: that end. To another day: that day, never before the period that was paid (`cancel_at` is stored, D9).
- cancelled at once by staff at Stripe: the rest of what was paid stays open. A refund does not shorten it by itself: staff who refunded
  close the workspace by hand. Known limit: in such a rest the seats have no upper limit, as today after any end.
- ended by Stripe for non-payment: the debt clock runs, so the debt's stages hold. When the debt is PAID later, the payment opens the
  workspace, as REQUIREMENTS section 9 promises, for 14 days or to the end of the paid period, whichever is later (D6); then it is shut, and a
  new plan is bought on `/billing`. Pages and mails say so before he pays. A voided or forgiven invoice is no payment and gives no 14 days;
  only when another event stops the clock after it are 14 days too many given, which is accepted (Z1).
- known limit (A6): an unpaid period that was voided or forgiven counts as paid, because our row holds only the period. On the safe side;
  it stands on the release list and in the RUNBOOK.
- `ended_at` and `cancel_at` null: `period_end` counts. All null: no day is known, so it stays open and stands on the release's list and staff's page.
- `canceled_at` is never used: it says when the cancellation was asked for.
- a trial with a card cancelled before its first charge ends on the trial's last day and is then shut (C6-1 asked about it by name).

**D3. Order of the rules** in `billing_state`: (1) status `closed`; (2) a debt (`past_due_since`) that began BEFORE the last paid day, or of a
workspace that is not ended; (3) a card-less trial that never subscribed; (4) a current subscription, trialing or paid; (5) NEW: ended
because cancelled: `active`/`ok` until the open-until day, then `shut`; (6) else `active`/`ok` (staff's own, free, billed outside Stripe).
A debt that begins at or after the last paid day (a last invoice, say) falls to (5): it opens no shut workspace, and shortens nothing (A2).
The page offers paying it; the workspace counts as gone (D7), and its deletion waits for what an open debt or refund makes it wait for today.
Open until = the greatest of the last paid day, the hold of D6 and staff's `shut_until` and `grace_until`. While the hold is infinite, a date
of staff that lies after the moment the hold was set takes its place, but never less than 14 days from that moment (A12, Z9): a date left
from an old debt, two days after the release, shuts nobody in two days. So staff give a later end with `overrides.setStage`, the right
`billing.override` and its audit row. The triggers of 5985 clear those dates when a debt clock starts or stops. That would take back a later end
staff had promised, in the moment somebody pays (Z2). So 5990 gives `platform.billing_clock_turned` a new body (the file 5985 is not edited):
when the clock stops and every subscription that began is over, only dates that have passed are cleared; everything else stays as it is. The ended rule is computed only where no current subscription was found, so who pays costs no more than today (A14).

**D4. The moment.** The database's `now()` reaches the open-until day. A server that has the workspace in its 30 s cache serves it up to
30 s longer; accepted. A new purchase opens at once in the process that took the event (`noteBillingChange`) and within 30 s elsewhere.
During the deploy the migration runs first: an old server then shuts an ended workspace correctly, only its page speaks of a payment; it
does not know the new notice kinds, leaves them, and the new server claims them again after an hour.

**D5. The event of the end comes late or never.** Nobody is shut on our clock alone. While a row reads current it is open, whatever dates
it carries. The ten-minute sweep asks Stripe about two sorts of current rows: (a) the stored end has passed by 10 minutes: at every sweep;
(b) no stored end and `period_end` passed more than 3 days ago, a lost end or a lost renewal (A7): once a day.
And once after the release it goes through **one pass over Stripe's own list** of the subscriptions that are not over, 100 a call, because our
rows of before the release never held `cancel_at` (A8, Z3). It acts only on a row of ours that does not hold the end Stripe names, remembers
its place in `platform.job_cursors` (`billing.ends_pass`, made by the migration only where a current row without a stored end exists), and is
then over for good. It begins an hour after the migration, when no old server answers any more.
- **After the notices, and little of it.** All asking comes after `billing_advance` and the notices of the same run: one page of the list and at
  most 20 single questions a run, 5 s each and never into the last 3 s. The first question without an answer ends the asking of the run; the
  order is the longest not asked first. So a silent Stripe holds up no notice, and no row holds up the others.
- **Nothing new, nothing done.** An answer that says what our row says is only noted: no save, no dropped cache, and `tenants.plan_key`, which
  staff may have set, stays. Anything new is saved the way events do it (`tokenOf`, `keepSubscription`: never over a newer state).
- **An end that our row did not hold**, found by asking, gets the hold of D6 first: nobody was told of it.
- Confirmed ended: shut from the stored day. Still running at Stripe: the row is corrected and stays open. No answer: it stays open, is asked
  again, and is reported to us once a day.
- **An end that comes by an event before the pass is through** (Z3) also gets 14 days. The migration gives a dated hold to the current rows with
  `canceled_at` and no `cancel_at_period_end`. Whether Stripe fills in `canceled_at` for a day of one's own cannot be tried here (no key; a
  line in `docs/HUMAN_TODO.md`), so nothing rests on it: as long as the pass is not through, `auth_subscription_save` itself sets the
  hold when a current row without a stored end becomes `canceled`. The price: whoever is cancelled at once at Stripe in those
  first hours has 14 days too. If the pass never ends, because no key is there, this stays so: open, not shut.
Late, doubled and out-of-order events keep 5983 and `events.ts` as they are.

**D6. The hold: R7, and a debt paid after the end.** `platform.tenant_billing` gets three columns: `end_hold_for` (the last paid day it
belongs to), `end_hold_at` (when it was set) and `end_hold_until`. The hold counts only for an end up to `end_hold_for`, so it needs no
clearing and never prolongs a later cancellation. The number 14 stands once, in SQL. It is set by:
- the migration, in the same transaction as the new rule: `infinity` for every workspace that is ended at that moment, `greatest(end, now()
  + 14 days)` for every one already cancelled to a day to come. `infinity` becomes a date only through `platform_api.billing_end_told`, called
  after the notice was really sent, with the day it named: at least 14 days after the sending, never less. Nobody to mail, or three failed sends: it stays open and stands
  on the list; staff give it a date, and the notice then goes out anew with that date (A12). Current rows that may hold an end we do
  not know: D5.
- `platform_api.billing_end_hold(tenant, end)`: `greatest(end, now() + 14 days)`, never less than the hold that stands. With an end: called
  for one that our row did not hold (D5). Without one (null): called by `events.ts` before EVERY stop of a running clock, whichever
  event is the occasion: `invoice.paid`, a failure that is no longer owed, a subscription's event, a purchase (Z1); only not for
  `invoice.voided` and `invoice.marked_uncollectible`. Without an end it sets something only while the debt's rule (2) decides and every
  subscription is over, the very condition of `pay_opens_days` (Z5); it does nothing without a running clock. So a crash between hold and clock
  repeats it, and a second delivery finds no clock and changes nothing (A1).
- When Stripe says that a subscription is over which our row still calls current (the payment came before the event of the end), that row
  is brought up to date first, as in D5; else the condition would not hold and the payer would lose his 14 days.
RUNBOOK gets the query that lists them, run before and after the release.

**D7. One function says who is gone and until when: `platform_api.workspace_end(tenant)`**, one row; both servers and the lifecycle read
it, nobody computes it again. Its columns, by these names in every step:

| Column | What it says |
| --- | --- |
| `ends_at` | the planned last day while every current subscription is cancelled (over all rows, D2), else null |
| `would_end_at` | the last day a cancellation made now would have, while a subscription runs on (over all rows, D2); else null |
| `ended_at` | the last paid day of an ended workspace (D2), unless rule (2) decides; else null |
| `day_unknown` | true: ended, and no day is known (it stays open) |
| `open_until`, `held` | the day access ends or ended; `held` true and `open_until` null while the hold is infinite |
| `own_until` | the same without staff's dates: the greatest of the last paid day and a dated hold (C11) |
| `pay_opens_days` | 14 while the debt's rule decides and every subscription is over; else null |
| `gone_at` | since when it is gone; null while anybody can use it |
| `keep_days`, `keep_until` | the days that count, and the day data is kept until: from `gone_at`, or, while open, from the open-until day, `ends_at` or `would_end_at` (B1); null while `held` or unknown |
| `delete_at` | `gone_at` + `keep_days`; null while not gone; of a closed one from its last paid day when that is later (D19) |

`gone_at` of a closed workspace is `closed_at`; of a shut, ended one the greatest of the day access ended and the moment the debt clock was last
known to be stopped (`tenant_billing.clock_event_at`, 5981; it can only be later, A1). Both are never earlier than the stored floor
`tenant_overrides.gone_floor` (A4): a trigger writes there the day that held before staff's dates change or a stopped clock clears them, but never
a day to come: `least(that day, now())` (Z7), so a mistyped year that staff correct leaves no trace; and `tenants.reopen` the old `closed_at`. The trigger writes only for a workspace that has a `gone_at` or an open-until day. The floor has no say in access. It lies in the row that changes, so it takes no lock of its own.
**The value 90 stands in this function, once**, beside 30 for the one exception: a card-less trial that never subscribed. Effective days = the
greater of that and `tenant_retention.closed_keep_days`: 60 or 400 that somebody chose stays or wins, and a stored 30, which
`setRetention` also writes when staff change only the audit years, no longer shortens anything. `setRetention` refuses less than the
workspace's base. A workspace staff made that never paid and is closed: 90 too, the safer side of "gives way for it".

**D8. From shut to deleted.** All of it only where `lifecycle.auto_delete` is on for the workspace.
1. The hourly part queues the deletion 7 days before `delete_at` for a gone workspace, closed or shut. The one notice goes out then, with a
   text of its own for a shut one: the day, and that buying again on `/billing` keeps everything.
2. `check`, `retain` and `documents` run while it is still shut. For a shut one `check` cancels nothing at Stripe: every subscription is
   over by definition, and one that is not was just bought. Bought meanwhile: `gone_at` is null, the deletion ends `not_closed`.
3. Before the line the runner reads the workspace's stored Checkout session at Stripe. It is judged as `afterPayment` of `open-checkout.ts`
   does (A3): often it is the old, paid one, and that is over once its subscription has a row that is not `incomplete`. Open: it is expired
   there. Paid with no row yet, or a first payment under way (`incomplete`), or no answer: the deletion waits an hour. So a payment page,
   which lives up to 70 minutes, cannot be paid into a deletion.
4. The line (`beginRemoval`), one transaction under the tenant's lock: still gone since the same day, and the stored session is still the
   one just expired; then `status = 'closed'`, `closed_at = gone_at` and the mark. From here `billing_checkout_store` refuses a closed
   workspace, so no new address leaves the server.
5. Between the closing and the first removal the runner looks once more for a current subscription, in the last question that ends the
   tenant's writes (`endWritesUnless`): a purchase that was being saved at the line is found there (A13).
   `billing_subscription_save` is not changed.
6. Whatever takes the mark back (that purchase, a posted document, an open refund, a changed kept row) also sets the workspace back to
   `active` in the same transaction, if this deletion had closed it: `/billing` works again.
7. **`gone_at` stands for `closed_at` in every comparison of the deletion** (Z6), for a workspace that is only shut has no `closed_at` and each
   comparison would fail: the hold of a cancelled deletion (`heldSql`, `auto.ts:103-106`), the withdrawal of a stale one (`auto.ts:186`),
   "closed since it was made" (`delete.ts:887`), the closing a deletion compares with, the order of the candidates and the alert rules. Else
   what staff cancelled, or what stopped for posted documents, would be made anew by the next hourly run.
8. While a deletion is past its line nobody is told `closed` (A11): the customer read the day a week before.
A deletion that already waits: its day only moves later. It ends `extended` and is made and announced anew before the new day, exactly
as after `lifecycle.setRetention` today. One that is past its line goes on. Staff's `tenants.delete` stays as it is: a shut workspace is
closed by staff first, which starts its days anew. The staff page shows the day "kept until" before the question (A5); it refuses nothing.

**D9. What is changed in the parts that passed the money review.** `events.ts`: one field more in `subscriptionFields` (`cancelAt`), the
comments at 260-266 and 488, and in `changeClock`, with a clock that runs and nothing owed any more, the bringing up to date of a row that is
over at Stripe and the one call of `billing_end_hold` before `billing_clock_save` (D6), on every occasion but the two events of an invoice
that was not paid; for that `changeClock` learns the occasion. The question about one subscription (token, read, compare, hold, save) stands once and
is used here and by the sweep. `auth_subscription_save` gets a new body in 5990 that also takes `cancel_at`,
"named: written; not named: kept", as it does for the trial's dates; so an old server never erases it; and it does the two things of D2 (an unpaid period) and D5
(an end before the pass). What it notes, and when Stripe was last asked and answered, stands in a small platform table of its own,
`platform.billing_end_checks` (Stripe ids, times and one flag, no tenant): not in
`billing_subscription_marks`, where every write changes the token of the subscription (5983:36-50) and would disturb an event under way. 5980 to 5989 are not edited; `billing_checkout_store` gets a new body in 5992 (D8.4).
`billing_advance` and both claim functions get new bodies in 5991, because their candidate filters skip a workspace stored as `active`.
`billing_state` keeps its columns and stays STABLE; it is `create or replace`.

**D10. Who is told what, and when.** Mail goes to the billing user, else to the admins, as every billing notice.

| When | Kind | What it says |
| --- | --- | --- |
| a paid subscription is cancelled (within 10 minutes) | `ending` (new), key `ending:<last day>` | the last day, that access then stops, how long the data is kept, how to take it back |
| a trial with a card is cancelled | `trial_ending`, as today | its text for a cancelled trial also says the two last points |
| ended before the release (D6) | `ending`, key `...:held` | the subscription is over; the workspace is open until <day, 14 days on> |
| ended, and open until a later day that no mail named: a debt paid after the end, a date of staff | `ending`, key `...:open:<day>` | the subscription is over; open until <day>; a new plan keeps it open |
| a debt runs and the subscription is over | the debt's kinds, as today | besides: paying opens the workspace for 14 days, after that a new plan has to be bought |
| access ended | `ended` (new) | ended, not "no payment was received"; data kept until <day>; buy again or ask for the data |
| 7 days before a queued deletion | the lifecycle's notice, as today | the day, and that buying again keeps everything |

The order for a mail that names an open-until day (Z4): first every mail, then `billing_end_told`, last `billing_notice_sent`. The day of a held notice
is fixed when it is first claimed (`billing_notices.names_day`, 15 days on), so a repeat after a death has the same words under the same keys and
nobody reads two days (the mail service refuses another text under a used key); the day that then stands is never before the one mailed; a death
after `billing_end_told` finds the hold dated, and the repeated notice lapses.
A mail that names an open-until day marks the key of that day as sent, so no second mail repeats it. A debt that falls to rule (5) sends no
`payment_failed`: its sentence about read-only would be untrue; the page shows the debt.

**D11. Cancelling and taking it back (R3).** Two new procedures, `billing.cancel` and `billing.resume`: feature `core` like
`billing.checkout`, because leaving must not depend on a plan's feature; lock-exempt; only the billing user signed in himself (no support
session, not the assistant). `cancel` takes the last day the customer read and refuses when it is another one by now; it sets the end of
the period at Stripe, for every current subscription of the workspace, and never ends one of those at once. Leftover `unpaid` and `paused`
ones beside it charge nothing and are ended there and then, without an invoice (A9). `resume` clears whichever of
Stripe's two fields is set. Both save Stripe's answer like `billing.change` does and write the audit row with `commitChange`. Debts stay
owed. The payment service's own page keeps cancelling switched off (`docs/HUMAN_TODO.md:394`).

**D12. R8.** The one place is rule (5) of `billing_state`. No TypeScript decides what an ended workspace falls to; pages show the stage.

**D13. The website of an ended workspace** (chain session, 30 December 2026; orders 976 and 977). TWS1 has a setting of staff, `sites.unpaid.website`, for the
website of a company that does not pay; its choice `keep` leaves the pages online after access is shut. That answer of the owner is about a company
that does not pay, not about one that left. So:
- ended because cancelled: the website is offline from the day access ends, with every choice;
- cancelled while an older debt is open: the same as soon as access is shut. `ended_at` and `gone_at` stay null there (D3 rule 2, R2: no 90 days run for
  somebody who owes), so they cannot say it;
- ended by Stripe after failed payments, nobody asked for an end: the setting decides, as TWS1 built it.
`workspace_end` says it in one column more, **`cancelled`** (boolean, never null): `ended_at` is not null, or a debt decides, every subscription is over and an end
had been asked for on the last of them (the one that ended last). Asked for: `cancel_at_period_end` or `cancel_at` was set while it still ran. Stripe's pages do not settle whether the event of the end
still carries the two (report of S02a's review), and each save writes over ours, so `auth_subscription_save` notes it at the moment the row turns to
`canceled`, in `platform.billing_end_checks.end_asked`; the two columns of the row stay what Stripe says. Rows that ended before have only the two columns.
Ruled on 30 December: only who CANCELLED loses the website on the last paid day. So while a subscription that Stripe gave up (`unpaid`, `paused`, or `canceled` from one of these)
is the one that was over last and nobody asked for its end, `cancelled` is false, also where an older one ended because it was cancelled and `ended_at` is not null by it. Asked for the end of that one too: true.
It says nothing about access. Known limit: an end staff make at once at Stripe while a debt is open carries neither mark; there `keep` holds until staff close the workspace or stop the site.
Who reads it: TWS1's gate, only where the stage is `shut` and the choice `keep`: `cancelled` true is off, reason `closed`. Whichever track lands second adds that question with a test.

**D14. Prepaid advertising money (track TADY) of an ended workspace** (chain session, 30 December 2026). TADY ends collection and pays back after 7 days only in a workspace whose
status is `closed`; ours stays `active` for 90 days. In our merge of main after TADY landed, two places of `packages/server/src/advertising/funds/` change and nothing else of it: `runCloseout`
(`job.ts`), before it asks for the feature, and `endAfterClosing` (`closing.ts`) take `gone_at` not null for "closed". A workspace of status `closed` is still told by `tenant_runtime`, asked first as TADY does, and only an `active` one is asked for `gone_at`, because one closed without a date has none and `workspace_end` raises for one that has no row. `gone_at` alone: a workspace with an open debt, cancelled or not, stays
as TADY built it; the owner is asked about that one. Tests: cancelled with unspent money, back 7 days after the end; the same without the key in the plan; shut for a debt, as TADY built it; bought again
within the 90 days, a refund under way goes on and none is paid twice; the deletion waits while money is open. The deletion (D8) keeps TADY's settling in `check` and before the line for a workspace that is only shut,
and what holds it for that money takes the closing back as the other holds do (D8.6). The money review of this track reads these files too.

**D15. Stripe gave up (`unpaid`, `paused`) and we never heard of the debt.** The row turns from a current status to `unpaid` or `paused`, no debt clock runs, and an older
subscription had ended: the old day would shut the workspace in that moment, told by nobody. It is open for 14 days by the hold of D6, whoever writes the row: the sweep (S02a's review)
and an event alike, so it stands in `auth_subscription_save`. A debt clock that starts later decides as always.
The same 14 days where there is no older subscription and the one given up turns `canceled`, nobody asked for that end and no debt clock ever ran for it: the first we hear of the debt is the end (ruled on 30 December: who does not pay
gets the same 14 days as every other customer with a debt, however late we hear of it). Once per debt: counted from the moment we first hear of it, here `unpaid`, `paused` or the end, whichever comes first; a repeat, a late event or a second end
never starts them anew; only a subscription that was paid again and is given up again is a new debt. A debt we knew of keeps its first day. An end that the customer or staff asked for gets none of them. A payment within them opens all as before.
Ruled on 30 December, 15:39 UTC: a customer is never shut out by the first message he gets. When the end comes and no mail has yet named a day for this debt, the 14 days start anew from the end, once per debt. "Named" means that the mail was handed over for sending
(the notice with its day is marked as sent), not that it was delivered, so a dead address cannot stretch it. A day that was named stands. An end that was asked for gets none of this.
Accepted limit: an end made by hand at Stripe carries no mark that it was asked for, so it gets the 14 days, or the end of its paid period when that is later. It costs days and shuts nobody out wrongly.
Two cases of S02d's review, by the same rules: (1) whoever pays after Stripe gave up has the whole period he paid for, in whatever order the payment and the end are told. (2) `cancelled` says only that somebody asked for the end of the subscription that was over last;
a debt paid after Stripe's own end does not make it true, though `ended_at` is then not null (this replaces "true when `ended_at` is not null" in D13).

**D16. Which invoice was paid** (ruled on 30 December, 18:26 UTC). The server tells the database the subscription and the period of the invoice that was paid, from Stripe's own event or, where the event does not carry them, from the invoice read at Stripe by its id; never guessed.
Only that subscription's paid period counts. An invoice of zero, a proration and a one-off invoice without a subscription give no period; an old invoice pays only its own period; with two subscriptions only the one that was paid counts. When the facts are missing nobody is shut out by it,
but no new period is given either, and it is logged so that staff see it.

**D17. Stripe refuses to end the subscription that holds the debt later** (ruled on 30 December, 20:07 UTC). After a cancellation an `unpaid` subscription beside it is set to end after the last paid day (S03). When Stripe refuses that, the old debt and its end do not stay as they were unnoticed:
staff see a line in their list of alerts, and the daily job tries again, idempotent, until it is done, taken back or over. The debt stays owed and access is what D3 says. What the real Stripe does is on the release list: build sessions make no calls to it.

**D18. An end that we set on the older subscription fits what comes after it** (ruled on 31 December, after the ten steps were read together). U is the older `unpaid` subscription with the debt.
(a) An end that we set on U stands only while everything that runs is cancelled to a day before it. When the workspace goes on (another plan bought, the end of the running one taken back at Stripe, a later last day), U's end is taken back, or set anew after the new last day. The debt stays owed until it is paid (D11, D17), and "Chain F repairs 24" holds: with one still `unpaid`, both must be settled. An end that staff set is never touched.
(b) Who pays the debt after the last paid day and before U's end has the 14 days of D2 and D6, or the paid period if that is longer, in every order of the events.
(c) Left as it is: who buys again after U has ended is open, as repairs 24 decided for every ended subscription. The page tells the customer before buying that an older invoice has to be paid too (S05).

**D19. A closed workspace is kept from its last paid day too** (ruled on 31 December, after the review of S04a). R5 says "from the last paid day or the
closing, whichever is later"; the table of D7 counted a closed one from `closed_at` alone, so who had 200 paid days left when he was closed could be deleted
before the day he had been told. R5 stands. For a workspace of status `closed`, `delete_at` and `keep_until` count `keep_days` from the greatest of
`gone_at`, the last paid day (`last_day`) and the dated open-until day (`open_until` of `platform.subscription_end`; an infinite one gives none), both also when
they are still to come. `gone_at` itself stays as D7 has it (`closed_at`, never before the floor): D14 pays advertising money back from it, and every
comparison of the deletion (Z6) takes it. Nothing here opens or shuts anybody. An unpaid trial keeps its 30 days, from its closing. Built in S04a, migration 5996.
Two exact points, ruled after it was built: the end of a subscription for whose period nobody paid is no paid day when it comes after the closing (the
deletion itself cancels such a one first, and would else put itself off by 90 days); what its last invoice paid still counts. And staff who take back a
date of their own that has passed also take back the days it gave a closed workspace: never fewer than `keep_days` from the closing and the last paid day.
A closed workspace whose subscription still runs at Stripe is paid for with each period and so never due. Since chain E's repairs 18, which are joined with this track, the closing itself ends the subscription with its paid period; S04b has only the workspaces that were closed before that.

## What the spec had wrong

1. "The last rule of `billing_state` (migrations 0641, 0645)": the body is 0641 alone; 0645 only marks it STABLE (`0645_billing_races.sql:27`).
2. "By the one stored state that all of them read": nobody but the sweep and the notices reads a stored state; the rest call
   `billing_state` (`middleware/runtime.ts:56`, `packages/jobs/src/run.ts:390`). R1 now says "computed".
3. Readers: `billing/events.ts` names `billing_state` only in comments (107, 278, 487), `middleware/tenant-state.ts` and `context.ts` only
   pass it on, `procedures/billing.ts` reads the cached runtime. Missing were `middleware/allowance.ts:114`, `jobs/intake-run.ts:43`,
   `provision.ts:216`, `share/send.ts:192`, `packages/jobs/src/{run.ts:390,schedules.ts:189}`, `procedures/tenant-config.ts:64`, and in
   SQL `0670_billing_meter.sql:144,444,568`, `3110_regions.sql:194`, `5989_closed_workspace.sql:39`.
4. Not said: an ended workspace would never be stored as shut or told: `billing_advance` (`0644_billing_notices.sql:70-73`) and
   `billing_notices_claim_region` (3110) only look at workspaces that are not stored `active`, owe, or are in a trial.
5. "30 days: `DEFAULT_CLOSED_KEEP_DAYS`": it stands in more places: the column default and its check (`1130_lifecycle_ops.sql:43`),
   `MIN_CLOSED_KEEP_DAYS` (`procedures/lifecycle.ts:62`), the row `setRetention` writes (`procedures/lifecycle.ts:163-180`), the staff text
   (`packages/i18n/locales/en.json:3154`), the staff contract (`contract.ts:1885, 2003`), RUNBOOK 86, 117-119, 4490, 4494, 4529, 4537. And
   `docs/HUMAN_TODO.md:1279` (12.T11F-2) tells staff to delete by hand after 30 days: from now on from the day "Kept until" of the staff
   page on (A5). An ended workspace that is only shut does not stand under `tenants.list` with status `closed`
   (`packages/server-admin/src/procedures/tenants.ts:140`): who looks through that list does not see it; the RUNBOOK query lists it.
6. "The notice before the deletion" holds no number: it names the operation's day (`lifecycle/notice.ts:202`), so it follows by itself.
7. R5 named REQUIREMENTS section 7; the trial's rule is in section 9 (`docs/REQUIREMENTS.md:146`); section 7 is "ERP foundations".
8. "Deleted by the lifecycle that exists": it takes only `status = 'closed'` (`lifecycle/auto.ts:121`, `delete.ts:915`, `notice.ts:146`) and
   only with the workspace's own key `lifecycle.auto_delete`.
9. "The export of the data that a closed account has today": the customer has none (`contract.ts:384` is staff's; `runtime.ts:62`).
10. "Taking the cancellation back is one press": there is neither a cancel nor a resume in the app (`contract/billing.ts`, the object `billing`;
    `en.json:1884-1885`); the payment service's page has cancelling off (`docs/HUMAN_TODO.md:396`).
11. "A cancellation to a day other than the period's end reads as paid": right, and the cause is that `auth_subscription_save` refuses the
    column `cancel_at`, which exists (`0642_billing_offers.sql:188-196`, `0005_billing.sql:20`).
12. "The day comes from Stripe's own end": staff's page takes `canceled_at` where `ended_at` is null
    (`packages/server-admin/src/auth/subscription-end.ts:30`), the day the cancellation was asked for.
13. Not said: the same hole is open for a trial with a card cancelled before the first charge (`docs/OPEN_QUESTIONS.md:244`).
14. "`clock-model.test.ts` learns the new state": that model holds the debt clock only and no state of the workspace
    (`packages/server/test/billing/clock-model.test.ts:1-9`). Its table stays whole and unchanged; the new rule gets a model of its own (S01a).
15. The hand-over's `packages/server-admin/test/**/subscription-end.test.ts` asserts today's fault (an ended workspace is `active`): it and
    `packages/server/test/billing/subscription-end.test.ts` change with the rule, by name, in S01a.
16. A finding of the plan's review that does not hold (A10): the website chat does refuse a shut workspace. Both callers of `loadChannel`
    pass `inbox_route_find` (`packages/server/src/inbox/widget/service.ts:305-309, 400-402`), which leaves out stage `shut` (3610:35). Workflow
    hooks end in `startRun`, which refuses `shut` (`workflows/runs.ts:424-426`); a new payment page of a tenant's customers is refused
    (`tenant-payments/prepare.ts:287`), one that was started may be finished, on purpose (Q45.909). Only SCIM reads no stage
    (`routes/scim.ts:122-131`): it goes on as in a debt today, so that somebody who left loses access. No code changes; tests prove all four.
17. Not said: every new column of `tenant_billing` and `tenant_overrides` needs an entry in the customer's archive, or a reason why it is left
    out (`packages/server-admin/src/lifecycle/export.ts:195-219`).

## Rules

- Migrations are additive, platform numbers 5990 to 5999 (TUI08 has 5980 to 5989). Looked at on 30 December 2026: no other branch changes
  `billing_state` or `billing_advance` or uses 599x; S01a and S01b look again before they write.
- Events of Stripe keep every rule of the closed money review of TUI08: an end told late, twice or out of order never shuts a workspace
  that runs on another subscription. `clock-model.test.ts` stays whole.
- No new settings table, no new block, no new tenant table (`platform.billing_end_checks`, D9, names no tenant); existing pages and texts are extended. Nothing is charged for real and no live
  key is used. `lifecycle.auto_delete` is switched on for nobody.
- Acceptance: the walk of a customer who cancels, uses the last day, is shut the next, buys again and finds everything, and one who does
  not and is deleted after 90 days with one notice; in the browser and at the database, with the clock moved by the tests' own means.

## Size

Eighteen steps. Added on 30 December: S02c (D13 and D15 in the database), S02d and S02e (the rulings on them), S02f (D16), S03a (D17), S03b (D18), S04c (D14, advertising money). S01a the rule in the database, S01b the sweep and the notices in the database, S02a what Stripe says (events, asking), S02b what
the customer is told, S03 what the customer presses. S04a the ninety days and staff's procedures, S05 the customer's pages, S06 staff's page,
S04b the deletion's line (after the pages, so that nothing waits for it), S07 the two walks with the repairs they ask for, S08 KPIs, documents
and the release list. Each has a review of its own. Four whole runs, all on GitHub: S01a, S01b | S02a, S02c, S02b, S02d, S02e, S03, S02f, S03a | S03b, S04a, S05, S06, S04c, S04b |
S07, S08, the last one after the closing merge of main (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`).

## For the owner

One question. Nothing waits for it.

1. **Should customers download all their data themselves after they cancelled?** Today only our staff can make that copy. Suggestion: not
   yet; the page says "write to us and we send you your data", and we build a download button when customers begin to ask. Until you say
   otherwise: staff send it on request.

Three things decided for you on the safe side, to change with one word:
- a customer who tried the app with a card and cancelled before the first payment is treated like one who paid (his data is kept 90 days, not 30);
- workspaces that were cancelled before this update stay open until they got an e-mail and 14 more days have passed;
- a customer who pays an old bill after his subscription is over can use the workspace again for 14 days; after that he needs a new
  subscription. We tell him so before he pays.
