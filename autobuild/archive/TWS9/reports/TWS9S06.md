STATUS: DONE

Verify: exit 0 in 1182 s (`pnpm verify` to its end, in the background, nothing edited meanwhile: 1589 test files and 62752 tests passed, 27 files and 52 tests skipped).

## Done when

| Item | Proof |
| --- | --- |
| look.test.ts: each line of the table | "payments.look", 9 cases (queued at 31 minutes; not there or not started; no page before and after its time; opened between read and lock; still open; over 14 days; no key; no id) |
| a lost event, job and event at once, lost `expired`, lost dispute, feature off | "an event that never came", 5 cases |
| 60 payments in 3 daily runs, each compared once | "compares 60 payments in 3 runs, each once, oldest first": 25, 25, 10, then none |
| the last attempt: hangs, refuses, the handler throws | "the last attempt", 7 cases: the next look is in an hour, or in a day for a refusal; one case goes through the queue with all five attempts |
| a look cut by the runner and a job deleted with plain SQL are revived, also for a payment never opened, which then expires | "a look that got lost", 5 cases |
| a payment that fails every time does not block the 26th | "one payment that fails every time does not hold up the 26th" |
| look-child.ts killed with SIGKILL before and right after the commit | "a worker that is killed with SIGKILL", 4 cases (paid and still open, before and after). The job then expires in a real queue and the next run takes it as attempt 2 |
| entries in isolation-jobs/payments.ts that name B's and C's payment ids | `tenant job payments.look` and `tenant job payments.daily` pass. B and C each hold an overdue payment, and the provider is asked about A's alone |
| `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/registry.test.ts packages/jobs` | `Test Files 28 passed, 1 skipped (29)`, `Tests 473 passed, 3 skipped (476)` |
| the gate's commands | `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: each `verify: ok` |

The tests of look.test.ts compare `look_at` with the pointer in `jobs.due`, so a time without a job does not pass.

Trials on look.ts, each taken back. Four made at least one test fail: the job queued only when there is no next look; the last attempt handled like any other; a payment opened meanwhile not noticed; a failed comparison not noted. A fifth, `skip locked` taken away, failed nothing at first; I added a test for it ("a payment that somebody is working on is not waited for"). I did not repeat that trial with the new test.

Limits of the proof:
- Stripe is the stand-in throughout.
- Time is moved in the rows and pointers; no test waits 31 minutes. The daily job is run by the real runner with the data a schedule gives it. The schedule is checked as registered, not run by a scheduler.
- That a tenant without an account costs one read of the account is read from the code. The test counts only the read of the payments, and that nothing is written and Stripe is not asked: `platformApi()` makes a new object at each call, so a spy on it sees nothing.

For the reviewer, what the brief's rules leave open:
- A payment for which Stripe always gives an unclear answer (`unavailable`, `bad_answer` included) fails the daily run each time, as the brief says, and is the oldest again the next day. Until it is three days old, the comparison of younger payments waits behind it. The looks of started payments do not depend on this; a lost dispute could be missed.
- A payment never opened whose look is overdue after 15 days gets the alarm and does not expire, as the brief says.
- hook.test.ts (TWS9S05) has a spy on `platformApi()` that can never see a call, for the reason above, so its `expect(find).not.toHaveBeenCalled()` proves nothing. Not changed here.

Deviations:
- Outside "Owns": rows.ts, the alarm code `payment_stuck`; apply.ts, `purposeOf` is exported (`applySnapshot` and `mergeFacts` are unchanged); prepare.ts also exports the name of the job and `isId`.
- Outside "Owns", test support: preparing a payment now writes one more outbox row, `job.payments.look`. `outboxOf` in payments-rig.ts leaves that topic out. The query in open.test.ts leaves out what was written with the payment's own row, so a look queued by an opening would still show.
- A look that finds the payment moved on between its read and its lock looks once more instead of ending.
- An error on the last attempt that is not Stripe's also goes to `reportError`. A busy database is thrown on even then, because the runner queues the job again without using an attempt.
- "At most 200 a run" is four transactions of 50. If more are left, the run also answers `again`.
- Reasons for these are in docs/DECISIONS.md, 7 lines `TWS9S06`.

Reuse: `defineJob`, `defineSchedule`, `enqueueJob`, `applySnapshot`, `refreshAccount`, `lockPayment`, `reportPaymentAlarm`, `scrubError`, `reportError`. No package was searched for: the step is specific to the platform. Nothing was copied.

Skipped: none. No live check belongs to this step. No UI was left out.
