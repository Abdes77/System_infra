# TOF3S08 · independent review

The reviewer did not see the work. Read: the brief, Q42.304, migrations 4245, 4246 and 4249, `billing/price-grant.ts`, `emails/price-change.tsx` with its texts, `fleet/alerts.ts`, `procedures/{billing,tenant-price}.ts`, both contracts, both pages, the tests and the documents, then the report.

## Verdict

**Accepted with the repairs below, made in place.** No amount, reason or name of staff reaches somebody who may not see it. The day on the page is the day of the mail. What was wrong were sentences that were not true in some cases, on both pages.

## Findings

| # | Weight | Problem | What was done |
| --- | --- | --- | --- |
| 1 | should (decided before) | A company without a subscription read the amount twice on `/billing`. | No `nextPrice` and no line then; `atPurchase`, `for_subscription` and the texts of it are gone, and 4249 answers no row. The server does not ask at all. Test red before. |
| 2 | should (decided before) | The 14 days stood a second time in the staff's page, and a third time as a number in a text. | `tenants.price.get` answers `higherFrom`, from `platform.tenant_price_day(now() + platform.tenant_price_notice())`, as `tenant_price_telling` counts. The question and the open price that is not told yet both use it. Tests red before: the server's day is the one a mail sent now names; the page shows a day it could not have worked out. |
| 3 | should (decided before) | The line went on promising a price that cannot be put on. | 4249 leaves out a row that `billing_price_refused` was raised for. The alert is read inside the function, so no right was opened. Also after a person closed it: closing says that they saw it, it is not opened again for the same code, and Stripe may still refuse. An alert that ends by itself ends with the row. Test red before. |
| 4 | should | A support session in the name of whoever pays was told the amount, which no other answer with an amount does (`toPay`, `billing.plans`). | Only for the billing user signed in by themselves (`isBillingUser`). Test red before. |
| 5 | should | When the change was missed (the sweep did not run in the last 48 hours of a period), the next period begins at the old price, and the line still said "from the first billing period that begins on or after" a day that had passed. | `not_before` is null then: "From your next bill". The test follows it to the bill that has it; red before. |
| 6 | should | "Take back" said a false "now". With a subscription: "Now: 7.00. New: 9.00." of a company that pays 9.00. Without one: the same amount as now and as new. | With one: "The price given does not come: ...", then "It goes on paying ...". Without one: the price of now, and that it is then shown the price of its offer or signup, else the plan's. The choice reads "Take back the price given, stay at ...". A test for each: the second red before, the first red with the old sentence put back. |
| 7 | should | Staff read "the mail goes within about 10 minutes" and "the company is told by mail" of a subscription that is set to end, and "from its next bill" of one that is unpaid. The sweep does nothing then. | Said as it is: no mail for now, and what it waits for. Tests red before. |
| 8 | small | "Tax comes on top" promised the company more than the mail does ("added where it applies"). | The words of the mail. |
| 9 | small | "From its next bill" is not true when the period ends within 2 hours: the mail waits for the next one. | "From its next bill after the mail." |
| 10 | small | "It has no subscription" of a company whose subscription is unpaid. | "No subscription that runs." |
| 11 | small | `erp_admin` held a right on `tenant_price_next` that nothing uses. The grant by name was not the reason: 0001 gives it on every function of the schema. | Taken away by name. A test holds it. |
| 12 | should (tests) | Two changes stayed green: the day in the reader's own zone instead of UTC, on both pages (the tests run in UTC), and a subscription set to end by `cancel_at_period_end` alone. A price that was noted and not yet read by the sweep had no case. | A case for each; each red under that change. |
| 13 | small | Which price counts as higher is compared a second time in the page (`isHigher`), for the sentence only. | Left: it is the comparison of `tenant_price_not_before`, and the tests hold its cases. A field per choice could replace it. |
| 14 | small | The question says the number of members, the mail the number of users that is paid for. | Left: the staff API does not answer the second. The text says "has", not "pays for". |
| 15 | small | The section does not say that Stripe refused a price or that nobody could be mailed. | Left: both are alerts, with what to do. A line there would help. |

## Answers

1. **Would staff know before they press?** Yes, after 6, 7, 9 and 10. Read in the browser or held by a test: lower and equal ("next bill after the mail"), higher and another tax treatment (the day), a rounded amount (counts as higher), trial and no subscription (from the day it buys), overdue (as any that runs), set to end (nothing changes, no mail), unpaid (said on the open price), a price not on our list (said; taken back with null), closed (no button, and why). Another interval or currency is not offered for a subscription. A price archived at Stripe is refused with its reason and what was typed stays. On an offer after its plan ended a company has no subscription that runs: shown at once, paid on buying; read in the code, not clicked through. Two tabs: the older one gets "The price changed while you had this open", keeps the reason and has the new choices.
2. **Who sees what.** Member: no field, and the page draws none if it came. Support session: finding 4. Portal users and API keys: `billing.status` is not among their procedures. Role `support` and a reader without `plans.write` read price, reason and name on the staff's page, as `tenants.price.get` was decided (`tenants.read`), and have no button; the server refuses them too. No answer to the company has the reason or who gave it.
3. **The day.** The same as in the mail: midnight UTC, drawn in UTC and named so; looked at in the browser for readers in Auckland and Los Angeles. The facts are the same: amount, tax, from when. The mail also says the price of now and the total. The line goes when the price is on the subscription (also when only noted), applied, taken back, replaced, when the plan changes, when it is cancelled for the end of the period (and comes back when that is taken back), and after a purchase between two sweeps.
4. **A shut workspace.** The line is there (looked at, overdue for 60 days) and true: the sweep does not look at the stage, and the next bill has the price while the subscription runs. Once it is unpaid, cancelled or over there is none.
5. **Cost and rights.** One short question, only for the billing user of a company with a subscription; the page, the usage page and the banners ask `billing.status`, not every page. Made to fail, it is logged and the rest of the answer stays. Security definer, `pg_temp` last, every name with its schema, by the tenant of the request alone; the swaps of the isolation suite name it. A closed alert is found without an index, and only for a company that has such an open row.
6. **Accessibility.** Keyboard: the button opens the drawer with the focus on the first choice, Escape closes it, the focus is on the button again, also after saving; "Saved." stands in a live region that is there before. The scan of the billing tab, of the question and of `/billing` found nothing serious in English and right to left. 360 px in both directions: nothing wider than the window, in normal windows.
7. **Texts.** Plain and short; complete in both languages (the test language is exactly what its script makes). Tokens and logical directions only; the shared parts are used.
8. **First load.** 328.38 kB at f76f9c0552, 328.37 kB now: both built in the same tree.
9. **Mutations.** Twelve, all red at the end: the day worked out in the page; "now" of a price taken back; the line for a member; the day in the reader's zone (client, staff); the alert only while open; the passed day; `cancel_at_period_end` left out; the noted price left out; the support session let through; the day not taken to midnight; the function gone (six cases red, every answer still 200). Two were green first: finding 12.

## Files

Changed by the review: `packages/db/migrations/platform/4249_next_price.sql`, `packages/db/src/{contract,platform-api}.ts`, `packages/api-contract/src/contract/billing.ts`, `packages/api-contract-admin/src/contract.ts`, `packages/server/src/procedures/billing.ts`, `packages/server-admin/src/procedures/tenant-price.ts`, `apps/admin/src/views/tenants/price.tsx`, `apps/client/src/views/billing/billing-page.tsx`, `packages/i18n/locales/{en,ar-XB}.json`; the tests `given-price`, `tenants/price`, `tenant-price`, `billing-price`, and a comment of the isolation inputs; `docs/{DECISIONS,RUNBOOK,THREAT_MODEL,ARCHITECTURE}.md`; `TOF3S08.md`.

## Runs

After the last change, unless said otherwise:

- `apps/admin/`, `apps/client/`: 7,429 of 7,431. Two ran into the time limit of 5 s under load: `staff-change.test.tsx`, `inbox-setup/ai-limits.test.tsx`; the two files alone: 82 of 82.
- `packages/server/test/billing/`: 1,596 of 1,597. `own-plan.test.ts` ran into the time limit; alone: 4 of 4. An earlier whole run: 1,594 of 1,595, where `end-stories.test.ts` did not get its test lock in time; it passed when run again with two other files.
- `packages/server/test/isolation/`: 5,885 of 5,885.
- `packages/server-admin/test/{tenants,gate,staff-roles}`: 927 of 927.
- `packages/api-contract`, `api-contract-admin`, `i18n`: 542 of 542 (before the last change of 4249, which is a right).
- `packages/db/test/contract` and `platform/{price-for-one,price-for-one-sweep,offer-after-plan,offer-price,plan-prices}`: 1,700 of 1,700.
- `pnpm test:e2e` with `a11y/client.spec.ts`, `plan-prices.spec.ts`, `admin/plans-billing.spec.ts`: 12 of 12.
- typecheck, lint, `pnpm check`, `frozen.mjs`, `e2e-gate.mjs`: ok.
- A browser walk of the review's own, removed afterwards: one company from its trial through a price given, taken back, its purchase, a higher price, the mail's two functions, an older tab, 60 days overdue and set to end, on both pages. Its screenshots were looked at.

## Not verified

The whole `pnpm verify`. Stripe's test mode: everything is the stand-in. A screen reader. The mail itself in a mailbox: in the browser the company was told by the two functions the mail job calls.

## Second look

Not needed for the three decided repairs. Finding 4 narrows who is told an amount and finding 11 takes a right away; neither opens anything. A short look at 4249 by whoever joins the step is enough, since it was written anew in place.
