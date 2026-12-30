STATUS: DONE

TADYS06a: the foundations of charging: `deps.ts`, `charges.ts`, `currencies.ts`, `customer.ts`, `text.ts` with its catalog, and the rig `support.ts`.

Verify: exit 0 in 1716 s

## Done when

1. **`charges.test.ts`** (37 cases, all passed): `charges: rows` (fee, period with `#n` after a void and for raises, floor, unpaid ones, another tenant's), `charges: zero` (all three purposes: paid without an invoice, budget in force, event), `charges: budget in force` (a renewal paid for next month changes it only from the first moment of that month; every other paid charge at once; a void one is refused, also when the caller holds an older row), `charges: currencies` (the rule over all 134 currencies of Stripe's page), and `charges: texts`.
2. **`customer.test.ts`** (14 cases, all passed): `customer: whose` (none, shared by two organisations, another tenant's), `customer: which card` (customer, subscription, none, ended subscription, deleted customer), and `customer: the rig`.
   Command for 1 and 2: `node autobuild/steps/verify-proof.mjs tests TADYS06a 'charges: rows|charges: zero|charges: budget in force|charges: currencies|customer: whose|customer: which card' packages/server/test/advertising/funds`: 6 files, 355 passed.
3. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
4. **Full run**, one, last: `exit 0 in 1716 s`. No source file changed after it began. `node autobuild/steps/verify-proof.mjs check TADYS06a packages/server/test/advertising/funds/charges.test.ts` is run after this report is written, because it reads it.

## The rig, for the review questions

- Its clock is set at the stand-in first, then for the code, in whole seconds only; a case compares `created` of a new customer with `deps().now()` before and after moving it 25 hours.
- `whileAt(point, first, second)` runs `first` up to the point, `second` to its end, then lets `first` go on; a case shows that `first` then sees what `second` committed to the same row, and that it fails when the point is never reached. `crashAt(point)` throws there.
- Each file has its own stand-in, plan and tenants; ids of customers, plans and tenants are random, so no organisation of one file has a customer of another.

## For the next steps

- **S07a:** `applyPaid` takes the tax from the row it is given and always sets the budget; it does not look at `renew`. The rule "after a stop no budget changes" (contract section 7) is therefore the caller's.
- **S09a:** a raise under the floor holds without payment, as the spec says. Many small raises in one month each hold for free; `setBudget` may want to add up what was not charged.
- **S06b:** the words in `locales/en.json` (`invoice.advertising`, `invoice.fee`, `invoice.footer` with `{percent}`) are a first version. Google's page was not read in this step.
- **S09a:** `monthOf` is exported by `charges.ts` already; `amounts.ts` can take it from there.
- The stand-in answers `GET /v1/customers/<unknown>` with 404 but without the code `resource_missing`; not changed, since the stand-in is protected here.

Deviations:

- **The floor is not 500 for every two-digit currency.** The contract's comment says 500; Q41.509 says a constant per currency. 5.00 INR is about 0.06 USD, and Stripe asks for the worth of 0.50 USD in the currency our account settles in, so such an invoice would be marked paid without money and end collection. The floor is 5.00 in strong currencies (EUR, USD, GBP and others) and more in weak ones (SEK 10, INR 100, JPY 200). The minimums and the rule are from Stripe's page; **the sizes for weak currencies are my estimate of exchange rates, not taken from a source**, with about twice the minimum as margin. A reviewer or the owner may want to check the table.
- `book.ts` (S03) changed outside "Owns": its code for reading and writing a row by a list of columns is now three exported functions, used for `ads_charges` too. Its behaviour and its tests are unchanged.
- `index.ts` exports only `FundsDeps`, `FundsError` and its codes in addition; nothing else is needed outside the folder yet.

Skipped: none.

Rule 14: searched in the installed packages only, as contract section 1 lists them. Used: `stripe` through `billing/stripe.ts`; `customerOfTenant`, `tenantOfCustomer`, `currentSubscription`; `commitChange`; `currencyDigits` of `@erp/money`; the form of `connectors/text.ts` and `inbox/text.ts`; in the tests `seedPlan`, `provisionOrganization`, `saveSubscription` and the stand-in. Nothing was copied from outside, so `THIRD_PARTY.md` is unchanged. The list of currencies is data of https://docs.stripe.com/currencies, read on 22 December 2026 (the `.md` form leaves the list out; the HTML page has it).

The choices of the step are the `- TADYS06a:` lines in `docs/DECISIONS.md`.
