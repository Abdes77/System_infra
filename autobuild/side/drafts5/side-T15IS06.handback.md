# T15IS06

## On merge 5 (e761fbe15, 25 December 2026)

This section counts where it differs from what follows.

- **What changed:** no line of code, no test, no text of a frozen file. Joined by hand: the row in `autobuild/FABLE_OWED.md` stands at the end of main's file, and `tools/contract-frozen.json` was written anew. `docs/contracts/permissions.md` and the two files of the importers' list have the same text and the same hashes as before, so the three `- CONTRACT` lines fit unchanged. In `side-T15IS06.lines` one line is new wording: the open condition on tax is met.
- **Looked at for silent faults:** the order of features, contract and procedures (`finance` is there), the list of system importers (eleven), `callers.test.ts` (the new comment names no path it counts), `not-compared.test.ts`, the reads of the billing matrix (posting is a change, so none joins), main's new rule for a stored `invalid` VAT check (it now counts whoever asked: `buyerVatValid` needs no change), `EMPTY_FORMS` of a restore (no new table), `json-types` and the lint rule on promises.
- **Tests** (port 5438, through the lock):

| What | Result |
|---|---|
| typecheck, lint, check (frozen, json-types in it) | 0 |
| `packages/server/test/invoicing`, `packages/api-contract/` | 575 of 575 |
| isolation `procedures`, `jobs`, the three `part-15*`, `not-compared`; billing matrix; `records/test/owner/callers`; `server-admin/test/restore/record-version` and `swap` | 714 of 714 |
| `test:contract packages/permissions/test/contract` | 831 of 831 |
| `t15i-checks.mjs balance` | 0 |

- `deploy-build` and the three restore tests first failed because they start programs that went to port 5432. With `.env.test` pointed at this copy's own port (not in the patch) they passed.
- **Open:** K1, K2 and the full verify were not run. The texts of the new refusal codes come with T15IS13.

---

# T15IS06 on 9874eea6a, the pushed T15IS08 (25 December 2026)

This part counts where it differs from what follows.

- The exemption text is written in `loaded.language` (`documentLanguage` of T15IS04).
- **`supply_required` refuses a posting:** customer and products are read with the poster's own store, so a poster who may not see `kind`, with a line whose `supply` was emptied, gets it at `lines.<id>`, as from `calculate`. Nothing is guessed on a legal document.
- **Hidden lines (review of 04, point 1).** Posting reads the document as the system, so it computes from ALL lines, whatever a row rule hides from the poster; a line is never left out. When something refuses the posting and a line or a read column is hidden from the poster, the answer is `hidden_field` alone. Proof: "stops no sound invoice: the amounts are those another poster gets" (a rule that shows one line of two, and one that shows none, give the amounts of a poster who sees all) and "hides the cause of a refusal: one answer for every cause".
- **A formula worked out on read (point 2). It can happen**, for `discount_percent` as for a product's `tax_code`: the configuration takes such a formula, the row holds no value, and the posting would have counted it as empty. `unstoredIssues` in `post.ts` now refuses it before anything else is judged:
  - `value_not_stored`: a formula over other records or the clock on `issue_date`, `delivery_date`, `currency`, `buyer_vat_number`, `buyer_country` (at the column) or on quantity, price, discount, tax code or supply of the lines (at `lines`); on the customer's `country` and `vat_number` or the product's `tax_code` and `kind`, only where the document leaves its own column empty (at that column, or `lines.<id>`).
  - `value_not_ready`: one that a job stores and that is not ready yet, on the customer or a product.
  - A stored formula that is ready is taken as it stands; it may be seconds behind its source, as any value read before the change. The customer's name, address and payment terms are not money and may still count as empty. `calculate` (T15IS04) does not say either code: its preview differs from the refusal there.
  - Test: "is refused while a value of the money is worked out only when shown, or not stored yet".
- **`stale_version` after a run of the job (open point of T15IS08's report).**
  - How the person gets on: nothing is posted and no number is taken; the text says that the document was changed and asks to load it again. They load it, look at the totals that now stand there, and post again with the new version; the job runs once per change, so the second try passes. A screen should load the draft again by itself on this answer and show the totals before it lets them press again (T15IS16). It should not repeat the posting by itself.
  - Can it be avoided? Not by simply ignoring what the job wrote: a changed line does not raise the version of the header, only the job does. Its version is the sign that a line changed, perhaps by somebody else.
  - **The other side of that, a gap to be judged:** when somebody else changes a line after the person opened the draft and the job has not run yet, `expectedVersion` still matches and the posting takes the changed line. The figures are right for the lines as stored, but the person did not see them. On the queue `automation` that time can be longer.
  - **Built for it: the optional `expectedTotal`** of `documents.post` (`{ amount, currency }`, as the amount of a payment). Another amount or currency than the posting computes from all lines is `stale_version`, before the change opens: no number, no `commandId`, nothing written, and the computed total is not told. Without it everything is as before. `expectedVersion` is not relaxed.
  - From somebody who may not read `total`: `hidden_field` at `expectedTotal`, before anything is computed, so a right and a wrong amount get one answer.
  - **Between the reading and the write** the locks compare again: `post` holds every column of the lines and of the customer that the computation reads to what was read, or refuses `stale_version`. So the total of an invoice cannot change after the comparison. For a credit note it can (T15IS09 compares again there).
  - Tests: the describe "the total the poster was shown" and the procedure's test in `post.test.ts`.
  - **Open:** a change that leaves the total the same (a text, two lines that even out) is not noticed. For T15IS16: always send the total shown, and on `stale_version` load the draft again and show it. A person whose row rule hides lines sees a smaller total in `calculate` than the posting computes, so sending that one never passes; for them the screen sends the stored `total`.
- **On the head with merge 4 (350d17ba0):** `unstored.ts` instead of the own copy; `permissions.md` §6.1 and §6.2 written anew on the merged text, its hash in `tools/contract-frozen.json`, the CONTRACT line and `side-T15IS06.lines`.
- **Two faults of my own draft, found with a formula that reads `net_amount`, repaired:** (1) the posting computed 100.00 without a discount, and writing it made the formula give 50 %: the posted line contradicted itself. Now `formula_conflict` at `lines` (at the field for the invoice), everything rolled back, the number too. (2) A field that a formula leaves empty (tax code, country) was filled all the same: an unnamed error 500. Now `formula_conflict`, except the line's tax code, which `posted_tax_code` holds.
- **No endless run:** after a posting with such a formula the jobs write nothing (`recalc.test.ts`, "no write of a posting starts the job again").
- Results: on 350d17ba0, through the lock: typecheck, lint, check 0; `invoicing` with `packages/api-contract` 447 of 447; isolation files and billing matrix 594 of 594; contract 831 of 831. After the runs of typecheck, lint, isolation and contract one line of a test changed (a customer got a country); the 447 and check ran after it. Not run: K1, K2, the full verify.
- **Events for every row (T15D's head a36d9255c, read, not run on it):** yes, for lines, tax rows and head. `expectEventPerVersion` compares, for the head, each line and each tax row, deleted ones too, every version of the history with its `record.*` event. Test: "is cut from the log, which says who posted" in `post.test.ts`. The number is taken once and written in the call that posts, as the new refusals there ask. `checkWrite` and `setRecordOwner` are not called; no write to a posted document goes past the system writes.
- **Tests whose tax changes with rule 4** (a service to a consumer in another member state): none in T15IS06 or T15IS09. Tried, not only read: with `packages/tax/src` of b069e2035 in the tree of T15IS09 all of `packages/server/test/invoicing` and `isolation/part-15` pass (379, one skipped). The foreign consumers of these tests buy goods, or the test names no tax

---

# T15IS06, moved onto a95aa5541 with T15IS14, 04 and 08 (24 December 2026)

`t15i-side-T15IS06.patch` applies plainly after T15IS08. Three `- CONTRACT` lines have the hashes of this tree (`pnpm contract:record`).

- **Batch form:** `post.ts` writes all lines in one `writeSystemRows` call.
- **Ranges before the call:** the rate as in T15IS08, the base amounts by `basesOf` (`out_of_range` at `total`), the exchange rate by `storedRate`. Test: one line among 1,000 with a rate no table holds is refused `lines.<id>`, `out_of_range`, nothing written.
- An import that nothing used (`isRate`) is out of `post.ts`.
- **Midnight:** the tax point is read once, as in T15IS04. `posted_at` is a second reading, on purpose: it is the moment of posting and decides no tax. An invoice without a day is refused `issue_date`, `required`.
- **The point "1,000 lines do not fit" below is closed.** Whole call with the 5 s limit on, measured on the tree with T15IS09, load about 2: 0.81 to 0.88 s in six postings, three on a table never analyzed and three with statistics older than the workspace.

- `sales` and `viewer` are refused by the function and by the procedure; new is the procedure for `sales`.

Results on this tree, through the lock:
- typecheck, lint and check (frozen among it) exit 0; `packages/server/test/invoicing` with `packages/api-contract` 416 of 416; the isolation files (`procedures`, `jobs`, `part-15`) and the billing matrix 586 of 586; `test:contract packages/permissions/test/contract` 831 of 831.
- Not run: K1, K2, the full verify.

What follows is the hand-back of the older base; where the two differ, the above counts.

---

# T15IS06, posting an invoice: hand-back of the side agent (24 December 2026)

- Patch `t15i-side-T15IS06.patch`, lines `side-T15IS06.lines` (three `- CONTRACT` lines). **Apply after the patch of T15IS08.** Its tests need `t15i-side-T15IS01b-number.patch` too (the template's `autoNumber` with `at: 'post'`); that one is not inside this patch.
- Base: rehearsal of merge 2b with T15D at 84c4da573. The reviewed 20fa276b6 differs from it only under `autobuild/`, so it is not merged by itself. The stand-in for T15DS09 is gone: every result below is on the real `takePostingNumber` and `forCaller`, and nothing stayed untested because of it.

## Open condition on tax: met

The repair of `packages/tax` (rule 4) is in this track since merge 4. The test of this step posts goods to a consumer in another member state; a service there is not posted by any test of this step.

## 1,000 lines (closed since the batch form, see above)

An API transaction ends after 5 s. Whole call on the shared machine, load about 5, limit off: 200 lines 1.6 and 4.4 s, 400 4.2 s, 600 6.5 s, 1,000 8.5, 11.5 and 12.8 s. With the limit on, 200 pass and 1,000 end in `TRANSACTION_TIMEOUT`; the invoice stays a draft. About 95 % of the time lies before the number is taken: the write per line. The limit, the 1,000 lines and the record store are as they were.

A batch form of `writeSystemColumns` (T15D) would have to: take many rows of one type and one document with their own values each; lock the document and all rows once, in the order of the ids; ask the same of each row (live, a draft's line, `fillEmpty` only where empty, no parent change, the expected version); compute the stored formulas per row; write all of them in one `update ... from` with `version + 1` and all history rows in one insert; translate refusals as now; answer the rows in the order given, unchanged ones with their old version. `post.ts` and `recalc.ts` would each change one loop.

## What T15D and its reviewer ask

1. `assertPeriodOpen` first: "asks for the period before it takes a number".
2. One number, written with `posted` in one call: "takes one number, written with `posted` in one version".
3. A tenant that took `autoNumber` away: `no_number_at_posting` at the number field, before the claim: "is refused in words when the tenant took the numbering away, also where it is hidden".
4. Several documents in one change: does not arise, a change posts one. T15IS09 and later callers must keep it so.

## Results on the final tree (both patches)

- lint, typecheck, check (`frozen` among them): exit 0.
- `packages/server/test/{invoicing,finance}`, `packages/api-contract/`, `isolation/jobs.test.ts`, `billing-stage/matrix.test.ts`: all passed, `finance/hardening.test.ts` too; `test:contract packages/permissions/test/contract`: 831 passed.
- `isolation/procedures.test.ts`: passed, the new procedure included.
- The whole folder `packages/server/test/isolation` ran once, beside other work: 11 failures, one of them this step's own input (repaired), the rest time limits and what follows from them in `hosting`, `offline`, the T10B case and the online steps. `hosting` and `offline` passed later alone, with the patches (34 s) and without them (31 s). The T10B case timed out again in a second loaded run and was not run alone; the online-steps case neither.
- Some lint, typecheck and `frozen` calls ran once outside the lock script by mistake (one `tsc`, a few `biome` and `frozen.mjs`), between 04:20 and 05:00 UTC beside the main checkout's verify.

## Tax point

As in T15IS08: one place asks for the context (`sellerOf` in `load.ts`, `taxContextFor(..., taxPointOf(header, today))`), `inputFor` holds the locked header to the same day, `compute.ts` is the one place where a line reaches the engine. `post.ts` copies neither.

## Races tested

Two posters of one invoice; the first two postings of a company (8 rounds); 30 at once; one command ten times at once; a posting beside line saves (16 rounds) and beside the job (8 rounds); beside archiving, base currency and period lock, both orders each; a line, header, customer or company changed between reading and lock; a failure after the number was taken.

## To look at

- The three statements in `docs/contracts/permissions.md` about what is read and written as the system.
- `tax-context.test.ts` (T15IS05b) now expects the check beside `valid` for a posting: exact values, nothing loosened. `isolation/world.ts` gives the shared role the action `post`.
- Four new tests with many postings have an explicit limit of 60 s.
- The brief's case of a customer field of type `user` is not tested: a field's type cannot be changed (`type_changed`).
- Products are not compared again under the lock; the brief names line, header and customer.
- A refusal after a VIES question leaves that question's audit row and event (`finance.vat.asked`, `finance.vat.checked`); it is written before the change and counts for the day's cap. The tests leave these two out of "nothing stays".
- The row in `autobuild/FABLE_OWED.md` leaves out the words "(done on ... at high)" of the brief: this agent writes no model names.
- The new refusals (`no_number_at_posting`, `hidden_field`, `not_needed`, `no_rate`, `archived_entity`, `out_of_range`) : I added no catalog text.
- Not run: K1 (the brief asks for it), K2, K4, K6, the full verify.

## 24 December 2026, 08:45 UTC: patch made again
On cef9c4545 in the order 01b, 01b-number, 14, 05c, 04, 08, 06 (the older one: `.patch.old`). No conflict, `tax-context.test.ts` with 05c included. One repair: `t15i-checks.mjs balance` refused `post.test.ts`, which called the procedure past the helper; it now goes through `postByCall` of `support.ts`, which checks the balance too. Typecheck, lint, frozen and balance exit 0; `packages/server/test/invoicing` 287 passed.
