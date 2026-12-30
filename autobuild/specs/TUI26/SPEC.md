# Spec of track TUI26: a cancelled workspace ends on its last paid day and is kept 90 days

Part 59, after TUI08 (pull request 232). It builds two answers of the owner of 26 December 2026 that TUI08 left out:

- **C6-1** (board order 974), the customer cancels properly: "B but we might offer a version of the app that is very
  limited for free". B was: "close at period end: access stops completely on the last paid day, no read-only time".
- **Order 976**: how long the data of a cancelled and closed workspace is kept: "90 days". The older rule of 30 days for a
  closed account (`docs/REQUIREMENTS.md`, section 9) gives way for it; invoices keep their legal period.

Branch `claude/final-build-tui26`, started from TUI08's head before it is in `main`; the track itself lands after 232.
This is money and access to a workspace: the required independent review (`autobuild/COORDINATION.md`, section 13) reads
the whole change before the merge; the chain session starts it. The spec was checked against the code at ede7e60d2 on
30 December 2026: section "What the spec had wrong" lists each correction with its proof, "Decisions" (D1 to D12) says how
each requirement is built, "For the owner" holds the one question that only he can answer.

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
  workspace with posted invoices is never deleted by itself at all; staff do it. So every text says "kept until <day>, after that it can be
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

**D2. "Ended because cancelled"** is: at least one subscription row that ever began (status not `incomplete`, `incomplete_expired`), every
such row `canceled`, none current (`active`, `trialing`, `past_due`), none `unpaid` or `paused`, and no debt clock running. Why Stripe
cancelled does not matter: whoever still owes falls under the debt's rule before this one. Its last paid day is, over all rows, the
greatest of `coalesce(ended_at, cancel_at)` and `period_end`. While a subscription still runs, the planned last day is the greater of
`cancel_at` and `period_end`, or `period_end` alone with `cancel_at_period_end`:
- cancelled to the period's end: that end. To another day: that day, never before the period that was paid (`cancel_at` is stored, D9).
- cancelled at once by staff at Stripe: the rest of what was paid stays open. A refund does not shorten it by itself: staff who refunded
  close the workspace by hand. Known limit: in such a rest the seats have no upper limit, as today after any end.
- ended by Stripe for non-payment: the debt clock runs, so the debt's stages hold. When the debt is paid later, the workspace is open to
  the end of the period that payment was for, then shut; a new subscription is bought on `/billing`.
- `ended_at` and `cancel_at` null: `period_end` counts. All null: no day is known, so it stays open and stands on the release's list and staff's page.
- `canceled_at` is never used: it says when the cancellation was asked for.
- a trial with a card cancelled before its first charge ends on the trial's last day and is then shut (C6-1 asked about it by name).

**D3. Order of the rules** in `billing_state`: (1) status `closed`; (2) a debt (`past_due_since`); (3) a card-less trial that never
subscribed; (4) a current subscription, trialing or paid; (5) NEW: ended because cancelled: `active`/`ok` until the open-until day, then
`shut`; (6) else `active`/`ok` (staff's own, free, billed outside Stripe). Open until = the greatest of the last paid day, the hold of D6
and staff's `shut_until` and `grace_until`. So staff give a later end with `overrides.setStage`, the right `billing.override` and its audit
row. The triggers of 5985 clear those dates only when a debt clock starts or stops, which is right here too: a paid debt ends them, and a
date in the past does nothing to a later end.

**D4. The moment.** The database's `now()` reaches the open-until day. A server that has the workspace in its 30 s cache serves it up to
30 s longer; accepted. A new purchase opens at once in the process that took the event (`noteBillingChange`) and within 30 s elsewhere.
During the deploy the migration runs first: an old server then shuts an ended workspace correctly, only its page speaks of a payment; it
does not know the new notice kinds, leaves them, and the new server claims them again after an hour.

**D5. The event of the end comes late or never.** Nobody is shut on our clock alone. While a row reads current it is open, whatever dates
it carries. When its stored end (`cancel_at`, or `cancel_at_period_end` with `period_end`) has passed by 10 minutes, the ten-minute sweep
asks Stripe for that subscription and saves the answer the way events do (`tokenOf`, `keepSubscription`: never over a newer state).
Confirmed ended: shut from the stored day. Still running at Stripe: the row is corrected and stays open. No answer: it stays open, is
asked again at the next sweep, and is reported to us once a day. A row WITHOUT a stored end whose period has passed is only a missing
renewal event: never shut, never asked here. Late, doubled and out-of-order events keep 5983 and `events.ts` as they are.

**D6. R7, who ended or cancelled before this lands.** `platform.tenant_billing` gets two columns, `end_hold_for` (the last paid day it
belongs to) and `end_hold_until`. The migration, in the same transaction as the new rule, sets `end_hold_until = 'infinity'` for every
workspace that is ended at that moment, and `greatest(end, now() + 14 days)` for every one already cancelled to a day to come. `infinity`
becomes a date only through `platform_api.billing_end_told`, called after the notice `ending` was really sent: 14 days after the sending,
never less. Nobody to mail, or three failed sends: it stays open and stands on the list. The hold counts only for an end up to
`end_hold_for`, so it needs no clearing and never prolongs a later cancellation. RUNBOOK gets the query that lists them, run before and
after the release; staff who want one of them kept open give it a date (D3), before or after.

**D7. One function says who is gone and until when: `platform_api.workspace_end(tenant)`** (one row; both servers and the lifecycle read
it, nobody computes it again): `ends_at` (the planned last day while a current subscription is cancelled), `ended_at` (D2), `open_until`
and `held` (true for `infinity`), `gone_at` (`closed_at` of a closed workspace; the day access ended of a shut, ended one; else null),
`keep_days`, `delete_at` = `gone_at` + `keep_days`. **The value 90 stands in it, once**, beside 30 for the one exception: a card-less trial
that never subscribed. Effective days = the greater of that and `tenant_retention.closed_keep_days`: 60 or 400 that somebody chose
stays or wins, and a stored 30, which `setRetention` also writes when staff change only the audit years, no longer shortens anything.
`setRetention` refuses less than the workspace's base. A workspace staff made that never paid and is closed: 90 too, the safer side of
"gives way for it". Counting from `gone_at` is never earlier than "the last paid day or the closing, whichever is later".

**D8. From shut to deleted.** All of it only where `lifecycle.auto_delete` is on for the workspace.
1. The hourly part queues the deletion 7 days before `delete_at` for a gone workspace, closed or shut. The one notice goes out then, with a
   text of its own for a shut one: the day, and that buying again on `/billing` keeps everything.
2. `check`, `retain` and `documents` run while it is still shut. For a shut one `check` cancels nothing at Stripe: every subscription is
   over by definition, and one that is not was just bought. Bought meanwhile: `gone_at` is null, the deletion ends `not_closed`.
3. Before the line the runner reads the workspace's stored Checkout session at Stripe. Open: it is expired there. Paid, or a first payment
   under way (`incomplete`), or no answer: the deletion waits an hour. So a payment page, which lives up to 70 minutes, cannot be paid
   into a deletion.
4. The line (`beginRemoval`), one transaction under the tenant's lock: still gone since the same day, and the stored session is still the
   one just expired; then `status = 'closed'`, `closed_at = gone_at` and the mark. From here `billing_checkout_store` refuses a closed
   workspace, so no new address leaves the server.
5. Whatever takes the mark back (a posted document, an open refund, a changed kept row) also sets the workspace back to `active` in the
   same transaction, if this deletion had closed it: `/billing` works again.
A deletion that already waits: its day only moves later. It ends `extended` and is made and announced anew before the new day, exactly
as after `lifecycle.setRetention` today. One that is past its line goes on. Staff's `tenants.delete` stays as it is: a shut workspace is
closed by staff first, which starts its days anew.

**D9. What is changed in the parts that passed the money review.** `events.ts`: one field more in `subscriptionFields` (`cancelAt`) and the
comments at 260-266 and 488. `auth_subscription_save` gets a new body in 5990 that also takes `cancel_at`, "named: written; not named:
kept", as it does for the trial's dates; so an old server never erases it. 5980 to 5989 are not edited; `billing_checkout_store` gets a new
body in 5992 (D8.4). `billing_advance` and both claim functions get new bodies in 5991, because their candidate filters skip a workspace
stored as `active`. `billing_state` keeps its columns and stays STABLE; it is `create or replace`.

**D10. Who is told what, and when.** Mail goes to the billing user, else to the admins, as every billing notice.

| When | Kind | What it says |
| --- | --- | --- |
| a paid subscription is cancelled (within 10 minutes) | `ending` (new), once per last day | the last day, that access then stops, how long the data is kept, how to take it back |
| a trial with a card is cancelled | `trial_ending`, as today | its text for a cancelled trial also says the two last points |
| ended before the release (D6) | `ending`, key `...:held` | the subscription is over; the workspace is open until <day, 14 days on> |
| access ended | `ended` (new) | ended, not "no payment was received"; data kept until <day>; buy again or ask for the data |
| 7 days before a queued deletion | the lifecycle's notice, as today | the day, and that buying again keeps everything |

**D11. Cancelling and taking it back (R3).** Two new procedures, `billing.cancel` and `billing.resume`: feature `core` like
`billing.checkout`, because leaving must not depend on a plan's feature; lock-exempt; only the billing user signed in himself (no support
session, not the assistant). `cancel` takes the last day the customer read and refuses when it is another one by now; it sets the end of
the period at Stripe, for every current subscription of the workspace, and never ends anything at once. `resume` clears whichever of
Stripe's two fields is set. Both save Stripe's answer like `billing.change` does and write the audit row with `commitChange`. Debts stay
owed. The payment service's own page keeps cancelling switched off (`docs/HUMAN_TODO.md:394`).

**D12. R8.** The one place is rule (5) of `billing_state`. No TypeScript decides what an ended workspace falls to; pages show the stage.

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
   (`packages/i18n/locales/en.json:3154`), the staff contract (`contract.ts:1885, 2003`), RUNBOOK 86, 117-119, 4490, 4494, 4529, 4537.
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
    (`packages/server/test/billing/clock-model.test.ts:1-9`). Its table stays whole and unchanged; the new rule gets a model of its own (S01).
15. The hand-over's `packages/server-admin/test/**/subscription-end.test.ts` asserts today's fault (an ended workspace is `active`): it and
    `packages/server/test/billing/subscription-end.test.ts` change with the rule, by name, in S01.

## Rules

- Migrations are additive, platform numbers 5990 to 5999 (TUI08 has 5980 to 5989). Looked at on 30 December 2026: no other branch changes
  `billing_state` or `billing_advance` or uses 599x; S01 looks again before it writes.
- Events of Stripe keep every rule of the closed money review of TUI08: an end told late, twice or out of order never shuts a workspace
  that runs on another subscription. `clock-model.test.ts` stays whole.
- No new settings table, no new block, no new tenant table; existing pages and texts are extended. Nothing is charged for real and no live
  key is used. `lifecycle.auto_delete` is switched on for nobody.
- Acceptance: the walk of a customer who cancels, uses the last day, is shut the next, buys again and finds everything, and one who does
  not and is deleted after 90 days with one notice; in the browser and at the database, with the clock moved by the tests' own means.

## Size

Seven steps, not five: the money rule in the database stands alone for its review (S01), and the server's part is cut into what runs by
itself (S02) and what the customer presses (S03). S04 the 90 days and the deletion, S05 the customer's pages, S06 staff's page, S07
acceptance and documents.

## For the owner

One question. Nothing waits for it.

1. **Should customers download all their data themselves after they cancelled?** Today only our staff can make that copy. Suggestion: not
   yet; the page says "write to us and we send you your data", and we build a download button when customers begin to ask. Until you say
   otherwise: staff send it on request.

Two things decided for you on the safe side, to change with one word: a customer who tried the app with a card and cancelled before the
first payment is treated like one who paid (his data is kept 90 days, not 30); and workspaces that were cancelled before this update stay
open until they got an e-mail and 14 more days have passed.
