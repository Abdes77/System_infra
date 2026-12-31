# TOF2S03b · Making a price and taking over the one that is there

Depends on: TOF2S03a. Requirements Q42.204, Q42.205; O6 of `docs/design/part-43.md` 10.2.

## Outcome

The staff server can make a price (our line and the price at Stripe) so that stopping anywhere, pressing twice or trying again next week gives one line and one Stripe price; and it can take over the price a plan is sold at today as that plan's first line. No page and no procedure calls it yet.

## How this step is worked

- A refusal by the permission check is final for that action: name it in the report, find no second way. Source text is changed by Edit and Write.
- The repository can be read by anyone: no secret, no address, no description of a way past a limit.
- The stand-in is the only service called, in every test. No key is asked for and nothing is bought.
- Long commands detached, output in `.tmp/`. Your runs: `pnpm test packages/server-admin/test/prices/ tools/stripe-mock/`, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole. No second price is put in use before S07.

## Read

- `autobuild/SPEC.md` (Q42.204, 205); `docs/design/part-42.md` 3.3; the closing blocks of `autobuild/reports/TOF2S02a.md` and `TOF2S03a.md`
- `packages/server/src/billing/prices.ts` (`billingMode`, `checkLine`), `checkout.ts` (`priceObjectOf`), `packages/server/src/adapters/stripe-decimals.ts`
- `packages/server-admin/src/credits/apply.ts` (how this package gets `stripeClient` from `@erp/server`; it has no `stripe` dependency and gets none)
- `packages/server-admin/test/plans/support.ts` (`removeTestRows` deletes plans: a plan with lines cannot be deleted)

## Owns

- `packages/server-admin/src/prices/{make,adopt,index}.ts` (new)
- `packages/server-admin/test/prices/{make-price,adopt-price}.test.ts` and their helper (new)
- `tools/stripe-mock/prices.mjs` only for a switch a test lacks
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `packages/server/**` (S03a exports all that is needed; a fault found there is `STATUS: BLOCKED` with the case), `server.mjs`, migrations, contracts, procedures, `apps/**`.

## Interfaces

```ts
export interface PriceToMake { id: string; planKey: string; currency: string; amountMinor: number;
  interval: 'month' | 'year'; tax: 'exclusive' | 'inclusive' }
export interface WriteLine { staffId: string; written?(tx: SqlRunner, line: PlanPrice, repeated: boolean): Promise<void> }
export function makePrice(db: AuthDb, stripe: StripeClient, price: PriceToMake, by: WriteLine): Promise<PlanPrice>;
export function adoptPrice(db: AuthDb, stripe: StripeClient, planKey: string,
  seen: { amountMinor: number; currency: string; interval: 'month' | 'year' }, by: WriteLine): Promise<PlanPrice>;
export class PriceError extends Error { readonly code: 'price_exists' | 'price_differs' | 'unknown_plan'
  | 'currency_not_supported' | 'payments_not_set_up' | 'taken_over' | 'no_price' | 'seen_differs' | 'tax_unspecified' }
```

**`makePrice`, in this order:**
1. The line (`plan_price_add`, with the mode of `billingMode()` and the seller `us` from the column's default), in a short transaction of its own. No transaction is open while Stripe is asked.
2. Look for a price made before: through **all** prices, page by page, archived too, of `erp_plan_<key>` **and** of the product of every line of the plan in this mode, for one with `metadata.planPriceId` equal to the line's id. Found: go on with 4. Looked for first, because a takeover since the first try may have changed which product comes next.
3. Only without one: the product (that of the plan's newest line in this mode with a Stripe price; else `erp_plan_<key>`; else made with that id, where "it exists already" counts as found), then the price, with the idempotency key `price:<id>`, that metadata, `tax_behavior` from the line, one per interval, no lookup key.
4. The answer is compared with the line by the same comparison as `checkLine`. Different: `price_differs`, the line stays without a Stripe id and cannot be put in use. It is not tried again with another amount.
5. `plan_price_ready`, and `written` in the same transaction.

`written` runs once for each request that ends well; when the line was finished before, with `repeated` true. A try that did not end is shown by the line itself. Called again with the same id and content it goes on where it stopped, or answers the finished line. With other content: `price_exists`. It never puts a price in use.

**`adoptPrice`:** asks for the price of the plan's lookup key afresh; compares it with `seen`; refuses once a line of the plan was ever in use in this mode (`taken_over`; a draft is no hindrance and stays a draft), without a price (`no_price`), with an unspecified tax behaviour (`tax_unspecified`), or with a price `priceView` cannot show. Then in one transaction, with the plan's row locked: line (no creator), Stripe id, in use, `plan_price_hold_started`, `written`. The last but one gives the price to every signup and trial that began at it. Two at once: one line, the other `taken_over`. Nothing is changed at Stripe, and its lookup key stays where it is.

Amounts go to Stripe through `stripe-decimals.ts`; an amount that has no exact form there is refused, not rounded.

## Done when

- `make-price.test.ts` stops `makePrice` after each of its parts (line, product, price made but the answer lost, comparison, before `ready`), runs it again, and counts: one line, one product, one Stripe price (Q42.204)
- the same after the idempotency key was forgotten at the stand-in, with more than one page of prices on the product; and: a draft is made and the answer lost, the plan is taken over with another product, then "Finish": still one Stripe price for the draft, with the key known and forgotten
- ten at once with one id, and the same call twice: one line, one Stripe price, the same answer (a title names O6)
- the stand-in answers another amount, currency, interval or tax: `price_differs`, the line cannot be put in use (Q42.205)
- a second price of the plan is made on the same product; two plans never share one
- `adopt-price.test.ts`: taken over with the amount seen; each refusal; two at once; beside a draft; a trial begun before the takeover holds the line, and still does after two more price changes (`tenant_held_price`); the requests show that nothing was written at the stand-in
- after `adoptPrice`, `salePrice` answers the line, with the amount the lookup price had
- `docs/DECISIONS.md` has a line `- TOF2S03b: ...`; the report `autobuild/reports/TOF2S03b.md` holds `Deploy:`, `Not verified:` (Stripe's own idempotency and paging) and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Follow every point at which the process can die, and a second process at the same point: can two Stripe prices carry one line's id, or a line get the id of another's price? Is anything held open in the database while Stripe is asked? Can a price with a different amount ever become usable? Does taking over change what the next customer pays by even one minor unit? Repair with a test.

## Out of scope

- Procedures, rights and versions (S04), the page (S05), a price of an offer (TOF3).
