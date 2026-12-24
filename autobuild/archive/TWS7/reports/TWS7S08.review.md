# Review of TWS7S08 · Changes to a document: canonical text, difference, applying a list

One fault found in `diffSites` and repaired, with tests. `canonicalSite` and `applySiteChanges` are unchanged.

Verify: exit 0 in 1007 s

Problem found and fixed:

1. **Medium, a rule of the brief not met: `diffSites` could move something equal that could have stayed.** The brief says the list names no section or page that is equal, except one that must move. When two neighbours changed places and one of them had also changed, the list could move the equal one, although it named the changed one anyway. The result was the right document, but the list touched something the tenant had not asked to change. Of the 500 generated pairs, 10 had such a list; the tests compared only the results and did not see it.
   - `packages/site/src/changes.ts`: when the list chooses what stays in place, sections and pages that are equal in both documents now weigh more than all new and changed ones together. This can take more moves in all, but fewer of equal things.
   - `packages/site/test/changes.test.ts`: the case "moves what it names anyway and not an equal neighbour", for sections and pages.
   - `packages/site/test/changes-cases.ts`: every generated pair, fast and slow, now also proves that equal sections are named only by `moveSection`, that no more equal sections and pages are moved than must be (counted separately in the test), and that an equal design is not named. With the old source, the new case and the 500 pairs both fail.
   - `docs/DECISIONS.md`: one line. It makes the step's line "the longest run that already stands in order stays" more exact.

Left as it is, for the keeper:

- `diffSites` leaves out a change that cannot be applied. For documents the check accepts, I found no case where this happens. If a later part has a `union` in its schema and the new document has a text the check refuses, a second text of the same section could be left out without a word. No part has a union today. With every text of a document replaced by one the check refuses, 599 lists still led to the right document.

Checked and found right:

- The order of the nine groups of changes is the brief's, and every `index` comes from the working copy.
- Paths and languages are walked by own members only; ids and keys are compared, or looked up in a `Map` or `Set`. An own `__proto__` in a content is copied as data and does not reach a prototype.
- Each error code has a case, and the input stays as it was after an error. `NaN` is `bad_change`; the brief names no code for it and the decision is recorded.
- `canonicalSite` is `canonicalJson` of the document, with its form in the comment. The fixed hash is of a document written in the test.
- Time: 1,200 sections, all moved and rewritten (3,639 changes), took 44 ms to compare and 22 ms to apply.
- The extra file `test/changes-cases.ts` is named in the step's report and is needed by both tests. `test/support/**` is unchanged, no frozen contract file changed, nothing was copied from elsewhere, and no dependency was added.

Commands run after the change:

- `pnpm test packages/site/test/changes.test.ts packages/site/test/canonical.test.ts`: 26 tests passed, 1.5 s in all.
- `ERP_SLOW_TESTS=1 pnpm test packages/site/test/changes.slow.test.ts` (5,000 pairs and 5,000 lists): 2 tests passed, 8.8 s.
- `pnpm test packages/site`: 36 files, 1,164 tests passed.
- `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`: no error (one info, as before this step).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify`, because `docs/DECISIONS.md` is outside `packages/site`: the line above.
