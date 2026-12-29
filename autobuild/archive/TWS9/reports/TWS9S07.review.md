# Review of TWS9S07

No changes needed.

I read the brief, the whole diff, and around it `provider/stripe.ts`, `provider/transport.ts`, `errors.ts`,
`access.ts`, migration 4533 and the job runner (`packages/jobs/src/run.ts`). I then tried to refund more than was
paid, by reading and with probes of my own against the stand-in. The probe file is deleted; the working tree is as
the builder left it.

## Tried, and held

- **Two calls at once, different commands.** Both reserve under the payment's lock (`for no key update`), and the sum
  is read by a statement after the lock. A `requested` row counts. The trigger of 4533 stands behind it.
- **The same command at once, for the whole amount, Stripe's limit on** (probe, 5 rounds of 4 calls): one row, one
  refund at the stand-in, no alarm, every caller answered `refunded`.
- **A retry after a time-out, and a day later.** Every sender but the first looks before sending
  (`resumeRefund`). Look and sending share one provider object, so its time budget bounds the gap between them. The
  first job runs 60 s after the reservation; the caller's provider has 20 s from its look.
- **A resend answered 409, 429, 401, 408 or 500** (probe): the row stays `requested` and counts. A stored 500 is
  replayed by the stand-in as by Stripe (`replayed_failure`), so that refund waits until the key is forgotten; the
  hourly try covers it.
- **A failed refund that shows up later** (probe): a sending refused with 400, then a refund at Stripe with our
  reference. Our row stays `failed`, the money is stored as a `provider` row, the alarm is `refund_double`, the
  handler is called once, and a further refund above what is left is `refund_too_large`. This is the case the build
  report names as not tested at this level; `facts.test.ts` has it for the pure function ("one that was refused").
- **A refund by hand:** found by the look of step 1 before anything is reserved; between look and sending Stripe's
  own limit refuses ours and the row is `failed` (tested).
- **A `refundRef` someone else wrote:** it settles ours only when the row is of this payment, `requested`, without a
  provider id and of the same amount. A stored provider id wins over a reference edited later. A reference to a row
  of another payment finds nothing. A failed refund with our reference frees our amount, but the real one, if there is
  one, is then stored as a row of its own with the alarm, and counts.
- **Every way out of `requested`:** the merge with a refund at Stripe that carries our reference, or
  `settleRefused` after a refused sending (4xx without 401, 408, 409, 429, without an unclear try before it, and no
  idempotency conflict). Nothing else writes `state`. A refused or failed look writes nothing.
- **Never without a next try or an alarm:** the reservation queues the job; a run either settles, writes the next try
  in the commit of its result (`stillWaits`), throws to the queue, or postpones on the last attempt. A run that is
  cut or has no place at the database is found by `payments.daily` after two hours. After 7 days the alarm.
- **Another tenant's id, a support session, an old sign-in, a system actor:** every query is by `tx.tenantId` of the
  host's or the job's database; `refundPayment` refuses `userId === null` and `staffId !== null`; the procedure calls
  `assertMoneyActor`. Tested in `refunds.test.ts`, `procedures/payments.test.ts` and the isolation suites.
- **Logs, audit rows, outbox events and answers** hold our ids, amounts and Stripe's error code (checked by
  `PaymentProviderError` against a fixed shape), and no id, address or answer of Stripe.
- **Tests:** they run against the stand-in and the real runner, mock nothing they claim to prove, and each "Done
  when" item has its case. The changes to existing tests are the ones the brief names (`refund.*` no longer ignored,
  `alarm` became `alarms`).
- No frozen contract file changed. Nothing was copied; `mulberry32` in the race test is the inline snippet other
  tests of the repository already use.

## Found and left

- **Low:** a payment has one `alarm_code`. When a refund is older than 7 days (`refund_stuck`, no further try) and a
  later look sets another alarm on the same payment, the row is `requested` without a try and without
  `refund_stuck` until the next daily run, which sets it again and overwrites the other. Both alarms were sent to the
  operators when they happened, and the row counts throughout. The single column is from 4531 (TWS9S02), outside this
  step.
- **Low:** the comment at the head of `jobs.ts` still says that `payments.daily` costs a tenant without payments two
  reads; it is three now. Not changed: style only.
- **For TWS9S10b (documents):** the case in the build report, "one sender refused for a reason Stripe does not keep
  under the key while the other acts", ends as `failed` plus a `provider` row with `refund_double`. It belongs in the
  runbook as a thing an operator may see.

## Commands run

- `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract`:
  24 files, 1377 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run, as the brief says for a review without changes; the builder's ran to its end
  on this tree.
