STATUS: DONE

Verify: exit 0 in 1203 s (`bash autobuild/steps/tws9-verify.sh TWS9S11 --new`; 1592 files passed, 27 skipped; 62880 tests passed, 53 skipped; no file edited during it, and only this report written after it).

Attempt 1 left the finished code and a green full verify (1136 s) but no report; that is all the gate failed on. Attempt 2 read the whole change against the brief, found one thing out of date (the comments of two live variables in .env.example), corrected it, and ran everything below again.

## Done when

| Item | Proof |
| --- | --- |
| payment-accounts.test.ts: each rule as `erp_client`, the races, `erp_admin` 42501 | 22 tests pass. Every rule of the brief's table has a test; the races are two tenants with one account, one tenant with two accounts, one account twice, a disconnect that meets a put, a look that meets a disconnect. "erp_admin reads and deletes; insert, update of any column and truncate are 42501" |
| no file outside docs names `payment_account_owners` | The gate's grep over packages, tools and apps finds nothing. Under `autobuild/` the plan, briefs, old reports and `steps/tws9-db.mjs` still name it; a builder may not edit those |
| accounts.test.ts | 38 tests pass: "cards without payouts, or payouts without cards: open, never ready"; "losing payouts turns ready into limited, until Stripe pays out again"; "is followed by a new account, and the old one still finds its tenant" |
| provider.test.ts | 50 tests pass: "Stripe's total is ours, tax inside every price" for SE, DE and FR with Stripe Tax on and SE with it off, through both clients, each of three lines sent `inclusive`. "the bytes that are sent" shows that with Stripe Tax off the request differs by the switch alone |
| a line sent `exclusive` would not pass | tools/stripe-mock/test/connect.test.ts (46 pass): for a price of 10,000 `inclusive` gives 10,000 in each country, `exclusive` gives 12,500, 11,900 and 12,000 |
| the step's `pnpm test` command | exit 0: `Test Files 29 passed (29)`, `Tests 1206 passed (1206)` |
| dry run of KWS20 | exit 0, `never met: nothing`, `{"paidWithoutEffect":0,"effectWithoutPayment":0,"foreignAccount":0,"refundedBeyond":0,"wrongState":0}`; autobuild/kpi.json and docs/KPI_LOG.md unchanged |
| the gate's commands | `tws9-par.sh` with typecheck, lint, check and the dry run: four times `ok`, exit 0. No frozen contract file and no file under e2e changed. `tws9-verified.mjs` needs this report, so it was not run after it; its other conditions (log, test report, no code file newer than the run) were checked before |

The step's tests, `tws9-par.sh` and the dry run ran before the comments in .env.example changed; the full verify ran after.

Tests changed: each states a rule that the repaired spec replaced.
- packages/db/test/payment-accounts.test.ts (Q45.901):
  - "a closed account can be bound again or replaced" is now "is replaced by another one, never opened again".
  - "closed wins whatever the time, and only put opens again" is now "... and the row never changes again".
  - `closed` on a replaced account answers true (was false).
  - Of two accounts put at once the loser is stored as `closed` (was a row in the second table).
  - `payment_account_find` answers tenant, state and time (was the tenant id).
  - The statements on `payment_account_owners` went with that table; the same verbs are still refused on the table that is left.
- packages/server/test/tenant-payments/accounts.test.ts, support.ts, packages/server/test/procedures/payments.test.ts, isolation-inputs/payments.ts, isolation-jobs/payments.ts (Q45.901): an account becomes `ready` with cards and payouts, so the set-up gives both; `find` as above.
- packages/server/test/tenant-payments/provider.test.ts (Q45.910): the one test with automatic tax became the four of three countries and tax off. It still checks that a missing e-mail is left out.
- tools/stripe-mock/test/connect.test.ts (Q45.901, Q45.910): the account shows the second capability; the tax test has three countries, and its two old cases (10,000 and 12,500 at 25 %) are still in it.
- packages/server-admin/test/export-delete/export-delete.test.ts, packages/server/test/isolation/world.ts, isolation-inputs/{platform-api,types}.ts (Q45.901): one table instead of two. The deletion test also shows that `find` answers nothing afterwards; a new test in hook.test.ts shows that a late event of a deleted tenant is ignored and Stripe is not asked.
- packages/server/test/live/payments.live.test.ts (Q45.910): five pages instead of two, payouts, the three countries, `amount_refunded`.

Not confirmed:
- Nothing was compared with the real Stripe: no account exists. The live test was changed and type-checked, but its live parts were never run.
- That `stripe_balance.payouts` comes with the configuration `merchant` without being asked for. The SDK's types show it in the answer and have no parameter for it. If Stripe does not send it, no account ever becomes `ready`; the first live run shows this.
- The tax sums at real rates and roundings. The stand-in uses its own rates (25, 19, 20 %) and its own rounding.
- That `charge.amount_refunded` equals the sum of the listed refunds, which TWS9S14 relies on.

For the reviewer:
- What is left of "moving an account": SQL run as `erp_admin` can delete a row and then call `payment_account_put` for another tenant, because tenancy.md 1.7 gives that role every `platform_api` function. No code does it. It is in the CF-8 row and in DECISIONS.
- `ownClosed` in accounts.ts is new: `ACCOUNT_TAKEN` for an account that `find` says is this tenant's own closed one raises no alarm. `connect` goes on with the open account, or answers `payments_account_changed` when there is none. Another tenant's account still raises the alarm and is refused.
- `disconnect` reads the current account again just before it stores `closed`. The two are separate statements: if another call closes the account and a new one is stored between them, the answer is success for the old account and the new one stays open.

Deviations:
- "The newest closed account" of `payment_account_get` is the one closed last (`updated_at`), not the one made last: an account stored as `closed` beside an open one is younger, and would show the wrong time after a disconnect.
- Changed outside "Owns", because `find` answers more, the table is described there, or the variables are: packages/server/src/tenant-payments/events.ts, packages/server/test/{procedures/payments,tenant-payments/hook}.test.ts, .env.example (comments only).
- client-role.extras.json and tools/kpi/payments* needed no change.
- The live test also wants a tax above 0 in each of the three countries: without a registration there the sums would be equal whatever was sent.
- The reasons are in docs/DECISIONS.md, nine lines `TWS9S11`.

Search for existing code (rule 14): none needed. The step is specific to the platform; the installed `stripe` SDK is used for the types and calls. Nothing was copied.

UI deferred: none.

Skipped: `pnpm test:live payments`, both runs. docs/HUMAN_TODO.md, the line "(from TWS9S01b)" under 12.TWS9-1, says what the account needs, the variables and the commands.
