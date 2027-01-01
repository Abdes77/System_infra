# Review of TUI26S02a

Frozen files changed: none, by the step or by this review.

I found no way in which a missed, late, repeated or reordered event shuts a workspace whose subscription runs and is paid. Three faults in the new `packages/server/src/billing/ask-end.ts` took the 14 days from somebody who had been told nothing, or could. All three are repaired, with tests in `packages/server/test/billing/ended-sweep.test.ts`. `events.ts` is not changed by the review.

## Found and changed

1. **Medium: the 14 days for an end still to come were lost when that end moved.** The asking found "cancelled to a day three days from now" and set the hold for exactly that day. A hold counts only for ends up to its day. When the end was then moved one day later, the workspace's last open day went from 13 January back to 3 January (seen in the failing test). The same follows when Stripe ends the subscription moments after the day it named; the documentation does not say that it never does. The hold is now asked for up to its own day, as migration 5990 did for the ends it knew. The number 14 stays in SQL only. Price: who takes that cancellation back and cancels anew within those 14 days keeps them.
2. **Medium: shut at once by an old day.** Our row says active, Stripe says `unpaid` or `paused`, no debt clock runs (its events were lost), and the workspace has an older subscription that ended. The asking saved `unpaid` without a hold, and the workspace was shut in that moment by the day of the old one. Shown by a test that failed. It gets the hold now, measured from now.
3. **Small: the pass could lose an end for good after one short failure.** The first row of a page was passed over at its first failure, on the assumption that it had failed before. But a run that stops at its 20 questions stops just before a row that lacks its end, so that row is the first of the next page. One failed save of our own database, and its end was never stored. Found by reading; the new test covers the repaired behaviour. The cursor now names the row that failed once (`<place> again:<subscription id>`), and only a second failure passes it over, with the report.
4. **Comment only:** `tools/stripe-mock/server.mjs` said that Stripe's pages do not say that `cancel_at_period_end=true` also shows `cancel_at`. They do, for classic billing mode; the page is named now.

One assertion of the step's own new test changed with 3: the place after a first failure is now `<id> again:<failed id>`, before it was `<id>`. Three lines `- TUI26S02a, review: ...` stand at the end of `docs/DECISIONS.md`.

## The two changes I was asked to judge

- `clock-model.test.ts`: only `World.deps()` has three more functions, 6 lines added and none removed. `billing_current_subscriptions` answers the model's rows in the three statuses of migration 5987. The other two do nothing, which is right for a model without holds. No assertion is weaker.
- `packages/db/test/platform/ended-cost.test.ts`, `collate "C"`: only the order of the three names is fixed, the expected list is the same. Right.

## Tried without a finding

- **Events:** the payment before the event of the end, `payment_failed` and `subscription.deleted` after the payment, each twice; an event while the sweep reads. The save names the state it was read from, so the older answer is refused.
- **Stripe silent:** no answer, a refused key, a server error or a limit ends the asking of the run; the row stays as it is, so open. "Not found" ends a row only when the same key finds its customer.
- **Two runs at once:** a second hold is never shorter; the place of the pass is written only when nobody moved it, and each run writes only what it dealt with itself.
- **Death between hold and clock:** the clock still runs, the state does not change, the repeat does both again. Death between hold and save: a hold and a row that runs, asked about again.
- **Older tests:** `debt-settled` says four reads instead of three, each still bounded; `subscription-end` says what the brief changes.

## Seen and left

- When Stripe's list answers but the one subscription at the pass's place gets no answer in every run, the pass stays there and this is only logged. While it stays, ends that come by events get the hold: open, not shut.
- By the event path, a lost `payment_failed` followed by `customer.subscription.updated` with `unpaid` still shuts a workspace that has an older ended subscription, without a hold (D2 of the spec; `events.ts` is closed beyond D9). It owes money, but nobody told it. For the track session to decide.
- `holdSweep()` is known and not touched.

## What Stripe sends when a subscription ends

Stripe's pages, read on 30 December 2026. No key, so nothing was tried at Stripe.

| How it ended | `cancel_at_period_end` | `cancel_at` |
| --- | --- | --- |
| to the period's end | `true` stays. The object page: whether it "will (if `status=active`) or did (if `status=canceled`) cancel at the end of the current billing period" | Classic billing mode sets it to the period's end while the end is planned. Not settled: whether it is still there in the event of the end |
| to a date (also the portal in flexible billing mode, to the period's end) | `false` while planned, documented for that portal. Not settled for the event of the end | The date while planned. Not settled for the event of the end: the page only says "a date in the future" |
| after failed payments | Not settled: no page shows this event. The example of a cancellation at once has `false` | Not settled. The same example has `null` |

Sources: [the subscription object](https://docs.stripe.com/api/subscriptions/object), [classic and flexible billing mode](https://docs.stripe.com/billing/subscriptions/billing-mode/compare), [cancel subscriptions](https://docs.stripe.com/billing/subscriptions/cancel), [cancel at once](https://docs.stripe.com/api/subscriptions/cancel), [webhooks](https://docs.stripe.com/billing/subscriptions/webhooks).

**Does our row keep both marks?** Only as far as Stripe sends them, because every save writes what the event says:

- `cancel_at` is copied; when Stripe sends `null`, ours becomes `null`.
- `cancel_at_period_end` is true when Stripe says so, or when `cancel_at` equals the end of the seat item's period. So a subscription cancelled to a date can read `true` in our row while Stripe says `false`.
- When Stripe no longer has the subscription, our row keeps both as they were.

Access does not depend on it: once ended, the last paid day comes from `ended_at` and the period, and `cancel_at` counts only where `ended_at` is missing. A later step must not read from the two marks why a subscription ended: one that was set to end and then failed to pay may carry them too, which the documentation does not settle either.

## Checks

Run on the reviewed tree, each with exit 0:

- the two new test files, the nine billing files of the second check and `ended-cost.test.ts`: 12 files, 303 passed
- the other billing files, regions, fixed dates and the stand-in: 15 files, 232 passed
- `advance-notices.slow.test.ts` with `ERP_SLOW_TESTS=1`: 3 passed
- `node tools/checks/frozen.mjs --reviewed`; `verify.mjs --only typecheck`, `--only lint`, `--only check`

No whole `pnpm verify`, as the gate note says. `events-order.test.ts` and `events-again.test.ts` are unchanged. `autobuild/state.json` was already changed when I began; not mine.

## For later steps

- S08 (RUNBOOK): the cursor `billing.ends_pass` can also read `<place> again:<subscription id>`.
- S02b: no mail may rest on `cancel_at_period_end` or `cancel_at` of an ended row to say why it ended.
