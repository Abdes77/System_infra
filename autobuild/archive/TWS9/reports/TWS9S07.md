STATUS: DONE

Verify: exit 0 in 1326 s (`pnpm verify` to its end, in the background, nothing edited meanwhile or after: 1591 test files and 62830 tests passed, 27 files and 52 tests skipped).

UI deferred: track TWS9, step TWS9S07: a payment's page with "Refund": the amount (the whole or a part), a confirmation, and a new sign-in when `SIGNIN_REQUIRED` reason `fresh` comes back. It calls `payments.refund`. It must keep one `commandId` for one confirmation, also when it repeats the call. When the answer does not count the refund yet, it says that it is being made.

## Done when

| Item | Proof |
| --- | --- |
| refunds.test.ts: whole, part, two parts, each refusal, pending then succeeded, failed, returned, by hand with and without its event, dispute, feature off, audit | "an administrator gives money back" (4 cases), "it is refused, and nothing is reserved" (8), "Stripe says how it went" (4), "refunds made in Stripe's dashboard" (2). The audit row is compared in the first case: the user, the amount, no id of Stripe |
| the same command again at once, after success, after `forgetKeys()`, for half the amount; the job after `forgetKeys()`; `refund_double` | "the same command again is the same refund" (6 cases) and "finds one that was sent, after Stripe forgot its key, and sends nothing" |
| refund-races.test.ts, limit off: 50 rounds of 4 calls at once | "50 rounds of 4 calls at once: ...". Sums above the amount, repeated commands and refunds by hand whose events are lost, fixed seed. The test fails when these happen in fewer than 5 rounds each |
| the hand refund between look and send, limit on | "a refund by hand between our look and our sending: ours is refused and failed" |
| the last attempt with a hanging stand-in leaves a next try; a deleted job is revived | "Stripe hangs: ..." (the look hangs, and the sending hangs after Stripe acted), "a deleted job is revived, once, after two hours" |
| refund-child.ts killed with SIGKILL after each step and inside the settling change | "a process that is killed with SIGKILL", 6 cases. Keys are forgotten before the job and the repeat run |
| the isolation input has `swap: { paymentId: 'paymentId' }`, its valid call runs against the stand-in | `tenant procedure payments.refund: ...`. `prepare` makes A's payment at the stand-in and pays it there |
| `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract` | `Test Files 24 passed (24)`, `Tests 1377 passed (1377)` |
| the gate's commands | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0 |

After every case refunds.test.ts checks all its tenants: a refund that is `requested` has a try to come or the alarm `refund_stuck`.

Trials: nine faults put into the code one at a time and taken back, each failed at least one test: a resend that ignores the look; an unclear sending taken as refused; open refunds not counted; no next try when a refund still waits; the daily run not reviving; the handler called again; the first look not stored; disputes not looked at; a look about another payment let through. The first two ran only in a first series that overlapped with a second one. They were the first to run, before the overlap; the other seven were run again alone.

That overlap also overwrote `refunds.ts`, which was not committed yet, with a copy of `look.ts`. I wrote the file again from my own text and read the changes of `look.ts` and `facts.ts` in full. Every result in this report outside those two trials is from after that.

Limits of the proof:
- Stripe is the stand-in throughout, and time is moved in the rows.
- The process that is killed is the caller. A job killed in the middle is not tried with a real kill. Its one commit is covered by the look first and by the revival.
- The database guard of 4533 stands behind our own limit, so the races show that both together hold, not our sum alone.

For the reviewer:
- A refused sending ends a refund as `failed`. If two senders of one command are under way at once and one is refused for a reason Stripe does not keep under the key (access taken away in between), the row is `failed` while the other sending may act. The money is then stored as a refund of its own with the alarm `refund_double`, and it counts. Not tested.
- The amount is free as soon as a refund is `failed`. A bank that returns a refund more than three days after the payment is noticed by its event only.

Deviations:
- Outside "Owns": docs/ARCHITECTURE.md, one row in the table of section 10, because `packages/api-contract/test/contract.test.ts` compares it with the contract; rows.ts, the four alarm codes; test support.ts, the option `enforceRefundLimit`; isolation-jobs/payments.ts, the job's entry.
- `MergedFacts.alarm` is now the list `alarms`, because one look can bring several. facts.test.ts follows; what it checks for a mismatch is the same.
- hook.test.ts: `refund.created` was in the list of ignored types and is now a type we read. `refund.other` and `charge.refunded` took its place.
- `refund_double` also comes when a refund at Stripe names one of ours that failed, not only one that has its refund.
- A purpose this process does not know ends the call before anything is reserved.
- Reasons are in docs/DECISIONS.md, 10 lines `TWS9S07`.

Reuse: `applySnapshot`, `mergeFacts`, `lockPayment`, `paymentAlarm`, `commitChange`, `enqueueJob`, `assertMoneyActor`, the provider and its stand-in. No package was searched for: the step is specific to the platform. Nothing was copied.

Skipped: none. No live check belongs to this step.
