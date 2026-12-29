# TWS9S04 · Starting a payment

## Outcome

Another module (the shop of TWS10, later invoices) starts a payment inside its own change with `preparePayment`: a row, a random address, no call to anybody. The visitor's
browser opens that address on the client app, which makes the page at Stripe exactly once, whatever is killed or clicked twice, and sends the browser there.

## Read

- autobuild/SPEC.md: the contract for callers, Q45.904, Q45.909; packages/server/src/tenant-payments/{types,config,errors,accounts,index}.ts and provider/index.ts; packages/db/migrations/tenant/4531_payments.sql
- packages/server/src/routes/{types,handoff,oauth-callback,index}.ts (a token route of stage `host`, private headers, `resolveWorkspace` against a preview tenant), packages/server/src/middleware/route-limiter.ts `OPEN_ROUTE_LIMITS`, packages/server/test/request-path/route-limiter.test.ts
- packages/server/src/domain.ts `tenantOrigin`; packages/db/src/write-path.ts `writeEvent`; `ValidationError` in packages/db/src/contract.ts; packages/money/src/currencies.ts

## Owns

- packages/server/src/tenant-payments/{purposes,prepare,open,rows,amounts}.ts and exports in index.ts; packages/server/src/routes/payments-pay.ts and its line in routes/index.ts; one row in `OPEN_ROUTE_LIMITS` with its test case
- packages/server/test/tenant-payments/{prepare,open}.test.ts, pay-child.ts; docs/DECISIONS.md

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
- Decisions: lines `- TWS9S04: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## Interfaces

**purposes.ts** `definePaymentPurpose(p)` (a key twice with another object throws), `paymentPurpose(key)`. A purpose is registered in every process that works off payments (client app and worker).

**preparePayment(tx, input)**, exactly the signature of the spec. In the caller's transaction, in this order:

1. Validates, `ValidationError` with a path: `purpose` registered; `referenceId` 1 to 200 characters; `commandId` a lower-case UUID; `lines` 1 to 100, `name` 1 to 250 characters, `quantity` whole 1 to 9999, `unitMinor` whole and not negative; the sum in safe integers; `currency` one of the table; `email` null or at most 320 characters; `successUrl` and `cancelUrl` absolute, https (http only for a loopback host or `*.localhost` in a local environment), no user name, no `{` or `}`, at most 2000 characters. The caller builds these addresses; a visitor never supplies one.
2. **amounts.ts**: a fixed table of currencies with Stripe's minimum in minor units: AUD 50, CAD 50, CHF 50, CZK 1500, DKK 250, EUR 50, GBP 30, NOK 300, NZD 50, PLN 200, SEK 300, USD 50; most 99999999. All have two digits (a test compares with `currencyDigits` of `@erp/money`). Another currency: `currency_not_supported`. The table was written from memory of Stripe's page: a line in the report under `Not confirmed:`, checked with 12.TWS9-1.
3. The same `commandId` again: same purpose, reference, amount and currency → the same payment with a **new** token for it (at most 10 kept, the oldest goes); else `commandId` / `key_reused`. This works also when the feature was switched off in between.
4. Off or not ready: `tenant_runtime(tx.tenantId)` lacks `payments.tenant`, or the account is missing or not `ready` → `ValidationError` path `payment`, code `payments_off` or `payments_not_ready`. Nothing is written.
5. The row (`account_id` the tenant's current account, `opens_until` now + 22 hours, `expires_at` now + 23 hours, the database's clock), one token (`randomBytes(32).toString('base64url')`, 43 characters; stored as SHA-256 hex), and an event `payments.started` through `writeEvent` (payment id, purpose, reference). `payUrl` is `<tenantOrigin>/api/pay/<token>`.

It calls no provider and needs no key, so the public sites' app can use it: prepare.ts and what it imports do not import the provider folder (a test walks the imports).

**`GET /api/pay/:token`** (module `payments-pay`, stage `host`; limit 60 a minute per address and host). The tenant is the host's own (`resolveWorkspace(host.hostname)`; never the app host, never a preview tenant). Every answer: `cache-control: no-store`, `referrer-policy: no-referrer`, no cookie, no session read. `openPayment(tenantId, token)`:

| Found | Answer |
| --- | --- |
| malformed token, unknown token, token of another tenant | the same 404 |
| `paid`, `partly_refunded`, `refunded`, `disputed` | 303 to `success_url` |
| `expired`; or no session yet and past `opens_until`, feature off, account not `ready`, or `account_id` no longer the tenant's | 303 to `cancel_url`, no call to Stripe |
| `started` with a session | 303 to the stored `session_url`, no call to Stripe, also while the feature is off |
| `started` without a session | make it, store it, then 303 |

**Making the page, crash by crash.** `openCheckout` with what the row holds (`expiresAt` is the row's `expires_at`, so the request is the same bytes each time) and the payment id as idempotency key; then one `commitChange` (action `payments.open`) that locks the row `for no key update`, checks it is still `started`, and stores `session_id` and `session_url`; only then the redirect.
- Killed before the call, or after it and before our commit: the next opening sends the same key and gets the same session (keys live 24 hours, an address opens for 22).
- Two openings at once: one key, one session; the second commit finds the same `session_id` and writes nothing. Another id there is impossible: alarm `session_mismatch`, and the stored page is used.
- Finished or expired meanwhile: the table's answer. Stripe unavailable: 503 with `retry-after: 5`, nothing stored. Stripe refused, or answers `replayed_failure` (a stored 500: the fixed key would fail again on every opening): 303 to `cancel_url`, alarm `session_refused`.
- Locks: a caller may hold its own order while it calls `preparePayment`; an event may hold the payment and want the order. That is why every lock on a payment is `for no key update` (4531): inserting a token for the same command does not wait for it.

**rows.ts** `paymentRow(row)`: `PaymentRow` from a database row, used by all later steps. **alarms** (in rows.ts or a file of its own): `paymentAlarm(tx, paymentId, code)` sets `alarm_code` in the transaction; after the commit `reportError(new Error('payments: <code>'), ...)` with ids only.

## Done when

- prepare.test.ts: every refusal above; the caller's change rolled back leaves no payment, token or event; the same command twice gives one payment and two working addresses, also from two connections at once; the database holds no token in clear; no request reached the stand-in
- prepare.test.ts, two connections: one holds the payment `for no key update` and then wants a row of the caller, the other holds that row and prepares the same command again: both finish
- open.test.ts: each row of the table; a stored 500 ends at `cancel_url`, a passing one at 503 and then works; opened twice, at once and one after the other: one session at the stand-in; the token of tenant B on A's host, on the app host and with `?__tenant=` is 404 and changes nothing
- pay-child.ts, a real process, is killed with SIGKILL at the stand-in's `received` and `done` moments and right after our commit; opening again gives the same session each time (at least 3 cases)
- `pnpm test packages/server/test/tenant-payments packages/server/test/request-path/route-limiter.test.ts` passes
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0` and `Not confirmed:`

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
nohup setsid bash .tmp/tws9/verify.sh TWS9S04 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S04.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S04.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Look for: a second session for one payment; a Checkout request that depends on the clock, the request or a deployment; an open redirect; an address that works on another tenant's host; what a guessed, repeated or expired address shows; the token in a log, an audit row, an event or a referrer.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Events and state changes after the page is open (TWS9S05), giving up unopened payments (TWS9S06), any module that calls `preparePayment`.
