STATUS: DONE

Verify: whole run of the group owed
Deploy: the release runs platform migration `5996_closed_paid_days.sql` with `pnpm db:migrate` after 5995 and before the new servers. It replaces the body of `platform_api.workspace_end` and changes no row; old servers run on it as before. No online step, no new variable. In the first hour after the release the lifecycle tick ends each waiting automatic deletion that was made for 30 days and is now kept 90 (`cancelled`, `extended`); it is made and announced anew 7 days before the right day.

`events.ts`: untouched.

Every run below is from 31 December 2026, on base a790ed85f9 (main ebb138158a merged, S03b closed).

## What was built

- **One place for the days.** `DELETE_AT_SQL` and `GONE_SQL` (`packages/server-admin/src/lifecycle/operations.ts`) ask `platform_api.workspace_end`; `DEFAULT_CLOSED_KEEP_DAYS` is gone. The hourly part, the line, the alert rules and the procedures read these. The body of `workspace_end` is that of migration 5996 (D19, below); that of `billing_state` is unchanged.
- **`lifecycle.retention` and `lifecycle.setRetention`** answer the days that count. Fewer days than the workspace has anyway are refused (`too_small`) and nothing is written. Only what the call names is stored.
- **`tenants.reopen`** keeps the old closing as the floor of the days, to the microsecond, and answers `shut: true` when access is over although the workspace is open again.
- **`tenants.get` and `overrides.get`** answer `billing.subscription` and `billing.keep` from `workspace_end` (`packages/server-admin/src/auth/subscription-end.ts`).
- **Beyond the brief:** the hourly part itself ends a waiting automatic deletion whose day is by now more than 7 days later. Without it a customer could still get the notice of day 30.

## After the merge with main (T15D S5b, S03b's review)

- `acceptLostFiles` and the moved days do not meet: the word belongs to a deletion staff asked for, and the days and `extended` to an automatic one. One that staff took over is left alone by the hourly part, its word included (tested).
- Repaired: the hourly part would also have ended a deletion that had begun and waited, for refunds say, and left the retained file it was writing without its cleaning up. It now takes only one that has not begun (`cursor.phase` absent or `check`); the runner looks at the day itself and ends the other `extended` (tested).
- One case new in part one was wrong and was corrected: `reopen.test.ts` read the stored billing state of a workspace without a billing row; it asks `overrides.get` now.

## After the first review: D19

- **Migration 5996:** of a closed workspace `delete_at` and `keep_until` count from the latest of `gone_at`, its last paid day and the dated day it would be open until. Everything else of the body of 5990 is the same, `gone_at` too. Read again from the files: `rows 1`, the rights and the arguments stay.
- **Closed for a debt stays "from its closing".** The deletion first ends the unpaid subscription at Stripe, and the last day of the row is then that moment. Taken by the letter each such deletion would have ended itself as `extended`. So the end of a subscription nobody paid for, after the closing, is no paid day in 5996; what its last invoice paid counts.
- **Readers of the day:** `mayDelete` (in `check`, `retain`, `documents` and at the line), the hourly part, the alert rules and `setRetention` take `delete_at` itself and need nothing. The notice names the operation's day, made from it. No code reckons `gone_at` plus the days. `too_small` compares numbers of days only. The floor of `tenants.reopen` is the closing, and the last paid day is read anew after it.
- **A subscription that runs on at Stripe** moves the day on with each period, so nothing deletes such a closed workspace by itself, and it is charged on. RUNBOOK says so. A deletion by staff asks for no day and ends it as before.
- **Texts:** `docs/RUNBOOK.md` ("When to delete", the lines under the table of the trial, "Automatic deletion of closed tenants"), `docs/HUMAN_TODO.md` 12.T11F-2, `reopen.kept` in `packages/i18n/locales/en.json` and `ar-XB.json`, the comment of `payments.refunds` (closed only, as the code answers today).
- **Contract:** `docs/contracts/tenancy.md`, row `workspace_end`, with its `CONTRACT` line and its sum in `tools/contract-frozen.json`. The row, the sum and the line come in with the step's review commit: the manifest is protected for the build.

## Done when

- **D19:** `packages/db/test/platform/ended-closed-paid.test.ts` (18 cases) and four cases of `ended-days.test.ts`. Without 5996 13 of the 18 and three of the four were red, and the table and the lives of `ended-workspace.test.ts` too. The others hold what stays as it was; with the letter of D19 alone (without the rule for an unpaid end) four of the 18 were red.
- **Every check of the step passes**, but the last of the plan, the whole run of TUI26S03, which is the track session's line and was not run.
- `pnpm test packages/server-admin/test/lifecycle/ended-days.test.ts packages/db/test/platform/ended-closed-paid.test.ts packages/db/test/platform/ended-workspace.test.ts`: exit 0, 3 files, 82 tests. `pnpm test packages/db/test/platform packages/db/test/contract`: exit 0, 40 files, 2,199 tests.
- **Lifecycle, revenue, cron** (the files the plan names are among them): `pnpm test packages/server-admin/test/lifecycle packages/server-admin/test/revenue packages/server-admin/test/cron`: exit 0, 31 files, 554 tests.
  - former customer: nothing on day 23 and 30, told on day 83, gone on day 90; stored 30 counts as 90; 400 stays; unpaid trial 30; closing on day 40 after the end counts from the closing; closed with 200 paid days left: nothing before 90 days after the last paid day; old deletion `extended`, nothing removed, announced anew; past its line goes on.
  - no workspace row: day null, not gone, the six alert rules answer.
  - floor: opened again, staff's date set and cleared, closed again: never earlier than told.
  - `setRetention`: 60 and 89 refused with row, waiting deletion and audit log as they were; 90 and 400 taken; trial 30 taken; years alone leave the days.
- **`subscription` and `keep` in every state, reopen, trials, the staff contract**: `pnpm test packages/server-admin/test/tenants packages/server-admin/test/overrides packages/server-admin/test/trials packages/api-contract-admin packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/lifecycle.test.ts`: exit 0, 19 files, 1,385 tests. `trials/lock-order.test.ts` is unchanged; its fault of the order of arrival was not seen.
- **Slow**: `ERP_SLOW_TESTS=1 pnpm test` of `lifecycle/stack.slow` and `lifecycle/delete-all.slow`: exit 0, 2 files, 15 tests. The case "drops the old month with finishArchiveRuns once C is gone" (TAB2-F2) passed, in the last week of the month too: main repaired it (`autobuild/FINDINGS.md`).
- **Billing of the servers** (beyond the plan): `packages/server/test/billing` and `billing-stage`, 55 files. All green but `billing/advance-notices.test.ts`, "each reminder, the trial reminders, ...", which was over its limit of 5 s in three of its seven runs here. `erp_test` holds 6,516 workspaces; `autobuild/archive/TUI26/handoff/NOW.md` names this for 4,900. Both bodies of `workspace_end` take the same time over all of them (0.34 to 0.58 s). Twice one file did not get the lock of the sweep in 100 s when all ran together. No limit was touched. Run in two parts: 42 files, 1,059 tests, exit 0; 13 files, 269 passed, that one failed.
- `pnpm test packages/i18n` and the tests of the admin app about opening again: exit 0, 4 files, 168 tests.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `node tools/checks/frozen.mjs`**: exit 0 each.

Rule 14: nothing was searched; the step is platform-specific.

Deviations: the hourly withdrawal (above) is an addition. D19 names the last paid day as `last_day` of `platform.subscription_end`; the end of an unpaid subscription after the closing is left out of it (above). The generated lives of `ended-workspace.test.ts` hold "never earlier than told" against `gone_at` plus the days, for a date to come can be taken back. The brief's word that a case of `stack.slow.test.ts` is red in the last week of a month is out of date.

Skipped: none.

## Closing block

- Decisions: the lines `TUI26S04a` at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `subscription.{cancelled, openUntil, ownUntil, held}`, `keep.{days, until, pending, autoDelete}`, `shut` of `tenants.reopen`; `KeptData`, `keptDataSchema`; `GONE_SQL`, `whenAutoDeletedSql`; `endOf`, `subscriptionOf`; `detail.extended` of the hourly part.
- Changed older tests: `lifecycle/{auto,auto-switch,alert-rules,delete,line,advertising,refunds,procedures,stack.slow}.test.ts`, `revenue/deletion.test.ts`, `tenants/{reopen,subscription-end}.test.ts` in `packages/server-admin/test`; `packages/api-contract-admin/test/contract.test.ts` only grew; `packages/db/test/platform/ended-workspace.test.ts` (its model of `delete_at`).
- Plan changes needed: S04b: the hourly part already ends a waiting deletion whose day moved, for a closed workspace; the comment of `payments.refunds` says closed only and is S04b's to widen; `delete_at` of a workspace that S04b closes at `gone_at` stays the same day, since its last paid day is before it. S08: RUNBOOK, "Open a closed tenant again", step 3, still says that one whose subscription has ended opens in full.
- For the chain session: `erp_test` should be made anew, then `packages/server/test/billing/advance-notices.test.ts` run once more; titles of `auto.test.ts` (closed 25 days ago, 30 days later) and `line.test.ts` (kept 60 and 45 days) carry the new days, so `tools/test/count-baseline.json` needs its `--moves` or a new baseline.
