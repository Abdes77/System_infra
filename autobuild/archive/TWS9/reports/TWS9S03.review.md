# Review of TWS9S03 Connecting a tenant's account

No changes needed.

## What was checked

Read: the brief, the whole diff, and around it the Stripe adapter and its transport, the four `payment_account_*` functions of migration 4530, `commitChange`, `mapped`, the session and context middleware, `assertFreshSignIn`, `reportError`, `scrubError`, `tenantOrigin`, and what TWS9S05 to TWS9S07 expect of this step.

- **Another tenant.** No input names a tenant or an account; both come from the host's context and the stored row. `refreshAccount` answers null, before any call, for an account that is not the tenant's current one. `payment_account_put` refuses an account another tenant has or had.
- **Support session, old sign-in.** `assertMoneyActor` runs before anything is read or sent, so neither gets a page address. A session without a sign-in time counts as old. `disconnect` refuses support sessions.
- **Wrong or changed platform key.** 403 `account_invalid` gives `limited` and an alarm; 401 and 404 change nothing. `closed` is stored only when Stripe says the account is closed, when access is revoked and the caller passes `deauthorized`, or on `disconnect`.
- **Repeats and races.** The idempotency key has the parts the brief names. The times compared are the platform database's own. `payment_account_set` answering false is a `CONFLICT` in `disconnect`; in `refreshAccount` the newer state is answered.
- **What is written or logged.** Audit rows and events hold the state and name the tenant. Refusals hold Stripe's code only. The alarm text is fixed and has no id. A page address is only in the answer of `connect`.
- **Tests.** Each case under "Done when" has a test that asserts on the stand-in's books or the stored row. No test was weakened; the matrix test only got its line for the new reader. No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Remarks, no change made

- Low: the account's state is in the platform database and the audit row in the tenant's, so they are not one transaction (the brief asks for this order). If only the tenant's commit is lost, the state is stored without an audit row, and a repeated `connect` or `disconnect` does not write it later. The step report says this for `connect`; it holds for `disconnect` too.
- Low: of two `connect` calls at once, both write an audit row and an event `payments.account_connected`, although one account is bound. A later subscriber of that event must accept it twice.

## Commands run

- `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract`: 15 files, 1070 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says. The builder's log ends with `VERIFY-END exit 0 in 1112 s`.
