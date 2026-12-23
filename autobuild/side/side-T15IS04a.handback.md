T15IS04a is built in /tmp/claude-0/s/794011199913/scratchpad/t15i-side-06a. Its tests, typecheck, lint and check all pass. Nothing is committed or pushed. No full verify, no gate and no report file, as told.

Patch: /tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS04a.patch

**Files changed**
- `packages/server/src/invoicing/compute.ts` (new): `computeInvoice` (async), `vatQuestion`, `taxPointOf` and the types.
- `packages/server/src/invoicing/terms.ts`: added only `supplyOf(kind: string | null): 'goods' | 'services' | null`.
- `packages/server/test/invoicing/terms.test.ts`: the case for `supplyOf`.
- `packages/server/test/invoicing/compute.test.ts` (new).
- `tax-engine.ts` and `amounts.ts` are unchanged; neither was wrong for this step.

**Tests run** (through `t15i-checks.mjs side`)
- `compute.test.ts` + `terms.test.ts`, final code: 2 files, 49 tests passed.
- An earlier run that also included `tax-engine.test.ts`: 3 files, 81 passed.
- `pnpm typecheck`: exit 0 (41 of 41 tasks).
- `pnpm lint`: exit 0, with 93 warnings and 38 infos over the whole tree. Biome had already fixed formatting in my files.
- `pnpm check`: exit 0.

**What the report must say**
- The two "Done when" tests pass. The `Verify:` line is still owed from the main checkout.
- `compute.ts` imports only `@erp/tax`, `amounts.ts`, `tax-engine.ts` and `terms.ts`: no `@erp/db`, store or `context.ts` directly. `tax-engine.ts` itself imports `ValidationError` from `@erp/db`, so `@erp/db` is still loaded indirectly. Nothing in it reads.
- Additions to the brief's interface:
  - `taxPointOf(header, today)` is exported so the T15IS04 loader can build `taxContext` for the right day.
  - `credited.rows` (type `InvoiceRow`) also carry `taxCode`, `exemptionCode` and `exemptionText`.
  - `breakdown` rows may carry `taxableBase` and `taxBase`, set on a row the credit uses up, for `baseAmounts` at posting.
  - `product.hidden` is `{ taxCode, kind }`.
- Credit drafts must carry on each line the code that was decided at posting (for example `OSS_DE_STD` or `K`), not the code originally chosen. `computeInvoice` matches `line.taxCode`, else the product's code, else the default, against `credited.lines`. T15IS09 (or whichever step creates the draft) must copy the decided code.
- The provider engine is called with `quote: true`, because the input has no member that says "posting". A later provider step must revisit this.
- No UI, so no `UI_DEFERRED` line. No code was copied, and no package search was needed (this is product-specific glue).

**Lines to append:** (docs/DECISIONS.md, under `## Final build, track T15I`)
```
- T15IS04a: hidden is not empty: a hidden buyer country is `required` at `buyer_country`, a hidden VAT number of a buyer not in the seller's country is `buyer_vat_required`, and in the seller's country it counts as no number (with `vatValid` ignored); no hidden value is read, so the answer is the same with and without one.
- T15IS04a: a readable product kind that disagrees with the line's `supply` is `supply_mismatch`; a line's code is its own, else the product's, else the default, and a line without one whose product code is hidden is `tax_code_required`.
- T15IS04a: a credit note takes its tax from the credited invoice only, so no buyer issue, VAT question or supply check applies to it; its lines answer `reason` null.
- T15IS04a: a document without lines is `no_lines` at `lines`; an engine that answers "waiting" is `tax_waiting` at `total`; over 1,000 lines the only answer is `too_many_lines`; a line with an issue has null net, category, rate and code, and the totals' own issues are said only when no line has one.
- T15IS04a: without a usable buyer, lines keep their net and still say `unknown_tax_code`, `too_precise` and `out_of_range`, which are the same for every buyer; nothing else about their tax is said.
```
No other shared append-only file changes.

**Unfinished or uncertain**
- The full verify and the independent review are still to be done.
- The brief does not settle the choices about credit notes, `no_lines`, `tax_waiting` and `too_many_lines` above. I chose them, and the reviewer should look at the credit-note one in particular.
- If an invoice has one line with its own issue (say, a missing quantity), `credit_exceeds` on a credit note is judged on the other lines only. With negative discount lines it could show until that first issue is fixed.
- `git add -A` leaves the local `.env.test` change staged in the worktree's index. It is not in the patch.