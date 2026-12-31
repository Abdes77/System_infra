# TWS9S07 · Refunds

## Outcome

An administrator gives money back, wholly or in part. Never more than was paid: not with two calls at once, not when the same call is repeated a day later, not beside refunds made by hand in Stripe's dashboard, not after a crash between our row and Stripe. Refunds made at Stripe itself show up here too.

## Read

- autobuild/SPEC.md: `refundPayment` in the contract, Q45.905, Q45.907, Q45.909; packages/db/migrations/tenant/4533_payment_refunds.sql; packages/server/src/tenant-payments/{types,errors,access,rows,facts,apply,events,look,jobs,index}.ts and provider/index.ts
- packages/server/test/tenant-payments/payments-rig.ts; packages/api-contract/src/contract/payments.ts, packages/server/src/procedures/payments.ts, packages/server/test/procedures/payments.test.ts (head)
- packages/server/test/isolation-inputs/{payments,schedule,types}.ts, packages/server/test/isolation/world.ts (grep `payment_accounts` and `scheduleBookingId`), packages/server/test/isolation-jobs/payments.ts

## Owns

- packages/server/src/tenant-payments/refunds.ts; the refund part of facts.ts, apply.ts, events.ts, look.ts and jobs.ts; index.ts
- `payments.refund` in the contract and the procedures; its isolation input, the key `paymentId` in isolation-inputs/types.ts and a paid payment per tenant in isolation/world.ts; the job's isolation entry; packages/server/test/procedures/payments.test.ts
- packages/server/test/tenant-payments/: refunds.test.ts, refund-races.test.ts, refund-child.ts (new); facts, apply, hook and look.test.ts and payments-rig.ts (TWS9S05 tested `refund.*` as ignored; that case changes here); docs/DECISIONS.md

## Rules of this track

- The tenant comes from the host, the connected account, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`
  (at least one event); ids from `newId()` of `@erp/db/id`; times in UTC; money in whole minor units with a currency code.
- No card data, no key, no pay token, no address of a payment page and no provider event or answer in a log, an audit row, an
  outbox event or an answer. Errors are logged only through `scrubError` (`packages/server/src/adapters/scrub.ts`).
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`: the owner's company takes no fee.
- No call to a real provider, no real key. A missing `STRIPE_CONNECT_*` variable switches the feature off; it never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Lists several tracks add to get one line each. Tracks TWS5, TWS7 and TWS18 are built at the same time on other branches: touch only what "Owns" names.
- Decisions: lines `- TWS9S07: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## Interfaces

**`refundPayment(db, actor, { paymentId, amountMinor, commandId })`** as in the spec → `PaymentRow`. It sees no session, so its callers check the sign-in through `assertMoneyActor`; it refuses an actor without `userId` or with `staffId` itself (`ForbiddenError`). Not configured → `ValidationError` path `payment` / `payments_not_configured`.

| | Step | Killed after it |
| --- | --- | --- |
| 0 | **Read.** Not of this tenant → `NotFoundError` of `@erp/records`; never paid and without a session → `payment` / `payment_not_paid`. **Seen before?** A row with this command: another payment, amount or user → `commandId` / `key_reused`. The same: `failed` → `refund_refused` again; `pending` or `succeeded` → answer the payment, send nothing; `requested` → go to 3 as the job does (look first) | nothing changed |
| 1 | **Look.** `readPayment` and `applySnapshot`, so that refunds made by hand are in our rows. Unavailable or refused → `payment` / `payments_provider_unavailable` or `refund_refused`, nothing reserved | nothing reserved |
| 2 | **Reserve**, one `commitChange` (action `payments.refund`): lock the payment `for no key update`; 0 again under the lock (seen meanwhile: go on as 0 says); `payment` / `payment_not_paid`, `payment_disputed` (the bank decides, a refund would pay twice); `amountMinor` / `invalid_amount` (whole, above 0), `refund_too_large` (above the amount less all refunds that are not `failed`). Insert the row `requested`; queue `payments.refund.send` for one minute later. The trigger of 4533 holds the limit again | the job sends |
| 3 | **Send**, no transaction open: `createRefund`, idempotency key **the refund row's id**, the payment's own `account_id` | the job looks first, finds it |
| 4 | **Settle**, one commit: lock the payment, then "Merging" with Stripe's answer. `refused` → row `failed` with the code, the caller gets `refund_refused`. `unavailable` → nothing; the row stays `requested` and counts against the limit; the payment is answered as it is | the job settles again, `told_at` keeps the effect single |

**Looking first.** Everyone but the very first sender reads the refunds of the intent before sending and takes the one whose `refundRef` is this row's id. Stripe forgets a key after about 24 hours; sending again without looking would pay twice. Only a refused **send** proves that no money left; a look that is refused or unavailable proves nothing, so the row stays `requested` and nothing is sent.
What our rows cannot stop is a refund by hand between 1 and 3; there Stripe's own limit refuses us, and the row becomes `failed`.

**Job `payments.refund.send`** (`{ refundId }`, queue `automation`, feature `core`, budget 8,000 ms): not `requested` → done; else look first, send, settle. No answer, or a refused look: throw; on `ctx.lastAttempt` instead one `ctx.commit` that queues itself again in 1 hour and touches `updated_at`. After 7 days: alarm `refund_stuck`, no further try, the row stays `requested` and counts. A cut or lost run: `payments.daily` queues the job again (and touches `updated_at`) for every `requested` refund younger than 7 days whose `updated_at` is more than 2 hours old, and raises `refund_stuck` for older ones; it also compares payments that have a `requested` or `pending` refund, whatever their age.

**Merging** (`mergeFacts` / `applySnapshot` take `snapshot.refunds` now; `refund.created|updated|failed` events find their payment by the intent, as disputes do), per refund at Stripe, under the payment's lock:
- its row is the one with this `provider_refund_id`; else the row its `refundRef` names, only when that row is of this payment, is `requested`, has no `provider_refund_id` and has the same amount; else a new row, source `provider`. When a `refundRef` names a row of ours that is taken already, alarm `refund_double` too: money left twice, and it must show.
- the state only goes forward (`requested`, `pending`, `succeeded`, `failed`); an older snapshot changes nothing, and a row missing from the snapshot stays.
- `refunded_minor` = the sum of `succeeded`, at most the amount (above it: alarm `refund_excess`); the state follows.
- the purpose's `refunded(tx, payment, amountMinor)` once per refund, when it is `succeeded` and `told_at` is null, after `paid` in the same change; `told_at` is set with it. Event `payments.refunded`.
- `succeeded` → `failed` later (a bank returned it): the sum falls, alarm `refund_returned`, the handler is not called (the contract has no word for it).

**Procedure `payments.refund`** (`change`, grant `customize`, **feature `core`**): `assertMoneyActor`, input `{ paymentId, amountMinor, commandId }` → `{ paymentId, state, amountMinor, refundedMinor, currency }`. Another tenant's payment is `NOT_FOUND`. Two DECISIONS lines: the procedure is an addition to the spec's list, because Q45.907's grant and fresh sign-in need a request; and its feature is `core`, as the jobs', because switching `payments.tenant` off stops new payments only (Q45.909) and customers who paid may still be owed money. A tenant that never had payments gets `NOT_FOUND` for any id. A workspace that is read-only or shut for not paying us is refused as for every change; Stripe's dashboard is then the way.

The report has a line `UI deferred:`: a payment's page with "Refund" (amount, confirmation, sign in again when asked), `payments.refund`.

## Done when

- refunds.test.ts: whole, part, two parts, each refusal, pending then succeeded, failed (the amount is free again), returned later, made by hand with and without its event, dispute open; feature `payments.tenant` off → works; the audit row names the user and the amount
- **the same command again** at once, after success, and after the stand-in's `forgetKeys()` (a day later), for half the amount: one refund at Stripe each time; the job after `forgetKeys()` too; a double at Stripe raises `refund_double`
- refund-races.test.ts, `enforceRefundLimit` **off**: 50 rounds of 4 calls at once on several connections, sums above the amount, refunds by hand made before the calls: ours at the stand-in never exceed what was paid less the hand refunds it had when it answered the look of step 1; one refund per command, one handler call per refund. The hand refund between look and send, limit **on**: ours is refused and `failed`
- the job's last attempt with a stand-in that hangs leaves a next try; a deleted job is revived by `payments.daily`
- refund-child.ts, a real process, is killed with SIGKILL after each step of the table and inside the settling change: afterwards one refund at the stand-in and one handler call
- the isolation input of `payments.refund` has `swap: { paymentId: 'paymentId' }`, its valid call runs against the stand-in
- `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract` passes
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0` and `UI deferred:`

## Commands

First the tests of this step, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs these again).
`pg_ctlcluster 16 main start` before any database command; after a new migration `pnpm db:setup && pnpm db:migrate`.
Last, when every file is final, one full verify to its end, in the background, with nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tws9; cat > .tmp/tws9/verify.sh <<'SH'
L=.tmp/tws9/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tws9/verify.sh TWS9S07 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S07.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S07.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

This code gives money away. You did not see the work. Try to refund more than was paid: two calls, a retry after a time-out, a retry after a day, a failed refund that succeeds later, a refund by hand, a `refundRef` someone else wrote. Try to refund with an id of another tenant, a support session, an old sign-in, a system actor. Check that every way out of `requested` is either proof or stays counted, and that no `requested` row is ever without a next try or an alarm.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- A screen; withdrawal and order rules (TWS10).
