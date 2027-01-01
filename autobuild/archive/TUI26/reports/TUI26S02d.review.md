# Review of TUI26S02d

Frozen file changed by the step: `docs/contracts/tenancy.md` (rows `workspace_end` and `billing_end_hold`). **Judgement: right, with one sentence corrected by this review.** The sentence on `cancelled` said that a subscription given up while `unpaid`, or ended without being asked for, never counts as cancelled. After a debt is paid behind the end the function answers true, as the unchanged cases of S02c want. The sentence now says so. The new hash is in `tools/contract-frozen.json` and the record line stands at the end of `docs/DECISIONS.md`. The row `billing_end_hold` agrees with the SQL.

I found no order, repeat or loss of events that shuts a customer who pays. One end that was asked for got days it should not; repaired.

## Found and changed

1. **Medium: a customer who cancelled got 14 days more by paying his last invoice.** Subscription A is given up and left behind, B is bought, B is cancelled to its period's end and ends: shut, as asked. When B's last invoice was then paid (one for use, say), `billing_clock_save` found the old note of A, took the payment for A's debt and opened the workspace for 14 days. Before the step it stayed shut; I ran both bodies side by side. Now a noted debt counts there only when no end that was asked for came after it. Changed: that condition in migration 5990.
2. **Small: the sentence of `docs/contracts/tenancy.md`**, see above.
3. **Tests added** to `packages/db/test/platform/ended-cancelled.test.ts`: the case of 1, over `unpaid`, `paused` and `canceled` and both marks, with the opposite case (given up after an old end that was asked for: the payment opens it); and a payment that does not settle the debt.

Three lines were added at the end of `docs/DECISIONS.md`.

## What was asked

**The 14 days again and again.** Without a payment never: `unpaid`, `paused` and `past_due` in any order keep the first day. A payment that does not settle the debt:
- beside an older ended subscription it gives 14 days from the payment, each time an invoice is paid; `unpaid` again adds none;
- alone, the workspace is open anyway while `unpaid`; the days come once, with the end, counted from the first `unpaid` heard after the payment, or from the end when none was.

I left this. While no clock runs the server hands the database no invoice, so it cannot tell a payment that settles from one that does not. Being strict would shut somebody who paid and whose `active` is late. Each such stretch costs a paid invoice. An invoice over nothing counts as paid there too.

**Shut earlier than before the step.** I ran random stories of events against the bodies of before and of now: 700 before the repair, with a weak generator, and 1,000 after it. After the repair 6 stories were at a harder stage at some point. Two are the rule that a payment leaves nothing of the hold (ended as asked after `active`; one with a clock that began on the last day). Three are the rule that given up twice without a payment counts from the first day: beside an old subscription, `unpaid`, `past_due` for weeks, `unpaid` again shuts at once. In the sixth the paid period now counts, so a later debt decides; it is still open.

**Ends that were asked for, and the mark each leaves**

| Path | Mark | Days it should not get |
| --- | --- | --- |
| Our app or Stripe, to the period's end or to a date | `cancel_at_period_end` or `cancel_at` | none |
| At once in Stripe's portal (switched off there, `docs/HUMAN_TODO.md`) or by staff at Stripe | neither; only `cancellation_details.reason`, which the server does not pass on | up to 14, when less of the period is left; `cancelled` is then false |
| The same, but the event with the mark was lost and that of the end has none | only an older `canceled_at`, which D2 forbids to use | up to 14; nobody had told him a day |
| `cancelDuplicate` in `events.ts` (second checkout, an old one paid late) | neither | none: it cancels only while another one is current at Stripe |
| `ask-end.ts`: an end our row did not hold | as Stripe says it | 14 by D5, as before the step |
| `ask-end.ts` and `events.ts`: Stripe no longer has the subscription (`endMissing`) | what our row held | 14 when the row held none; by the sweep as before, by an event new |
| `checkout.ts` | cancels no subscription | none |
| Staff in our app: only the deletion of a workspace (`lifecycle/delete.ts`) | neither | the hold is written, but the workspace is closed; it would show only if the workspace is opened again |

**`billing_clock_save`.** Compared line by line with 5981, the last body before it. The same rows are locked in the same order, the refusal when the clock moved, the call of `billing_set_past_due`, the time written and the grants are the same. Only the block for a stop without a running clock is new. The one caller in the server is `changeClock`, which stops a clock that does not run only for `invoice.paid`. No migration after 5990 has a body of it, 5991 and 5992 included.

**Locks.** Read against 0645, 0670, 5980 to 5992, 4100, 4106, 4172, 4173 and `tenant-lock.ts`. All that wait for both take the workspace before the subscription and the billing row. Of the TADY files only 4100 and 4173 (`ads_alarm_note`) take the workspace's row, after a row of their own that no billing function wants. `billing_advance` skips locked rows. A clock that starts writes its note after the lock of the AI meter; whoever holds that note wants no meter unless he holds the workspace too, so there is no ring.

**The deadlock with `billing_ends_to_check`** needs a call that holds one note and waits for a second, so a limit above 1. The only caller, `askAboutEnds`, asks with 1, each call in a transaction of its own. The server cannot meet it today. This is from reading; I did not repeat the builder's load run.

**The changed older tests** are not bent.
- `ended-before-release.test.ts`: the ends without any mark now say 14 days, which D15 as ruled asks for, and two cases with a mark were added that still say "shut on its day". One case, "the pass is done, with the time of a cancellation", holds a `canceled_at` nine days old, so its customer probably did ask. D2 forbids using that column and nobody had told him a day, so 14 days is the safe side.
- `ended-sweep.test.ts` of `packages/db`: its end now carries a mark, because the case is about one that was asked for; what it expects is the same.
- `ended-workspace.test.ts`: only its model learned the notes.

## Seen and left

- **For the track session: a year paid behind the end, told in the wrong order.** The row says `unpaid`, Stripe ends it, the customer pays; when `invoice.paid` is told before the end he has 14 days, in the right order the whole paid period. Before the step he had none in either order. It needs a note of its own.
- **After a debt is paid behind the end `cancelled` is true**, so that customer's website goes offline after his 14 days with every choice of staff. The cases of S02c say so and the brief keeps them; D13 as ruled reads the other way.
- An end more than 14 days after `unpaid` shuts with only the mail "access ended": not judged here, as told.

## Local databases

5990 was edited, so `erp_test`, `erp_multi_*` and `erp_moved_*` were dropped and made anew with `dropDatabase` and `node tools/db/ensure.mjs`. `erp_dev` and `erp_test_platform` were left alone and need to be made anew before `pnpm dev:stack` and `pnpm test:split`.

## Checks

On the reviewed tree, each with exit 0:

- `pnpm test packages/db/test/platform packages/db/test/contract`: 38 files, 2153 passed, `ended-cost.test.ts` unchanged among them
- `pnpm test packages/server/test/billing` with the two isolation files and `subscription-end.test.ts`: 52 files, 2157 passed
- `node tools/checks/frozen.mjs`; `verify.mjs --only typecheck`, `--only lint`, `--only check`

`frozen.mjs --reviewed` needs this file, so it is left to the gate. No whole `pnpm verify`, as the gate note says. Neither the step nor this review changed a protected path. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. `autobuild/state.json` was already changed when I began; not mine.
