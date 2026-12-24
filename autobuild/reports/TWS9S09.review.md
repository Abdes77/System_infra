# Review of TWS9S09: attacks on the whole track

No fault found in the product code, and no product file changed. Six attack cases named a guard that could be taken out without a failure; they are sharper now. Two sentences were added to the threat model.

## Found and repaired

1. **SHOULD: six attack cases did not notice the guard they name** (`packages/server/test/isolation/payments.test.ts`). Each guard was removed, the file passed, and the case was changed until it failed. All guards are back; `git status` shows no file under `packages/server/src`.

   | Case | Guard removed | Was | Now |
   | --- | --- | --- | --- |
   | attack 4 | `workedOff` (events.ts) and the check of `insertEvent` (apply.ts), together | passed | fails: five audit rows for one event instead of one. With the check of `insertEvent` alone removed it fails too (four rows) |
   | attack 9, old looks | `if (listed < 0 \|\| failed < 0) return false` in `saysMore` (facts.ts, TWS9S17) | passed, because every old look in the case also began earlier | fails: a look that began last with an older list of refunds took 2,000 back |
   | attack 9, acceptance | `refund_under_way` (accept.ts) | passed, because the case allowed either order | fails: a payment whose refund is `asked` was accepted |
   | attack 10 | `assertMember` in `refundPayment` (refunds.ts) | passed, because only the procedure was called | fails: an actor of the staff and one without a user got a refund |
   | attack 5, second case | none | the brief asks for a disconnected account; the case had `limited` only | `closed` is tried too |
   | attack 8 | none (lead 4 below) | the freed account id was not bound again | bound to C, the late events of the deleted tenant change nothing and ask Stripe nothing. Without the own-account check of `refreshAccount` it fails |

   The file takes 9.7 s of test time (limit 15; the builder measured 10.0). The added refund fails with 429, which the SDK does not repeat.

2. **NOTE: `docs/THREAT_MODEL.md`, rows PY-2 and PY-6, "What remains"**: the limit of the hook route counts per sender address over all accounts, so one tenant's flood of events can delay the events of others; and what a freed account id brings a tenant it is bound to (nothing). Two lines `TWS9S09 (review)` in `docs/DECISIONS.md`.

## The five leads of the coordinator

1. **The spy in `hook.test.ts`**: settled in TWS9S13. `vi.mock('@erp/db')` wraps `platformApi` for the whole file, and the case has a positive control: `lookups.of` is `[]` for a bad signature and `[shop.accountId]` for a good one. Not changed.
2. **Three guards the attack file does not notice**: the builder's reason was not exact.
   - The session check of `mismatchOf` and `session_id is null` of `findPayment` do not back each other up. With both removed the file still passes, because `payment.sessionId ?? claim.sessionId` in `workOff` looks at the row's own page. With that turned round as well, attack 3 fails (500, from the guard of 4531). So four layers stand behind "a payment with a page takes no other".
   - Each of the two alone is noticed outside the attack file: `facts.test.ts` ("another session") and `hook.test.ts` ("that was opened already").
   - The stop after a repeated event id: see point 1 of the table.
3. **`saysMore` and `refunded_at` (TWS9S17)**: read and found right. A simulation of my own (not in the repository): 40,000 random histories of refunds that are made, succeed and fail, with 2 to 7 looks whose lists were read at other moments than they began, stored in random order. The total, the number listed and the sum told to the purpose were right in all. `refunded_at` reads the old `refunds_listed` in the same `update`, as it must.
4. **A freed account id**: only SQL as an app role can bind it again (`connect` gets a new id from Stripe every time). A late event then finds the new tenant, looks for the payment among that tenant's rows with that account, and finds none. Now part of attack 8.
5. **The 500 for a foreign intent**: it stays.
   - A forged event is not in Stripe's queue, so nothing is repeated.
   - A real one can only get there when access was taken away while it was on its way. Stripe repeats each event for itself, so no other event waits.
   - Stripe's documents say an endpoint is disabled when it answered nothing well for days. I could not read them again from this machine.

## What I read

- `autobuild/SPEC.md`, the replan in `autobuild/PLAN_REVIEW.md`, the builder's report.
- All of `packages/server/src/tenant-payments/**` with `provider/`, both routes, `procedures/payments.ts`, the contract, migrations 4530 to 4533, and the track's wiring (`app.ts`, `private-paths.ts`, `route-limiter.ts`, `delete.ts`, `platform-api.ts`).
- The attack file, the matrix and its oracle, `office.ts`.

Looked at and found right:

- **Account and tenant.** No input names an account. The tenant of an event comes from `payment_account_find`. `refreshAccount` touches the tenant's current account only. `closed` follows only from the signed event together with Stripe's refusal.
- **Foreign events.** The payment is looked for in the tenant of the account and must have been made on that account. What happened is read from Stripe.
- **Refunds.** One look, then the reservation under the payment's lock, with the guard of 4533 beneath. The refund's own id is Stripe's key. Everybody but the first sender looks before sending. Only a clear refusal of the sending counts as "no money left".
- **The pay address.** The hostname alone names the tenant. Strangers are counted before the token is looked at. `keepPage` and `noPage` decide under the lock, and the browser is sent on only after the page is stored.
- **Who may.** The grant is on all four procedures, the fresh sign-in on `connect` and `refund`, and a support session sees `get` only. The oracle of the matrix follows the brief.
- **Lock order.** The payment is locked first everywhere, always `for no key update`, and no call to Stripe runs inside a transaction.

Guards removed for a moment, 30 in all:

- **Noticed by the attack file as built (17):** the account of an event; the account in `findNamed`; `livemode`; `assertMember` in `acceptPayment`; the account and the hour in `openPayment`; the tenant of the hostname in the pay route; `closed` only by the signed event; the own account in `refreshAccount`; `isLatest`; `assertMoneyActor` in `refund` and in `connect`; `assertNoSupportSession`; the look before an acceptance; the look before a refund; the refund id as Stripe's key; the look in `resumeRefund`; `agreed`.
- **Noticed by the matrix (4):** `lockExempt`, the feature `core` of `refund`, the effect `read` of `get`, `assertNoSupportSession`.
- **Not noticed by the attack file, and left so (2):** the app-host check of the pay route (`resolveWorkspace` behind it is noticed) and `workedOff` alone (the check of `insertEvent` behind it is noticed now).
- The rest are in the table above and under lead 2.

No frozen contract file changed. Nothing was copied from elsewhere. No screen was built.

## Commands, on the final files

- `pnpm test packages/server/test/isolation/payments.test.ts packages/permissions/test/matrix/part-45-payments.test.ts packages/server/test/tenant-payments`: 18 files, 963 passed. 18 cases are titled `TWS9 attack <n>:`, the matrix has 288 cases.
- `bash autobuild/steps/tws9-par.sh` with typecheck, lint and check: three times `ok`.
- `pnpm accept:run --only kpi:k1 --strict`: pass, 159.4 s of 240. Only K1 was run again, because only its attack file changed; `kpi:k2` and `kpi:payments` stand as the builder ran them.
- `node tools/checks/findings.mjs --schema`, `--report`, `--closed TWS9S09`: each exit 0.
- The full `pnpm verify` was not run, as the brief says for the reviewer.

## For the chain session

- **TWS9S10:** subscribe the webhook to the event types of the table in Q45.905 only (the builder's note). It also keeps a tenant's other sales on the same account from using up the route's limit of 600 a minute per sender address, which all tenants share.
- **TWS10:** the builder's two notes hold: `assertMoneyActor` and the grant `customize` on the procedure that offers `acceptPayment`, and the payment locked before the order.
