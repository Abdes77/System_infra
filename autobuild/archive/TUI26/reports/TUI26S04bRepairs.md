STATUS: DONE

Repairs of TUI26S04b after the second independent reading. All three faults exist; each was seen red first. One point was added by the coordinator on the way (4). `lifecycle.auto_delete` stays off.

## What was wrong, what is done

1. **Stripe asked only before the line.** True. A try that finds the workspace past the line, closed by it and with nothing removed, now asks our rows and Stripe again (`askAgain`, `packages/server-admin/src/lifecycle/delete.ts`). One that runs: given back by the one `giveBack`, `not_closed`. Silence: given back too, and it waits an hour open, no try used. Given back rather than kept closed, because a waiting deletion whose switch goes off is not claimed any more and would leave it closed for good. Only where a try may have closed the tenant's database for good it stays closed, `running`, and is asked about at every tick, no try used.
2. **`giveBackFailed` had one try.** True. What is owed throws `CleanupOwedError`; the tick then keeps the lease and the cleanup comes again until it went through. Also when it could not even begin because the platform database gave no answer. Repeating does nothing more. Giving back and each retained file run each on its own. Any other failed cleanup is reported and not repeated, as before.
3. **5999 could bring a day forward.** True, a) and b). The two rules cannot both hold by the hold alone, so who ended the subscription decides. A deletion under way when the hold was written, with the kept days over: the hold gives nothing (it does not put itself off). Anybody else: 14 days from the closing count, also where no hold stood: up to 14 days later than it could be, once, never more. A hold that stood counts also when no last paid day is known any more. The model in `ended-workspace.test.ts` has both orders and the worlds with and without a deletion.
4. **Added: "nothing removed yet" is named by its phases.** It was the other way round in four places (`removalBegunSql`, `removalSealedSql`, `pastLine`, `BEGUN` of `reopen.ts`), and an unknown phase was read as `check`, so the deletion would have begun anew. Now `PHASES_BEFORE_REMOVAL` (`check`, `retain`, `documents`, `objects` without `filesRemoved`); every other phase counts as begun. A server that does not know a phase leaves the cursor as it is and ends `failed` `unknown_phase`; the workspace is never opened again, by staff neither. 5991 and 4534 are not touched. **For the chain with the phase `names`:** it must add `names` to `DeletePhase` and its own `case`; the lists need nothing if `names` comes after the removal began.

Words made true: `docs/RUNBOOK.md` (the window, silence, `unknown_phase`), `docs/DECISIONS.md` (the line with "never earlier" corrected, new lines), the row `workspace_end` of `docs/contracts/tenancy.md` with its CONTRACT line, the comments in 5999, `delete.ts`, `operations.ts`, `tick.ts`.

5999 was changed in place. `erp_dev`, `erp_test`, `erp_multi_platform`, `erp_moved_platform` were dropped and made anew; they hold the file as it is now.

## Seen red without the repair (each put back)

| Taken out | Red |
| --- | --- |
| the question past the line | 6 of ended-line |
| silence: waits without giving back | 3 |
| silence, database closed for good: counted as a failed try | 1 |
| giving back no longer owed | 1 |
| files skipped when giving back fails | 1 |
| the tick clears the lease all the same | 3 |
| a cleanup that could not begin | 1 |
| 5999 as it was before | 6 |
| 5999 without "a hold stands when no paid day is known" | 5 |
| 5999 without the exception for the deletion | 2 (one through the runner: it puts itself off) |
| 5999, exception without "kept days over" | 1 (whole table) |
| `names` counted as before the removal | 1 |
| an unknown phase read as `check` | 2 |

## Commands, in their last form, one after the other

| Command | Exit | Passed |
| --- | --- | --- |
| `pnpm test packages/db/test/platform/ended-workspace.test.ts` | 0 | 53 |
| `pnpm test packages/server-admin/test/lifecycle` | 0 | 611 |
| server-admin `test/export-delete`, `test/tenants`, `test/payments-cancel.test.ts`, `test/revenue/deletion.test.ts` | 0 | 220 |
| `pnpm test packages/server/test/billing` | 0 | 1398 |
| the five slow suites of check 6, `ERP_SLOW_TESTS=1` | 0 | 21 |
| `pnpm test packages/db/test/platform/ended-` (not asked for; same helper) | 0 | 209 |
| `node tools/verify.mjs --only typecheck` | 0 | |
| `node tools/verify.mjs --only lint` | 0 | |
| `node tools/verify.mjs --only check` | 0 | |

The whole `pnpm verify` was not run, as told.

## Older tests changed

- `ended-workspace.test.ts`, "the end of an unpaid one after the closing leaves the day as it was: the deletion ends it itself", and `ended-closed-paid.test.ts`, "no debt was heard of, and it is ended after the closing: from the closing too": neither said that a deletion was under way; now they do, for the day stays only then. The second failed in the first full run. The same end by Stripe or staff is 14 days later and has its own case.
- `ended-workspace.test.ts`, the model (`holdGives` in the place of `stoodBefore`).
- `ended-line.test.ts`, the same rule through the runner: its clock began two hours ahead of the database's; it begins with it.

Frozen file changed: `docs/contracts/tenancy.md`.

Deviations: `packages/server-admin/src/procedures/reopen.ts` and `packages/db/test/platform/ended-closed-paid.test.ts` were changed too, both inside the allowed packages.

Skipped: nothing.

## What stays open

- A debt paid between the last question of a try and its first removal, its event missing, is not seen. Mostly seconds, as long as that stretch of one try takes. RUNBOOK: cancel such a subscription and void its invoices before the day.
- Database closed for good and Stripe silent for ever: closed and `running`, no alert; only the log line `lifecycle: subscription.unanswered`.
- Tries used up after the closing for good, or one nobody could prove undone: stays closed, `lifecycle_failed` tells staff. The next deletion is one of a closed workspace and does not ask whether an old debt was paid. In the RUNBOOK.
- 5999 does not know an end planned for more than 14 days after the closing that was taken back at Stripe while closed, of a subscription nobody paid for since: 14 days count, which can be earlier than was told.
- A later date of staff for a closed workspace with no known paid day does not count in `workspace_end`. So since 5996; not changed.
- A process that dies right after giving back leaves waiting events unsent until `pnpm jobs:rebuild`.
- The review `autobuild/reports/TUI26S04bRepairs.review.md`, which the CONTRACT line names, is still to be written.
