# TWS9S13: review

No changes needed.

Reviewed: `git diff b1afa7394c12289e29182525e769c2f0de1db747 4290e3f09383f56a7c2d4ebbf7739d61993815c0` against the brief, `autobuild/SPEC.md` (the contract for callers, Q45.903, Q45.905, Q45.906, Q45.909) and the replan table in `autobuild/PLAN_REVIEW.md`. I did not see the work. No file was changed by this review, and no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) is in the step's diff.

## What I ran

- `node autobuild/steps/tws9-db.mjs`: the three local databases are in step with the files.
- The test command of the brief plus `tools/build/test/functions.test.ts`: 46 files, 2,295 tests passed, exit 0.
- `bash autobuild/steps/tws9-par.sh` with the four gate commands: `ok` for typecheck, lint, check and the KWS20 dry run (150 histories, `--gate`).
- Not run: the full `pnpm verify` (the brief leaves it to TWS9S10; the builder's record is `Verify: exit 0 in 1555 s`).

## What I checked, and what I found

**Delivered without money.** `paid` becomes true only in `mergeFacts` when money came in for the first time, the look names this payment, its session is the row's (or the row has none) and sum and currency are ours. Another sum sets `received_*` without `paid_at`, so the state check of 4531 makes it `differs`; `payments.refund` still refuses it (`paidAt === null`) until TWS9S14. A paid page with sum 0 counts as no money. The guard of 4531 keeps `received_minor`, `received_currency`, `waiting_at` and `paid_at` set once, and 4533 limits own refunds by `received_minor` under `for no key update`.

**Money without a trace, or without the admins hearing.** `differs` and every change of `dispute` queue `payments.tell` in the transaction that stores the fact (`tellAdmins` runs before `after`, and a throwing handler takes the notice back with it; apply.test.ts "all or nothing"). The job takes the tenant from the run, checks that the payment is the tenant's own, and ignores a `tenantId` in the payload. Default tenant: one platform mail to each admin with the key `payments-tell:<tenant>:<job key>:<user>`, every admin tried before the failure is thrown. With `notifications.inbox`: `notify` with the job's key as `dedupeKey`. No mail provider or no admin: one alarm, no audit row. The mail and the notice hold the workspace's name, the payment's id, the code and the day; no payer, address or sum.

**Order of looks.** `isLatest` is read under the payment's lock; `merged_look_at` is written only when the look is the latest and no mismatch; `markLooked`, `postpone`, `expire` and a mismatch touch `looked_at` or nothing. The same `began` applied twice (refunds.ts: the look before reserving, then the settling) is not "later", which is right, since the first already merged its dispute. Every caller of `readPayment` goes through `readLook`, and the clock is read before Stripe is asked, with no transaction open during the call. The tests for it are real: look.test.ts holds a real answer back while the daily run fails or mismatches, in both orders.

**Events.** Only ids and codes in the audit rows and events of apply.ts, look.ts and `noteEvent`; id and type of an event are shape-checked before anything is read. Other types are noted only for a payment of the account's own tenant on that account (`findNamed`); a reference never wins over a known session or intent; account events and events about nothing of ours leave no row. `charge.refunded` reaches the payment through the charge's intent.

**The owner's own session, a leaked webhook secret.** The account names the tenant from our own table, so an owner reaches only their own payments: a paid session of their own with another sum on a row without a session makes it `differs` (nothing delivered, admins told); an unpaid one with another sum is still `session_mismatch`; a session beside the row's own is ignored. A forged event can cause a look and a noted row, nothing else: state comes from Stripe, and an account is closed only when Stripe itself refuses (`accounts.ts`, unchanged).

**Access taken away.** A payment ends only when Stripe refuses with `account_revoked` and `payment_account_find` says `closed` for a day; the decision is taken again under the lock by the database's clock; before that the first refusal writes that moment as the next look; not `closed` stays daily with the alarm after 14 days. `waiting` is treated as `started` in look.ts, the index, the overdue looks and the alarm.

**The rest.** The pay page has a sentence for `waiting` and `differs` (the catalog type does not compile without them). `canSendEmail` is in one place and used three times. `{day}` is filled in the kinds' own texts and left alone in author text. The vercel.json rule stands after `/(.*)`; the test applies the routes `@vercel/routing-utils` makes of the file. No `for update`, no fee field, no screen, no copied file, no new environment variable. `Tests changed:` in the builder's report matches the diff: every removed case was replaced by the new rule it names.

## Notes, nothing to change in this step

- **Low.** A second dispute that opens while one is open is not told (its own deadline is not in any notice), and after one lost dispute a later one that is won is told as `dispute_lost`. Both follow the brief's rule "open, else lost, else won" and have their DECISIONS line; the screen of `UI deferred:` should show each dispute.
- **Low.** `endWithAccount` in the daily run does not write `looked_at`, so a payment ended there is compared once more on the next run, refused, and marked then: one log line and one `payments.look` row.
- **Low.** `disputeOf` (provider/stripe.ts) makes an invalid date of a `due_by` beyond year 275760, and `toISOString` would then fail the change. Stripe sends seconds; even milliseconds in their place stay a valid date. Not reachable, left as it is.
- **For the owner, already in the builder's report.** Which of two header rules wins is proven by Next.js's documentation, the installed routing package and the local dev router, not on a hosted deployment: `curl -sI https://<workspace host>/api/pay/x` after the first deployment.
- **For TWS9S10.** `docs/ARCHITECTURE.md` still lists `disputed` as a state; the endpoint of the connected accounts at Stripe has to send `charge.refunded`.
