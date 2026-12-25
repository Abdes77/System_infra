STATUS: DONE

Verify: exit 0 in 1210 s (`pnpm verify` to its end, in the background, nothing edited meanwhile: 1585 test files and 62652 tests passed, 27 files and 52 tests skipped).

## Done when

| Item | Proof |
| --- | --- |
| prepare.test.ts: every refusal; a rolled back change leaves nothing; the same command twice, also at once from two connections; no token in clear; no request to the stand-in | "what is refused" (35 cases with a table, limits, http, feature and account), "goes with the change of the caller", "answers the same payment with another address", "the same new command at once is one payment when the first commits / is rolled back", "leaves no token in clear in any table"; `afterEach` checks that nothing was sent. The two addresses of one command are opened in open.test.ts "both addresses of one command lead there"; for the command prepared at once, the test checks that both token hashes are stored on the one payment |
| prepare.test.ts: opposite order of locks, both finish | "one holds the payment and wants the order, the other the other way round: both finish". With `for update` put into `lockPayment` on trial the case fails; the change was taken back |
| open.test.ts: each row of the table; stored 500 and passing failure; one session however opened; B's token on A's host, the app host and with `?__tenant=` | "a payment that is over, or can no longer begin", "a payment that has its page", "meanwhile, while Stripe makes the page", "Stripe fails", "opened at once by several", "is the same 404" |
| pay-child.ts killed with SIGKILL at `received`, at `done` and after our commit | "a client app that is killed", 3 cases: each time one session at the stand-in, and the next opening goes there. After the commit the process kills itself when the app has its answer and before it is printed |
| `pnpm test packages/server/test/tenant-payments packages/server/test/request-path/route-limiter.test.ts` | `Test Files 7 passed (7)`, `Tests 198 passed (198)` |
| the gate's commands | `node tools/verify.mjs --only typecheck`: ok in 22.1 s; `--only lint`: ok in 3.5 s (warnings only, none in the files of this step); `--only check`: ok in 60.9 s |

Not confirmed:
- The table of currencies with their minimum, and the maximum 99999999 (`packages/server/src/tenant-payments/amounts.ts`), were written from memory of Stripe's page. To be compared with the page at 12.TWS9-1. The test compares them only with the stand-in, whose table is from memory too.
- That Stripe answers a key used with other parameters without a code, which the adapter turns into `idempotency_error`; the stand-in does so.

Deviations:
- "At most 10 tokens": after two calls for the same command at the same moment there can be 11 until the next call. Waiting for the other call could end in a deadlock with rows the callers hold (docs/DECISIONS.md).
- `idempotency_error` ends like `replayed_failure` (`cancel_url`, alarm `session_refused`), not 503: it would come back at every opening. A deployment without Stripe's key sends the payer to `cancel_url`. Both in docs/DECISIONS.md.
- An alarm is written and reported once per payment and code, not at every opening.
- Outside "Owns": `config.ts` exports `localEnvironment` (the rule was inside `connectConfig`), and `test/tenant-payments/support.ts` got helpers both test files use.
- `alarms`: in rows.ts, as `paymentAlarm` (in the transaction, true when it is new) and `reportPaymentAlarm` (after the commit). `lockPayment` is there too, for the later steps.
- The answers written before the route runs (429 of the limiter, 404 of an unknown host) carry `referrer-policy: no-referrer` from the app's own headers but no `cache-control`; the limiter and the host stage are shared and were not changed.

Reuse: the Stripe SDK through the existing adapter, `tenantOrigin`, `resolveWorkspace`, `reportError`, `scrubError`, `routeLimiter`, `currencyDigits`. No package was searched for: the step is specific to the platform but for the short table of minimum amounts. Nothing was copied.

Left out, for `autobuild/UI_DEFERRED.md`: track TWS9, step TWS9S04: what a payer sees at `/api/pay/<token>` for an unknown address (404) and while Stripe does not answer (503, `retry-after: 5`) is plain JSON; a page could say it in words. It calls no procedure.

Skipped: none. No live check belongs to this step (12.TWS9-1 is added by TWS9S10).
