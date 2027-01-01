STATUS: DONE

Verify: whole run of the group owed
Deploy: platform migration `5994_end_refused.sql`, in the same release as 5990 to 5993 and before the servers. It adds one table and eight functions (five that servers call) and changes no row. No online step, no variable. Before the release, one try in a Stripe test account (see "Does an `unpaid` subscription take `cancel_at`?").

`events.ts`: untouched. `packages/server/src/procedures/billing.ts`: untouched too, the press needed no other answer.

## What was built

- A cancellation is done and in the audit log before the older `unpaid` subscription is asked for. Its end is noted as a wish first (`platform.billing_end_wishes`). When Stripe refuses it or gives no answer, `billing.cancel` still answers as cancelled, and staff get the alert `billing_end_refused`.
- The last part of the billing sweep (`packages/server/src/billing/end-wish.ts`) asks again once a day. It reads the subscription first, has an idempotency key per try, and stays within the sweep's 20 questions and its time.
- A wish ends when the end is set, the cancellation is taken back, the debt is paid, that subscription is over, or another plan runs. The alert then closes itself.

## Does an `unpaid` subscription take `cancel_at`?

**No page of Stripe that I read says so.** Read on 31 December 2026: docs.stripe.com/billing/subscriptions/cancel, /billing/subscriptions/overview and /api/subscriptions/update. The nearest sentences:

- overview: "The actions you can take on a subscription depend on its status."
- overview: "You can cancel a subscription at any time, including at the end of a billing cycle or after a set number of billing cycles."
- cancel: "If you cancel the subscription for a date outside the current period, you can't disable the proration."

The last one matters. When the older one's own period does not reach past the last paid day, we send a day outside its period with `proration_behavior: none` (chosen in TUI26S03, not changed here). The real Stripe may refuse that, or make a proration. This step makes a refusal visible and repeats the request; it cannot make Stripe agree. Nobody has tried it against the real Stripe.

## Checks of the plan

| Check | Result |
|---|---|
| `test -s packages/server/test/billing/cancel.test.ts` | file is there |
| `pnpm test packages/server/test/billing packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/fleet packages/server-admin/test/trials tools/stripe-mock` | `Test Files 86 passed (86)`, `Tests 2773 passed (2773)`, exit 0 |
| `node tools/checks/frozen.mjs` | `frozen ok: 54 frozen files match the manifest` |
| `node tools/verify.mjs --only typecheck` | `verify: ok in 108.1 s` |
| `node tools/verify.mjs --only lint` | `verify: ok in 45.2 s` |
| `node tools/verify.mjs --only check` | `verify: ok in 116.3 s`, no other run beside it |
| also: `pnpm test packages/db/test/contract/client-role.test.ts packages/db/test/platform` | `Test Files 33 passed (33)`, `Tests 652 passed (652)` |

`pnpm verify` was not run, as the brief says. The line check of the whole run belongs to the track session.

## Done when

All in `packages/server/test/billing/end-refused.test.ts` (27 tests, part of the gate run above). An earlier version of that file (25 tests) was also run against the `cancel.ts` of before this step: 24 failed. The one that passed counts the calls of a workspace without a debt.

- **Every check passes:** the table above.
- **Refusing stand-in** (press answers cancelled, last paid day stands, one alert, tried the next day and again, then set, alert closed, one audit row): "the press is done, one alert, asked once a day, and then it is set once and on record once".
- **Silent at the press, then answering, no second end:** three tests under "Stripe gives no answer" (it did nothing; it did it without an event; it did it with its event).
- **Taken back, paid, or ended by Stripe between two tries:** "it is wished no more between two tries". No request after it, alert closed. Also: paid or over at Stripe without an event, workspace deleted, another plan bought.
- **Two runs at once, a run beside a press:** "two runs: it is set once, on record once" and "a run beside a press" (three times). Also taking back while a request is under way, both ways round.
- **The job dies after Stripe did the work:** two tests, "the run dies after Stripe did it, before our row says it" and "... before the wish is gone".
- **A workspace without such a debt asks nothing more:** "without such a debt: no question more, no wish, no alert". The same counts hold with the old `cancel.ts` (2 reads and 1 request per press, 0 in the sweep).
- **Many wishes keep the budget:** "many of them: 20 requests a run, ..." (25 wishes due, 20 questions a run at most, late ends of others first, nothing begun under 13 s) and "a Stripe that hangs: one question, and the run ends in its time".
- **The debt stays owed, and `billing.status` names it:** `isOwed` in these tests (debt clock, stage `shut`, `pastDueSince`), also after both subscriptions ended.
- **Closed by hand it does not come back:** "closed by staff it stays closed for that reason, and is asked for all the same", and `billing_end_refused` in `packages/server-admin/test/fleet/alerts-resolve.test.ts`.

Deviations:
- A press that cancels a workspace with such a debt now writes two audit rows (`billing.cancel`), one for what runs and one for the older one. Before it was one row naming both.
- Files outside "Owns", each only for wiring or a list that grew: `packages/db/test/client-role.extras.json`, `packages/server/test/billing/advance-support.ts` and `ended-support.ts`, `packages/server/test/isolation/platform-api.test.ts` and `client-functions.test.ts`, `packages/server-admin/test/fleet/text.test.ts` and `alerts-resolve.test.ts`, `tools/stripe-mock/test/cancel-dates.test.ts`, `docs/ARCHITECTURE.md` (one paragraph, two mentions).
- `docs/contracts/tenancy.md` section 3 (frozen) has no rows for the five new functions, since the brief names no clause. No check asks for them.
- Known gap: when an end was set, then removed by hand at Stripe, and then found again without the customer having taken anything back, no second audit row is written.
- `autobuild/state.json` was already changed when this step began; not by me.

Skipped: none of this step's checks. A call to the real Stripe is out of scope by the brief; no `docs/HUMAN_TODO.md` entry was added, since the brief names none.

Existing code (rule 14): nothing generic to search for. Reused: `setSubscriptionEnd`, `readSubscription`, `keepSubscription`, `endRecorder`, the sweep's budget, the alert table and its closing by hand.

## Closing block

- Decisions: ten lines `TUI26S03a` at the end of `docs/DECISIONS.md`; the main ones: a wish is noted before Stripe is asked, whether it stands is read from our rows each time, a staff-closed alert stays closed for the same subscription and reason, and another plan bought ends the wish.
- Fields and names for later steps: table `platform.billing_end_wishes`; `platform_api.billing_end_wish`, `billing_end_wish_failed`, `billing_end_wish_settled`, `billing_end_wishes_dropped`, `billing_end_wishes_take`; alert `billing_end_refused` (key `billing_end_refused:<subscription>`, reasons `refused` and `no_answer`); stand-in switch `POST /mock/unpaid-end {"refuse": true}`; no new field in `billing.status`.
- Changed older tests: `cancel.test.ts` (two audit rows instead of one; the press reads as done instead of failing when the older one gets no answer); helpers `advance-support.ts` and `ended-support.ts`; the lists named under Deviations.
- Plan changes needed: none found; the later briefs were searched for this subject, not read in full.
- For the chain session: (1) try `cancel_at` on an `unpaid` subscription in a Stripe test account before the release, with a day outside its period and `proration_behavior: none`. (2) `apps/admin` was protected here, so the staff app shows the alert with its title, text and plain details only; the rule is not in `KNOWN_RULES` of `alerts-view.tsx` nor in `billing-alert.tsx`. (3) Decide whether `docs/contracts/tenancy.md` section 3 gets rows for the five functions. (4) The change touches functions that every tenant's sweep uses and is owed the independent review.
