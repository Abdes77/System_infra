# Review of TUI19S14b: payment alerts to the end

The step is right in what it does. One wrong sentence about money was corrected and three gaps in the tests were closed. No protected path was changed.

Verify: exit 0

3418 s, on a new `erp_test`, begun after my last change of code, nothing beside it: 2635 test files and 114668 tests passed (the build's 114664 and my four). Log `.tmp/TUI19S14b-review-verify.log`. The 34 files and 63 tests that skip themselves are the same number as in the build's run.

## Found and changed

1. **A closed alert could call a running subscription settled (minor today, money).** A `billing_duplicate` that is closed while its `params.state` is `not_cancelled_yet`, missing or unknown said "The platform tries again by itself to cancel it" and "There is nothing left to do at this alert". Now it shows the state as it came and says to look in Stripe whether the extra subscription still charges (`apps/admin/src/views/care/billing-alert.tsx`, new key `alerts.billing.closedUnsettled`). No server closes one so today: TUI08's functions on its branch write `kept` when they close it, and a person can close only `cancelled`. The brief asks for each state open and closed.
2. **The report claims "each state, open and closed"; for the second subscription that was not tested (tests only).** With the branch for closed ones taken out, a closed and refunded duplicate again ordered "Refund invoice ... Then acknowledge this alert", and all tests stayed green. The code was right. Now tested for both kinds, closed by staff and by the system.
3. **A second untested guard of the same kind (tests only).** "Nobody can close this alert by hand" could come back on a closed one unseen. Tested with point 1.
4. **The count after an isolation check that found a defect (tests only).** The new reading of `fleet.overview` could be taken out without a red test. Now asserted in `apps/admin/test/alerts.test.tsx`.

One line for point 1 is in `docs/DECISIONS.md`; `ar-XB.json` was made by `pnpm i18n:test-language`.

## What was run

- The step's component tests, with `alerts-real-client`, `tenants-health` and `change-sets`: 205 passed before my change; the gate's five files after it: 157 passed.
- **Guards taken out one by one, then put back.** Red as they should be: two clicks on "Acknowledge", two clicks on "Run the check", the count after an acknowledgement, a failed reading, a role without `fleet.read`, a hidden window, 0, the id `none` as a link, the details of an unknown rule, the rule `billing_unmatched`, the deleted workspace, the sentence why nobody can close it, the payment link that is not simply refunded, the code `billing_duplicate_late`, closed by staff or by the system, "goes on charging" on a closed one. Three stayed green (points 2 to 4) and are red now; so is the guard of point 1.
- The staff journey, before and after my change: 34.3 and 35.4 s of 52, 12 states scanned, passed.
- The shorter axe reading of `e2e/care-pages.ts`: a picture without a text was planted on `/alerts`. The journey went red with `[critical] image-alt` in the words of `scan.ts`. Taken out again.
- `views`: "1 views get everything by props". `lazy alerts`: "1 marks outside the first load". `--only typecheck`, `lint`, `check`: exit 0. No `fc.assert` floats: the lines without `await` in `tools/checks/test/floating-promises.test.ts` are text inside the test of that rule.

I did not take the pictures again: my change is on a closed payment alert, which they do not show. I looked at both; nothing is cut.

## Every form of this step

There is none: "Close with a note" is not in the contract of the tree (`alerts.resolve`, `resolvable`, `closedBy` are absent from `packages/api-contract-admin/src/contract.ts`; checked), and the page has no button, cast or copy for it.
1. Opened and saved untouched: nothing to save. "Acknowledge" sends `{ id }`, "Run the check" sends no input; both run on the real client with `fetch` faked, as path and input.
2. No edit exists, so no stored value can be overwritten.
3. The filters leave out `severity` when none is chosen, which the contract reads as every severity, as the page says; `state` is always sent.

## Checked and right

- **Words against TUI08's branch** (`RUNBOOK.md`, `events.ts`, migrations 5980 to 5987): each rule, state and reason, also `other_reference` with the signup `none`, and what is refunded, when and by whom.
- **All callers.** `BillingAlert` and `billingRule` on the health tab, which reads open alerts only; `customerOf`, `closedByStaff`; `overviewQuery` in the menu, the figures and `/alerts` (`routes/operations/queries.ts` has another function of that name, untouched); `startRolloutTicker` and `main` of `rollout-tick.ts`.
- **Reading every 60 s on every page** does not lengthen a staff session: it ends 12 hours after sign-in (`updateAge` equals `expiresIn`). The cached count goes with the rest of the cache when another staff member signs in (`staff-session.ts`).
- **`rollout-tick.ts -`** refuses another database before it loads or asks anything, checks the id before it opens a connection, and ends when it never gets one.
- **Deviations of the build** (the server's order, three tabs, the audit log as a sentence): reasonable and recorded. Nothing was copied from elsewhere.

Files read: all of the diff; `views/care/{nav.ts,billing-alert.tsx,confirm.tsx}`, `views/care/figures/*`, `views/care/health/tab.tsx`, `views/shell.tsx`, `views/root.tsx`, `routes/alerts/*`, `api.ts`, `staff-session.ts`, `e2e/care-pages.ts`, `e2e/a11y/{scan.ts,staff-care.spec.ts}`, the alerts part of the contract, and `autobuild/handoff/TUI19/alerts-resolve-contract.md`.

## For the chain session

- When TUI08 is in main: `alerts.resolve`, `resolvable` and `closedBy` are still to be built (`autobuild/FINDINGS.md`, TUI19-10b-1), and the sentences must be compared once more with its runbook. Its rule `signup_plan_unavailable` is not in `KNOWN_RULES` of `alerts-view.tsx`: until it is added, the page shows its text with the code and params below, which loses nothing.
