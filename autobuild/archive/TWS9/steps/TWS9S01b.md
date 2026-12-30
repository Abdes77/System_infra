# TWS9S01b · The adapter to the provider

## Outcome

One object, `PaymentProvider`, is the only code of the product that talks to Stripe for connected accounts. It goes through the outgoing gate, always names
the tenant's account, never holds the key where it could be printed, and answers in the plain types of `types.ts`. Without a key it is the stand-in
on a developer's machine and "not configured" everywhere else.

## Read

- packages/server/src/tenant-payments/types.ts; docs/ARCHITECTURE.md, section "Tenant payments (track TWS9)" (TWS9S01)
- packages/server/src/billing/stripe.ts, packages/server/src/billing/webhook.ts, packages/server/src/adapters/egress.ts (end: `egress`, `setEgressForTests`), packages/egress/src/types.ts (limits, `{{secret:name}}`)
- packages/server/node_modules/stripe/esm/net/HttpClient.d.ts; grep in the SDK types: `adaptive_pricing`, `payment_intent_data`, `losses_collector`, `AccountLinkCreateParams`
- tools/stripe-mock/connect.mjs; packages/server/test/schedule/calendly-support.ts and packages/server/test/connectors/support.ts (`startHarness`: a server behind the real gate); packages/server/test/live/stripe.live.test.ts; tools/test/live.mjs

## Owns

- packages/server/src/tenant-payments/{config,errors}.ts, packages/server/src/tenant-payments/provider/{transport,stripe,index}.ts
- packages/server/test/tenant-payments/{provider,transport,config}.test.ts, support.ts; packages/server/test/live/payments.live.test.ts
- `.env.example`: `STRIPE_CONNECT_SECRET_KEY`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `LIVE_STRIPE_CONNECT_ACCOUNT`, `LIVE_STRIPE_CONNECT_SESSIONS`; docs/HUMAN_TODO.md: item 12.TWS9-1, whose sentence on the variables is corrected here, and one line under it; docs/DECISIONS.md

## Rules of this track

- The tenant comes from the host, the connected account, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`
  (at least one event); ids from `newId()` of `@erp/db/id`; times in UTC; money in whole minor units with a currency code.
- No card data, no key, no pay token, no address of a payment page and no provider event or answer in a log, an audit row, an
  outbox event or an answer. Errors are logged only through `scrubError` (`packages/server/src/adapters/scrub.ts`).
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`: the owner's company takes no fee.
- No call to a real provider, no real key. A missing `STRIPE_CONNECT_*` variable switches the feature off; it never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Lists several tracks add to get one line each. Tracks TWS5, TWS7 and TWS18 are built at the same time on other branches: touch only what "Owns" names.
- Decisions: lines `- TWS9S01b: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.

- Builder rule 14 of autobuild/RULES.md: the installed `stripe` SDK is the client (MIT); write no request signing, form encoding or signature check of your own. Report line `Rule 14:`.

## Interfaces

**config.ts** `connectConfig(env = process.env)`: with `STRIPE_CONNECT_SECRET_KEY` → `{ mode: 'stripe', livemode }` (`livemode` is true unless the key holds `_test_`); without it in a local environment
(`APP_ENV` development or test, as `usesStripeMock`) → `{ mode: 'standin', livemode: false }`; else null. Read at each call. `connectWebhookSecret(env)`: `STRIPE_CONNECT_WEBHOOK_SECRET`, else the stand-in's secret in mode `standin`, else null. Neither ever falls back to `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET`.

**provider/transport.ts** a `Stripe.HttpClient` on `egress()`: policy `{ hosts: ['api.stripe.com'], maxRedirects: 0, timeoutMs: 15000 }`; the SDK is made with a placeholder key, and the transport replaces the authorization header by `Bearer {{secret:stripeConnectKey}}` with the real key in `secrets`, so no SDK object, error or stack holds it. Headers the gate forbids are left out; an `EgressError` becomes a connection error of the SDK, so its retries work. The stand-in (loopback, which the gate refuses) is reached by the SDK's own client at `STRIPE_MOCK_URL`, as `createStripeClient` does.

**A time budget** (jobs are cut after 20 s, `RUN_LIMIT_MS` in packages/jobs/src/run.ts, and cannot commit afterwards). `paymentProvider({ budgetMs })` gives an object whose calls **together** end within `budgetMs`, whatever hangs, headers or body, retries included: each request gets the smaller of its own limit and what is left, and with nothing left it fails at once as `unavailable`. It wraps the gate's client and the stand-in's client alike. Default (a request of a person or of Stripe): 20,000 in all, 8,000 a request, `maxNetworkRetries: 2` (also for 409). A job passes 8,000: 4,000 a request, no retries.

**provider/index.ts**

```ts
export interface PaymentProvider {
  readonly livemode: boolean;
  createAccount(i: { tenantId: string; email: string; name: string; country: string; key: string }): Promise<ProviderAccount>;
  readAccount(accountId: string): Promise<ProviderAccount>;
  accountPage(i: { accountId: string; returnUrl: string; refreshUrl: string }): Promise<{ url: string }>;
  openCheckout(i: CheckoutInput): Promise<{ sessionId: string; url: string }>;
  readPayment(i: { accountId: string; sessionId: string }): Promise<PaymentSnapshot>;
  paymentOfIntent(i: { accountId: string; intentId: string }): Promise<{ paymentRef: string | null; sessionId: string | null }>;
  createRefund(i: { accountId: string; intentId: string; refundId: string; paymentId: string; amountMinor: number }): Promise<ProviderRefund>;
  verifyEvent(request: Request): Promise<ProviderEvent>;
}
export function paymentProvider(o?: { budgetMs?: number }): PaymentProvider | null;       // null: not configured
export function setPaymentProviderForTests(p: PaymentProvider | null | undefined): void; // refused unless APP_ENV is test
```

- `createAccount`: `v2.core.accounts.create` with `dashboard: 'full'`, `defaults.responsibilities` `fees_collector` and `losses_collector` both `stripe`, `configuration.merchant.capabilities.card_payments.requested`, `identity.country`, `metadata.erp_tenant`, `key` as idempotency key. Every account answer sets `stripeCarriesLosses` from what Stripe returned, not from what was asked.
- `readAccount`: a 403 with code `account_invalid` gives `revoked: true` instead of an error; nothing else does. A 401 is an error (our key is wrong) and says nothing about the account.
- `accountPage`: always `account_onboarding`. The SDK's types say that `account_update` is refused for accounts with a Stripe dashboard, which ours have.
- `CheckoutInput` holds what a stored payment holds (id, account, currency, lines, email, automatic tax, addresses, `expiresAt`). The request is a pure function of it: the same payment gives the same bytes. `mode: 'payment'`, `client_reference_id` and `metadata.erp_payment` on session and intent, `adaptive_pricing.enabled: false`, line prices by `price_data`; with automatic tax `automatic_tax.enabled` and `tax_behavior: 'inclusive'`, so that Stripe's total equals ours. **Idempotency key: the payment id.** A page address that is not https (or the stand-in's) is refused.
- `readPayment`: session, then, when it has an intent, all pages of its refunds and disputes. `failed`: complete, unpaid, and the intent ended without money. Refund `requires_action` is `pending`, `canceled` is `failed`. Dispute `warning_*` and `prevented` are left out; `won`, `lost`; all else `open`. Currency in upper case, as our rows hold it.
- `createRefund`: **idempotency key: the refund id**, `metadata.erp_refund` and `erp_payment`.
- `verifyEvent`: `verifiedEvent(request, { stripe, webhookSecret })` with the connect secret; without a secret it refuses before that call, because `verifiedEvent` would fall back to the billing secret. It keeps ids and the type only; the payload goes no further.
- **errors.ts** `PaymentProviderError { kind: 'refused' | 'unavailable' | 'not_configured'; code: string }`: `refused` only for an answer that proves nothing was done (4xx except 401, 408, 409, 429), `unavailable` for all else. Codes of our own: `account_revoked` (403 `account_invalid`), `replayed_failure` (a 5xx with `idempotent-replayed: true`: the same key will fail again for as long as Stripe keeps it), `budget_spent`. Its message holds the code and the operation, nothing of the request.

**Live check** `payments.live.test.ts` (run by `pnpm test:live payments`; skipped without `STRIPE_CONNECT_SECRET_KEY` and `LIVE_STRIPE_CONNECT_ACCOUNT`, refused for a key without `_test_`): the account's `losses_collector` is `stripe`; a Checkout page is made and read back, and its address is printed (test mode only). A page of Stripe can be paid only in a browser, so the rest needs a person: with `LIVE_STRIPE_CONNECT_SESSIONS=<paid session>,<disputed session>` (paid with Stripe's test cards for a payment and for a dispute) a second run reads both through `readPayment` and refunds the first.

**docs/HUMAN_TODO.md, 12.TWS9-1.** Its sentence "set `STRIPE_CONNECT_SECRET_KEY` and `STRIPE_CONNECT_WEBHOOK_SECRET` in the project `client` only, never in `site`" is wrong for this design and is corrected: both in `client`, `STRIPE_CONNECT_SECRET_KEY` also in the **worker** (it looks again at payments), neither ever in `site`. A line under it gives the two runs of the live check with their variables, and what this build could not confirm.

## Done when

- provider.test.ts runs every method against the stand-in; access revoked, a wrong key (401) and a stored 500 give the classes above; with `hang`, on headers and on the body, every method ends within the budget plus 500 ms, for the gate's client and for the stand-in's; the same payment opened twice gives one session; the bytes sent hold no fee field
- transport.test.ts runs against a test server behind the real gate: `Stripe-Account` and the key arrive there; after a refusal, a timeout and a broken answer neither the key nor the placeholder is in the error, its cause or its stack
- config.test.ts: key and secret present, missing, local and hosted; importing the module with nothing set never throws; the billing variables are never used
- `pnpm test:live payments` without variables exits 0 with the tests skipped; `node tools/checks/egress-only.mjs` and `node tools/checks/env-example.mjs` exit 0
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0`, `Rule 14:` and `Not confirmed:`

## Commands

First the tests of this step, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs these again).
`pg_ctlcluster 16 main start` before any database command; after a new migration `pnpm db:setup && pnpm db:migrate`.
Last, when every file is final, one full verify to its end, in the background, with nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tws9; cat > .tmp/tws9/verify.sh <<'SH'
L=.tmp/tws9/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tws9/verify.sh TWS9S01b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S01b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S01b.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Look for a request without `Stripe-Account`, a way the key, an e-mail address or an event reaches an error or a log, an error called `refused` although Stripe may have acted, a call that outlives its budget, and a Checkout request that differs between two calls for one payment.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Tables, procedures, routes, state changes. The stand-in changes only where it is wrong (say so in the report).
