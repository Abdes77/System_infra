STATUS: DONE

Verify: whole run of the group owed
Deploy: migration 5990, edited in place, with 5991 and 5992 in the same release and before the servers. No online step, no variable.
events.ts: untouched

## What was built

All in 5990, with two notes in `platform.billing_end_checks`: `day_stands` (the 14 days of this debt start anew no more) and `paid_at` (a payment was heard of while the subscription was `unpaid` or `paused`).

- **The rule.** `auth_subscription_save`: when the end comes, nobody asked for it, no clock ran for its debt and no mail had named a day, the 14 days start from the end. The new start is written into `debt_heard_at` and `day_stands` is set, for every debt of the workspace heard of then. A payment clears both.
- **"A mail named a day".** 5991's table alone does not tell a mail from a notice that lapsed: both end with `sent_at`. But only `billing_end_told`, which the job calls after every mail was handed over, inserts an `ending` notice that is sent already. A small trigger on `platform.billing_notices` notes that insert. A notice that lapsed, or had nobody to mail, is only marked as sent, so it named nothing: the side that shuts nobody.
- **Paid behind the end.** `billing_debt_paid` and `billing_end_paid` note the payment, and the end that is told later counts that period, unless the period began after the payment.
- **`cancelled`** is true only by a mark that the end was asked for. A subscription that ended before 5990 has no note, so there a day in `ended_at` still says it (D13).

I started from failing tests: with only the columns there, 10 of the 16 new cases of `ended-cancelled.test.ts` failed.

## Done when

1. **Every check of the step passes.** On the final code, each with exit 0:
   - `pnpm test packages/db/test/platform packages/db/test/contract`: 38 files, 2170 passed.
   - `pnpm test packages/server/test/billing packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/tenants/subscription-end.test.ts`: 52 files, 2162 passed. The protected test files are unchanged.
   - `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `--reviewed` waits for the review.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
   - Not run: the check of this report's lines (writing it is my last action) and that of the whole-run line of TUI26S01b, which is the track session's.
2. **By real events, with sweep and mails** (`ended-unpaid.test.ts`, 26 cases): "ended later than the 14 days: the same two": no mail at `unpaid`, the end 20 days later, open for 14 days, one mail with that day, shut, one mail that access ended.
3. **Repeated and in the other order:** "ended after those 14 days ...; once", "the event of the end is lost: 14 days from when the sweep hears of it; the event later adds none", "the end comes first, and `unpaid` after it". On rows also when an old server writes the row back to `unpaid`: "the same end again, before and after the 14 days".
4. **A mail had named a day:** "beside an old one: told at `unpaid`, and not again when Stripe ends it" is unchanged and passes. On rows also where the end comes after that day.
5. **Paid between, given up again:** in both files; the new debt has 14 days from its own end.
6. **Asked for:** none, also 20 days after `unpaid`, for both marks, alone and beside an older one.
7. **The end within 14 days, no mail before:** 14 days from the end.
8. **Paid, in every order:** a month and a year; `end paid`, `paid end`, `paid paid end end paid`, `end end paid paid`; with and without a debt clock; open to the last day of the period, then shut. A period of 5 days: 14 days, as before.
9. **`cancelled`:** false within the days and after them, true when asked for, paid or not. `docs/contracts/tenancy.md` says so, with its record line.
10. **The accepted limit** of an end made by hand at Stripe: one line in `docs/DECISIONS.md`.
11. **`ended-cost.test.ts`:** passes, not in the diff.

**Old against new.** In a test file I deleted again, random stories of events ran against the bodies of before and of now. On the final code, 1,500 stories: in none is an open-until day earlier. In 97 the workspace was at a milder stage at some point, in 4 at a harder one. Those 4 are one thing: the period was paid and told before the end, so it counts now, and then a further payment fails and its clock starts. The rule of the debt then decides (past due for 14 days, then read-only, then shut), exactly as it did already when the payment was told after the end. Before, that customer was shut after his 14 days; none of the 4 was shut earlier than before.

## Cases that changed

`packages/db/test/platform/ended-cancelled.test.ts`
- 14 days from the end in place of the first day, or of none (seven): "beside one that ended long ago: 14 days from each of the current states"; "given up, then ended"; "ended later than those 14 days"; "paid again and given up again"; "a payment that does not settle the debt" (its second half); "two subscriptions"; "the first row comes as `unpaid`".
- They now send the mail, and expect what they did (two): "a payment that does not settle the debt" (its first half); "an older one cancelled, the last one given up".
- `cancelled` false in place of true (one, of S02c): "ended by Stripe after failed payments, never asked".

`packages/server/test/billing/ended-unpaid.test.ts`, 14 days from the end (six): "`unpaid`, then the end"; "ended after those 14 days"; "paid within the 14 days ... given up again"; "given up again and again without a payment between"; and of the mails "`unpaid`, then the end" and "ended later than the 14 days".

Deviations:
- **`billing_end_hold` changed**, which "Owns" does not name. When a customer tried to pay after the end, failed, and then paid, that failure started a clock on or after the last paid day. The payment then stopped the clock and the period he had paid counted for nothing.
- **A trigger on `billing_notices`**, see above. It rests on how `billing_end_told` writes; if 5991 changes that, the tests of point 4 fail.
- **One case more than the brief:** given up again beside an ended subscription, without a payment since, more than 14 days after the first time and with no mail. The first day would shut the workspace in that moment, so it gets the new start then, once.
- **A hold survives the second of two ends.** Where both subscriptions were given up, the end of the second one shut the workspace at once, within days that a mail had named (a fault of before). It stands now, also when that second end was asked for.
- `packages/server/test/billing/ended-support.ts` moves `paid_at` with the days. The generated lives of `ended-workspace.test.ts` now run `analyze` before each step: without it one run went over the test's 240 s; with it they take 28 s. No limit changed.
- While I cleaned up scratch databases of runs I had stopped, I also dropped `erp_ended_1798645699_4a20f8d6`, which was there before this step. It was a leftover of a test run, by its name, and nothing was connected to it.
- Rule 14: nothing searched, all of it is specific to this platform.

Skipped: none

## Closing block

- Decisions: twelve lines `- TUI26S02e: ...` and one `- CONTRACT 2026-12-30` line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `platform.billing_end_checks.day_stands` and `.paid_at` (`dayStands`, `paidAt` in the schema); `platform.billing_over_by_another(tenant, heard, known)`; the trigger `billing_notices_day_named` with `platform.billing_day_named()`; in `packages/db/test/platform/ended-support.ts` `notices`, `told`, `paidUnclocked`, and `stands`, `paid`, `noted`, `periodStart` on a `Sub`. No column of `workspace_end` changed.
- Changed older tests: `ended-cancelled.test.ts` and `ended-unpaid.test.ts` (listed above); `ended-workspace.test.ts` (its model, two more actions, `analyze`; no assertion of a case); `ended-support.ts` of both packages. No limit changed.
- Plan changes needed: none
- For the chain session: (1) Seen and left: a mail named the day, the workspace was shut on it, and Stripe ends the subscription only afterwards. The day of `ended` then moves to that end and a second mail says that access ended; nobody is opened or shut by it. It comes from `platform.subscription_end`, as before this step. (2) Seen and left: when the sweep, not an event, is the first to hear of an end, `billing_end_hold` gives 14 days from then also where a mail had named an earlier day. That is more days, never fewer. (3) 5990 has a new checksum: `erp_test`, `erp_multi_*` and `erp_moved_*` were made anew; `erp_dev` and `erp_test_platform` were left alone and have to be made anew before `pnpm dev:stack` and `pnpm test:split`. (4) The review names `docs/contracts/tenancy.md` by its full path.
