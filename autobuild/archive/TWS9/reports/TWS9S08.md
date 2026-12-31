STATUS: DONE

Verify: exit 0 in 1190 s (`pnpm verify` to its end, in the background; no file was edited during it, and only this report was written after it).

Found: none. One full-size dry run of the unchanged product (1,000 histories, seed 21) and three dry runs of 150 (seeds 8, 20 and 470162) gave 0 for all five counts. This is no recorded reading: `--dry` records nothing, and the plans were changed a little after the run of 1,000 (see "Faults put in").

## Done when

| Item | Proof |
| --- | --- |
| payments.test.ts proves the reading | 28 tests on hand-made books and rows. Each of the five counts has its own `describe`; "a refund by hand after the look is told and not judged"; "throws when it did too little of anything" (histories, kills, each kind of kill, lost, foreign, races). Runs with nothing wrong count nothing |
| `node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry` reaches its end with every kind of happening and kill | On the final code: exit 0 in 165 s, seed 470162, `never met: nothing`. 27 kills (5 session.received, 4 session.done, 4 refund.received, 3 refund.done, 2 handler, 3 committed, 6 random), 93 lost events, 38 foreign ones, 45 races for refunds, all five counts 0 |
| autobuild/kpi.json and docs/KPI_LOG.md unchanged | `md5sum` of both is the same before and after; `git status` does not list them |
| `pnpm test tools/kpi/test/payments.test.ts` passes | `Test Files 1 passed (1)`, `Tests 28 passed (28)`. One of the runs also printed vitest's "close timed out after 10000ms"; the two runs after it did not |
| no process and no database `erp_payments_kpi` is left | `pgrep -f "payments-worker\|payments.mjs"` and `pg_database` show nothing after the final run, and nothing after a run ended by SIGINT at 25 s. SIGTERM has the same handler and was not tried |
| the gate's commands | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0 |

The run of 1,000 (`--dry --gate`, 355 s, exit 0) did enough to be recorded: 176 kills, 21 to 28 of each kind, 640 lost events, 212 foreign ones, 313 races.

## Faults put in, to see whether the measurement finds them

Done in a copy of the repository outside the working tree, which is deleted; no product file was touched here.

| Fault in the product | Result |
| --- | --- |
| the `paid` effect is written in a second change after the state | `paidWithoutEffect` 4 (100 histories) |
| a refund is sent again without looking for it first | `wrongState` 1 (100 histories) |
| the payment of an event is looked for in every tenant | `foreignAccount` 17 (60 histories) |
| the daily job compares nothing | 0 at first, then `wrongState` 9 (150 histories) |
| the look before a refund is not stored when it shows refunds | 0 at first, then `refundedBeyond` 1 (150 histories) |

The last two were missed in two runs each (100 and 150 histories); a third run of the daily one (60 histories, with extra output) showed `wrongState` 1. The steps of a history followed each other so fast that a late event was answered with what came after it, which healed the lost ones. I changed the plans: in 70 % of the histories a step now waits for the events before it, and refunds by hand are more frequent. Both faults were found in the next run. No rule of the reading was changed for this. `effectWithoutPayment` was tried only with hand-made rows.

After the run of 1,000 I changed the draw once more, so that a small run meets "never opened" and "paid in another currency" (seed 20 never met the first). The final 150 and the verify are on that code.

For TWS9S08b:
- `refundedBeyond` and `wrongState` rest on rare meetings: one finding in 100 to 150 histories for two of the faults above. One run with 0 is weak proof against such a fault; several seeds are better.
- `--seed` repeats the plans, not the timing, so a finding may need more than one run to come back.
- The suite entry is not made here.

Search for existing code (rule 14): none. The harness is specific to this product; it follows tools/kpi/billing.mjs and uses the installed `postgres` package.

Deviations:
- The clock is moved by the local superuser, not the migrator: row level security shows the migrator one tenant at a time and lets it change nothing in `jobs.due`. Besides the listed columns it moves `next_run_at` of the schedule `payments.daily` and the pause of a queued repeat.
- For the first daily run only `looked_at` moves, by a day. When the clock passes `expires_at`, the harness ends the open pages at the stand-in, which goes by the real clock.
- `foreignAccount` does not judge `intents.read` and `sessions.list` for an account and intent that one of our forged events names (17 in the final run). The product asks the event's own account whose intent it is. They are counted apart and shown. The reviewer should look at this exemption first.
- `wrongState` is stricter than the brief's table: it also counts refunds no row knows, refund rows and sums that differ from the books, and refunds or ended payments without their effect.
- The look before a reservation is the first `refunds.list` answer the called process got after the call came in. If two calls of one process overlap, the earlier answer accuses less, so a fault inside those milliseconds could be missed.
- `forgetKeys()` waits until no opening, refund call or refund job is under way; at Stripe a day lies between.
- The workers run the schedule `payments.daily` alone; jobs of every queue run as in `pnpm worker`.
- Command ids in the harness come from `crypto.randomUUID()`: a plain `.mjs` tool cannot import `newId()`.
- The reasons for all but the last are in docs/DECISIONS.md.

Skipped: nothing. No live check belongs to this step.
