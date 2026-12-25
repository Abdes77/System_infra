STATUS: DONE

Verify: exit 0 in 1277 s (`pnpm verify` to its end, in the background, nothing edited meanwhile: 1588 test files and 62709 tests passed, 27 files and 52 tests skipped).

## Done when

| Item | Proof |
| --- | --- |
| facts.test.ts: every sequence of up to 5 snapshots ends in the state of the furthest one; `paid` and `expired` at most once, never `expired` after `paid` | "every sequence of up to five looks": all 37448 sequences of the 8 snapshots, once for a payment with its session and once for one without |
| hook.test.ts through the whole app: the numbered rules, changed body, billing secret, accounts swapped both ways, unknown account, test event on a live provider, 20 at once, handler throws, feature off | rule 1 "what is no event of Stripe" (a changed byte, the billing secret, 301 seconds old, over 1 MiB); rules 2, 3 and 5 "an event that is not about a payment of ours"; rule 4 "an event about the account"; rules 5 and 6 "a payment that was paid", "events in the wrong order and twice", "an administrator who makes a session with the id of a payment"; rule 7 "a failure: 500, nothing is stored, and the repeat works" (handler, database, Stripe, unknown purpose); "one event 20 times at once: one effect"; "is worked off while the feature is off" |
| hook-child.ts killed with SIGKILL while reading from Stripe, inside the handler, after the commit | "a client app that is killed", 3 cases: one `test.effect`, one event id and one audit row after the repeat |
| `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/procedures.test.ts` | run together with `test/workspace` and `test/request-path`: `Test Files 23 passed (23)`, `Tests 1207 passed (1207)` |
| the gate's commands | `node tools/verify.mjs --only typecheck`: ok in 20.7 s; `--only lint`: ok in 3.4 s (warnings only, none in the files of this step); `--only check`: ok in 61.3 s |

apply.test.ts also covers `applySnapshot` alone: all or nothing, `after`, `already_done`, looks at once, and `stateOf` against the check constraint of 4531 for all 48 sets of facts.

On trial, each of these made at least one test fail, and was taken back: `for update` in `lockPayment`; no comparison of the row's account with the event's; no comparison of `livemode`; a repeated event id not refused; a payment with a session found by its reference.

Limits of the proof:
- "After the commit, before the answer": the child kills itself when the app has made its answer, not at the commit itself.
- "A test-mode event on a live provider" uses a planted `sk_live_` key; the event is ignored before any call, so nothing is read with that key.
- Stripe is the stand-in throughout. No real event or answer was compared.

Deviations:
- A payment without a session takes over only a session with our amount and currency, paid or not; the brief names the amount only for a paid one. Otherwise an administrator's cheap session that expires would end a payment that can still be paid (docs/DECISIONS.md).
- An unknown purpose gives 500 only when its handler has to run (docs/DECISIONS.md).
- The event id is looked up before the payment (the brief: after), so that a repeated dispute event never asks Stripe.
- An error that is neither Stripe's nor a busy database also goes to `reportError`. The log line of a failure holds, besides the type and our ids, the error through `scrubError`.
- Two answers of the path are not empty: 404 without configuration, which has the body of an unknown path as asked, and those written before the route runs (429 of the limiter, 413 of the app above 2 MB).
- `applySnapshot` takes an optional `report`, as `openPayment` does.
- Outside "Owns": rows.ts, the alarm code `amount_mismatch` added to `PaymentAlarmCode`.

For the later steps: `payments-rig.ts` sends the events of Stripe only when a test does (`during` collects them, `send` delivers them); an event that is not sent is a lost one. `onEffect` runs code inside the handler of the test purpose.

Reuse: `verifyEvent`, `readPayment` and `paymentOfIntent` of the adapter, `refreshAccount`, `lockPayment`, `paymentAlarm`, `reportPaymentAlarm`, `commitChange`, `scrubError`, `reportError`. No package was searched for: the step is specific to the platform. Nothing was copied.

Skipped: none. No live check belongs to this step (12.TWS9-1 is added by TWS9S10). No UI was left out.
