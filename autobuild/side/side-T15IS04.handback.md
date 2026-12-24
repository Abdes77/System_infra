# T15IS04, moved onto a95aa5541 with T15IS14 (24 December 2026)

`t15i-side-T15IS04.patch` applies plainly after T15IS14; `side-T15IS04.lines` is unchanged. New since the older base: the reading of the pages, and tests.

- **"Today" is read once per run.** `sellerOf` in `load.ts` is the only reading that decides a tax point. The same value goes into the tax context (`taxPointOf(header, today)`) and into `entity.today` of the computation, and `inputFor` compares with it. The code was already so; calculate, job, posting, credit draft and credit posting all go through it. Test: "reads its own day once: midnight between two readings changes nothing" (`calculate.test.ts`, clock `pastMidnight` in `support.ts`).

- **Repair, slow reads:** the pages of an invoice's lines are asked for by id descending and the answer is turned round, so the rows come by id as before. By id ascending the store's page statement ran once for every line of the workspace when the statistics of the table were older than the workspace: a one-line invoice beside 3,000 lines read 9 million rows in 1.2 s, now 6,002 rows in 2.7 ms. A sort by `createdAt` was tried first and is wrong: its cursor repeats lines. Both are findings for T15D (`finding-list-analyze.md`).
- Tests of it (`calculate.test.ts`): 199, 200, 201, 400, 401 and 1,000 lines of one `created_at`, each once and by position; all times changed between two pages; the page statement on a copy of the table with 3,000 lines that came after its `analyze`, judged by the rows it reads.

Results on this tree, through the lock:
- typecheck, lint and check exit 0; `packages/server/test/invoicing` with `packages/api-contract` 338 of 338; `isolation/procedures`, `isolation/jobs`, `isolation/part-15` and `billing-stage/matrix` 586 of 586.
- Planted faults, each red: pages by id ascending (9,006,001 rows read, limit 9,000; six later tests of the file ran past 5 s with it); pages by `createdAt` ascending and descending (201 lines and more).
- `sales` gets the figures, `viewer` is refused (function and procedure), as the roles say.
- Tested on a95aa5541 with T15IS14; the patch also applies plainly on 3d3935ef1. Not run: K1, K2, the full verify.

What follows is the hand-back of the older base; where the two differ, the above counts.

---

# T15IS04, side build

Base 57e0928c8, one local commit in t15i-side-02a. Patch: t15i-side-T15IS04.patch (without docs/DECISIONS.md and .env.test); lines: side-T15IS04.lines. Built to the corrected brief (t15i-plan) and the coordinator's two later messages.

## Files
- New: `packages/server/src/invoicing/{context,load,calculate}.ts`, `packages/server/test/invoicing/calculate.test.ts`.
- `invoicing/terms.ts`: `exemptionTextOf`. `invoicing/compute.ts`: a stored exemption text is repeated; `MAX_LINES` and a generic `inOrder` exported.
- Contract, schema, handler, architecture row, matrix entry, isolation input.
- `isolation/world.ts`: a draft invoice with one line per tenant; the shared role gets the three invoice types.
- `isolation-inputs/{types,finance}.ts`: `invoiceId`; `withPack` exported.
- `isolation-jobs/records.ts` (NOT under the step's "Owns"): see "For the reviewer".
- Tests: `support.ts`, `compute.test.ts` (stored text), `terms.test.ts` (`exemptionTextOf`).

## What the tests prove (calculate.test.ts, 34)
- Types found by table and column; one of the three missing: `invoicing_not_installed` (also through the API with `data.reason`).
- D11 on a Swedish entity: home, chosen `E`, discount, EU goods and services by stored check, unchecked, invalid, consumer with and without OSS, export, person without a customer, invalid country. Delivery date before issue date decides the rate (Finland, 24 and 25.5).
- VAT number: completed, foreign prefix kept, typed without one not valid. For `posting` VIES is asked once with the full form and `vat_check_unavailable` is handed on.
- Two currencies, default code, code no longer offered, unknown code, product's code and kind, no lines, 1,000 and 1,001 lines, fixed number of statements for 1 and 50 products.
- No country, no pack, pack not applied, no engine; the entity's own day.
- Rights: 14 hidden columns, hidden line or tax type, viewer: `FORBIDDEN`. Row rule, unreadable type, unknown id: `NOT_FOUND`. Hidden customer and product values: the same answer with and without a value.
- `product` and `customer` pointed at the tenant's own type (really published); no target, no reference, same key with another field type (on a changed copy of the schema).
- Draft credit note: `required` at `credits`. Posted invoice: stored figures.
- Through the API: product made by `records.create`, nothing written, the contract's codes, feature off.

## Planted
The posted invoice, its tax row, the draft credit note's `kind` and the 1,001 lines are planted with SQL (T15D's steps 7 to 9 and the posting are not here).

## Deviations
- `invoicingTypes` also answers `customer`; `product` and `customer` may be null.
- The corrected brief expects `tax_code_required` and `required` for a product or customer of another type "where nothing else decides". That does not happen on a Swedish entity: with `defaultSalesCode` null the pack's own default (`S25`) applies, and an empty, not hidden country counts as a sale at home (compute.ts). Tested as `S25 domestic`.
- The corrected brief also says a draft's exemption text is a map in the output; the coordinator's later message (one text) was followed.

## For the reviewer
- `isolation-jobs/records.ts`: the first isolation run failed at `records.index.fill` ("A's index holds an entry of a record that is not A's"). The check looked for records only in the JSON records table; index-entries.ts says the index serves both storage settings, and the world now has rows of typed tables. The check now also accepts a row of the same tenant, type and id in a typed table of A's schema. An entry without any such row still fails. This changes an isolation check, so judge it.
- The API tells only the reason `invoicing_not_installed`: passing every reason on broke settings.test.ts, rightly.

## Scratch test (not in the patch): `invoicing.core` off
Through the API, admin and sales can each create a draft invoice and a line with `records.create` (200, 200); viewer and limited get 403; `documents.calculate` answers 404 to all. Design D20 says "Pages carry `feature: 'invoicing.core'`, so nothing shows before the key is on" and 4.6 gives the key to the pages and the `invoicing.*` procedures. No line found that closes `records.*`, or that says it is meant to stay open: a decision for the owner of the plan.

## Runs (through the worktree's lock, port 5434, on the final code)
- invoicing, api-contract, billing-stage/matrix: 306 passed. calculate.test.ts again, shuffled: 34 passed.
- `packages/server/test/isolation`: 57 files, 2921 passed. typecheck, lint, check: exit 0.
- Earlier runs failed and were repaired: a 5 s timeout of one of my tests under load (split in two, no limit raised), the reason leak and the index check above, the override entry and one wrong expectation in my own test.
- Not run: full verify, K1, K2, K4, K6, browser suites.
- Before the lock was used for it, `tsc` of packages/server ran twice and `biome` on a few folders a few times outside the lock, while the main checkout's verify may have been running.

## Open
- The world has two more records per tenant and a new procedure in the generated suite: measure K1 after the merge.
- T15IS09: hand `credited` to `loadInvoiceContext`, and look for the credited invoice on the table `rt_invoice`, never by the target of `credits`.
- T15IS06, 08, 09: store the text of `exemptionTextOf` (`packLanguage` comes with the loader's answer).
- The exchange rate (`toDecimalString(Number(rate), 12)`) is not read in this step.
- Patch against the main checkout of 9c603a908: `git apply --check` refuses `docs/ARCHITECTURE.md` (line 2445) and `billing-stage/matrix.test.ts` (line 150); both are one-line additions to place by hand. The rest was not refused.

## 24 December 2026, 08:35 UTC: patch written again
`t15i-side-T15IS04.patch` (the one before is `t15i-side-T15IS04.patch.old`). One test changed: "a consumer in the EU ..." in `calculate.test.ts` now has lines of goods (`supply: 'goods'`), at home with OSS to Germany and in the three Finland cases; the expected rates are the same. A service there got the buyer country's rate, which the tax repair will change. Made on origin/claude/final-build-t15i at cef9c4545 with 01b, 01b-number, 14 and 05c before it.
Checked at 08:44 UTC with 05c, 08 and 06 on it: typecheck, lint and frozen exit 0, `packages/server/test/invoicing` 287 passed.
11:55 UTC: "a hidden country or customer gives one answer" took 4 s alone and once passed 5 s under load; it is now one test per role plus "without a customer nothing is hidden". Same assertions, no limit raised. The patches of 08, 06 and 09 were made again on it.
