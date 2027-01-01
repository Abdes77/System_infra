# Review of TUI26S02e

Frozen file changed by the step: `docs/contracts/tenancy.md` (rows `workspace_end` and `billing_end_hold`). **Judgement: right, left as it is.** I read both rows against the SQL of migration 5990. `cancelled` is true only by a mark that the end was asked for, but for a subscription that ended before 5990. A period counts as paid whether the payment is heard of before the end or after it. A debt that begins with the end or later opens a workspace whose subscription Stripe had given up. All three are what the functions do and what D15 as ruled asks for. One detail is not in the text and makes no sentence untrue: a period that began after the payment does not count. Hash and record line agree (`frozen.mjs`: 54 files match).

No fault found that needs a change of the migration. I added one test and changed nothing else.

## Added

`packages/db/test/platform/ended-cancelled.test.ts`: "a mail that failed, or that of an earlier debt handed over late, named no day for this one". Nothing covered a mail of a debt that was paid, handed over only when the next debt runs. It passed at once: the code was right.

## What was asked

**Days without end.** Not found.
- About 1,500 random stories (one or two subscriptions, with and without an older one; `unpaid`, `paused`, `past_due`, `active`, ends told again, payments, mails sent and lapsed) held four rules: nobody is shut in the moment of an event unless a mail named a day, a day that was mailed is never shortened, an end told again moves nothing, and the first payment of a workspace that is over opens it for at least 14 days.
- Given up, ended, and the older state written over the end: `unpaid` gives no second start. `active` written over an end does, 14 days each time, since it reads as paid. No server can do it: `billing_subscription_save` (5981) answers `ended` for a row that is over. Left; keeping the old note there could shut somebody whose row was ended by mistake.
- A payment that settles nothing: as the review of S02d left it, one stretch for each paid invoice.

**A period nobody paid for (`paid_at`).** Two ways remain. Both follow from what the server tells the database, which is neither the invoice nor the subscription, and both exist after the end too:
- an older or smaller invoice is paid while a yearly subscription is `unpaid`: when Stripe ends it, the whole year counts;
- two are left behind and one is paid: the period of the other counts as well (tried: open for 300 days by the unpaid one).

I left them. The database cannot tell them apart from a real payment, and being strict would shut a payer. The repair is in `packages/server/src/billing/events.ts`, which this step may not touch. Advertising money never reaches the clock (`onFundsEvent` takes its events first, and an invoice without a subscription is left out). A refund changes no note, as before the step.

**A payer shut earlier, and who asked for the end.** About 2,000 more stories ran against the bodies of before and of now.
- Harder stage: 3 stories. All are the case the builder names: the paid period counts now, a further payment then fails, and the debt's own 14 days begin. None was shut earlier.
- Earlier day: 2 stories, both a second payment after the first had already opened the workspace. Before, the first one opened nothing or was not noticed; now it does, and the second adds nothing.
- Asked for the end and open longer: 3 stories, each only to the end of a period he had paid for.
- The hold that survives the second of two ends writes no new day; it only stays the hold it was.

**The trigger on `platform.billing_notices`.** Read against every writer of that table.
- It fires only for what `billing_end_told` inserts. The claim inserts `ending` without `sent_at`; the notices it stores as sent are reminders of debts and trials. Restore keeps the live rows and inserts none.
- A failed mail never reaches it. A repeated claim whose day no longer stands lapses without a mail; one whose day stands names the same day again.
- A day mailed for an earlier debt does not count: `billing_end_told` inserts only when the day it named is the day that stands. The same UTC day would count, and is then the very day he was told.
- Locks: workspace, billing row, note, then the notice. Whoever holds a notice or a note while waiting for nothing else closes no ring. This is from reading; I ran no load test.

**`billing_end_hold` and a subscription that ended before 5990.** The hold is written only while a clock runs, and the server calls it only when Stripe shows nothing owed; a second call finds no debt. Only a save, a clock on a subscription that can go on, and the questions about running ones insert notes, so one that ended before 5990 stays without a note and its day in `ended_at` decides.

**The changed older tests** are not bent. Each expectation I read moved from the first day, or from none, to 14 days from the end, where no mail had been sent; two cases now send that mail and expect the same as before. `cancelled` false after a debt was paid is the ruling. The model of `ended-workspace.test.ts` learned the notes, and `analyze` there changes speed only.

## For the track session

- The two ways above in which `paid_at` counts too much: a later step could hand the database the subscription of the paid invoice.
- A database `erp_ended_1798653121_fd5045e7` is left from a test run of mine that I stopped. I dropped no database, as told; the test helper removes old ones.

## Checks

On the reviewed tree, each with exit 0:

- `pnpm test packages/db/test/platform packages/db/test/contract`: 38 files, 2171 passed
- `pnpm test packages/server/test/billing` with the two isolation files and `subscription-end.test.ts`: 52 files, 2162 passed
- `node tools/checks/frozen.mjs`; `verify.mjs --only typecheck`, `--only lint`, `--only check`

`frozen.mjs --reviewed` needs this file, so it is left to the gate. No whole `pnpm verify`, as the gate note says. Migration 5990 is unchanged, so no local database was made anew. The step changed no protected path and neither did I. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. `autobuild/state.json` was already changed when I began; not mine. My two scratch test files are removed.
