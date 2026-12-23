# Plan review of track TWS9

Three critics read the plan of 23 December 2026 (architecture, step design, cost). Each finding was checked against the code
before it was applied. All 39 were taken up; four in another form than proposed (A4, A12, C1, C13), as their lines say.

## Architecture

| # | Weight | Result |
| --- | --- | --- |
| A1 | MUST | Applied. S07 reads Stripe and merges before it reserves; S07's race test and S08's `refundedBeyond` count only hand refunds the stand-in had at that read. The one between read and send is tested with Stripe's limit on |
| A2 | MUST | Applied. A repeated command sends only while its row is `requested`, and looks first; `refundRef` matches only an untaken `requested` row of the same payment and amount, else a `provider` row and alarm `refund_double`; tests with `forgetKeys()` |
| A3 | MUST | Applied. `look_at` on the payment (S02b); `payments.daily` revives every overdue look, with or without a session; a line for every failure; time budget; tests with a hanging provider and a deleted job |
| A4 | MUST | Applied, changed. 403 `account_invalid` gives `revoked`. It closes the account only together with the signed `account.application.deauthorized`; alone it gives `limited` and an alarm, because a key of another platform would answer the same for every tenant at once. 401 changes nothing. Stand-in control `revokeAccess` |
| A5 | MUST | Applied. Always `account_onboarding`; the stand-in refuses `account_update`; listed as not confirmed |
| A6 | SHOULD | Applied. The key holds a hash of e-mail, name and country, and the UTC hour, without which the retry after `payments_liability` would still replay the old answer |
| A7 | SHOULD | Applied. `connect` refreshes first |
| A8 | SHOULD | Applied. Times are the platform database's (`asked_at`); `closed` always wins for the current account; false on a disconnect is an error |
| A9 | SHOULD | Applied. `for no key update` everywhere. Also found while checking: the unique indexes on `session_id` and `intent_id` must be partial, or updating them takes the stronger lock all the same |
| A10 | SHOULD | Applied. The stand-in replays a stored 500; code `replayed_failure`; S04 treats it like a refusal |
| A11 | SHOULD | Applied. S08 fixes the order at the end of a run |
| A12 | SHOULD | Applied by the coordinator's decision, not as proposed first: `payments.refund` names feature `core` and works while `payments.tenant` is off (DECISIONS line in S07). `account.*` stay on `payments.tenant`. A read-only or shut workspace is still refused; dashboard route in the RUNBOOK |

## Step design

| # | Weight | Result |
| --- | --- | --- |
| D1 | MUST | Applied. S10: plain `pnpm verify`, 2,400 s |
| D2 | MUST | Applied. All suites add up to exactly 16,200 s; S08b makes room by lowering measured suites; candidates and figures are in its brief |
| D3 | MUST | Applied. S09's gate runs K1, K2 and KWS20 through `accept:run --strict`; time budget for the attack file and the matrix |
| D4 | MUST | Applied. `paymentProvider({ budgetMs })`; last-attempt tests in S06 and S07; `payments.daily` revives refunds too |
| D5 | MUST | Applied. `types.ts` and `world.ts` in S07's Read and Owns; the gate looks for the swap |
| D6 | SHOULD | Applied. A person pays the two test pages; second run with `LIVE_STRIPE_CONNECT_SESSIONS` |
| D7 | SHOULD | Applied. `applySnapshot` has a result type and `after(tx, payment)` |
| D8 | SHOULD | Applied. S08 (harness, reading) and S08b (full run, planted mistakes, suite, repairs with product paths in Owns) |
| D9 | SHOULD | Applied. Lock file and BUILD_REPORT lines in S09's Owns |
| D10 | SHOULD | Applied. S01b corrects the sentence of 12.TWS9-1; its gate and S10b's look for the old one |
| D11 | SHOULD | Applied. The gate refuses a verify older than a changed file until the review report exists; tried with a stale file |
| D12 | SHOULD | Applied. Passed titles and matrix cases are counted from vitest's report; tried with 11 and 95 |
| D13 | SHOULD | Applied. `account.get` answers support sessions, as `billing.status` and `connections.list` do; the other three refuse |
| D14 | SHOULD | Applied. `stack.mjs` empties both variables; S07 owns the test files it changes |

## Cost

| # | Weight | Result |
| --- | --- | --- |
| C1 | MUST | Applied in the coordinator's form: plain `pnpm verify` with 2,400 s, run by the gate; the builder does not run it |
| C2 | MUST | Applied. Each suite once through `accept:run`; the gate reads the records, newer than the last code commit; code is protected. S10 has no review of its own (a second gate pass would repeat verify); S10b's opus reviewer compares its report with the records |
| C3 | MUST | Applied. S06 on opus, high |
| C4 | MUST | Applied. S09's Fable reviewer is told which steps it stands for; grants, fresh sign-in and support sessions added; pointer in the `why` of S01b, S02, S02b, S03, S04 |
| C5 | SHOULD | Applied by the second option: opus stays, the `why` names the row of section 13 |
| C6 | SHOULD | Applied. S09 runs the three once after the last repair, its reviewer only after changing code |
| C7 | SHOULD | Applied. No full verify in S10b |
| C8 | SHOULD | Applied. Planted mistakes on small `--dry` runs that record nothing |
| C9 | SHOULD | Applied. S01 greps the stand-in instead of reading it whole |
| C10 | SHOULD | Applied. Files named in S03 to S08b; S09 keeps the folder |
| C11 | SHOULD | Applied. A `grep -A` command and the S10 report |
| C12 | SHOULD | Applied. S10 and S10b carry a short block of rules |
| C13 | SHOULD | Not cut: one plain page per kind, without test cases of their own, so that a developer who follows an address lands somewhere |

## Still open

- Not provable here: Stripe's code after access was revoked, onboarding for a restricted account, the event names for accounts made
  with Accounts v2, the minimum amounts. All are lines of 12.TWS9-1.
- `kpi:k1` last took 218.8 of its 240 s. If the track's honest cases do not fit, S09 may let that suite's own limit follow the measured
  time, with room from other suites and the caps unchanged (precedent: DECISIONS, "T13C third closing merge").
- Only migration 4534 is free for a repair. If S08b and S09 both need one, S09 reports BLOCKED and the rescue decides.

After the review, track session: TWS9S09 may not raise the time limit of `kpi:k1` or `kpi:k2` (COORDINATION section 10, point 3). TWS9S10 has no review of its own; the reviewer of TWS9S10b, who saw neither, checks its report and recorded results.
