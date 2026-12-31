VERDICT: PASS

Independent review of the uncommitted change in `packages/server-admin/test/lifecycle/` (3 files, 68 lines added, 4 removed). Read only: judged from the code; no test was run. Paths without a folder are in `packages/server-admin/src/lifecycle/` (source) or `packages/server-admin/test/lifecycle/` (tests). No finding blocks the change; F1 to F4 are low, F5 is a product risk that was there before it.

## 1. The causes, and whether the product is right

- **Open refund: true, product right.** `plantEveryTable` plants a refund that is `asked` (`packages/db/test/tenant-rows.ts:1039`). These tenants have no `platform.payment_accounts` row, so `check` does not ask (`open-refunds.ts:41-45`), but the transaction that ends the writes does (`delete.ts:1180`) and the deletion waits an hour, `queued`. That wait has its own tests (`refunds.test.ts:262` on).
- **Time: true.** A slice gets the tick minus a quarter, at most 5 s (`tick.ts:467`). 3,200 ms gave 2,400. `holdForFunds` needs 2,500 + 1,000 (`open-funds.ts:23,25`; `delete.ts:1286-1290`) and answers `more` below it, so the old tick could never pass. Commit bec7e5fe44 brought both constants.
- **Draft charge: true, product right.** A `draft` is unpaid, so `isCollecting` is true and `stopFunds` runs (`packages/server/src/advertising/funds/deletion.ts:86,151`), which commits with the action `advertising.funds.stopped` (`stop.ts:49`). That audit row is not lost: it is younger than `retainBefore`, and the tail keeps everything from that bound on before the audit tables are purged (`delete.ts:1705`). So settling the charge first hides no loss of an audit row; it keeps the expected set, read before the deletion, exact.
- **Books: true, intended.** `RETAINED_ON_DELETION` lists `adsfunds`, `adscharges`, `adsrefunds` (`retained.ts`), and `retainedRows` sums all files (`delete.ts:768,811`).
- **Can a real tick get too little for ever?**
  - Worker: 20 s (`tick.ts:69`), slice 15 s, 12.5 s for the money. No.
  - Staff request: 8 s without a parts reserve (`procedures/delete.ts:48`), 5.5 s. No.
  - Cron route: only what is left of 20 s after the drain, fleet and rollout ticks (`packages/server-admin/src/app.ts:192`), which can be anything down to 0. The money needs a tick of about 4.7 s. One such tick is enough, for the result holds an hour (`delete.ts:1283`). It is stuck only if every cron call is that full and no worker runs. Not hidden by this change; see F5.

## 2. Is anything looser?

- **Audit comparison: no.** `seen` still has to equal the whole audit log (`delete-all.slow.test.ts:137`), and "kept twice" still covers every line of every file (`:132`). Only files of another kind leave `seen`, and `books` must equal exactly one row of each of the three kinds (`:138`): an audit row in a wrong file, or an unknown kind, fails.
- **`retainedRows`: no.** Still exact, `audit.size + 3` (`:139`).
- **Cases, time limits, `BULK`, certificate checks: unchanged.**
- **`slices.length > 1` (`stack.slow.test.ts:395`): same text, but it proves less, as does `deleted: false` (`:391`).** See F1 and F2. The product's new minimum causes this, not a loosened assertion.

## 3. Are the planted end states real?

- **Charge: yes.** `void` with `next_at` null is exactly what `markVoid` writes for a charge without an invoice (`packages/server/src/advertising/funds/invoice.ts:400-405`); the planted one has none. The checks of 4105 allow it.
- **Refund: yes.** `failed`, a code, no provider id: the update of `settleRefused` (`packages/server/src/tenant-payments/refunds.ts:181-184`). The code is not `CANCELLED_BY_STAFF`, so it does not hold the deletion for 15 minutes (`open-refunds.ts:24-27`).
- **Payment: yes.** Received = agreed amount, `paid_at` set, nothing refunded gives `paid` by `payments_state_check` (4531); session and intent are set, as a refund needs. The helper writes as the owner, so the guard triggers do not judge it; read against them, each step is allowed.
- Both helpers assert that exactly one row changed, so a changed factory fails loudly.

## 4. Other users of `delete-support.ts`

Untouched: 45 lines added, none removed or changed; `plantEveryTable` and `tenant-rows.ts` are not changed; the two new functions are used only by the two slow tests.

## Findings

- **F1, low, `stack.slow.test.ts:95`: the tick is tight.** 4,900 ms gives a slice of 3,675, so the claim and every look before the money must take under 175 ms. On a busy machine a tick misses that and answers `more`. One hit is enough within the 90 s, so it should pass, but (a) it can be slow or flaky, and (b) such an empty slice counts in `slices.length > 1`, which then no longer shows that the work itself took several ticks. Smallest repair: `SHORT_TICK_MS = 6_000` (1 s of room), raising `BULK` if B then ends in one slice.
- **F2, low, `stack.slow.test.ts:76,89,391`: the request no longer reaches the audit rows.** `INLINE_MS` 2,100 is below the 3,500 the money needs, so `deleted: false` holds whatever `BULK` is; the case name "too large for the request" and the comment on `BULK` are out of date. Smallest repair: say so in the comment; or `INLINE_MS` above 3,500, with `BULK` still too large for it (the export of A uses the same limit).
- **F3, low, `delete-all.slow.test.ts:134`: the kept books are counted, not compared.** Audit lines are compared whole. `advertising.test.ts` checks some fields of the books. Smallest repair: read the three rows before the deletion and compare the lines.
- **F4, low, `delete-support.ts:231-235`: the comment says "Stripe knows, as after a stop".** This charge never had an invoice, so there is nothing for Stripe to know. Smallest repair: "it had no invoice, so nothing is left to tell Stripe".
- **F5, low, product, older than this change: a deletion starved of time tells nobody.** `more` sets the attempts to 0 (`tick.ts`, `runSlice`) and leaves the state `running`; `deletion_stuck` looks only at `queued` ones (`alert-rules.ts:500`). With the cron route alone and every call full, a tenant with advertising money would wait without an alert. Unlikely, since fleet and rollout work is not always there. Not part of this repair; smallest repair: let `deletion_stuck` also count a `running` deletion whose phase has not changed for a day. Worth its own line in FINDINGS.

## Not checked

- That the tests pass, how long they take, and how many slices B needs with 4,900 ms: nothing was run.
- Real durations of the fleet and rollout ticks in production, and whether a staff worker is deployed.
- That the tests were red from 29 December on: the dates of the commits fit; no old run was looked at.
- Correctness of the advertising and refund engines beyond the paths named here.
