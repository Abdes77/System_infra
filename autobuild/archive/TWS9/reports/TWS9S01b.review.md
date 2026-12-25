No changes needed.

What I read: the brief, the whole diff, the gate (`packages/egress/src/request.ts`), the SDK's request, retry, paging and error code (stripe 23.2.0), the start of the stand-in, and how TWS9S02b, S04 and S05 use this step.

What I looked for:

- **A request without `Stripe-Account`**: none. Every `/v1` call passes it, further pages of a list too (the SDK keeps the options; tested with 205 refunds). An empty or malformed account id is refused before anything is sent. The `/v2` calls name the account in the path or the body.
- **The key, an e-mail address or an event in an error or a log**: no way found. The real key is only in the gate's `secrets`. `PaymentProviderError` holds an operation name and a code of a fixed form, no cause. The gate's error and the headers the SDK would print (`stripe-notice`) are dropped.
- **`refused` although Stripe may have acted**: not found. 401, 408, 409, 429, all 5xx, a proxy's answer, an idempotency conflict and a refusal after an unclear try of a changing call are `unavailable`.
- **A call that outlives its budget**: none. Headers, body, retries, waits between retries and further pages are inside it, for both clients. After the end no further request is sent.
- **A Checkout request that differs for one payment**: it is built from the stored payment only; key and body were compared in the test.
- **Fees**: no fee field is built, and the test looks at every request sent.
- **Events**: without the connect secret the event is refused before `verifiedEvent`, so the billing secret is never used.
- **Amounts**: the adapter passes our minor units on unchanged. That is right for currencies with two digits, and TWS9S04 allows only those. A currency for which Stripe counts differently from ISO 4217 (ISK, UGX) must not be added there without a conversion here.
- **Tests**: they go through the real gate and the stand-in, assert results, and weaken nothing. No stub, no scope of a later step, no copied file, no frozen contract file.

The deviations in the step report are sound and are in docs/DECISIONS.md, except the second live page, which is only in the report.

Run by me, on the unchanged code:

- `pnpm test packages/server/test/tenant-payments`: 3 files, 70 tests passed
- `pnpm test:live payments` without variables: 4 skipped
- `node tools/checks/egress-only.mjs`, `node tools/checks/env-example.mjs`: exit 0

Not run: the three `node tools/verify.mjs --only` phases and the full verify, because no file was changed. The builder's log ends with `VERIFY-END exit 0 in 1156 s`.

Still open, as the step report says: nothing was compared with a real answer of Stripe (docs/HUMAN_TODO.md, 12.TWS9-1).
