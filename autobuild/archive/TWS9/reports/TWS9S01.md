STATUS: DONE

Attempt 2. Attempt 1 failed only because its report had no line `Not confirmed:`. I read its work again against the brief, found nothing to change, and changed no code, test or document. New in this attempt: this report, and the commands below run again except the full verify.

Verify: exit 0 in 1145 s

That full verify ran at the end of attempt 1 (04:51:51 to 05:10:56 UTC; `.tmp/tws9/verify-TWS9S01.log`), not again in attempt 2. It still covers the final code: of all tracked and untracked files of the repository only `autobuild/state.json` (the orchestrator's) is newer than its start. Its last lines:

```
 Test Files  1576 passed | 26 skipped (1602)
      Tests  62294 passed | 48 skipped (62342)
verify: ok in 1144.0 s
VERIFY-END exit 0 in 1145 s
```

Rule 14: npm only. `npm search "stripe mock connect"` and `npm view stripe-stateful-mock` (repeated in attempt 2) found one stand-in with state, `stripe-stateful-mock` 0.0.16 (MIT): last version of 20 November 2020, before Accounts v2. Stripe's own `stripe-mock` keeps no state. Neither fits, so our own `tools/stripe-mock` was extended. Used: the installed `stripe` 23.2.0 (MIT), for the shapes and as the client in the tests. No dependency added, no file copied.

Not confirmed: nothing of the stand-in was compared with a real answer of Stripe (no account, no key, no network to it). All nine fixtures say `"confirmed": false`. The shapes come from the types of the SDK; the types cannot settle the following, so the live check has to:

- Accounts v2: that members left out of `include` are null; which requirement entries and `status_details` a new account has; that `losses_collector` and `fees_collector` fall to `application` when left out; the error codes for an unknown account (`not_found` here).
- Account links: that an address works once and for five minutes; the wording and code of the refusal of `account_update`.
- Revoked access: 403 `account_invalid` also on `/v2/core/accounts`, and that no other event of that account comes afterwards.
- `account.updated` for an account made through v2: that it comes as the v1 object, and the values of `controller`, `type` and `requirements.disabled_reason`.
- Minimum amounts: the table of twelve currencies is from memory. Stripe takes more currencies; the stand-in refuses the others.
- Checkout: the error for an account that cannot take cards; that the limits of `expires_at` hold to the second; that adaptive pricing is on when it is not sent; the 25 % tax is invented, only its place in the totals (inside or on top) is meant.
- Refunds: that they are `succeeded` at once; which events a change of state sends and in what order; that every disputed payment refuses a refund until it is won (Stripe may allow some, `is_charge_refundable`).
- Idempotency: which refusals keep the key; that `/v2` treats keys as `/v1` does (the stand-in uses one rule for both); the code `idempotency_key_in_use` and the header `stripe-should-retry: false` on a stored 500.
- The `api_version` in the events, and the headers they are delivered with.

## Done when

1. **`pnpm test tools/stripe-mock packages/api-contract/test/contract.test.ts` passes**: run in attempt 2, `Test Files 4 passed (4)`, `Tests 85 passed (85)`. `tools/stripe-mock/test/connect.test.ts` has cases for every operation, refusal, idempotency case and control the brief names; I searched it for each of the eleven event types and for the error codes, and each is there. `subscriptions.test.ts` and `credits-routes.test.ts` are unchanged (`git diff` is empty).
2. **Each fixture names its SDK type and says `"confirmed": false`**: all nine in `tools/stripe-mock/fixtures/connect/` do; the case "each names the SDK type it was made from, and whether a real answer confirmed it" checks it.
3. **`payments.tenant` is in `FEATURES`, starts off, is in no test plan**: entry at the end of `packages/config/src/features.ts`, listed in the contract test; left out of the plans in `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`. A search finds the key in these four code files only, so no product plan names it.
4. **docs/ARCHITECTURE.md has the section**: `## Tenant payments (track TWS9)`, last in the file, with the table and the names of `types.ts`. In attempt 2 I searched the code for the functions, files and SDK version the table names; all exist.
5. **The gate's commands exit 0**: in attempt 2 `node tools/verify.mjs --only typecheck` exit 0 (answered from turbo's cache, its inputs being unchanged), `--only lint` exit 0, `--only check` exit 0 (60.7 s). The two `grep` commands and the file test of the gate hold.

## What later steps need to know

- `startStripeMock(...)` returns `connect` with `secret`, `state` and the controls. Beyond the brief: `books()`, `idle()`, `clearFaults()`, `lossesCollector` in `setAccount`, the options `times`, `kept` and `acted` of `fail`, and `'body'` as second argument of `hang`.
- A control waits for the delivery of its event; an API call (`refund.created`) does not. A test waits with `connect.idle()`.
- The local stack sends connected accounts' events to `/api/hooks/payments` of the client API. That route comes in TWS9S05; until then the delivery fails and is only logged by the stand-in.

Deviations:

- `types.ts` gives `definePaymentPurpose`, `preparePayment` and `refundPayment` as function types (`DefinePaymentPurpose`, `PreparePayment`, `RefundPayment`) with the parameters of the spec, because the file holds types only.
- Where Stripe's behaviour could not be looked up the stand-in takes the stricter reading. Both points, with three more, are in docs/DECISIONS.md under `## Final build, track TWS9`.

Skipped: no live check belongs to this step. The one with a Stripe test account and its docs/HUMAN_TODO.md entry (12.TWS9-1) are planned for TWS9S10; it should go through the list under "Not confirmed". No screen was left out (rule 16): the step has none.
