STATUS: DONE

# Review of the repairs of TUI26S04b

Verdict: approved with the changes below, while `lifecycle.auto_delete` stays off. The three repairs do what they say. I found one way left in which a workspace that had just paid was deleted, and one in which a day still came earlier than said. Both are closed, each with a test that was red first.

## Found, by weight

1. **High, repaired: the next deletion deleted a customer who had just paid.** A first deletion closes the workspace at its line, may have closed the database for good, and fails. The repair's report left open that the next one (24 hours and 7 days later) asks nobody. I ran it: the old debt paid at Stripe, its event missing, and the second deletion ended `done`. Now an automatic deletion after such a failed one asks Stripe in `check`, right before it cancels anything (`closedByFailed`, `packages/server-admin/src/lifecycle/delete.ts`). One that runs: the row is brought up to date and the deletion ends `extended`. No answer: it waits an hour. Two tests in `ended-line.test.ts`.
2. **Low, repaired: 5999 took a deletion asked for by staff for one on its day.** Staff may ask on any day. Closed 91 days ago with 13 days to go, a staff deletion ends the `unpaid` subscription and then fails: the day went from 13 days ahead to yesterday, so the next automatic deletion could come about 5 days before the day that had been said. Still 90 days from the closing. Now only an automatic deletion counts (`requested_by is null`); it cannot start before its day. A staff deletion never looks at the day, so it cannot put itself off. One new case and a new row in the model of `ended-workspace.test.ts`, both red before.
3. **Low, repaired: no alert named a deletion that stands at its line because Stripe is silent.** `deletion_stuck` now names one that stands there for a day with nothing removed, while its switch is on. Test in `alert-rules.test.ts`, red before.

`docs/RUNBOOK.md`, `docs/DECISIONS.md` and the comments say the same.

## The seven questions

1. **`delete.ts`, `operations.ts`: right.** Every further try asks before it goes on. Giving back is one transaction under the tenant's lock with the lease-fenced checkpoint, so of two tries one stops. A workspace staff closed stays closed, and so does one whose removal began. One whose database was closed for good is opened in one case only: somebody uses it. That was so before (`bought`), nothing is removed, and it ends `failed` for staff to see. With silence it waits open and does not come to the line again until Stripe answered, so nothing is taken back and forth each hour: no mail, no audit row, no money settled twice.
2. **`tick.ts`: right.** The lease is renewed at each try, so an owed cleanup comes about once a minute and goes to the back of the row. It holds up no other operation or cleanup. Each failure is reported and the operation stands as `failed` with its alert. The files are let go of all the same.
3. **`PHASES_BEFORE_REMOVAL`: right.** No TypeScript reads an unknown phase as `check`. The SQL of 4534 and 5991 still names `purge` and `platform`, but also reads the mark, which a deletion past its line has. Only a phase without the mark would be missed there: a newer release must keep the mark.
4. **5999: right after finding 2.** Never under 90 days (or the days that are kept) from the closing and from the last paid day that is known. At most 14 days from the closing for a hold that may have stood, so nothing is put off for ever. NULL and `infinity` leave the day as it was or later. Against 5996 only `workspace_end` differs, and its name, arguments, columns and rights are the same, so older code runs beside it. The rare order is rare and worded truly: an end planned for a date beyond the paid period and more than 14 days after the closing, taken back at Stripe while closed, and nobody paid since. An early end by Stripe does not do it, for an end that was planned writes no new hold. To close it the hold of the closing would have to be stored; I left it.
5. **The contract:** see below.
6. **Older tests: none is weaker.** The two cases about an `unpaid` one say now that a deletion is under way, which the rule needs; the same end without one has its own cases. The clock in `ended-line.test.ts` starts with the database's instead of two hours ahead, and its assertions stand. The model compares more worlds than before.
7. **RUNBOOK, DECISIONS, comments:** true. Three sentences changed with findings 1 to 3.

## The contract

Changed frozen file: `docs/contracts/tenancy.md`, the row `workspace_end(tenant_id uuid)`; its hash stands in `tools/contract-frozen.json` and in the CONTRACT line. I made one change to it: "an automatic deletion ... (`tenant_operations`, `requested_by` null)". I approve the change: the row says what 5999 does, and only `delete_at` and `keep_until` of a closed workspace change. My own words in it, and findings 1 to 3, have had no second reader.

No file under `packages/*/test/contract/` changed.

## Open, before the key goes on

- **A debt paid between the last question to Stripe and the first removal, its event missing, is not seen.** Mostly seconds. RUNBOOK: cancel such a subscription and void its open invoices first.
- **A workspace that staff closed is not asked about at Stripe.** The automatic deletion cancels an `unpaid` subscription whose debt was paid when that event is missing. Older than this step. Asking there too would be safer; it changes what happens to every closed workspace, so I left it.
- **Somebody who paid after finding 1's first deletion stays closed** until staff act. `lifecycle_failed` names the workspace.
- **`deletion_stuck` is silent for a deletion at its line whose switch went off since.** The log line `subscription.unanswered` stays.
- The rare order of 5999; a later date of staff for a closed workspace without a known paid day (since 5996); waiting events after a death right after giving back (`pnpm jobs:rebuild`).

## Commands, in the last form of the code they test

| Command | Exit | Passed |
|---|---|---|
| `pnpm test packages/db/test/platform/ended-workspace.test.ts packages/db/test/platform/ended-closed-paid.test.ts` | 0 | 75 |
| `pnpm test packages/server-admin/test/lifecycle` | 0 | 613 in 30 files |
| server-admin `test/export-delete`, `test/tenants`, `test/payments-cancel.test.ts`, `test/revenue/deletion.test.ts` | 0 | 220 in 18 files |
| `pnpm test packages/db/test/platform/ended-` | 0 | 210 in 8 files |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0 | each |

`erp_dev`, `erp_test`, `erp_multi_platform` and `erp_moved_platform` were made anew with the changed 5999; no other database.

Not run: the billing tests of `packages/server` (no code changed there), the slow suites (`ERP_SLOW_TESTS=1`), the whole `pnpm verify`. Not checked: the real Stripe (the stand-in answers in every test), and a rolling release with an older runner.
