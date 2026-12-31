STATUS: DONE

Built: `packages/server/src/billing/revenue-amounts.ts` (shareOut, invoiceRows, returnRows), `packages/server/src/billing/revenue-window.ts` (CountedEntry, countedMinor, entriesOfUnit), `referenceRateOn` in `packages/server/src/money/rates.ts`, `rateToScaled` exported from `@erp/money`, and the three files `packages/server/test/billing/{revenue-amounts.test,revenue-window.test,revenue-types}.ts`.

Done when:
1. `node autobuild/steps/tab2-checks.mjs named 'MS01..28|WS01..12|2,000 histories|adds up to the total|rounding in proportion' packages/server/test/billing/revenue-amounts.test.ts packages/server/test/billing/revenue-window.test.ts` gives "62 tests passed, every asked name among them". Each story is one case titled with its id. Seeds 0 to 1999 (eight cases) give rows equal to `expectedOf` and values equal to its `values`. The three `shareOut` properties run 1,000 seeded cases each.
2. The case `rounding in proportion` is in that run: 34, 33, 33.
3. `referenceRateOn` (direct, inverted, crossed, 7 and 8 days, unknown currency, cache) is tested in revenue-window.test.ts. `pnpm test packages/money packages/server/test/money`: 25 files, 3146 tests passed; no existing test changed.
4. `node autobuild/steps/tab2-checks.mjs types packages/server/test/billing/revenue-types.ts`: "the types of ... hold".
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One full `pnpm verify` through tab2-verify.sh: exit 0.

Verify: exit 0 in 1448 s

Rule 14: the sharing-out (largest remainders) is the one generic piece. Searched the repository: `allocate` in packages/purchasing/src/calculate.ts puts a difference on the largest part and shares nothing in proportion. Searched npm for "largest remainder": the packages found are for percentages or seat apportionment, and M5 needs signed `BigInt` weights with its own tie rule, so about 20 lines were written and nothing was added. The cross rate, inversion, staleness and rounding are those of `@erp/money` and money/rates.ts.

Settled details: a row with no day in common with the goal counts 0 and asks for no rate. A row in the goal's currency asks for no rate. `referenceRateOn(x, x)` answers '1'. `returnRows` gives no row for an invoice that gives none (same M1 and M2 gate as `invoiceRows`).

For later steps:
- `returnRows` does not see the status of a refund or dispute. The caller applies M7: refunds `succeeded` or `failed` (a failed one also as `refund_failed`); disputes with a balance transaction below 0 (and `dispute_won` when one is above 0).
- Neither function checks that the subscription is a company's (`revenue_put` does). `lines` must be every line of the invoice.
- `referenceRateOn` caches per `PlatformApi` object, as `rateSourceFor` does with an injected platform, and `platformApi()` returns a new object at each call. A caller that asks for many days must take one object and pass it on.
- `countedMinor` calls `rateOn` synchronously: read the rates of the (currency, day of `paidAt`) pairs first.

Deviations: none. The 2,000 histories and `referenceRateOn` are tested in revenue-window.test.ts, one of the two test files the brief owns.

Skipped: none.
