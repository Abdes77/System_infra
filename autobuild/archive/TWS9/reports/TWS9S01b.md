STATUS: DONE

Verify: exit 0 in 1156 s

The full `pnpm verify` ran to its end on the final code (`.tmp/tws9/verify-TWS9S01b.log`), and only this report was written after it. Its last lines:

```
      Tests  62365 passed | 52 skipped (62417)
verify: ok in 1155.2 s
VERIFY-END exit 0 in 1156 s
```

Rule 14: no search of the npm registry was needed, because the brief names the client: the installed `stripe` 23.2.0 (MIT). It does the form and JSON encoding, retries, paging and signature check (`verifiedEvent` of `billing/webhook.ts` for the last). Our own code is the `Stripe.HttpClient` on `egress()` and the time budget around it. No dependency added, no file copied.

Not confirmed: nothing was compared with a real answer of Stripe (no account, no key, no network to it). Open until the live check runs:

- the shape of Accounts v2 answers and what `include` leaves out
- 403 `account_invalid` after access was taken away, on `/v2` as well as `/v1`
- the header `idempotent-replayed: true` on a stored 500, and that `/v2` treats idempotency keys as `/v1` does
- whether `account_onboarding` also needs a list `configurations`. I remember one from Stripe's documentation, but the types of SDK 23.2.0 do not have it, so it is not sent
- that `amount_total` equals ours with `tax_behavior: 'inclusive'` and automatic tax (true at the stand-in)
- the two test card numbers in docs/HUMAN_TODO.md, which are from memory

## Done when

1. **provider.test.ts**: passes (44 tests). `pnpm test packages/server/test/tenant-payments` gave `Test Files 3 passed (3)`, `Tests 70 passed (70)`; one assertion was rewritten afterwards for its type only, and the full verify ran the final file.
   - Every method runs through both clients: the stand-in's own, and the gate's (planted key, real gate, HTTPS server that passes requests on to the stand-in).
   - Access revoked, a 401 and a stored 500 give the classes of the brief.
   - With every operation hanging, before the headers or in the body, all eight methods end within 700 ms + 500 ms as `budget_spent`. `verifyEvent` calls nobody, so its case is a request body that never ends.
   - The same payment opened five times gives one session; two calls send the same body; no request holds a fee field, and every `/v1` request names the account.
2. **transport.test.ts**: passes (14 tests), behind the real gate. The key and `Stripe-Account` arrive. After a refusal, a wrong key, no answer, a body that stops halfway, HTML, and JSON of a proxy, neither the key nor the placeholder is in the SDK's error or in ours, including hidden members, cause and stack.
3. **config.test.ts**: passes (12 tests): key and secret present, missing, local and hosted; a fresh import with nothing set does not throw; the billing variables are never used.
4. **`pnpm test:live payments` without variables**: exit 0, `Tests 4 skipped (4)`. With a key without `_test_` it refuses and fails. `node tools/checks/egress-only.mjs` and `node tools/checks/env-example.mjs`: exit 0.
5. **The gate's commands**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

I also ran both runs of the live check once against the stand-in, from a temporary copy that is deleted again; both passed. That proves the script's logic, not Stripe's behaviour.

## What later steps need to know

- Make a provider per request or job run (`paymentProvider()`); do not keep one. Its time budget runs on the clock from its first call.
- Any given `budgetMs` means the limits of a job: 4 s a request, no retries.
- `refused` speaks of this call only. After an earlier call that was `unavailable`, look (`readPayment`) before deciding.
- `paymentRef` and `refundRef` are null unless they have the form of our ids, so tests need `newId()`, not `pay-1`.
- `test/tenant-payments/support.ts` has `startRig('gate' | 'standin')`, `readyAccount` and `checkoutInput`.

Deviations:

- `idempotency_error` (400) is `unavailable`, although the brief's list would make it `refused`: the request the key was first used for may have worked. The same holds for any refusal of a changing call after an earlier try of that call got no clear answer.
- `invalid_input` (nothing sent) was added for empty or malformed ids, keys and amounts. The SDK drops an empty `Stripe-Account` silently, and the request would be about the platform's own account.
- A page address that is not https is `unavailable` / `bad_answer`, not `refused`, because Stripe has made the page by then.
- The live check prints two pages, not one: the second run needs a paid and a disputed session.
- The stand-in was not changed.

These choices, except the two pages, are in docs/DECISIONS.md under `## Final build, track TWS9`.

Skipped: the live check against Stripe (no account, no key). It is in docs/HUMAN_TODO.md, 12.TWS9-1, with both runs and their variables; the sentence there on where the variables belong is corrected. No screen was left out (rule 16): the step has none.
