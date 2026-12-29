# TWS9S14 · Refunds and accepting a differing sum, by the repaired spec

## Outcome

What was given back is always Stripe's own total, whoever gave it back. Our refunds are `asked`, then `done` or `failed`, survive every crash, and never exceed what came in. A differing sum can be accepted. Both work while the tenant is switched off, restricted or shut.

## Read

- autobuild/SPEC.md Q45.905 (the lines on refunds and on a closed account), Q45.907, Q45.909, Q45.912, the contract for callers
- packages/server/src/tenant-payments/{refunds,facts,apply,look,access,notices,jobs}.ts, 4533, packages/server/src/procedures/payments.ts, packages/api-contract/src/contract/payments.ts; refunds.test.ts, refund-races.test.ts, refund-child.ts
- autobuild/reports/TWS9S07.md "For the reviewer" and TWS9S07.review.md "Found and left"; `claimCommand` in packages/db/src/command-log.ts; `lockExempt` in packages/api-contract/src/meta.ts and packages/server/test/billing-stage/matrix.test.ts

## Owns

- the files above, new accept.ts, index.ts and their tests; 4533 and the two new columns of 4531 with their places in packages/db; the notice `payments.refund_failed`; tools/stripe-mock (a refund that fails later lowers the total); isolation entries; in tools/kpi/payments* only what these changes break; docs/DECISIONS.md, the row `payments` in section 10 of docs/ARCHITECTURE.md

## Rules of this track

- This step rebuilds what TWS9S01 to S08 built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S14: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## Interfaces

**4533**: only our own refunds have rows; `source` and `told_at` go. `id`, `payment_id`, `command_id` (unique with the tenant), `amount_minor`, `state` (`asked`, `done`, `failed`), `error_code`, `provider_refund_id`, `created_by`, times. The guard, on a new row and under the payment's lock: `amount_minor` at most `received_minor` − `refunded_minor` − the sum of the rows `asked`; read committed only, as now. States: `asked` → `done` or `failed`, `done` → `failed`, and `failed` → `done` only for a row that had no id at Stripe and gets one now.

**The refunded sum** (facts.ts): `refunded_minor` = the sum of all refunds Stripe lists for the charge that are neither `failed` nor `canceled`, pending ones included; never more than `received_minor` (more: alarm `refund_excess`). It is set by nothing else, and only from the latest look (TWS9S13, "Order of looks"). In the same change a row of ours that a live refund names (`erp_refund` is its id, and the amount is its own; a refund's amount cannot be edited at Stripe, its metadata can) becomes `done`; one whose refund failed becomes `failed`. The purpose's `refunded` gets the difference to the sum before, once a look, negative when a refund failed; a difference of 0 calls nobody. The sum went down: `payments.refund_failed` tells the admins. Two live refunds for one row: alarm `refund_double`, as now.
The list is taken, not `charge.amount_refunded`, because it is read already; TWS9S11's live check compares the two (DECISIONS line).

**refundPayment**, kept: look at Stripe first, so that refunds by hand count; reserve under the lock with a job that carries on; the request sends at once and the job only when that failed (the spec's job is the same way, a minute later; DECISIONS line); the row's own id as idempotency key and in the metadata; everybody but the first sender looks before sending, which is stricter than the 20 hours of the spec. New: after sending, **a new look** gives total and state, and one change stores `done` and the total together; the answer of the sending alone settles nothing. When that look fails, the job finishes.
- **"Is it at Stripe already?" is read from the snapshot itself**, by the same two marks, never from merged facts and never from the row: a snapshot that is dropped as the older one still shows the refund. In it, live or failed: nothing is sent, ever; the row is settled by the merge, or by the next try when the merge was dropped. `mergeFacts` in `resumeRefund` no longer decides about sending. A mismatch or a failed look sends nothing either.
- The job's run is one commit: look, send, look again, then the change. Its budget covers both looks and stays below the 20 seconds of a run.
- Limits by `receivedMinor`, so a `differs` payment can be given back too, in the currency that came in. `dispute` `open` or `lost`: refused as now (`payment_disputed`).
- **Access was taken away** (`account_revoked`): the look before the reservation is refused → `account_closed`, nothing is reserved. A sending is refused, the very first one or one after a look that did not show the refund → `failed` with `account_closed`: without an unclear try in the same call that proves that no money left, and the amount is free. A look of the job or of a repeated command is refused: the row may have been sent, so it stays `asked` and holds its amount; once `payment_account_find` says `closed`, it gets `error_code` `account_closed`, the admins are told once ("look in Stripe whether it was made"), and there is no further try, because a closed account never opens again. While the account is not `closed` (a wrong key), the tries go on.
- The job "repeats until Stripe answers": every hour, after 7 days once a day, never none (the closed account above is the only end without an answer; the daily run leaves such a row alone). `refund_stuck` moves from the payment's one `alarm_code` into `error_code` of the row and is reported when it is set; so a later alarm cannot hide it (note of TWS9S07's review). A refusal the job finds tells the admins, because nobody waits for its answer.
- **Two senders of one command, one refused** for a reason Stripe does not keep under the key, while the other acts (TWS9S07, untested): the row is `failed` until a look sees the live refund with our id, then `done` with its total. Test both orders, and that no second refund beyond the limit gets through meanwhile.
- **A refund that fails late, with its event lost.** `done` includes refunds a bank still works on, so the daily run can no longer go by the state of a row, and refunds by hand have none. 4531 gets `refund_pending` (Stripe showed a live refund that has not succeeded; from the latest look) and `refunded_at` (when `refunded_minor` last rose). The daily run also takes, whatever the payment's age: `refund_pending`, `refunded_at` within 30 days, and a refund row of ours changed within 3 days; with an index, once a day each, 25 a run as now.
- `settleRefused` writes no `amountMinor` into its audit row and event: Stripe caused them. The member's own request keeps it.
- The comment at the head of jobs.ts says what the daily run costs now.

**The walk of a refund.** Every line is a test, with the stand-in's own limit off, so that only our code keeps the money. At its end the stand-in holds at most **one** live refund for the row, the sum is right, the purpose heard it once, and an `asked` row has a next try (line 14 apart).

| # | It stops | Stored | What ends it |
| --- | --- | --- | --- |
| 1 | before or in the first look: killed, no answer, refused, mismatch | nothing of ours | the caller is refused; the same command starts anew |
| 2 | after the look, before the reservation | the look | as 1 |
| 3 | reserved, killed before sending | `asked`, the job | the job looks: not there; sends; looks; `done` |
| 4 | sent, Stripe never got it | `asked` | as 3 |
| 5 | Stripe acted, the answer was lost or the process killed | `asked` | the job looks: there; `done`, nothing is sent |
| 6 | Stripe refused the first sending; the same, killed before we stored it | `failed`; `asked` | the amount is free; the job sends again, is refused, `failed`, admins told |
| 7 | a stored 500 under our key | `asked` | every try looks, then gets the same 500; once Stripe forgot the key, one is made |
| 8 | the answer came, the look after it failed | `asked` | as 5 |
| 9 | the answer came, the look after it is dropped as the older one | what the newer look gave | it began after the refund and has it: `done`; still `asked`: next try, which sends nothing when it is in the snapshot |
| 10 | the answer came, the look after it is a mismatch | `asked`, alarm | no try sends while Stripe shows another payment |
| 11 | killed in the change that settles | `asked` | as 5 |
| 12 | settled, killed before the caller heard | `done` | the same command answers and sends nothing |
| 13 | the job itself killed after its look, after its sending, in its change | `asked` | the queue or the daily run repeats it: as 3 or 5 |
| 14 | access taken away before the look, at the first sending, before the job | as above | as above |
| 15 | two senders of the command, one refused | `failed`, then `done` | the next look; see above |

Lines 3 to 11 and 13 run again with (a) `forgetKeys()` before the next try, (b) a look that failed (`markLooked`) and a mismatch stored between the stop and the next try, (c) a newer look of an event merged first. (a) and (b) together at 5 is the case that would pay twice if the decision hung on merged facts: show that the test fails when it does.

**acceptPayment(db, actor, { paymentId, commandId })** in accept.ts: a member, no support session; the caller's procedure checks grant and fresh sign-in, as for `refundPayment` (say so at the head; `assertMoneyActor`). A row that is `differs` is compared with Stripe **once, before the lock**, as `refundPayment` does, so that money given back or disputed in Stripe's dashboard counts although its event was lost. No answer: `payments_provider_unavailable`; no key: `payments_not_configured`; access taken away: `account_closed`; a mismatch: `payment_not_checked`; nothing is accepted then. Under the payment's lock: the command first (`claimCommand`; the same again answers the payment as it is and needs no look); only from `differs`, else `payment_not_differs`; **only when `received_currency` is the payment's own `currency`, else `payment_other_currency`** (chain D, board order 50: money in another currency is paid back, never recorded as a sale); not while `dispute` is `open` or `lost`: `payment_disputed`; not while a refund of it is `asked`: `refund_under_way`. The spec says nothing of the look and the dispute: a DECISIONS line. Then `paid_at` and the purpose's `paid` in the same transaction. No procedure of our own: `sites.orders.accept` is TWS10's.

**The procedure `payments.refund`** stays (feature `core`) and gets `lockExempt: true`: refunds ask neither the feature nor the billing stage. No other procedure of the track gets it.

## Done when

- payments-tables.test.ts: the guard as `erp_client`, two connections at once, each forbidden change of a state
- refunds.test.ts: every line of the walk with (a), (b) and (c), and each other point above; ours, by hand, and both, with every event lost, repeated and swapped: `refunded` hears each sum once and the total is Stripe's; a refund that fails after `done`; a `differs` payment given back
- refund-races.test.ts as before (50 rounds of 4 at once), and the two senders; refund-child.ts killed after each step, the new look included, and a job killed the same way
- look.test.ts: a payment 10 days old whose refund, ours and by hand, fails with the event lost: the daily run lowers the sum, the purpose hears it, the admins are told; 31 days after the last refund it is left alone
- accept.test.ts: once for two at once; a payment that came in another currency is refused with `payment_other_currency`, `paid` is not called, and it can be paid back in full in the currency that came in, after which it is `refunded`; refused in every other state, for another tenant's payment, for a support session, beside a refund that is `asked`, while a dispute is open or lost, and when the money was given back in Stripe with the event lost; with Stripe not answering nothing is accepted; with the feature off and in `shut`
- the matrix: `payments.refund` is allowed in `restricted` and `shut`, the three account procedures as before
- `pnpm test packages/db/test/payments-tables.test.ts packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/tables.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/billing-stage packages/server/test/notifications packages/api-contract tools/stripe-mock tools/kpi/test/payments.test.ts` passes, and the dry run of KWS20 shows 0 for every count
- notices.test.ts no longer fails by chance: its check that no sum, name or address of the payer is in the mail matches `987` in a random tenant name or payment id. Take the tenant's name, its host and the payment id out of the text before that check, and leave the pattern as strict as it is. Look for the same mistake in the other tests of tenant-payments.
- the gate's commands exit 0, and the report has `Verify: exit 0`, `Tests changed:` and `UI deferred:`. Each of these stands at the very start of a line, in plain text without `#`, `-` or `**` before it: the gate looks for exactly that.

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S14`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Try to get more money out than came in: two calls, a refund by hand between look and sending, a failed one that comes alive, a changed total from an older look, a payment that differs in currency. Try to accept twice, or while the money is on its way back. Can a purpose hear a sum twice or never? What does `lockExempt` open for a tenant that is shut? Is there a refund that stays `asked` with no next try and nobody told? Go through the walk with the code open: what decides that something is sent, and can any stored fact be wrong at that moment?
If you changed a file, run this step's tests and the command with `tws9-par.sh` until they pass; you do not run the full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- New kinds of histories in KWS20 (TWS9S15); procedures of the shop; screens.
