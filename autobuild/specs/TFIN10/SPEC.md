# Spec of track TFIN10: paying an invoice by link or code, and refunds

Part 53 (`docs/design/part-53.md`; read D10, D11, D22, D23, section 3 (TFIN10), 4.0, 4.9, 5 and 10.3). A customer pays an invoice or an advance by card or a local method; money comes back through the same provider; nothing is counted twice, and what arrives too much is kept as money held. Needs: TFIN6 (money held; brings TFIN13, T15I, T18A and TBUY6), TWS9 (card payments), TIP14 (the panel; only step S10 uses it). Migrations 5365 to 5371 and 5374. Feature keys `payments.invoices`, `payments.swish`, `connectors.swish`. Paying out is TFIN14. Branch `claude/final-build-tfin10`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- TWS9 (`packages/server/src/tenant-payments/`): `definePaymentPurpose({ key, paid, waiting, expired, refunded, disputed, differs })` in the transaction that stores the event; `preparePayment(tx, …)` → `{ ok, paymentId, payUrl }`; `refundPayment(db, actor, …)`; `assertMoneyActor`, `assertNoSupportSession` (a fresh sign-in of 15 minutes). Success and cancel addresses must be the tenant's website; the seam `isActiveSiteAddress` decides. Its largest amount is 999,999.99, a payment page lives one hour, currencies are its list of twelve.
- TFIN13: `recordPaymentInChange` with an origin, `definePaymentOrigin`.
- The host of a request gives the tenant (`packages/server/src/routes/hooks.ts`).
- `@erp/egress` has no client certificates (`packages/egress/src/types.ts`): `clientCertificate` is new.
- Connections with sealed secrets; `callConnector`; the call source `module` (`tools/checks/connector-call-sources.mjs`; the migration 5374 re-creates the check with the full list).
- `packages/print/src/svg/qr.ts` draws a QR code. The paid page of TWS9 is the pattern of a plain server page.

## Reuse

TWS9 for cards, the QR code of `@erp/print`, connections, `advances` for excess money. Looked at: `swish-payments` 0.1.7 (MIT, 2018), `swish-payment` 0.0.6 (ISC, 2016), `swish-merchant` 0.1.0 (MIT, 2022): old, with their own HTTP client, which our gate for outgoing calls forbids. The Swish connector is about 200 lines.

## Requirements

- **Q53.140 Requests and attempts.** `invoicePayments.linkCreate`, `.linkShow`, `.linkSend`, `.cancel`, `.list`; one open link per invoice; the token is random, 32 bytes, stored as a hash. **Each payment at the provider is a row of its own** in `invoice_payment_attempts` with reference, amount, state, what was settled and what was refunded; the state of the link is derived from them. Two people paying one link make two attempts.
- **Q53.141 The page** `GET /api/invoice-pay/<token>`: it works in every stage of the seller's account, because the customer owes the money all the same, and the settling of what is paid is `records`; the seller's name, the invoice number, the amount still open **now**, the ways to pay; for a code the QR code and a state that refreshes. No other data of the invoice. A paid, credited or cancelled invoice says so and offers nothing. Unknown token, other host, expired: one answer, same time. Behind the route limiter.
- **Q53.142 The provider interface** `LocalPaymentProvider` of design 4.9 and `definePaymentProvider`; the stand-in `demo` can be slow, silent, answer twice, pay late, pay another amount, lose an answer.
- **Q53.143 Card** through TWS9 with the purpose `invoice`; its address check is widened to the workspace's own host for this purpose only.
- **Q53.144 Swish**, sandbox only until a contract exists: instruction ids of our own, client certificate, state read after each call back; at developer.swish.nu the step checks request, refund and payout fields, limits and whether call backs are signed, and records it.
- **Q53.145 Settling** (12.06). Each paid attempt is recorded once: event id, then one change with the payment (origin `payment_attempt`), or for an advance `receiveAdvanceInChange`, the excess (`recordUnplacedInChange`) and `settled_state 'done'`, whatever the order and number of confirmations. A payment for an invoice that was meanwhile paid by bank, credited, or paid by another attempt is never refused: what fits pays the invoice, the rest or all becomes `unplaced` with a notice. If its day is in a locked period, it is booked on the first open day, the real day stays in `paid_at`, and the notice says so (`booked_later`): nothing waits for ever.
- **Q53.146 States agree** (21.05). `invoicePayments.list` for staff and the customer's page show the same state from the same rows: waiting, paid, failed, expired, refunded, partly refunded, with the receipt number; the invoice record, which the portal shows, has its payment state from the same change. After a late confirmation all change at once.
- **Q53.147 Refunds** (12.06). `invoicePayments.refund` `{ attemptId, place, amount, reason, commandId }`; place `unplaced`, `advance` or `invoice`, by the table of design 4.9. **The sum is held in the change that writes `payment_refunds`, before the call**; it is booked when the provider confirms and freed when it refuses; `unknown` keeps it. Never above what this attempt paid less what was refunded or is on its way, under a lock (`nothing_to_refund`). Test: 90,000.00 `unplaced` with a refund on its way cannot be used on another bill or paid back by bank; the same for a credited invoice.
- **Q53.148 The call back.** `POST /api/hooks/invoice-payments/<provider>` answers on the workspace's own host only; the host gives the tenant, the reference is looked up inside it; a reference of another tenant changes nothing and gets the same answer as an unknown one. `hookUrl` is made per attempt. Behind the route limiter.
- **Q53.149 Lost answers.** `unknown` ends only by `readOut(instructionId)`; a repeated send uses the same instruction id. After 24 hours a person is told.
- **Q53.150 The ledger.** All money from a provider, Swish too, is recorded with the method `card`, whose account is a clearing account, and the provider's name in the reference; the bank account moves only when the transfer is matched (TFIN11). Fees are not guessed.
- **Q53.151 Who may.** `pay` on the invoice type; refunds need a fresh sign-in and refuse support sessions; the assistant never gets a link.
- **Q53.152 Stop for all**: `payments.invoices` stops new links and refunds; `payments.invoices.settle` alone stops the booking of money that has arrived; `supplier.swish` stops one provider.
- **Q53.153 Screens.** On the invoice, as the panel `payment_links` with `needs: { actions: ['pay'] }`: make, send, cancel a link; its attempts with their states; refund one, with the sum that can still go back. The pay page in the look of the sign-in board: made for the phone, works without a script, in the buyer's language, right to left; paid, credited, expired and failed in words.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `invoicePayments.settle` and `.look` are `records`, and so is `.refund` for a refund the provider already has; a new refund and a new link wait. Test: the account goes `restricted`, then `shut`, then open again; a customer pays by link while the account is `shut`: the payment is on the invoice and in the books; a refund asked before and answered meanwhile is booked; no new one is started.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN6 one to three attempts on a link, confirmations 1 to 5 times, any order, kills at each point, a bank payment or a locked month in between | 1 payment per attempt; excess in `unplaced`; ledger equals tables; 2,000 runs | `pnpm test packages/server/test/invoice-payments/settle.test.ts` |
| Refunds: lost answers, two callers, kills | 0 sent twice, never above what the attempt paid, 0 refunds paid that cannot be booked, 2,000 runs | `pnpm test packages/server/test/invoice-payments/outgoing.test.ts` |
| Paid to shown as paid | at most 10 s at p95 | the same |
| The page | at most 300 ms at p95, no script needed | `pnpm test packages/server/test/invoice-payments/page.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off.

## Independent review

S13, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: money in and back), with the open page, the widened address check and the client certificate.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `invoicePayments`, with a `- CONTRACT` line. `docs/THREAT_MODEL.md` gets the two open routes and the client certificate.

## Out of scope

Saved cards, direct debit, instalments; paying out (TFIN14); payment files to a bank; the platform taking a share; disputes beyond TWS9's notice; the checkout of the shop (TSHO5 uses the same functions).

## Decisions taken by default

- The pay page is a plain server page: the customer has no account and may have no script.
- Each company brings its own Swish certificate; the platform holds none for them.
- A link stays valid until the invoice is paid, at most 90 days; choosing a way to pay makes a new attempt; one that still waits is shown again in the same browser.
- Above a provider's largest amount its way to pay is not offered, and the page shows the bank details.

## What this track uses of part 48

The panel on the invoice (TIP14). No module, no section of the pack: which provider is used is the workspace's setting. All steps but S10 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Payments of an invoice by link, refund | `invoicePayments.*` | S10 |
| The pay page | `/api/invoice-pay/<token>` | S11 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04; S05 and S06; S07; S08; S09; S10, S11; S12; S13; S14.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN10S01 | Tables and keys | build | 5365 to 5368, 5374, factories, matrix, restore kinds. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.140 |
| TFIN10S02 | Interface and stand-in | build | `LocalPaymentProvider`, `demo`. `pnpm test packages/server/test/invoice-payments` | sonnet, medium | opus, high | Q53.142 |
| TFIN10S03 | Requests, attempts and the page | build | Q53.140, Q53.141. `page.test.ts` | opus, high | opus, high | Q53.140, Q53.141 |
| TFIN10S04 | Settling | build | The call back's route, the event, the one change per attempt, excess, locked months, notices, KFN6. `settle.test.ts`; the account rule | opus, high | opus, high | Q53.145, Q53.148, Q53.150 |
| TFIN10S05 | Card | build | The purpose `invoice`, the address check. The same suite with `tools/stripe-mock` | opus, high | opus, high | Q53.143 |
| TFIN10S06 | Client certificates | build | `clientCertificate` in `@erp/egress`: only secret names, only declared connectors, never in a log. `pnpm test packages/egress` | opus, high | opus, high | Q53.144 |
| TFIN10S07 | Swish | build | Connector and provider against recorded answers. The same suite | sonnet, medium | opus, high | Q53.144 |
| TFIN10S08 | Refunds | build | `payment_refunds`, the three places with hold, booking and release, unknown. `outgoing.test.ts` | opus, high | opus, high | Q53.147, Q53.149, Q53.151 |
| TFIN10S09 | States on both sides | build | Staff list, page and the invoice's own state; the stop keys. The same suite | sonnet, medium | opus, high | Q53.146, Q53.152 |
| TFIN10S10 | Screen: payments by link | build | Block `payments.link` and its panel on the invoice, hook member `invoicePayments`. One path in `e2e/invoice-pay.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.153, Q53.147 |
| TFIN10S11 | Screen: the pay page | build | The look, every state, languages, phone, without a script. `page.test.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.153, Q53.141 |
| TFIN10S12 | Attack and failure cases | test | Cases 2, 3, 7, 8, 9, 11 of design section 5, all kills together. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TFIN10S13 | Independent review | review | Money twice, money lost, two attempts on one link, a refund above an attempt; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN10S13` | opus, high | **fable, high** | all |
| TFIN10S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a payment provider"), `docs/RUNBOOK.md` (a provider is down; an unknown refund), `docs/THREAT_MODEL.md` | sonnet, medium | sonnet, medium | all |
