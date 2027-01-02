# TOF2S03a · Which price holds, in which mode, and the check before a sale

Depends on: TOF2S02a. Requirements Q42.210, Q42.211; O3 of `docs/design/part-43.md` 10.2.

## Outcome

One file answers for a plan, a signup or a company which price it is shown and charged, and in which mode. Before a price is charged, the payment service's copy is compared with our line. Nothing in the product asks this file yet: S06 to S08 switch to it.

## How this step is worked

- When a permission check says no, that action is over: report it, and do not try the same thing by another tool or in parts. Edit source with Edit and Write.
- Everything here is public: no secret, no address, no way past a limit described.
- Only `tools/stripe-mock` is ever called. Keys in tests are made up and no request leaves with them. Nothing is bought.
- Long commands run detached with output in `.tmp/`. Your runs: `pnpm test packages/server/test/billing/ tools/stripe-mock/`, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole. Before S07 nobody puts a second price in use.

## Read

- `autobuild/SPEC.md` (rules, Q42.210, 211); `docs/design/part-42.md` 3.2, 3.3; the closing block of `autobuild/reports/TOF2S02a.md`
- `packages/server/src/billing/checkout.ts` (`priceObjectOf`), `sale.ts`, `change.ts` as S01 left it, `stripe.ts` (`usesStripeMock`, `stripeClient`, `NoKeyHttpClient`), `types.ts`, `index.ts`
- `packages/server/src/tenant-payments/config.ts` (`connectConfig`: how a mode is read from a key); `packages/server/src/adapters/stripe-decimals.ts`
- `packages/server/src/procedures/billing.ts` (`priceView`; TOF1S01 moves it to `billing/sale-price.ts`: use it where it is)
- `tools/stripe-mock/server.mjs` (`GET /v1/prices`, `idempotent`, `addPrice`, how `createConnect` and `createInvoicing` are joined) and its tests

## Owns

- `packages/server/src/billing/prices.ts` (new), its exports in `packages/server/src/billing/index.ts` and `packages/server/src/index.ts`, with `priceObjectOf` and `priceView`: S03b uses all of them from `@erp/server` and changes nothing in this package
- `tools/stripe-mock/prices.mjs` (new) and in `server.mjs` only: the lines that join it; `addPrice` takes an optional `tax_behavior` (left out: absent, as today); `GET /v1/prices` takes `product` and pages (`starting_after`, `has_more`). TUI26 changes that file too: no other line
- `packages/server/test/billing/prices.test.ts`, `packages/server/test/billing/price-lines.ts` (helper), `tools/stripe-mock/test/prices.test.ts` (all new)
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `checkout.ts`, `change.ts`, `events.ts`, `sale.ts`, `procedures/**`, contracts, migrations, `apps/**`. `priceObjectOf` stays, for plans without lines.

## Interfaces

```ts
export interface BillingMode { livemode: boolean; source: 'stripe' | 'standin' }
export function billingMode(env?: NodeJS.ProcessEnv): BillingMode | null; // null: hosted without a key
export type PriceChoice =
  | { by: 'subscription'; price: Stripe.Price; line: PlanPrice | null; held: boolean }
  | { by: 'line'; line: PlanPrice; held: boolean }
  | { by: 'lookup'; planKey: string; held: false };   // no line of the plan was ever in use in this mode
export function planOfPrice(price: Stripe.Price, deps?: BillingDeps): Promise<{ planKey: string | null; line: PlanPrice | null }>;
export function salePrice(planKey: string, deps?: BillingDeps): Promise<PriceChoice | null>;
export function storedPrice(planKey: string, priceId: string, deps?: BillingDeps): Promise<PriceChoice | null>;
export function priceFor(ask: { tenantId: string; planKey: string; subscribed: Stripe.Price | null }, deps?: BillingDeps): Promise<PriceChoice | null>;
export interface ShownPrice { unitAmount: number; currency: string; interval: 'month' | 'year';
  tax: 'exclusive' | 'inclusive' | 'unspecified'; seller: { key: string; name: string } | null }
export function shownPrice(choice: PriceChoice | null, deps?: BillingDeps): Promise<ShownPrice | null>;
export function chargedPrice(choice: PriceChoice | null, deps?: BillingDeps): Promise<Stripe.Price | null>;
export type LineCheck = 'ok' | 'archived' | 'differs' | 'missing' | 'not_answered';
export function checkLine(line: PlanPrice, deps?: BillingDeps): Promise<LineCheck>;
```

- **Mode:** as `connectConfig`: `_test_` in the key is test, another key is live, the stand-in counts as test. Every read of a line names the mode. Null: no price, and no app fails to start.
- **`planOfPrice`:** our line of that Stripe price in the price's own mode (`livemode`), else its lookup key, else null. A line of the other mode counts as none. An error of the database is thrown, never taken for "no line". S07 and S08 use it too.
- **`priceFor`**, the first that fits: (1) `subscribed` is given and its plan by `planOfPrice` is `planKey`: that price, whatever is in use, archived or without a key. Is it another plan or none, then `tenant_own_plan` is asked, and if that is `planKey`, it is that price too. This is S01's rule; an error is thrown, never answered with the price of now. (2) Without `subscribed`: `tenant_held_price` answers a line whose `planKey` is `planKey`: that line, in use or not; `tenant_own_plan` is not asked. (3) `salePrice`. `subscribed` is the price of the current subscription as the caller read it, null without one.
- **`salePrice`**, three cases: no line of this mode was ever in use (`everInUse` false; drafts do not count): `by: 'lookup'`, as today. A line is in use: that line, in `saleCurrency`; is none of that currency in use in this mode, then in the currency of the line put in use first; `month` before `year`. Lines were in use and none is now: null. Once a line was in use, the lookup key is never asked again.
- **`storedPrice`:** the line of that id when it is of this plan and this mode, else null; never the price of now instead.
- **`held`:** true when the price is not the one a new customer would get now (for a plan without lines: its lookup key is no longer the plan's).
- **`shownPrice`** of a line comes from the line alone, without a request. Lines hold currencies in capitals, the client's answers small letters as Stripe writes them: this function is the one place that converts. A `lookup` price is asked for as today and has `seller: null`.
- **`chargedPrice`** reads the Stripe price afresh. For a line it compares active, amount (through `stripe-decimals.ts`), currency, interval with a count of one, tax and mode. Anything different: `billing_price_differs` and null. Stripe does not answer: the error is thrown, without an alert. For `subscription` it answers the price as it is.
- **The stand-in** gets, in `prices.mjs`: products (make, read), prices (make with `tax_behavior`, `metadata`, idempotency key; read; `active`), always `livemode: false`. The products of the prices `addPrice` makes, and that of `standard`, can be read too. For tests it can fail before or after one named part, answer another amount than asked, and make a price unlike its line. Its answers have the fields of the installed SDK's types.
- **The helper** `price-lines.ts` makes a plan of its own with lines and stand-in prices for the tests of S06 to S08: never `standard`; the plan ends retired and not public, because lines cannot be deleted.

## Done when

- `prices.test.ts` proves each rule of `priceFor`, `storedPrice` and `planOfPrice`, with two lines where the wrong one would be seen, and which database functions are asked: with `tenant_own_plan` failing, rule 1 by line or key and rule 2 still answer, and else the error is thrown
- a line that exists and is not in use is neither shown nor sold (a title names O3)
- with a made-up live key test lines do not exist and the other way round (Q42.210), and no request is made; without a key all is null and nothing throws
- the three cases of `salePrice` (Q42.211): only drafts: priced exactly as `priceObjectOf` does; used and stopped: not sold; in use: the line, also when `saleCurrency` has none in use in this mode
- `chargedPrice` refuses each of: archived, amount, currency, interval, interval count, tax, missing; one alert stays open per line; a service that does not answer raises none
- a currency without decimals and one with three are compared and shown rightly
- `tools/stripe-mock/test/prices.test.ts` covers the new routes; the present tests of the stand-in are unchanged and pass
- `docs/DECISIONS.md` has a line `- TOF2S03a: ...`; the report `autobuild/reports/TOF2S03a.md` holds `Deploy:`, `Not verified:` (Stripe itself was not asked) and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This decides what people pay. You did not see the work. Is there a state in which a company that pays gets another price than its own, or a line is replaced by the lookup key's price? Can a price of one mode reach the other? Is a wrong price at Stripe ever charged, or a right one refused because of a rounding? Is an outage told apart from a difference? Repair with a test.

## Out of scope

- Making and taking over (S03b), staff pages, every caller in signup and billing (S06 to S08).
