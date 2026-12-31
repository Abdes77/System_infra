# TWS9S01 · What exists already, the names of the track, and the stand-in for connected accounts

## Outcome

A tenant will take money from its own customers through its own Stripe account, connected to the platform's: direct charges on Stripe's own
Checkout page, the tenant is the seller. This step fixes the names every later step uses, writes down which existing code meets each need, adds
the feature key (off), and gives the local Stripe stand-in connected accounts, so that everything after it runs without an account or a key.

## Read

- autobuild/SPEC.md; docs/design/part-45.md section 8, paragraph "Taking money"
- tools/stripe-mock/server.mjs: grep `signature`, `parseForm`, `fixture`, `idempotent`, `startStripeMock`, `createServer`, `process.argv` and read those parts only (the file has 1,426 lines); tools/stripe-mock/test/subscriptions.test.ts (head); tools/dev/stack.mjs lines 36 to 60 and 140 to 155
- packages/server/src/billing/stripe.ts (the local fallback), packages/server/test/billing/support.ts (`billingRig`)
- packages/config/src/features.ts (end), packages/api-contract/test/contract.test.ts "feature keys", packages/server/src/testing.ts `TENANT_FEATURES`
- The types of the installed SDK `stripe` 23.2.0 are the source for shapes: packages/server/node_modules/stripe/esm/resources/{V2/Core/Accounts,V2/Core/AccountLinks,Checkout/Sessions,Refunds,Disputes,PaymentIntents,Events}.d.ts. Grep them, never print one whole.

## Owns

- tools/stripe-mock/connect.mjs (new), tools/stripe-mock/fixtures/connect/*.json (new), tools/stripe-mock/test/connect.test.ts (new); in tools/stripe-mock/server.mjs only the hook that hands a request on, the new options, one line of the header; in tools/dev/stack.mjs two arguments of the stand-in and, beside `STRIPE_SECRET_KEY: ''`, the empty `STRIPE_CONNECT_SECRET_KEY` and `STRIPE_CONNECT_WEBHOOK_SECRET` (a key in the caller's shell must never reach the local stack)
- packages/server/src/tenant-payments/types.ts (new)
- one entry each: `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` (list and title), `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` (the key is off in test plans)
- docs/ARCHITECTURE.md: a new last section `## Tenant payments (track TWS9)`; docs/DECISIONS.md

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
- Decisions: lines `- TWS9S01: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.

- Builder rule 14 of autobuild/RULES.md (existing code first: an installed package, then npm, then GitHub; MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only): one short search, npm only, for a maintained stand-in of Stripe with connected accounts (`stripe-mock` keeps no state). Report line `Rule 14:`.

## Interfaces

**The table for docs/ARCHITECTURE.md** (check each line against the code, then write it): SDK and signature check → `stripe` 23.2.0, `verifiedEvent` of
`billing/webhook.ts` (not `onBillingEvent`: it notes an event as seen before working it off); outgoing calls → `egress()` of `adapters/egress.ts`; stand-in →
`tools/stripe-mock`; open route → pattern of `routes/inbox-hooks.ts`; token route → pattern of `routes/handoff.ts`; account to tenant → pattern of `platform_api.schedule_route_*`; tenant address →
`tenantOrigin` of `domain.ts`; fresh sign-in → `assertFreshSignIn`; jobs → `defineJob`, `defineSchedule`, `enqueueJob`; currency digits → `@erp/money`; alarm → `reportError`; measuring → pattern of `tools/kpi/billing.mjs`.

**`types.ts`** (types only, no import of `stripe`), the contract of the spec word for word plus:

```ts
export type PaymentState = 'started' | 'paid' | 'expired' | 'refunded' | 'partly_refunded' | 'disputed';
export interface PaymentRow { id: string; purpose: string; referenceId: string; amountMinor: number; currency: string; state: PaymentState;
  refundedMinor: number; accountId: string; createdAt: Date; paidAt: Date | null }
export type AccountState = 'open' | 'ready' | 'limited' | 'closed';
export interface ProviderAccount { accountId: string; closed: boolean; revoked: boolean; cardPayments: boolean; stripeCarriesLosses: boolean }
export interface PaymentSnapshot { sessionId: string; paymentRef: string | null; session: 'open' | 'complete' | 'expired'; paid: boolean; failed: boolean;
  amountMinor: number; currency: string; intentId: string | null; refunds: ProviderRefund[]; disputes: ProviderDispute[] }
export interface ProviderRefund { id: string; refundRef: string | null; amountMinor: number; state: 'pending' | 'succeeded' | 'failed' }
export interface ProviderDispute { id: string; state: 'open' | 'won' | 'lost' }
export interface ProviderEvent { id: string; type: string; accountId: string | null; livemode: boolean;
  about: { kind: 'session' | 'intent' | 'account' | 'other'; id: string | null; paymentRef: string | null } }
```

`revoked`: Stripe no longer lets the platform act on the account. `paymentRef` is our payment id in `client_reference_id` and in `metadata.erp_payment` of the session and its intent; `refundRef` our refund id in `metadata.erp_refund`.

**The stand-in** (`startStripeMock` gets `connect`: `{ secret, deliver | webhookUrl, webhookHost, enforceRefundLimit = true }`; default secret `whsec_erp_local_stripe_connect_mock`; command line `--connect-webhook-url`):

- `/v2/core/accounts` (create, read with `include`), `/v2/core/account_links` (JSON bodies); with the header `Stripe-Account`: `/v1/checkout/sessions` (create `mode=payment`, read, list by `payment_intent`), `/v1/payment_intents/:id`, `/v1/refunds` (create, list by `payment_intent`), `/v1/disputes` (list by `payment_intent`). An object is found only under its own account.
- A parameter outside the list the adapter may send answers 400 `parameter_unknown`; so do the fee fields named above. `Idempotency-Key` per account: the same request again gives the first answer, other parameters 400 `idempotency_error`, a first request still running 409 `idempotency_key_in_use`. A stored 500 is given again too, with the headers `idempotent-replayed: true` and `stripe-should-retry: false`, as Stripe does; `forgetKeys()` drops all keys (Stripe keeps them about 24 hours).
- `/v2/core/account_links` refuses `account_update` for an account with a full dashboard (SDK, `AccountLinks.d.ts`, `type`).
- `expires_at` must lie 30 minutes to 24 hours ahead. A refund above what is left answers 400 `charge_already_refunded` or `amount_too_large`, unless `enforceRefundLimit` is false (the KPI measures our limit, not Stripe's).
- Pages, one plain page per kind, without test cases of their own, so that a developer who follows an address lands somewhere: onboarding ("Finish"), Checkout ("Pay", "Back"). Controls on the returned object (and as `POST /mock/connect/...`): `setAccount(id, { cardPayments, closed })`, `revokeAccess(id)` (every call for that account answers 403 `account_invalid`, and `account.application.deauthorized` is sent), `paySession(id, { amount?, currency?, async? })`, `settleAsync(id, 'paid' | 'failed')`, `expireSession(id)`, `refundByHand(intentId, amount)`, `setRefund(id, state)`, `openDispute(intentId)`, `closeDispute(id, 'won' | 'lost')`, `events()`, `redeliver(eventId)`, `onRequest(fn)` (awaited before the answer is made and again before it is sent, with `{ op, phase: 'received' | 'done' }`), `fail(op, status)` and `hang(op)` (the answer, or its body, never comes).
- Events as Stripe sends them (`account`, `livemode: false`, signed with the connect secret): `account.updated`, `account.application.deauthorized`, `checkout.session.completed|expired|async_payment_succeeded|async_payment_failed`, `refund.created|updated|failed`, `charge.dispute.created|closed`. Delivery can be held, reordered and repeated by the caller.

## Done when

- `pnpm test tools/stripe-mock packages/api-contract/test/contract.test.ts` passes: every operation, refusal, idempotency case and event above has a case in connect.test.ts; the existing stand-in tests are unchanged
- each fixture says from which SDK type or page it was made, and `"confirmed": false` when no real answer was seen
- `payments.tenant` is in `FEATURES`, starts off, and is in no test plan
- docs/ARCHITECTURE.md has the section with the table and the names of `types.ts`
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0`, `Rule 14:` and `Not confirmed:` (what of the stand-in could not be checked against Stripe)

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
nohup setsid bash .tmp/tws9/verify.sh TWS9S01 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S01.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S01.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Compare the stand-in's answers with the SDK types field by field for what later steps read (`payment_status`, `amount_total`, `currency`, `payment_intent`, refund and dispute `status`, capability status). A stand-in more generous than Stripe hides mistakes: look for one.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- The adapter (TWS9S01b), any table, route or procedure.
