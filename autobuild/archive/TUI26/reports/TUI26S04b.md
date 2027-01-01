STATUS: DONE

Verify: whole run of the group owed
Deploy: migration `packages/db/migrations/platform/5999_hold_after_closing.sql` (additive, the body of `workspace_end` alone; `pnpm db:migrate`). No online step, no new variable. From the release on, the next hourly run sets an end, at the end of the paid period, on the running subscription of every workspace that was closed before closings did so. Nothing is deleted by it: `lifecycle.auto_delete` stays off for everybody.

`events.ts: untouched`

Ran on 1 January 2027 on 0fc2441569 (bundle 23, S06, S04c), `erp_test` made anew first.

**One test of `packages/server-admin` is red, and was before this step:** `test/gate/entry.test.ts`, "the hosted function serves the staff API without the key": expected 401, received 404. An export of the untouched HEAD gives the same 404. Its child program calls `/api/rpc/tenants/list` with GET, and since 4e67b80ca1 (keeper repairs 16) the staff API answers 404 to anything but POST. The file is in no list of this step; it is left, see the closing block. The whole run will be red by it.

## What was built

- **Who is deleted**: a workspace that is closed, or shut because its subscription ended, each since `gone_at` of `workspace_end`. `operations.ts` holds the fragments (`GONE_AT_SQL`, `CLOSED_OR_GONE_SQL`, the key asked first); `auto.ts`, `alert-rules.ts`, `notice.ts`, `delete.ts` and `procedures/payments.ts` use them.
- **The line** (`delete.ts`): the payment page is ended at Stripe first; mark and closing are one transaction with the checkpoint; a purchase saved since then (`bought`) is asked for before the first removal, under the lock of the tenant. One helper, `giveBack`, takes mark and closing back, for the waits for refunds and advertising money of keepers 46 and 49 too. The waiting events are then sent by `lifecycle/waiting-events.ts`, shared with `tenants.reopen`.
- **The payment page** (`packages/server/src/billing/open-checkout.ts`): `endStoredCheckout` judges the stored session by the code `billing.checkout` uses. A closed workspace gets `NOT_FOUND`, and a session made meanwhile is expired.
- **Closed and still charged** (`closing.ts`): the hourly part `closingEnds` ends those closed before repairs 18 too, through `endForClosing` and with the note of a closing. Chain E's decision leaves it to this step, so there is no contradiction.
- **Migration 5999**, the row in `docs/contracts/tenancy.md` and its CONTRACT line.

Existing code: nothing generic in this step, so nothing was searched for; the parts of the platform were used.

## Done when

Commands are `pnpm test <files>` unless said otherwise.

| Check | Exit | Result |
|---|---|---|
| 1 the two files are there | 0 | |
| 2 ended, ended-line | 0 | 2 files, 41 tests |
| 3 ended-days, auto, auto-switch, alert-rules, procedures | 0 | 5 files, 133 tests |
| 4 delete, line, line-pool, documents, refunds, settles | 0 | 6 files, 207 tests |
| 5 tick, runners, purge-late, export, export-delete, reopen, checkout-once, deleted-workspace | 0 | 8 files, 173 tests |
| 6 the slow suites, `ERP_SLOW_TESTS=1` | 0 | 5 files, 21 tests |
| 7 advertising, delete-advertising, delete-cancels | 0 | 3 files, 24 tests |
| 8 revenue/deletion, payments-cancel, billing/procedures | 0 | 3 files, 37 tests |
| 9, 10, 11 `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0 | each |
| `packages/server/test/billing` whole | 0 | 58 files, 1,396 tests |
| `packages/db` whole | 0 | 259 files, 6,081 tests, 1 skipped (slow) |
| `packages/server-admin` whole | **1** | 278 of 279 files, 4,937 tests passed, 1 failed (above), 4 skipped (slow, run in 6) |

- **Closed while its subscription runs**: `tenants/close-subscription.test.ts`: one end at Stripe, none twice; opened before the hour or while it begins: nothing asked; refused: it stays named. The day after the last paid period is in `ended-days.test.ts`.
- **Key off / on, days 83, 89, 90**: `ended.test.ts`. **A debt since the end**: it waits for an open refund and for a debt of the advertising money (`refunds.test.ts`, `advertising.test.ts`).
- **Bought**: before the run, before `retain`, `documents` and `objects`, between closing and removal, and while it is being saved: `not_closed`, open, every row there.
- **The payment page**: every case of the brief, and through the procedure in `packages/server/test/billing/checkout-once.test.ts`.
- **Found after the closing**: given back in one transaction, with a death right after it, for each way; one that staff closed stays closed; a runner that dies goes on once.
- **Staff's date**: `not_closed` or `extended`. **No `closed` mail**, **held ones not made again until ended anew**, **`payments.refunds`**: a case each.

## Reversals seen red

Each guard was taken out alone, its tests run, and put back (the tree was compared afterwards).

| Taken out | Red |
|---|---|
| `gone_at` in `heldSql` | 2 |
| `gone_at` in the stale withdrawal | 1 |
| a shut one is due too | 6 |
| the key asked first | 1 |
| order by `gone_at` | 1 |
| own words of the mail | 1 |
| asked once more before the mail | 1 |
| `closed_since` by `gone_at` | 30 |
| the page ended at the line | 10 |
| the page compared under the lock | 1 |
| `bought` | 3 |
| its wait for a save under way | 1 |
| the closing taken back | 13 |
| mark and closing in one transaction | 7 |
| staff's own closing at the line respected | 1 |
| only its own closing opened | 1 |
| clock ahead while it waits for the page | 1 |
| nothing cancelled in `check` for a shut one | 1 |
| two faults: staff told | 1 |
| `closed_at` is `gone_at` | 2 |
| alert joins for a shut one | 2 |
| `payments.refunds` for a shut one | 1 |
| hourly end without a note | 3 |
| asked whether still closed | 1 |
| not past the line | 1 |
| closed asked first in `createTenantCheckout` | 1 |
| closed asked in each round of the checkout | 1 |
| `NOT_FOUND` in the procedure | 1 |
| migration 5999 (the body of 5996 in its place) | 4 in `ended-workspace.test.ts`, 1 in `ended-line.test.ts` |

Two were green at first, so the tests were not good enough: "closed asked first" had no case with a subscription, and 5999 had none through the deletion. Both have one now.

## `closed_at` left in `lifecycle/**`

- `auto.ts`, step 2: a closed tenant without a date gets one; only a status `closed` has that fault.
- `operations.ts`, `GONE_AT_SQL` and `whenAutoDeletedSql`: a closed tenant without a date is not gone yet.
- `delete.ts`: written at the line (from `gone_at`) and cleared by `giveBack`; `cursor.tenant.closedAt` and the certificate's column keep their names and hold `gone_at`.
- `deleted.ts`, `export.ts`, `export-columns.ts`: columns of the certificate, the tenant row and a chat table.

## Answers the brief asks for

- **The closing at the line needs no `endSubscriptions`, and notes no "closing asked".** All is over by then; the note would hold back mails and the sweep. An `unpaid` leftover is cancelled in the phase `platform`, as before.
- **Two rules of the brief for 5999 cannot both hold in one case.** "A dated hold after the closing gives no day" and "no case gets an earlier day than without that hold": an older cancelled subscription beside an `unpaid` one, a hold heard of two days ago, closed yesterday. The new hold overwrites the old one, whose day is then unknown. The safe side was taken: 14 days from the closing count, so at most 14 days later than it could be (day 103 for 102 in the test), never earlier.
- **Cost of `billing_advance`**: not narrowed and not measured anew; 5999 is `workspace_end` alone.

Deviations:
- `test/tenants/close-subscription.test.ts`, `packages/db/test/platform/ended-workspace.test.ts`, `src/auth/tenant-data.ts` (one query; `auth-imports` allows it only there), `docs/RUNBOOK.md` (two additions), `docs/contracts/tenancy.md` and `tools/contract-frozen.json` are outside "Owns".
- The way "documents not written" cannot be reached by an automatic deletion in practice; it is proven with a stand-in for that one answer.
- The wait for the payment page is no new value of `waitingFor` (a contract): `deletion_stuck` names it after a day.

What stays open:
- An old invoice of an `unpaid` leftover paid in the portal in the minutes after the last look is not seen: the deletion goes on.
- When the attempts are used up between line and first removal, the workspace stays closed; `lifecycle_failed` tells staff.
- If the runner dies right after giving back, the waiting events are not sent again by it; `pnpm jobs:rebuild` does.
- In a rolling release an older server's runner that takes over a deletion at the line drops `closedHere`, and the workspace would then stay closed if something holds it. The key is off for everybody, so none is under way.
- `billing_closed_charged` may name a shut workspace with an `unpaid` leftover while its deletion runs.
- The comment of `payments.refunds` in `packages/api-contract-admin` still says "closed" only; that package is protected.

Skipped: none. No live check belongs to this step.

## Brought to main's head (1 January 2027, by the track session)

Built and reviewed on 7158ad2158 with S06 and S04c; brought onto main a41261b5da without a conflict. This commit already holds the three repairs of the independent review (TUI26S04b.review.md, which comes with the next commit, in the reviewer's own words): a leftover subscription is asked about at Stripe right before the line, a deletion whose tries run out at the line gives the workspace back, and 5999 brings no day forward. The plan had locked the migrations for this step against its own brief; it was corrected through `replan`. The red test of packages/server-admin/test/gate/entry.test.ts named above is repaired in main (f1c7ebd1c1).

## Closing block

- Decisions: eight lines `- TUI26S04b: ...` and one CONTRACT line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `GONE_AT_SQL`, `CLOSED_OR_GONE_SQL` (`lifecycle/operations.ts`); cursor `closedHere`, `pageSince`; `endStoredCheckout`, `WorkspaceClosedError` (`packages/server/src/billing`); `sendWaitingEvents` (`lifecycle/waiting-events.ts`).
- Changed older tests: `tenants/close-subscription.test.ts` (one case: the hour now ends it) and the model in `packages/db/test/platform/ended-workspace.test.ts`. `refunds`, `advertising`, `payments-cancel` and `checkout-once` only got more cases.
- Plan changes needed: none
- For the chain session: `test/gate/entry.test.ts` is red on HEAD without this step and will stop the whole run; its child program has to call with POST. The review `autobuild/reports/TUI26S04b.review.md` is owed: the CONTRACT line names it.
