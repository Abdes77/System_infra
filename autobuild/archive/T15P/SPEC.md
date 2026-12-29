# Spec of track T15P: the tax-provider adapter (Stripe Tax), with its fake

Part 15 of `docs/plan/BUILD_ORDER.md`, work group L2, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-15.md`, section "Country packs re-cut (9 December 2026)" (R4 "The
tax-provider adapter", R8 stand-ins); it holds the exact names and this spec points at them. Step ids
are `T15PS01` to `T15PS08`. No migration, no online step. Branch `claude/final-build-t15p`. Needs:
nothing that is not merged (the adapters folder and the outgoing-call gate are on the trunk).

Words: a *calculation* is the provider's answer for one document: per line the tax and its breakdown by
*jurisdiction* (state, county, city, district) with the rate and taxable amount; a *transaction* records
a calculation with the provider once the invoice is posted (for the provider's own reports), and a
*reversal* undoes it for a credit note. The provider answers for the *account* of the seller: the
tenant's connected Stripe account, named by its id (`acct_…`) in the `Stripe-Account` header.

The build uses only the fake: no network call to Stripe, no key (owner, 9 December 2026). There is no
manual-rate fallback: when the provider is unavailable the adapter says so and the caller keeps the
invoice a draft (T15U).

## Where the track starts

- `packages/server/src/adapters/` holds the adapters (`fx.ts` with its `FX_SOURCE` fail-safe choice of
  a fixture outside production, `email-provider.ts`, `hosting.ts`); `egress.ts` is the outgoing-call gate
  every external call goes through (`egress()`, `setEgressForTests`, `readFakeEgress`).
- `.env.example` holds `STRIPE_SECRET_KEY` for platform billing (`docs/ACCOUNTS.md`); the platform
  account is verified, the live key is a human task.
- Stripe Tax's calculation API (from memory, to be checked by the builder against Stripe's API
  reference when it can be reached, else kept with the line of design R8): `POST /v1/tax/calculations`
  form-encoded with `currency`, `line_items[i][amount]` (minor units), `line_items[i][reference]`,
  `line_items[i][tax_code]`, `line_items[i][tax_behavior]=exclusive`, `line_items[i][quantity]`,
  `customer_details[address][line1|city|state|postal_code|country]`,
  `customer_details[address_source]=shipping`, `tax_date`, `expand[]=line_items.data.tax_breakdown`;
  answer `id`, `tax_amount_exclusive`, `expires_at`, `line_items.data[].reference`, `amount_tax`,
  `tax_breakdown[]` (`amount`, `taxable_amount`, `jurisdiction { country, state, level, display_name }`,
  `tax_rate_details { percentage_decimal, tax_type }`, `taxability_reason`); `POST
  /v1/tax/transactions/create_from_calculation` (`calculation`, `reference`) and `POST
  /v1/tax/transactions/create_reversal` (`original_transaction`, `reference`, `mode=full|partial`).

## Requirements

- **Q15.120 The interface.** `packages/server/src/adapters/tax-provider.ts`: `TaxProvider`
  (`provider: 'stripe_tax' | 'fake'`; `calculate(account, request)`; `recordTransaction(account,
  { calculationId, reference })`; `reverseTransaction(account, { transactionId, reference, lines? })`),
  `TaxCalcRequest`, `TaxCalcAnswer` (`{ ok: true, calculationId, expiresAt, totalTax, lines: { reference,
  tax, breakdown: { level, country, region, name, code, rate, taxable, tax, reason }[] }[] }` or `{ ok:
  false, kind: 'unavailable' | 'invalid_address' | 'not_registered' | 'rejected', detail }`), amounts in
  minor units, rates as decimal percent texts, exactly as design R4.
- **Q15.121 The fake.** `tax-provider-fake.ts`: deterministic jurisdictions and rates from a fixture
  table (`packages/server/src/adapters/fixtures/tax-provider-fake.json`) by state and postal-code prefix,
  marked as invented in the file; per-line tax rounded half away from zero per jurisdiction; switches for
  tests: `unavailable` (every call), `unavailable_n` (the next n calls), `invalid_address` for a postal
  code `00000`; transactions kept in memory per account with repeat-safe references.
- **Q15.122 The Stripe driver.** `tax-provider-stripe.ts`: the requests above through `egress()`, the
  `Authorization: Bearer` key, the `Stripe-Account` header, an `Idempotency-Key` from the request's
  reference, a 10 s timeout; maps 5xx, 429, timeouts and network errors to `unavailable`, an address
  error to `invalid_address`, a line whose `taxability_reason` says the account does not collect there
  to `not_registered`, other 4xx to `rejected`; never logs the key or an address (the scrub helper of
  `adapters/scrub.ts`). Tested only against recorded answers through the fake egress.
- **Q15.123 Choice.** `taxProviderAdapter()`: `TAX_PROVIDER` `stripe` or `fake`; unset is fail-safe:
  `fake` only when `APP_ENV` is development or test, otherwise the Stripe driver, which refuses to start
  without `STRIPE_TAX_API_KEY` (`assertTaxProviderConfig()`, called where `assertEgressConfig` is).
  `.env.example` gains both variables with comments; `setTaxProviderForTests`.
- **Q15.124 Proof.** `packages/server/test/adapters/tax-provider.test.ts` (both drivers through the same
  cases: three states with county and city rates, exempt class, invalid address, unavailable and
  recovery, transaction and reversal repeated with one reference) and
  `tax-provider-stripe.test.ts` (request encoding byte for byte, each answer mapped, no secret in logs).
- **Q15.125 Documents.** `docs/ARCHITECTURE.md` (the adapter), `docs/HUMAN_TODO.md` (design R8: the
  Stripe Tax key, Connect for tenants' accounts, the live check command), `docs/RUNBOOK.md` (the provider
  is down: invoices wait as drafts), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KTP1 adapter | 100 % of shared cases on both drivers; 0 secrets or addresses in logs | `pnpm test packages/server/test/adapters/tax-provider.test.ts packages/server/test/adapters/tax-provider-stripe.test.ts` |
| K1 isolation leaks | 0 (no tenant data; the account id is passed by the caller) | `pnpm kpi:k1 --gate` |

## What changes for people using the app

Nothing. T15U calls the adapter when a US invoice is posted.

## Frozen clauses changed

None.

## Out of scope

- Connecting a tenant's Stripe account (Connect onboarding): a later track with the owner's mockups;
  until then an admin records the account id (T15U). Registrations in Stripe. Any rate table of ours.
- A second provider (the interface is ready for one).

## Decisions taken by default

- The tenant's own Stripe account answers, because the provider taxes only where that account is
  registered; the platform's account would answer for the platform's registrations (design R4).
- No `stripe` npm package: the calls are three form posts through the outgoing-call gate, like the
  e-mail adapter; the step report records the search (rule 14).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15PS01 | Interface | build | `tax-provider.ts` types and choice skeleton; type tests. Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.120 |
| T15PS02 | Fake | build | `tax-provider-fake.ts`, its fixture, the shared cases on the fake. Proven by `pnpm test packages/server/test/adapters/tax-provider.test.ts` | opus, high | opus, medium | Q15.121, Q15.124 |
| T15PS03 | Stripe driver: calculations | build | `tax-provider-stripe.ts` `calculate`, recorded answers, mapping tests. Proven by `pnpm test packages/server/test/adapters/tax-provider-stripe.test.ts` | opus, high | opus, high | Q15.122 |
| T15PS04 | Transactions and reversals | build | Both drivers' `recordTransaction`, `reverseTransaction`, tests. Proven by both tests | opus, high | opus, medium | Q15.120 to Q15.122 |
| T15PS05 | Choice and configuration | build | `taxProviderAdapter`, `assertTaxProviderConfig`, `.env.example`, tests of the fail-safe. Proven by `pnpm test packages/server/test/adapters` | sonnet, high | opus, high | Q15.123 |
| T15PS06 | Harden | harden | Repairs the reviews left open; the vendor check of the request and answer shapes recorded in `docs/DECISIONS.md` or the HUMAN_TODO line. Proven by `pnpm verify` | opus, medium | opus, medium | Q15.120 to Q15.124 |
| T15PS07 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,kpi:k1 --strict`; KTP1 in the report | sonnet, medium | none | all |
| T15PS08 | Documents | docs | The lines of Q15.125. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.125 |

Order: T15PS01 first; T15PS02 and T15PS03 after it; T15PS04 after both; T15PS05 after T15PS02; then
T15PS06 to T15PS08 in order.
