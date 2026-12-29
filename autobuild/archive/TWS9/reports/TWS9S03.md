STATUS: DONE

# TWS9S03 Connecting a tenant's account

Verify: exit 0 in 1112 s (`pnpm verify`, full run to its end on the final files; log `.tmp/tws9/verify-TWS9S03.log`)

## Done when

1. **payments.test.ts** (11 tests, pass): feature off `NOT_FOUND`; three roles without the grant `FORBIDDEN`; a sign-in 16 minutes old `SIGNIN_REQUIRED` reason `fresh` for `connect`, while `get` and `disconnect` answer; support session: `get` answers without an id, `connect` and `disconnect` `FORBIDDEN`, and nothing sent; not configured; malformed countries; the states `none`, `open`, `ready`, `limited`, `closed`; an administrator of another tenant, also with an account id and a tenant id in the input.
2. **accounts.test.ts** (33 tests, pass) against the stand-in, through the gate client: every case of the brief, each in a test of its own name. Also: the tenant's commit lost after the account was bound, two administrators at once, an account closed at Stripe, `ACCOUNT_TAKEN`, an account replaced during `disconnect`, Stripe answering 401 and 404 (the state stays). After every test the console output is checked: no account id, no e-mail address, no page address.
3. `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract`: `Test Files 15 passed (15)`, `Tests 1070 passed (1070)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run again after the last edit. The two new test files ran three more times on their own: 44 of 44 each time.

## For the reviewer

- "Losses not at Stripe" on creation is tested with a wrapped provider that changes one member of the answer. The stand-in cannot answer it, because the adapter always asks for Stripe to carry the losses.
- `payment_account_put` and `_set` write in the platform database inside the tenant's transaction, as the brief says. When only the tenant's commit is lost, the state is stored without an audit row; the next `connect` goes on with the bound account (tested) and writes no audit row either.
- `refreshAccount` writes no audit row: it stores what Stripe says through `payment_account_set`.

Deviations:

- `docs/ARCHITECTURE.md`, not under "Owns": one row `payments.account` in the table of section 10. `packages/api-contract/test/contract.test.ts` requires every procedure there.
- `refreshAccount` takes two more options, `provider` (one time budget for a request or job; TWS9S06 can hand in its own) and `report`. It answers `{ state, revoked }`, or null for an account that is not the tenant's current one or is disconnected.
- Cases the brief does not name (DECISIONS lines): an account closed at Stripe gets a new one in the same `connect`; an account replaced meanwhile is `CONFLICT` reason `payments_account_changed`; an alarm also writes one log line without ids.
- `payments_provider_refused` after `ACCOUNT_TAKEN` has no `message`, because there is no provider's code.
- A malformed country is answered by the contract's input check: 400 `BAD_REQUEST`, as for every procedure.

Existing code (rule 14): no search; the step is platform-specific and uses the Stripe adapter of TWS9S01. Nothing copied.

Skipped: none. No real provider was called; the live check with a test account belongs to TWS9S10.

UI deferred: track TWS9, step TWS9S03: Settings, payments: the state in words, "Connect" (asks for the country, then opens the answered address), "Continue at Stripe" (state `open` or `limited`: `connect` again), "Disconnect", the sentence when the deployment has no key (`configured` false), a note for test mode, and the landing after Stripe's page (`/?payments=returned`, `/?payments=again`). Procedures: `payments.account.get`, `payments.account.connect`, `payments.account.disconnect`.
