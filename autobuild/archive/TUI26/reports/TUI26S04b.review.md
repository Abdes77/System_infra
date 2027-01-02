# Review of TUI26S04b

Verdict: approved with the repairs below, while `lifecycle.auto_delete` stays off for everybody. Before it goes on for any workspace, the points under "Before the key goes on" have to be settled.

## Found and repaired

1. **High: a debt paid at Stripe whose event is missing was not seen before the line.** The deletion asked Stripe about the payment page only. A subscription that our rows call `unpaid` can run again at Stripe once its old invoice is paid; with that event late or lost the workspace was deleted and the running subscription cancelled. Now Stripe is asked about each subscription left behind right before the line (`runsAtStripe`, `packages/server/src/billing/ask-end.ts`; `endPage`, `lifecycle/delete.ts`). One that runs: its row is brought up to date and the deletion ends `not_closed`. No answer: it waits an hour. Two tests in `ended-line.test.ts`, both red without it.
2. **Medium: a deletion that used up its tries at the line left the workspace closed for good.** Five tries are a few minutes of an unreachable tenant database. Nothing was removed, but its people had no `/billing` and staff may not reopen a workspace with the mark. Now the cleanup of a failed deletion gives it back (`giveBackFailed`), only where the cursor proves that the tenant's database was not closed for good, where staff have not closed it since, and where no other deletion came to its line. Three tests; two are red without it, the third (it may have been closed: stays closed) guards the limit.
3. **Low: migration 5999 could bring a day forward**, which the brief forbids. A workspace whose subscription still ran at the closing, with a hold of 5990 for a cancellation without a day, went from day 101 to day 91 when that subscription ended. It still had its 90 days from the closing and from the last paid day. Such an end now counts like one that was over at the closing: day 102. A test and the model in `ended-workspace.test.ts`; with the body before the repair the new case and the table of the model are red. 5999 was changed in place, for it is not released; a database that has the earlier file must be made anew.

`docs/DECISIONS.md` (one line corrected, two added) and `docs/RUNBOOK.md` say the same.

## The contract

Changed frozen file: `docs/contracts/tenancy.md`, the row `workspace_end(tenant_id uuid)`; its hash stands in `tools/contract-frozen.json`. I approve the change. The row is true of the repaired 5999: a dated hold written after the closing gives no later `delete_at`, and where one may have stood at the closing at most 14 days from it count. 5999 is built from the body of 5996, the last one (5997 does not touch the function). Name, arguments, columns and rights stay, and only `delete_at` and `keep_until` of a closed workspace change, so older code can run beside it. No file under `packages/*/test/contract/` changed.

## Looked at and found right

- **Who is taken:** gone is asked of `workspace_end` alone, the key before it. A current subscription, a trial, a debt from before the end, a date of staff, a day not reached, an open refund and unsettled advertising money each hold it. Key off: nothing is made or mailed.
- **The line:** mark and closing are one transaction under the lock of the tenant, with the checkpoint of the lease. The stored page is ended first and compared under that lock; `billing_checkout_store` refuses a closed workspace. A purchase being saved is waited for. A second delivery of an event changes nothing.
- **Giving back:** status, mark and cursor in one transaction; a closing by staff stays. A runner without its lease can neither close nor give back. The waits for refunds and advertising money go through the same helper.
- **Closed and still charged:** the end is set with the paid period, nothing is refunded, a second hour asks nothing, an opening takes it back. "Keeper repairs 18" left this to this step, so there is no contradiction.
- **Changed older tests:** none is weaker. The case in `close-subscription.test.ts` asserts the new rule and more than before; `refunds`, `advertising` and `payments-cancel` only got cases. "14 days later at most" is safe: it errs to the later day.
- **Texts:** the mail names the real day, and its link goes to `/billing`, which is open until the line. Nothing promises longer than the days that are kept.
- **Access:** `hasCurrentSubscription` in `auth/tenant-data.ts` is one query bound to one tenant; nothing else there changed.

## Before the key goes on

Written in `docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and how to hold it":

- An old invoice paid in the portal between the last question to Stripe and the first removal is still not seen. Finding 1 makes that window seconds; it does not close it. Until it is closed, end such a subscription and void its open invoices before the day.
- No server of the release before this step may run any more.
- A process that dies right after giving back leaves waiting events unsent: `pnpm jobs:rebuild`.
- `billing_closed_charged` may name a workspace with an `unpaid` leftover while it is being deleted. No harm.

## For the chain session

- The step's `protect` list in `autobuild/plan.json` names `packages/db/migrations`, `docs/contracts` and `tools/contract-frozen.json`, while the brief orders migration 5999. If the gate undoes changes there, 5999 and its contract row are lost.
- The builder reports `packages/server-admin/test/gate/entry.test.ts` red on HEAD too. I did not run it.

## Commands

| Command | Exit | Result |
|---|---|---|
| `packages/db/test/platform/ended-workspace.test.ts` | 0 | 46 tests |
| `packages/server-admin/test/lifecycle` | 0 | 30 files, 599 tests |
| `test/export-delete`, `test/tenants`, `payments-cancel`, `revenue/deletion` | 0 | 18 files, 219 tests |
| `packages/server/test/billing` | 0 | 58 files, 1,396 tests |
| the slow suites of check 6, `ERP_SLOW_TESTS=1` | 0 | 5 files, 21 tests |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0 | each |

Not checked: the real Stripe (the stand-in answers in all tests), a rolling release with an older runner, the whole run of the group.
