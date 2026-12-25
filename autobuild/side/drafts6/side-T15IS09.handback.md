# T15IS09

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS07. The patch is without `docs/DECISIONS.md` and `autobuild/FABLE_OWED.md`: the lines are in `side-T15IS09.lines`, the row in `side-T15IS09.owed`.

- **Joined with the reviewed T15IS06** in `post.ts` (five places): `unfit`, `emptied` and `FILLED` of the review stand beside `creditedColumns`; the answer to the poster has the rule of both; the archived company is asked before VIES.
- **The three repairs are inside**, with their tests; the patches under `autobuild/side/drafts5` are not to be applied again:
  - 04a-1 (exact sums), `amounts.ts`, `compute.ts`; 04a-2 (`invalid_country`), `compute.ts`; tests in `compute.test.ts`.
  - 06-1 (a column whose field cannot hold the value) with the mask for a hidden column, `post.ts`; test in `post.test.ts`. `unfit` is asked of the whole header, so of a credit note's too.
- Three new lines in `side-T15IS09.lines`, one for each repair.
- Nothing of main's rules applies further: no job, table or column is new; the job `invoicing.recalc` keeps its account.

| What | Result |
|---|---|
| typecheck, lint, check | 0 (`check` with `.env.test` pointing at port 5438; not in the patch) |
| `packages/server/test/invoicing`, `packages/api-contract/` | 638 passed, 1 skipped (KINV1's measured run) |
| isolation `procedures*`, `jobs`, `part-15*`, `not-compared`; billing matrix; `callers` | 643 of 643 (one of `jobs` first red for the port alone, then 78 of 78) |
| `balance` | 0 |

**For the builder to decide:**

1. The brief says "a column the posting writes". The repair covers the document's own columns. The computed columns of a line and of a tax row are not judged by `unfit`: a tenant that maps, say, `exemption_text` or `posted_tax_code` with a field of another form still gets the store's internal error, nothing written. Found by reading, not tried.
2. No test of the repair 06-1 posts a credit note. One case for it is missing against the brief's "the same for what a credit note writes".
3. K1 (the brief asks for it) and the full verify were not run.

---


## On merge 5 (e761fbe15, 25 December 2026)

This section counts where it differs from what follows. Applies after the patches of T15IS06 and T15IS07 of the same day, without a conflict.

**The old patch did not compile and one of its own tests was red. Its last hour (a test on formulas, saved with the hand-over) had never been run. Both are faults of the draft, not of the merge:**

1. `post.ts` used `TenantReadTx` without importing it. Imported.
2. **`documents.credit` answered 500 in a workspace with a formula on a copied field** (discount, tax code, a buyer field): the record store refuses to be given a computed field. A field with a formula is now left out and works its value out on the copy (`copyOf`, `formulasOf` in `post.ts`). Shown by "that reads such a figure: no write of a posting or a credit starts the job again" in `recalc.test.ts`.
3. **The same test then showed a second fault:** with a discount that reads `net_amount`, the copy began without a net amount, so the formula gave it no discount, and the credit note was `credit_exceeds` for ever, with nothing a person could do. The copied lines now begin with the net amount, category and rate they were posted with (`FIGURES`), which is what the job writes there anyway.
   - One assertion of `credit.test.ts` ("takes over the buyer, the currency and every line ...") said `net_amount` null for a fresh draft; it now says the exact amounts, 899 and 20000.
   - New case in `recalc.test.ts`: "on what a credit note copies: the copy works its own value out, and credits what was posted" (formulas on the discount, the tax code and the buyer reference, credited to the end).

- One new line in `side-T15IS09.lines` says both rules.
- **For the reviewer:** a) `FIGURES` is not part of `seesCopied`: a caller who may not see the net amount of a line can still credit, and does not see it on the copy either (same field, same rule); say so if that should be `FORBIDDEN`. b) A formula that gives another tax code on the copy than the one posted ends in a named refusal, not in a wrong tax; a person cannot repair it, only the builder of the formula. Not tested.
- **Looked at for silent faults:** the paging of the lists (`rowsOf`, `everyRow` run on main's repaired store and are not made simpler), the world of the isolation suite (`postedInvoiceId` beside main's `intakeOfferId`), the order of locks, `callers.test.ts`. The billing matrix needs nothing: a credit is a change.
- **Tests** (port 5438, through the lock), all on the final code:

| What | Result |
|---|---|
| typecheck, lint, check | 0 |
| `packages/server/test/invoicing`, `packages/api-contract/` | 622 passed, 1 skipped (KINV1's measured run) |
| isolation `procedures`, `jobs`, the three `part-15*`; billing matrix | 604 of 604 |
| `balance` | 0 |

- **Open:** K1 (the brief asks for it), K2 and the full verify were not run. The 1,000 lines were not timed again.

---

# T15IS09, moved onto a95aa5541 with T15IS14, 04, 08 and 06 (24 December 2026)

`t15i-side-T15IS09.patch` applies plainly after T15IS06.

- **Batch form:** the lines of a credit draft already went in one `insertSystemRows` call, which T15DS08b groups; `service_place` joins what is copied. Without the field in the template nothing is copied. Test: "takes over the place of a service, where the workspace has the field", with an own field `x_service_place` on that column.
- **Repair, slow reads:** `everyRow` asks for its pages by id descending, as `rowsOf` of T15IS08 does. New test: a credit of 401 lines takes each over once, at its place, and its total is the invoice's.
- **Midnight:** a credit draft gets its day from one reading; the figures of a note without a day have a test with the clock.
- **The point "1,000 lines do not fit" below is closed.** Whole call with the 5 s limit on, load about 2, six each: credit draft 0.69 to 0.73 s, its posting 0.96 to 1.17 s.

- `sales` and `viewer` may neither make a credit note nor post one that another member made (new in `credit.test.ts`).

- **Events for every row (T15D's head a36d9255c, read, not run on it):** yes. The draft emits `record.created` for the head and each copied line; posting emits for its lines, tax rows, head and the head of the credited invoice, whose lines are not written. `expectEventPerVersion` compares, for the head, each line and each tax row, deleted ones too, every version of the history with its `record.*` event. Tests in `credit.test.ts`: after the draft, and after the posting for both documents. The copied head carries no number, which the new refusal of a number on a draft asks. `checkWrite` and `setRecordOwner` are not called; no write to a posted document goes past the system writes.

- **`expectedTotal` (T15IS06) holds for a credit note too, and is compared a second time under the locks:** what the note credits is read anew there, and another credit note posted since can move the last cent of tax. Tests: "is held to the total the poster was shown, as an invoice is" and "is held to that total also when another credit note is posted between" (4.16 becomes 4.17).

Results on this tree, through the lock:
- on f0f58effb: typecheck, lint 0; `invoicing` with `packages/api-contract` 467 passed, one skipped (KINV1's measured run), with the new test "lines left out by a rule are posted with the others, never without them". Isolation files and billing matrix 590 of 590; `check` 0. 1,000 lines with the 5 s limit on, load about 3: draft 0.77 to 0.94 s, its recalculation 1.05 to 1.39 s, posting 1.18 to 1.24 s; the invoice itself 0.94 to 1.20 s. Not run: K1, K2, the full verify.

What follows is the hand-back of the older base; where the two differ, the above counts.

---

# T15IS09, credit notes: hand-back of the side agent (24 December 2026)

- Patch `t15i-side-T15IS09.patch`, lines `side-T15IS09.lines`. Apply after 01b, 01b-number, 14, 05c, 04, 08, 06, in this order on cef9c4545; the eight apply with plain `git apply`.
- No frozen file, no migration and nothing in `packages/records` or `packages/tax` changed.

## Where what is

- `credit.ts`: the command `invoicing.document.credit`. `post.ts`: `creditedInvoice` (the system's read), `computeDocument` (the one computation of the draft's figures, the job and the posting), `sightOfCredited` (what a caller may be told), `createCreditDraft`, `creditedColumns` (the credited invoice).
- One change posts one document. Both documents are locked first, in the order of their ids; then the invoice, its tax rows and those of its posted credit notes are read under the lock.

## 1,000 lines (closed since the batch form, see above)

Limit off, shared machine: 200 lines: draft 1.9 s, posting 3.6 s. 400: 4.0 and 8.5 s. 1,000: draft 6.7 and 8.5 s, posting 16.1 and 20.8 s (the invoices themselves 16.6 and 18.3 s, slower than when T15IS06 was measured). With the 5 s limit the draft of 1,000 lines ends in `TransactionTimeoutError` and nothing is written; the posting with the limit on was not reached. T15D's batch function would have to cover inserts too: `insertSystemRows` writes the history row by row.

## `service_place` (done since, see above)

- `COPIED.line` in `post.ts`: add `service_place`. This copies it to the credit note's line in `createCreditDraft` and makes a hidden one `FORBIDDEN` (`seesCopied`).
- `READ.line` in `post.ts` (compared under the lock, `hidden_field`) and `NEEDED.line` in `calculate.ts`, once `lineOf` in `load.ts` reads it for the engine.
- Without the copy the credit note's line says `supplier`. Its tax would still be right, as it comes from the credited line's code, but the document would state a wrong place.

## What T15U needs

Nothing is built for the provider: a company whose engine is not `pack` is refused `tax_engine_missing`, credit notes included, so no tax is ever guessed.

1. A link from a credit note's line to the invoice line it credits. There is none today: a line carries only the posted tax code. A person may edit or add lines, so T15U must say what a line without a link means (safest: refuse).
2. Per invoice line the net amount L and the provider's tax per line and jurisdiction, as posted.
3. Per invoice line the amount A reversed before: the sum over the linked lines of its posted credit notes, read under the invoice's lock (`creditedInvoice` is the place), and stored when the credit note is posted. The amount a of this credit is the line's `net_amount`. A + a above L: `bad_input`.
4. Send R(A + a) - R(A) with R(x) = round(tax * x / L), R(0) = 0 (STRIPE-DEC-8), and use the same formula for the credit note's own tax. `creditAmounts` rounds per tax row, which is another rule: the two may not be mixed on one document.
5. STRIPE-DEC-9: the reversal is asked for outside the change, from a request that is stored and does not change; `rejected` leaves a draft and never posts with a guessed tax.
6. `buyer_region` joins `buyer_country` and `buyer_vat_number` in `creditIssues`, and `BUYER`.

## To look at

- `docs/contracts/permissions.md` 6.2 says what `post.ts` does as the system. It now also reads the credited invoice, its tax rows and its posted credit notes, copies a posted invoice into a draft, and writes the open amount of the credited invoice. The brief forbids frozen files, so the sentence is unchanged; the reviewer should decide whether it needs a clause.
- `calculate` refuses (`FORBIDDEN`) a credit note whose invoice the caller sees only in part.
- An issue date of a credit note before that of its invoice is not refused; the brief does not name it.
- Seven of the new tests with many postings have an explicit limit of 60 s, as in T15IS06.
- The posted invoice of the isolation world is brought there with SQL: its company has no country pack.
- `FABLE_OWED.md`: the row leaves out "(done on ... at high)", as this agent writes no model names.
- `credits_id` is a system column, so no person can point a credit note elsewhere; those cases are planted with SQL.

## Results (through the lock, port 5434)

- Final tree: server typecheck and lint exit 0; `calculate.test.ts` passed; `credit.test.ts` 37 passed. The last run of `packages/server/test/invoicing` with `packages/api-contract/`: 408 of 409, one time-out of 5 s in `calculate.test.ts`; that test is split since (T15IS04). That whole set has not run again after the split.
- Before the last edits (one condition in `forPoster` made simpler, tests split): `packages/server/test/isolation` and `isolation-jobs` 2930 passed; billing-stage, permissions, finance and `packages/records/test/documents` 691 passed.
- `test:contract packages/permissions/test/contract` 831 passed, check, frozen and `balance` exit 0: with that condition in, before the tests were split; frozen and `balance` again after the split of `credit.test.ts`.
- Not run: K1 (the brief asks for it), K2, K4, K6, the full verify.
