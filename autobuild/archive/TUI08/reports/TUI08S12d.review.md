# Review of TUI08S12d: staff close a payment alert by hand

Independent review; the reviewer did not see the work being made. One serious fault, repaired. The contract of
`alerts.resolve` is unchanged.

## Found and changed

1. Serious (a customer's money). Migration 5982 took "the same condition" as key, subject and `reason`. The key of
   `billing_unprovisioned` is the signup, and a signup can be paid twice (a session of an old server, for example).
   Once staff had refunded and closed the first subscription, the second was charged and nobody was told. The trigger
   compares `subscriptionId` too. Test: "another paid subscription of the signup opens anew".
2. Low. An open alert whose `first_seen_at` lies before that of one closed by hand was not brought up to date. The
   trigger looks for the open alert first, under its row lock. Test: "an open alert is brought up to date, also beside
   a later one that was closed by hand".
3. Medium (instructions). `docs/HUMAN_TODO.md` 1.TUI08-3 and `docs/RUNBOOK.md` now say: see "Canceled" in Stripe before
   closing, because a later monthly charge raises no new alert; refund every paid invoice, not only the one named; take
   no refund in the cancel window; no name, e-mail address or card number in the note, which can never be erased.
4. Low. Two cases had no test: two events of one payment at the same moment; an alert of another rule that bears the
   mark `resolvedBy` opens again. Added.
5. Low. The known limit below stood nowhere in `docs/HUMAN_TODO.md` and is now in 1.TUI08-1 and 1.TUI08-3; the sentence
   in `docs/RUNBOOK.md` says it plainly.

`docs/ARCHITECTURE.md` and `docs/DECISIONS.md` follow 1. No frozen contract file was changed by the review. Nothing was
copied from elsewhere. The checksum of 5982 changed: a database that has the earlier file must be made anew.

## Parts taken out one by one (all undone)

Each turned at least one test red. In the trigger: `subscriptionId`; `reason`; `subject_id`; the mark `resolvedBy`; the
look for an open alert; its `for update`; the `when` on the two rules; the whole trigger. In the code: `for update` in
`resolveAlertByHand`; the check of `resolvable`; the audit row on the same transaction; the check for one that is closed
already; the rule in `closedByPerson`; the trimming of the note, its shortest and its longest length (each alone); the
right `alerts.manage` (changed to `fleet.read`).

## Run

On a database of the reviewer's own, one worker:
- `packages/server-admin/test/fleet/alerts-resolve.test.ts`: 38 of 38, four times by itself or with others.
- `packages/server-admin/test/fleet`, `test/gate`, `test/overrides/no-record-data.test.ts`,
  `packages/api-contract-admin/test/contract.test.ts`, `packages/db/test/security/definer-rules.test.ts`,
  `packages/server/test/isolation/{client-functions,definer-temp-types}.test.ts`: 287 of 287.
- `packages/server/test/isolation/fleet.test.ts`, `packages/server/test/billing/{events-again,checkout-once,signup-checkout-once}.test.ts`:
  141 of 141.
- `node tools/verify.mjs --only lint`, `--only check`, `--only typecheck`: exit 0 (typecheck answered from its cache).

The full verify was not run by the reviewer after these changes.

## Only read

An old server beside a new one (the migration changes nothing old code calls); a first insert that waits while staff
close the alert (at worst one alert too many, never one too few); who can read the note (the staff audit row; no
answer of the API, no log); the payment events in `packages/server/src/billing/events.ts`; the steps in Stripe's own
screens, which could not be looked at from here.

## Left open

- Known limit, medium: `billing_duplicate` and `billing_duplicate_late` in state `not_cancelled_yet`, and
  `billing_unprovisioned` with reason `failed`, answer `not_allowed`, as the brief orders, though their texts let staff
  cancel in Stripe by hand. After that they can stay open for good. For a late payment `secondInEvent` then answers
  `over` and does not end the trace. No money is lost by it; the list keeps a critical alert that is dealt with.
- Low: two subscriptions of one signup that has no workspace share one open alert, which names the latest only. Once
  that is closed, the other opens its own only if Stripe still delivers its event again (up to three days).
- Low: the note counts UTF-16 units, as the page does; a note of invisible characters (U+200B) passes as text.
