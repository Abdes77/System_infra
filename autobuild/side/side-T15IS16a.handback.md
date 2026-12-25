T15IS16a, points 1 to 3, is prepared. The walk passes on its first run and needed no repair. Nothing is committed or pushed, and no `ab.mjs` command, K run, full verify or report was run or written.

**One finding needs action before T15IS06:** T15D's reviewed table 1512 and its plan leave no place on a line for the decided tax code when the line already has a chosen one. See item 1 of the plan text.

## Files
In `/tmp/claude-0/s/794011199913/scratchpad/`:
- `t15i-side-T15IS16a.patch`: one new file, `packages/server/test/invoicing/foundation.test.ts` (7 tests). It reverse-applies cleanly.
- `t15i-side-T15IS16a-repairs.patch`: empty.

Worktree: `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-02a`. The new file and `.env.test` are staged there, not committed. The logs are in its `.tmp/`.

## What the walk does
- **Through `testApp`:** the entity (`money.entities.create`, read back by `list`), the settings, two companies and three products. The settings, companies and products are read back as the `sales` member. The figures come from the shipped `se` pack.
- **Not from the database:** the seller's registration, the invoice number, the exchange rate and the posted rows of the credited invoice are plain values in the test. No invoice, tax table or pack row is planted.
- **Two buyers, not one:** a German business never pays `S12`, because goods become `K` and services `AE`. "The product's `S12` decides" is therefore shown on a Swedish sale of the same three lines. The part and rest credit runs on both invoices. Only the Swedish one has tax to round: 123 + 245 = 368 and 25 + 56,299 = 56,324.
- One credit too many answers `credit_exceeds`.

## Tests (port 5434, all through the `side` lock)
| Run | Result |
| --- | --- |
| `foundation.test.ts` alone | 7 passed |
| `packages/server/test/invoicing` with `--sequence.shuffle` | 6 files, 147 passed |
| `packages/server/test/invoicing`, `crm-template.test.ts`, `packages/config`, `packages/db` (normal order) | 160 files, 4,435 passed |
| `packages/server/test/isolation` and `isolation-jobs`, with the template's first unique field | 48 files, 2,524 passed, 231 s |
| `pnpm seed:templates` (side cluster) | `published version 1`, exit 0 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each (lint: 93 warnings, 38 infos) |

One earlier wide run used `--sequence.shuffle` over `packages/config` and `packages/db` too. It failed 14 tests in 8 files, all under those two packages (for example `isolation-probe.test.ts`, "runs before anything is planted"). None was in the invoicing tests or `crm-template.test.ts`, and the same set passes in normal order. I take those files to depend on their own order, but did not look into each one.

## Repairs
`Repairs: none`. No case failed, so nothing belongs to an earlier step.

## Text for `## Plan changes needed`
Read on 23 December 2026, about 13:26 UTC:
- **T15K** `455381e6e`: T15KS08 is built, its review is not there yet. The last reviewed state is `a3ed6b841`, after T15KS07.
- **T14N** `7c0e9e261`: T14NS03, not yet reviewed.
- **T15D** `a7444c46c`: T15DS01 and T15DS02 are done and reviewed. For T15DS03 and later I could read only the briefs.
- **T12D** `cecd3e852`.

1. **T15IS06, T15IS04, T15IS09: the decided tax code of a line.**
   - *Old:* posting writes "the tax code used" into the line's `tax_code`, and T15IS09 copies "the tax code the posted line used".
   - *New:* the T15DS08 brief gives `writeSystemColumns(..., { fillEmpty: true })`, which writes a user field only when it is **empty**. Sending a set one, even with the same value, is `InvalidChangeError`. In 1512 `tax_code` is no system column of `rt_invoice_line`, and no other column holds the decided code. So a line chosen as `S25` and posted as `K` keeps `S25`.
   - *T15IS06:* send `tax_code` with `fillEmpty` only for a line whose `tax_code` is empty.
   - *T15IS04 and T15IS09:* build `credited.lines[].taxCode` from the invoice's tax row of the same category and rate. When that row's `tax_code` is null (several codes share it), use the line's own code if it has that category and rate, otherwise look up the pack's code. T15IS09 inserts the credit draft's lines with that decided code.
   - *Why:* without this, two lines both chosen `S25`, one goods (`K`) and one service (`AE`), match the same credited line, because `computeInvoice` takes the first line with the code. Add that case to T15IS09's tests.
2. **T15IS06: header fields.** `buyer_*`, `due_date` and `currency` are also written only when empty and only with `fillEmpty: true`. The issue date and the company are never filled this way.
3. **NEEDS.md and the briefs: T15D's step ids changed** (12 steps became 14).

   | Subject | Old id | New id |
   | --- | --- | --- |
   | Registry and schema rule | 05 | 04 |
   | Stored files | 04 | 05 |
   | Store writes | 06 | 06 |
   | Background writes (delete rules, stored formulas) | part of 06 | 07 |
   | System writes `store/documents.ts` | 07 | 08 |
   | `takePostingNumber`, `autoNumber.at` | 08 | 09 |
   | Isolation and permission cases | 09 | 10 |
   | Whole flow | 10 | 11 |
   | `gap_free` | 10 | 12 |
   | Acceptance, documents | 11, 12 | 13, 14 |

   Places to correct: NEEDS.md (table, facts, merge table, last list), `plan.json` merge point 2b, and T15IS01b, 04, 06, 09, 10, 14, 15 and 16.
4. **Merge 2b** must take T15D through **`T15DS09: review`**, not T15DS08, because `takePostingNumber` comes with 09. `checks needs` looks for that name and would refuse otherwise.
5. **Merge 2a is ready:** `T15DS02: review` is `3b1fec3e1`.
6. **Merge 1 is ready:** take T15K at `a3ed6b841`, or later once T15KS08 has its review. It also brings main `869ea4c4d`, with T14K in it.
7. **Merge 2b, T12D ref:** the head of `origin/claude/final-build-t12d-a` is no longer T12D alone. It now carries a bundle of other tracks (TWEM, TINB2, TS10A, TS7A, TS6A) and `templates/crm/objects/inbox_message.json`. T12D's own finished commit is `49bf32549`. Merge that commit, or `main` once the bundle is there.
8. **The three facts of merge 2b are all planned now, none built.** Files for the merge line:
   - `line tax code`: `packages/records/test/documents/system-writes.test.ts` (T15DS08), only in the form of item 1.
   - `parent first`: `packages/records/test/documents/store-writes.test.ts`, titles `document locks` (T15DS06).
   - `period lock`: `packages/server/test/finance/periods.test.ts`, titles `periods race` (T15DS03).
9. **T15IS09: lock order.**
   - *Old:* the credit note, then the credited invoice.
   - *New:* T15DS08 asks a change that writes several documents to lock all of them first, with `lockDocument` in **ascending id order**, before any line or write. The other order can deadlock with `recalcComputed`.
10. **T15IS06, 08, 09, 10: events.** T15D's system functions emit nothing. The caller must emit `record.created`, `record.updated` or `record.deleted` for **each** written row (lines and tax rows too) in the form of `write.ts`, not only `record.updated` of the header.
11. **T15IS08: over 1,000 lines.** `readChildren` throws above 1,000 rows. The job must treat such a draft like one with an issue (empty totals, no error, no retry), with a case of 1,001 lines.
12. **T15IS06: a new refusal.** `number_taken` can come from the header write (unique index `rt_invoice_number_key`). Add the case, and add the text to T15IS13's catalog.
13. **T15IS01b:**
    - The parent field `invoice` of `invoice_line` **and** `invoice_tax` must have `onDelete: 'cascade'`.
    - `stored: true` formulas are refused on the document and line types.
    - `number` must have `at: 'post'`, with `perFieldId` the company and `dateFieldId` the issue date.
    - A tenant's own type on `rt_invoice` is refused by the layer rule of T15DS04, so the note for T15IS15 about such a type falls away.
    - `typedTable`, `documentTypeOf` and `fieldOfColumn` come from `@erp/records/model`.
14. **T15IS05b:**
    - `buyerVatValid` needs a third argument `deps: VatDeps`, passed on to `checkVatNumber` and `storedVatCheck`; the tests inject the adapter there.
    - Give `requester: { legalEntityId }` to `storedVatCheck` for drafts as well. With a requester that has a VAT number, only checks asked by that same number count, so without it a draft and its posting could differ.
    - With a requester, both functions refuse an archived entity (`legalEntityId` `archived`). A draft of an archived entity must not fail on that when it is calculated.
    - `packCodesAt`, `taxFind`, `settingsOf(...).defaultSalesCode`, `registrationsOn`, `requirePack` and `too_many` are as the brief names them.
15. **T15IS16:** also grant the feature `money.numbering`, because `money.numbering.list` and `setNext` answer `NOT_FOUND` without it. The `gap_free` rule is T15DS12.
16. **NEEDS.md, conflicts of merge 2b:** T15K and T15D (T15DS03) both create `contract/finance.ts` and `schemas/finance.ts` of the API contract, `packages/server/src/procedures/finance.ts` and `packages/server/test/isolation-inputs/finance.ts`. Keep both sides' members. T15D's period conflicts answer reason `version`, T15K's `stale_version`.

**No difference found:**
- T14N: `{FY}`, `perFieldId` on `legalEntity`, `money.numbering.*`.
- T12D: `TypeRule.actions`, `store.allows`, `covers`, `readOnlyPolicy`, the "Add a named action" section, `KEYS`.
- T15K: `finance.tax.codes.list`, `publishedSchemaIn`, the two `use...ForTests` functions.
- T15D: `tenant_fn.period_guard(area, date column, entity column)`, `assertPeriodOpen`, `replaceSystemRows` with `keyOf`.

## Lines to append:
`docs/DECISIONS.md`, under `## Final build, track T15I`:
```
- T15IS16a: the walk `packages/server/test/invoicing/foundation.test.ts` sells the same three products to a Swedish and to a German company: a German business never pays the product's `S12` (goods become `K`, services `AE`), so the Swedish sale shows that the product's code decides and the credits to the last cent; the German one shows the VAT question. Registrations, the number, the exchange rate and the posted rows are plain values in the test, nothing is planted. Repairs: none.
- T15IS16a: the plan against the needs: T15D fills a line's `tax_code` at posting only when it is empty and no column holds the decided code, so a credit takes the decided code from the invoice's tax row of the same category and rate (T15IS04, 06 and 09 follow); merge 2b takes T15D through T15DS09, whose step brings `takePostingNumber`; the report lists the rest under `## Plan changes needed`.
```

## Unfinished or uncertain
- **Owed from the main checkout:** the full verify, `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`, the `K1 seconds:` and `Verify:` lines, the report and the independent review.
- **Repeat point 3 when the step's turn comes.** The branches moved while I worked.
- The fallback in item 1 for a tax row with a null code is my proposal and is untested.
- Four of the seven steps still lack their verify and review. If one of them changes an interface, run the walk again.
