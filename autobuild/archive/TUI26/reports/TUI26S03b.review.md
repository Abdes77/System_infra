# Review of TUI26S03b

Four problems, all repaired. Problems 1, 2 and 4 each have a test that failed on the code before; 3 is a text, with a test of its words. No page or API of the customer changes.

This is the second attempt: the gate after the first was red by two tests, once each. One was ours (problem 4). The other is not ("The other red test").

Frozen contract file changed by the step: `docs/contracts/tenancy.md` (section 3, row `billing_end_hold`). I read it against migration 5995 as repaired: it is true, and its sum in `tools/contract-frozen.json` and its record line in `docs/DECISIONS.md` fit. This review changed no frozen file.

U is the older `unpaid` subscription with the debt, M the one the workspace runs on.

## Found and repaired

1. **Medium (shuts a customer who paid), rare: the 14 days were lost when U ran again before we heard of M's end.** M's last day has come, the event of its end is late, he pays the debt, and Stripe first tells us that U runs again. `back_at` was noted only when the workspace was over by our rows, and M's row still ran. So no 14 days were written, and he was shut when U ended, an hour later. It happens only where staff made U by hand at Stripe: any other U is saved as running only after M's row was brought up to date (`secondInEvent`, `billing_subscription_save`).
   - `packages/db/migrations/platform/5995_end_follows.sql`, `auth_subscription_save`: U counts as come back, too, when all that runs is past its planned last day.
   - The model in `packages/db/test/platform/ended-workspace.test.ts` follows. Its random lives do not reach this case (they pass with the old body too); the proof is the new test in `end-follows.test.ts`, "the end of the one it ran on is told last": four cases, one was red.
2. **Small: an end of ours that staff removed was set again a day later** when the last day had moved and the sweep was the first to hear of the removal. `docs/RUNBOOK.md` and `docs/DECISIONS.md` promise staff that it is not.
   - `packages/server/src/billing/end-wish.ts`. Test: "staff remove our end at Stripe, and the sweep is the first to hear of it".
3. **Medium (money): the alert told staff to do the opposite of what is needed.** The step gives `billing_end_refused` three new reasons, and its text said for every reason to set an end at Stripe. For `back_refused` and `back_no_answer` the end has to be removed; one that staff set is never taken back by us, so the debt would be lost for good. The builder named this but could not change the file.
   - **`packages/server-admin/src/fleet/locales/en.json` is a protected path.** I changed the title and body of this one alert, to correct that mistake; no check asked for it. It now says for each of the five reasons what to do. Test in `packages/server-admin/test/fleet/text.test.ts`; the heading in `docs/RUNBOOK.md` follows.
4. **Small (since TUI26S03): of two presses at the same moment Stripe could do the change twice.** This made `cancel.test.ts`, "two at once", red: 3 updates where 2 are right. The test was right, so it is unchanged.
   - Cause: the key of a request is the token of our row, read just before the request. When the other press did all of it between this one's look at Stripe and that reading, the token was the one of the other's save. So the key was new, and Stripe did not take the request for a repeat.
   - Proof by a forced order, not by repeating: one press is held after its look until the other is through. Both new cases were red, 2 requests instead of 1. **So it happens with two cancellations as well as with two presses that take it back.**
   - It did no harm: the second request set what was there already. **It wrote no second audit row:** I counted the rows in both cases on the old code, one for each change.
   - Repair in `packages/server/src/billing/cancel.ts`, `setEnd`: after the token our row is read. When that says it is done, or over, Stripe is looked at again and asked for nothing. It costs one more reading of our own database for each change, and no more questions to Stripe.
   - Tests in `cancel.test.ts`: "one cancels / takes it back between the look of the other and its request".
   - What is left, by reading: when an unrelated event about the same subscription is saved between the two readings of the token, both presses can still ask. Stripe is then told the same thing twice, once on record. No key made from our row can exclude that.

`docs/DECISIONS.md` has four new lines at its end. `events.ts` is untouched.

## The other red test, not ours

`packages/server-admin/test/fleet/procedures.test.ts:393` counts the open critical alerts of the whole test database before and after it raises one. The reading given to me is right in the code: a file that ends an open critical alert in between makes the difference 0.
- Run alone, `events-again.test.ts` closes 6 `billing_unprovisioned` alerts and `webhooks.test.ts` 3, which fits the nine of that run. Several files also delete their own when they clean up: `events-again`, `signup-checkout-once`, `signup-purchase`, `checkout-once` and `alerts-resolve.test.ts`.
- Which of them it was cannot be told: that run's log has no time for the case.
- **None of our tests does it.** `cancel.test.ts` closed none in a run of its own. What `end-follows`, `end-refused` and `end-stories` delete are warnings only; I listed them in a run.
- I did not touch the test. The line for the keeper is TUI26-F1 at the end of `autobuild/FINDINGS.md`, written there because I was told to.

## Looked at, nothing to change

- **The four findings of the brief** and their tests: real events through the whole app, no assertion weakened. The changed older tests follow from the brief.
- **Whose an end is:** noted before Stripe is asked, known by its day; an end of staff is neither moved nor taken back, also not by `billing.resume`.
- **Two runs of the sweep, a run beside a press, a run that dies:** the wish's lock, the key of each try and the read before each request hold.
- **Locks:** the order of 5993. The notes written after the subscription's row are safe, since every save holds the workspace's row first.
- **Tenant boundary:** `billing_end_at_once` needs the workspace and its own subscription together. The other two take the Stripe id alone, as those of 5994 do.
- **An older U that is paid while M or a new plan runs** is cancelled as a second one, as before this step.

## Open, not repaired

- **Known limit, and it needs `events.ts`:** who buys another plan in the last minutes before U's end, before the next sweep, loses the debt. The builder's report has it under "Known limits", but `Plan changes needed` says "none"; by the brief it belongs there. Only the event of the purchase could take the end back at once. For the chain session.
- From S03a, still so: when the answer about M's cancellation is lost and its event comes more than about 10 minutes later, the wish for U's end is dropped, without an alert.
- When Stripe refuses to clear U's end, `billing.resume` fails and M stays cancelled, as before this step.
- Not tried at the real Stripe: a new `cancel_at` over an existing one on an `unpaid` subscription.

## Commands

On the final code:
- `pnpm test` of `cancel`, `end-follows`, `fleet/text` and `ended-workspace.test.ts`: 132 passed.
- The whole command of the failed check: 88 files, 2,841 passed, exit 0. It holds 32 random stories; I did not run the 640 again.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node tools/checks/frozen.mjs`: ok.

In the first attempt, before the repair in `cancel.ts`:
- `pnpm test packages/db/test/platform packages/db/test/contract`: 2,181 passed. Nothing in `packages/db` has changed since.
- The server and staff tests with `packages/server/test/procedures/email.test.ts` and `packages/server-admin/test/overrides`: 2,912 passed.
- One run before that was red by `advance-notices.test.ts` over its 5 s; it passed alone. `erp_test` held 6,253 workspaces, the local problem that `autobuild/handoff/TUI26/NOW.md` names. I dropped it (test data only) and made it anew with `pnpm db:setup`. The limit was not touched.

Not run: `pnpm verify`, which the brief forbids here (the whole run of the group is owed); `frozen.mjs --reviewed`, which needs this file; the plan's check for the line of the whole run, which is the track session's.

- **Databases:** 5995 did not change in this second attempt, so none was made anew. In the first one I put its new function, comment and checksum into `erp_multi_platform` and `erp_moved_platform` by hand; that still stands. Any other database that took the builder's text has to be made anew.
- `autobuild/state.json` and `autobuild/handoff/TUI26/NOW.md` show as changed and are not mine. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `packages/server-admin/src/fleet/locales/en.json`
