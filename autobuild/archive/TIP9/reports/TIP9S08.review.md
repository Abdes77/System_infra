# TIP9S08: review

Six problems in the documents, all fixed there. No code was changed: nothing under `packages`, `tools`, `apps` or `e2e`.

Reviewed: `git diff a25623c11 7e22f4610`, against `autobuild/steps/TIP9S08.md`, the source of `packages/units` and design part 48.

## Found and changed

1. **Medium: `UnitsApi` is behind the design, and nobody had said so.** Commit 455b70bdd gave design part 48 two members for part 52 an hour after TIP9S01 had fixed the interface; the merge before this step brought them into the branch. They are `expectedOn` in the answer of `unitForSale` (10.2, A48-52-4) and `awaitsReturn` of the owner in `registerSaleOwner` (D20a, A48-52-3). The package has neither, and the refusal `sale_awaits_return` is no code of `UNIT_REFUSAL_CODES`. Functions built by the present design would also fail the shared suite: I ran it on the stand-in with `expectedOn: null` added to that answer, and two cases failed, `10.2 unitForSale: the state, whether it came, and why not` and `D23 a hold stops the delivery and the sale of one on sale`.
   I did not add the members: part 52, 5.4 and the spec of TIP2 (Q48.207, TIP2S07) give them to TIP2, and the packages are closed in this step. It now stands in `docs/ARCHITECTURE.md`, in a decision line, and in a second line for TIP2 under "What the neighbours take from TIP9", with the places to change.
2. **Medium: the HOWTO told authors in the apps that they need no dependency line.** `apps/client` and `apps/admin` may import `@erp/units`, but do not have it in their `package.json`: a test there ended in "Cannot find package '@erp/units'". Step 1 now says who adds what, and names `pnpm install`.
3. **Medium: the rule of the net price was wrong in `docs/ARCHITECTURE.md`.** It said that the first answer of the readers counts. The price is also `tax_open` when a reader fails, and when a scheme before the answering one has no reader, unless the answer is from the posted invoice.
4. **Low: `incomplete`.** Only an entry that stands makes a total incomplete, not every entry without a rate (the line for TIP3 depends on this).
5. **Low: left out of the description of `UnitsApi`:** identifiers are locked before units; an empty answer of `unitCostEntries` may mean hidden costs (`canSeeUnitCosts` tells); `unitId` of a refusal is given only when the caller may read that unit.
6. **Low: "last section"** in the table of packages is wrong as soon as another track adds one. It names the section now.

## Checked, no fault

- The six lines for the neighbours are those of the brief, word for word. The two defaults of the spec, the line on what was not added, and the defaults of the briefs of S01 to S07c have their lines, as far as I compared them.
- All 106 exports are named in the section of `docs/ARCHITECTURE.md` (own script). The list of TIP1 finds none of its words in the builder's added text (checked before my own lines were added).
- The steps of the HOWTO from a consuming package, which the report lists as not tried: a temporary test in `packages/server` typed a port with its own handles, used `createPretendedUnits` with hidden fields and ran the `unit` cases of the suite; 90 tests passed. That file was not typechecked. The temporary tests are removed.
- The tests the report names for Q48.901 to Q48.908 exist in the files it names, but for the bare file names, which I did not open one by one.
- `THIRD_PARTY.md` has the row of `check-digit.ts`, and the file its notice. Nothing in `packages/units` mentions n8n.
- No frozen contract file was changed.

## Commands run

- `node tools/db/ensure.mjs`, then `pnpm vitest run packages/units`: 19 files, 782 tests, none failed or skipped; the four `counted` cases and `at least 60 cases` passed; 180 suite cases.
- After the changes: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; `node tools/checks/frozen.mjs --reviewed`; `node tools/checks/e2e-gate.mjs --reviewed`: exit 0 each. The three named headings are there, and `git diff a25623c11 -- docs` has no removed line.
- Not repeated, as the brief says: the full `pnpm verify` and the browser suites. The builder's log in the scratchpad agrees with the report (exit 0, 116458 passed, 63 skipped); it is from before my changes, which touch only the three documents.
