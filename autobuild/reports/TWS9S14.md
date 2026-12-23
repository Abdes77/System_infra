STATUS: DONE

# TWS9S14: Refunds and accepting a differing sum, by the repaired spec

Verify: exit 0 in 1518 s

The run began after the last change of a file; its log is `.tmp/tws9/verify-TWS9S14.log`.

## Done when

The brief's own test command, together with the other suites that use the row factories, the mails and the deletion of a tenant: 89 files, 4,456 tests passed. After that one fix followed (`apply.ts`: a refund that had been refused is not told a second time) with a test of its own; then all of `packages/server/test/tenant-payments`, and the full verify above, ran on the final code.

- **payments-tables.test.ts.** The guard as `erp_client` (and `erp_admin`): the limit beside Stripe's total and the rows `asked`, 14 changes of a state, two and six connections at once, and a total that another connection is writing.
- **refunds.test.ts, "the walk".** 16 stops for lines 3 to 13, each run six times: with nothing else, (a), (b), (c), (a) and (b), (a) and (c), at a stand-in without a limit. (b) and (c) are stored while the look of the next try is under way, the hardest moment. Lines 1, 2, 14 and 15 have tests of their own.
- **The case that would pay twice.** I changed `resumeRefund` for a moment and put it back:
  - deciding by merged facts whose order goes by `looked_at`: 5 with (b) and 5 with (a) and (b) failed, four tests;
  - deciding by merged facts whose order goes by `merged_look_at`, as it is now: those passed, because a failed look and a mismatch do not touch that time. So I added a test, "5: the look of the next try is dropped as the older one and shows it all the same", and it failed;
  - without the second read of the row before sending: "15: one is refused while the other still looks" failed.
- **Ours, by hand, both, with every event lost, repeated or swapped.** The total equals the stand-in's `amount_refunded`, and what the purpose heard adds up to it. A refund that fails after `done`, and a `differs` payment given back in part, in full and in another currency.
- **refund-races.test.ts.** 50 rounds of 4 as before, and 40 rounds of two or three senders of one command with one refused.
- **refund-child.ts.** Killed with SIGKILL at seven places of the call, the new look included, and at four of the job.
- **look.test.ts.** Refunds that are 10 and 29 days old, ours and by hand, fail with the event lost: the daily run lowers the sum, the purpose hears it, the admins are told once. After 31 days the payment is left alone, unless a refund is still under way.
- **accept.test.ts.** 16 tests, each point of the brief.
- **The matrix.** `payments.refund` answers in `restricted` and `shut`; the three account procedures as before.
- **KWS20, dry, 150 histories, `--gate`: exit 0**, twice, the second time on the final payment code. `tws9-par.sh` prints only `ok`; `--gate` exits 1 when a count is not 0.
- **The gate's commands**: `ok` for typecheck, lint, check and KWS20.
- **notices.test.ts.** The tenant's name, its host and the payment id are taken out first; the pattern is the same. The same mistake was in `apply.test.ts`, `hook.test.ts` and `open.test.ts` (two places): they looked for digits such as `1234`, `24950` or `db8` in texts with random ids and times. All use `withoutIds` in `support.ts` now.

Tests changed:

| Test | Old rule | Requirement |
| --- | --- | --- |
| facts, apply, refunds, refund-races | a row and a call of `refunded` for each refund; pending does not count | Q45.905, Q45.907: Stripe's total, the difference once a look |
| facts, apply | refunds of a look that began earlier still count | "only from the latest look" |
| facts, refunds | alarm `refund_returned`, the purpose hears nothing | Q45.905, `refund.failed`: negative difference, the admins are told |
| facts | a live refund of a row that failed is a `refund_double` | the walk, line 15: `done` after all |
| refunds | no try after 7 days, the alarm on the payment | "repeats until Stripe answers"; `refund_stuck` in the row |
| hook, "given back in Stripe's dashboard", swapped | two effects | the first look finds both |
| procedures/payments | refused while the workspace is read-only | Q45.909 |
| payments-tables, tenant-rows | sources, `told_at`, four states | the new 4533 |
| isolation-jobs/payments | look, send | look, send, look |
| tools/kpi/test/payments | one effect a refund; money that differs cannot be given back; an alarm excuses a refund without a next try | as above, and Q45.907 |

No other test was removed or loosened.

Deviations:

- **A look can be older than its beginning says.** Two looks that overlap can read the list of refunds in the other order than they began. "Latest" goes by the beginning, so a total could have fallen for a moment and that much more could have been asked for. A list that misses a refund we know, or shows one alive that failed, now changes nothing (`isBehind` in facts.ts). For refunds by hand this is found by the sum only, so it can miss one when another failed; the next look puts it right.
- A second text for the mail, `refund_unclear`, for an account that is closed. The notice in the notification centre is the one the brief names.
- The admins are also told when a refund of ours failed without the total falling and nobody waits for the answer.
- `refund_requested` no longer carries the amount of the payment, only that of the refund and the currency that came in.
- `books()` of the stand-in shows the charges. The stand-in already left failed refunds out of the total; a test proves it now.
- `acceptPayment` answers `payment_not_checked` also when Stripe refuses the look for another reason than the access.
- In KWS20 a payment that differs is now given back too, so `refundedBeyond` is measured by what came in.
- 13 lines in `docs/DECISIONS.md`.

## For the reviewer

- **What is left of line 15.** Between the last read of the row and the arrival of the sending at Stripe (milliseconds) another sender of the same command can be refused, and a third call can reserve the freed amount. Then only Stripe's own limit keeps the money. Our code cannot close this without a transaction that stays open during the call, or without leaving the refused row `asked`, which the walk rules out.
- The owner of the account can take our name off a refund in Stripe before we have seen it; the job would then send it again. Stripe's limit bounds it.
- For an account that is closed for good, the daily run still tries payments with a refund under way or given back in the last 30 days, and notes each as failed: one line of the log a day for each.
- `acceptPayment` claims its command in `tenant.command_log`. If `sites.orders.accept` (TWS10) claims the same `commandId` for an action of its own, one of the two gets `key_reused`.

## Existing code (rule 14)

Nothing generic was written, so no package was searched for. Used: `claimCommand`, `commitChange`, `enqueueJob`, `tellAdmins`, `applySnapshot`, `lockPayment`, the provider and its stand-in. No file was copied.

Skipped: none. The live check of the track belongs to TWS9S10.

UI deferred:

- Track TWS9, step TWS9S14: at a payment, the refunds of ours with their state (`asked`, `done`, `failed`, and `account_closed` with "look in Stripe") and the total given back. Giving back is `payments.refund`; accepting a sum that differs is `acceptPayment`, offered by `sites.orders.accept` (TWS10). No procedure lists payments or refunds yet, and the notice `payments.refund_failed` has no link until this screen exists.
