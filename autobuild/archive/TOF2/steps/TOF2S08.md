# TOF2S08 · The API tells a company the price it holds

**Waits for `main`:** the first part of TUI26, which changes `procedures/billing.ts` and the billing contract. The chain session merges `main` first. If `billing.cancel` is not in the contract, write `STATUS: BLOCKED` and stop. Functions are named, not lines.

S02 to S05 are built on this branch. **This brief is checked again against the merged code before the plan starts.**

Depends on: TOF2S06, TOF2S07. Requirement Q42.207; O7 and O8 of `docs/design/part-43.md` 10.2.

## Outcome

`billing.plans` shows a company its own price for its own plan and today's price for the others. `billing.status` tells a company without a subscription what it would pay, also where `billing.self_service` is off. Every place in the client's API that names a price names the one that would be charged.

## How this step is worked

- A refused command is not run in another form; it is written down and left. Source files by Edit and Write.
- This repository is public: no secret, no address, no way past a limit.
- The stand-in only; nothing is bought and no key asked for.
- Long commands detached, output in `.tmp/`. Your runs: `pnpm test packages/server/test/billing/ packages/server/test/shell/ packages/api-contract/`, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- A second plan builds S02 to S05, a third one S06 to S10; the pull request holds them as a whole.

## Read

- `autobuild/SPEC.md` (Q42.207, S08); `docs/design/part-42.md` 3.2; closing blocks of S03a, S06, S07
- `packages/server/src/procedures/billing.ts` (`status`, `plans`, `presentPrice`, `checkout`, `preview`, `change`), `procedures/shell.ts` (`priceOrNone`: the page of a module that is not in the plan shows prices too), `billing/prices.ts`
- `packages/api-contract/src/contract/billing.ts`, `contract/shell.ts`; `apps/client/src/views/billing/billing-page.tsx` (which number of users it sends to `billing.checkout`)
- `packages/server/test/billing/{procedures,self-service,own-plan}.test.ts`, `packages/server/test/shell/module.test.ts`

## Owns

- `packages/server/src/procedures/billing.ts`, `procedures/shell.ts`; `packages/api-contract/src/contract/billing.ts` (adds optional fields only)
- `packages/server/test/billing/held-price.test.ts` (new); cases in `procedures.test.ts` and `shell/module.test.ts`
- `packages/server/src/assistant/rules/billing.ts` only if the `about` of `billing.plans` or `billing.status` would be wrong; one line at the end of `docs/DECISIONS.md`

## Do not change

- `change.ts`, `checkout.ts`, `events.ts`, `prices.ts` beyond a fault found (with a test), `views/**` (S09), migrations, what TUI26 added to these procedures. No new procedure, feature key or right.

## Interfaces

```ts
// billing.plans, each plan's price; currency in small letters as today
price: { unitAmount: number; currency: string; interval: 'month' | 'year'; tax?: 'exclusive' | 'inclusive' | 'unspecified' } | null
held?: true            // this plan's price is not the one a new customer gets now
// billing.status, only for the billing user of a company without a current subscription
toPay?: { unitAmount: number; currency: string; interval: 'month' | 'year'; tax: 'exclusive' | 'inclusive' | 'unspecified';
          seller?: string; seats: number; total: number }
```

- **`billing.plans`:** per plan `shownPrice(await priceFor({ tenantId, planKey, subscribed }))`, with `subscribed` from `presentPrice`. When Stripe does not answer, the own plan's price is null and not marked: never the price of now in place of the held one. `otherCurrency` stays and compares with the held price. `runsOn` comes from `planOfPrice`, as in `checkPlanChange`.
- **`billing.status`** asks nothing of the payment service today and stays quick: `toPay` comes from the line alone. Only for a plan still sold by lookup key is the price asked for (kept five minutes), for at most 1 second; when that fails, takes longer or finds none, `toPay` is left out and all else is answered. `toPay` is given only when `judgeSale` with the same plan and seats would sell: beside a button that would refuse, no amount stands. A member who is not the billing user gets no amount, a company with a current subscription none either.
- `toPay.seats` is what the page would send: the users there are, at least the plan's smallest number. `total` is that times `unitAmount`, in minor units. It says nothing of tax beyond `tax`.
- **`billing.checkout`, `preview`, `change`** take no new input: no amount to charge, no price id. They already sell the held price (S06, S07).
- **`shell.module`:** the plans offered by `salePrice`. `current`, the price of the plan in force, only when `canBuy`: by `priceFor` with the price of `currentSubscription`; for everybody else null, because what a company pays is its billing user's matter. When Stripe does not answer: null. A plan both offered and in force (a trial) has the held price for whoever may buy, and today's for the others.
- An older client page ignores the new fields.

## Done when

- `held-price.test.ts`: after a price change a paying company sees its own amount, marked `held`; the preview, the charge and the next invoice for one more user are of that amount, also for a price without lookup key; a company on a trial sees and pays the stored one (a title names O7)
- a company on a plan that is no longer public, or retired, sees its plan with its price and changes its seats (a title names O8)
- another plan shows and costs its price in use; a different currency is marked as today
- `billing.status` with `billing.self_service` off: `toPay` equals, to the minor unit, what the payment page then asks for, for one user and for several, before and after a price change
- `toPay` is absent for a member, for a company with a subscription, for a plan without a price, for a retired plan, for more users than the plan allows, and when the stand-in does not answer or takes over a second; the rest of the answer is then complete and in time
- when the stand-in does not answer, no place shows the price of now for a held one
- `shell.module`, asked by the billing user and by another member: the held price in `current` for the first, null for the second; today's price for the other plans
- `docs/DECISIONS.md` has a line `- TOF2S08: ...`; the report `autobuild/reports/TOF2S08.md` holds `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. For each answer that holds an amount: is it what the next press charges? Who can read an amount who could not before? Can `billing.status`, which every page of the app may ask, become slow or fail because of Stripe? Is there still a place in `packages/server/src` that shows a price by lookup key past `prices.ts` (search for `priceObjectOf`)? Repair with a test.

## Out of scope

- The page and its texts (S09); taking an offer (TOF1); another price for one company (TOF3).
