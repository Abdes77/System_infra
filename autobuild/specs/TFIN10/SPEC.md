# Spec of track TFIN10: paying an invoice by link or code, refunds and payouts

Part 53 (`docs/design/part-53.md`; read D10, D11, D22, D23, section 3 (TFIN10), 4.0, 4.9, 5 and 10.3). A customer pays an invoice or an advance by card or a local method; money comes back or goes out through the same provider; nothing is counted twice, and what arrives too much is kept as money held. Needs: TFIN6 (money held), TWS9 (card payments), T17I (payout of a supplier bill), T18A; through TFIN6 also T15I. Migrations 5365 to 5374. Feature keys `payments.invoices`, `payments.swish`, `payments.payouts`, `connectors.swish`. Branch `claude/final-build-tfin10`. **Nothing here needs part 48**; the track stays held by the owner's order 61.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. No screen is built. The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- TWS9 (`packages/server/src/tenant-payments/`): `definePaymentPurpose({ key, paid, waiting, expired, refunded, disputed, differs })` in the transaction that stores the event; `preparePayment(tx, …)` → `{ ok, paymentId, payUrl }`; `refundPayment(db, actor, …)`; `assertMoneyActor`, `assertNoSupportSession` (a fresh sign-in of 15 minutes). Success and cancel addresses must be the tenant's website; the seam `isActiveSiteAddress` decides. Its largest amount is 999,999.99, a payment page lives one hour, currencies are its list of twelve.
- `recordPaymentInChange`, `recordSupplierPaymentInChange` (part 49, D17); if missing, S04 and S08 make that cut with these names.
- Part 49 has `definePayoutSender` in `packages/server/src/buying/ports/payout.ts`.
- `@erp/egress` has no client certificates (`packages/egress/src/types.ts`): `clientCertificate` is new.
- Connections with sealed secrets; `callConnector`; the call source `module` (`tools/checks/connector-call-sources.mjs`; the migration 5374 re-creates the check with the full list).
- `packages/print/src/svg/qr.ts` draws a QR code. The paid page of TWS9 is the pattern of a plain server page.

## Reuse

TWS9 for cards, the QR code of `@erp/print`, connections, `advances` for excess money. Looked at: `swish-payments` 0.1.7 (MIT, 2018), `swish-payment` 0.0.6 (ISC, 2016), `swish-merchant` 0.1.0 (MIT, 2022): old, with their own HTTP client, which our gate for outgoing calls forbids. The Swish connector is about 200 lines.

## Requirements

- **Q53.140 Requests.** `invoicePayments.linkCreate`, `.linkShow`, `.linkSend`, `.cancel`, `.list`; one open request per invoice and provider; the token is random, 32 bytes, stored as a hash.
- **Q53.141 The page** `GET /api/invoice-pay/<token>`: the seller's name, the invoice number, the amount still open **now**, the ways to pay; for a code the QR code and a state that refreshes. No other data of the invoice. A paid, credited or cancelled invoice says so and offers nothing. Unknown token, other host, expired: one answer, same time. Behind the route limiter.
- **Q53.142 The provider interface** `LocalPaymentProvider` of design 4.9 and `definePaymentProvider`; the stand-in `demo` can be slow, silent, answer twice, pay late, pay another amount, lose an answer.
- **Q53.143 Card** through TWS9 with the purpose `invoice`; its address check is widened to the workspace's own host for this purpose only.
- **Q53.144 Swish**, sandbox only until a contract exists: instruction ids of our own, client certificate, state read after each call back; at developer.swish.nu the step checks request, refund and payout fields, limits and whether call backs are signed, and records it.
- **Q53.145 Settling** (12.06). Paid once is recorded once: event id, then one change with the payment, the excess and `settled_state 'done'`, whatever the order and number of confirmations. A payment for an invoice that was meanwhile paid by bank, credited or in a locked period is never refused: what fits pays the invoice, the rest or all becomes `unplaced` with a notice.
- **Q53.146 States agree** (21.05). `invoicePayments.list` for staff, the customer's page and the portal's invoice show the same state from the same row: waiting, paid, failed, expired, refunded, partly refunded, with the receipt number; after a late confirmation all change at once.
- **Q53.147 Refunds** (12.06). `invoicePayments.refund` `{ requestId, amount, reason, commandId }`: written to `outgoing_payments` before the call; never above what was paid less what was refunded, under a lock; the refund stands on the invoice only when the provider confirms; it needs a credit or money held behind it (`nothing_to_refund`).
- **Q53.148 Payouts**, key `payments.payouts`: one open supplier bill, a verified payee, a daily sum per legal entity set by an admin (default 0), two different people for more than half of it. Registered as part 49's payout sender. The payee's number is sealed and never logged.
- **Q53.149 Lost answers.** `unknown` ends only by `readOut(instructionId)`; a repeated send uses the same instruction id. After 24 hours a person is told.
- **Q53.150 The ledger.** Card and Swish money stands on the account of the method (`card`, `bank`) until the provider's transfer arrives in the bank (TFIN11); fees are not guessed.
- **Q53.151 Who may.** `pay` on the invoice type; refunds and payouts need a fresh sign-in and refuse support sessions; the assistant never gets a link.
- **Q53.152 Stop for all**: `payments.invoices` stops new links, refunds and payouts; `payments.invoices.settle` alone stops the booking of money that has arrived; `supplier.swish` stops one provider.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN6 confirmations 1 to 5 times, any order, kills at each point, bank payment in between | 1 payment each; excess in `unplaced`; ledger equals tables; 2,000 runs | `pnpm test packages/server/test/invoice-payments/settle.test.ts` |
| Outgoing: lost answers, two callers, kills | 0 sent twice, never above the limit, 2,000 runs | `pnpm test packages/server/test/invoice-payments/outgoing.test.ts` |
| Paid to shown as paid | at most 10 s at p95 | the same |
| The page | at most 300 ms at p95, no script needed | `pnpm test packages/server/test/invoice-payments/page.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off.

## Independent review

S12, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: money in, back and out), with the open page, the widened address check and the client certificate.

## Frozen clauses changed

None. `docs/THREAT_MODEL.md` gets the two open routes and the client certificate.

## Out of scope

Saved cards, direct debit, instalments; payment files to a bank; the platform taking a share; disputes beyond TWS9's notice; the checkout of the shop (TSHO5 uses the same functions).

## Decisions taken by default

- One plain server page is built, because without it the track cannot be tried (`docs/REQUIREMENTS.md` section 23).
- Each company brings its own Swish certificate; the platform holds none for them.
- A link stays valid until the invoice is paid, at most 90 days; each visit makes a new payment at the provider.
- Above a provider's largest amount its way to pay is not offered, and the page shows the bank details.

## Assumptions about part 48 used here

None; the pack section `suppliers` may name a default provider (A48-5).

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Member: send a link; see what was paid | `invoicePayments.linkSend`, `.list` |
| Member who may pay: refund, pay out, see what is unknown | `invoicePayments.refund`, `.payout` |
| Admin: connect a provider, set the daily sum | the connections page, `invoicePayments.settingsSet` |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04; S05 and S06; S07; S08; S09; S10; S11; S12; S13.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN10S01 | Tables and keys | build | 5365 to 5367, 5374, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.140 |
| TFIN10S02 | Interface and stand-in | build | `LocalPaymentProvider`, `demo`. `pnpm test packages/server/test/invoice-payments` | sonnet, medium | opus, high | Q53.142 |
| TFIN10S03 | Requests and the page | build | Q53.140, Q53.141. `page.test.ts` | opus, high | opus, high | Q53.140, Q53.141 |
| TFIN10S04 | Settling | build | The event, the one change, excess, notices, KFN6. `settle.test.ts` | opus, high | opus, high | Q53.145, Q53.150 |
| TFIN10S05 | Card | build | The purpose `invoice`, the address check. The same suite with `tools/stripe-mock` | opus, high | opus, high | Q53.143 |
| TFIN10S06 | Client certificates | build | `clientCertificate` in `@erp/egress`: only secret names, only declared connectors, never in a log. `pnpm test packages/egress` | opus, high | opus, high | Q53.144 |
| TFIN10S07 | Swish | build | Connector and provider against recorded answers. The same suite | sonnet, medium | opus, high | Q53.144 |
| TFIN10S08 | Refunds | build | `outgoing_payments`, refund, unknown. `outgoing.test.ts` | opus, high | opus, high | Q53.147, Q53.149, Q53.151 |
| TFIN10S09 | Payouts | build | Daily sum, second person, part 49's sender. `outgoing.test.ts` | opus, high | opus, high | Q53.148, Q53.149 |
| TFIN10S10 | States on both sides | build | Staff list, page, portal; the stop keys. The same suite | sonnet, medium | opus, high | Q53.146, Q53.152 |
| TFIN10S11 | Attack and failure cases | test | Cases 2, 3, 7, 8, 10 of design section 5, all kills together. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TFIN10S12 | Independent review | review | Money twice, money lost, money to the wrong place; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN10S12` | opus, high | **fable, high** | all |
| TFIN10S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a payment provider"), `docs/RUNBOOK.md` (a provider is down; an unknown payout), `docs/THREAT_MODEL.md` | sonnet, medium | sonnet, medium | all |
