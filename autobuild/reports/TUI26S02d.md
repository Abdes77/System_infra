STATUS: DONE

Verify: whole run of the group owed
Deploy: migration 5990, edited in place, with 5991 and 5992 in the same release and before the servers. No online step, no variable.
events.ts: untouched

**One case to read first.** `unpaid` is heard of, and Stripe ends the subscription more than 14 days later: the workspace is shut with the end, and the only mail is "access ended". No mail named a day before it. That is D15 as ruled ("whichever comes first ... never starts them anew") and the brief's "never longer", and the customer had longer than 14 days. But `unpaid` alone sends no mail: 5991 looks for an ended or cancelled subscription, and D2 says `unpaid` alone is no end. See "For the chain session".

## What was built

All in 5990. Two notes in `platform.billing_end_checks`: `debt_heard_at` (when we first heard that Stripe gave it up, while no debt clock ran) and `debt_known` (a clock ran for it since it was last paid).

- `auth_subscription_save` notes the first of `unpaid`, `paused` and the end. At the end it gives 14 days from that note, by `billing_end_hold_write` (a fourth argument says from when).
- A payment clears the notes and takes the hold of that debt away.
- `workspace_end` changed only in `cancelled`.
- `billing_clock_turned` notes a debt whose clock starts; `billing_end_hold` clears the notes when somebody paid.
- `billing_clock_save` (body of 5981, replaced in 5990) hears of a payment while no clock runs.

I started from failing tests: with only the two columns added, 16 cases of `ended-cancelled.test.ts` failed, both cases of the review among them.

## Done when

1. **Every check of the step passes.** On the final code, each with exit 0:
   - `pnpm test packages/db/test/platform packages/db/test/contract`: 38 files, 2151 passed.
   - `pnpm test packages/server/test/billing packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/tenants/subscription-end.test.ts`: 52 files, 2157 passed. The protected `ended-sweep.test.ts`, `ended-paid-late.test.ts` and `clock-model.test.ts` pass unchanged.
   - `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `--reviewed` waits for the review.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
   - Not run: the check of this report's lines (writing it is my last action) and the check of the whole-run line of TUI26S01b, which is the track session's.
2. **By real events** (`ended-unpaid.test.ts`, 21 cases; the same on rows in `ended-cancelled.test.ts`):
   - `unpaid`, then ended: 14 days from the first, then shut. Each event twice, and in the other order.
   - Only the end, from `active`: 14 days, then shut.
   - Paid within them: `active` again leaves no hold; the invoice paid after the end gives 14 days from the payment, once.
   - The debt's event comes late: its stages, from its first day.
3. **An end that was asked for:** no hold and no day more, with the mark in the row, in the call or in both, from each of the five states. An end by staff counts as asked for only when it carries a mark; see "What Stripe's data does not settle".
4. **Given up, paid, given up again:** 14 days from the second time. Twice without a payment (`paused` or `past_due` between): the first day.
5. **`cancelled`:** an older one cancelled and the last one given up: false, within the 14 days and after them; asked for that end too: true; both given up: false. The assertions of S02c are unchanged.
6. **Mails:** each customer whose end comes within the 14 days gets one that names the day and one when access ended; a second sweep sends none. The test finds no "cancel" in either. The late end above gets the second one only.
7. **`ended-cost.test.ts`:** passes, not in the diff. Highest ratio with a limit (1.5): 1.23 for `billing_state`, 1.16 for the claims.

Also tried: 12 connections for 45 s on 5 workspaces, in a test file I deleted again. Before I changed the order of locks there were 22 deadlocks in 101,943 calls. Afterwards one in 137,935, between a payment and `billing_ends_to_check` with a limit of 5. The server asks for one row at a time, so I left it.

## What Stripe's data does not settle

I could read only the texts in the installed `stripe` package (23.2.0), not Stripe's pages.

- **An end staff make at once at Stripe looks like one Stripe makes itself.** Neither carries `cancel_at_period_end` or `cancel_at`. The reason is in `cancellation_details.reason`, which the server does not hand to the database, and `packages/server/src` is closed here. So such an end gets the 14 days too, or the end of its period when that is later. This is the one place where staff's end can bring more days than before.
- **Whether the period in the event was paid.** From a row that said `active` it counts as paid (D2). With more than 14 days of it left the workspace is open to its end, not 14 days: a month at most on a monthly plan, up to a year on a yearly one. Taking it for unpaid would shut somebody who paid and whose events come in another order.

Deviations:
- `billing_clock_save`, `billing_clock_turned` and `billing_end_hold` changed in 5990, which "Owns" does not name one by one. They are needed for "a debt known before" and "a payment opens all as before".
- `cancelled` is also false after an end from `active` that was the first we heard of a debt. The ruling names only `unpaid`, `paused` and `canceled` from one of these; the brief's outcome ("only who cancelled") includes it.
- The save of any end now locks the row of the workspace first. The late lock the review of S02c saw in the older code is gone with it.
- Two older test files outside "Owns" changed, see the closing block. `tools/contract-frozen.json` has the new sum of `docs/contracts/tenancy.md`.
- Rule 14: nothing searched, all of it is specific to this platform.

Skipped: none

## Closing block

- Decisions: twelve lines `- TUI26S02d: ...` and one `- CONTRACT 2026-12-30` line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `platform.billing_end_checks.debt_heard_at` and `.debt_known` (`debtHeardAt`, `debtKnown` in the schema); `platform.billing_end_hold_write(tenant, end, was, from)`; `platform.billing_debt_paid(tenant, subscription)`; `platform.billing_end_paid(tenant)`; `heard` and `known` on a `Sub` of `packages/db/test/platform/ended-support.ts`. No column of `workspace_end` changed.
- Changed older tests: `packages/db/test/platform/ended-before-release.test.ts` (an end without a mark: 14 days, not shut on its day; the event of one case names its day); `packages/db/test/platform/ended-sweep.test.ts` (one end in "of a life" is asked for; its expectation is the same); `packages/db/test/platform/ended-workspace.test.ts` (its model only); helpers `ended-support.ts` in both packages. No limit changed.
- Plan changes needed: none
- For the chain session: (1) Decide whether an end more than 14 days after `unpaid` may shut with only the mail that access ended. If not, either 5991 tells a customer at `unpaid`, or the 14 days count from the end when no mail named a day; both need a change of D15. (2) If `subscriptionFields` handed on `cancellation_details.reason`, an end by staff could be told from one by Stripe; that is a change of the server and of `auth_subscription_save`. (3) No sentence of a mail says that somebody cancelled where he did not. (4) 5990 has a new checksum: `erp_test`, `erp_multi_*` and `erp_moved_*` were made anew; `erp_dev` and `erp_test_platform` were left alone and have to be made anew before `pnpm dev:stack` and `pnpm test:split`. (5) The review names `docs/contracts/tenancy.md` by its full path.
