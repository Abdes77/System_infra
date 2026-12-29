No changes needed.

Nothing under `packages/`, `docs/` or `tools/` was changed by this review, so no full `pnpm verify` was run again and there is no `Verify:` line
of mine; the builder's (`exit 0 in 2725 s`) stands for the same code. The step changed no frozen contract file and copied no file.

## Read

- **The four places** (`print/load.ts`): list, `store.get`, `store.labels` and `evalOnRecords` throw the error on only with `failOnReadError` and
  only when `whyEmpty` answers null. Without the option `failOn` does nothing. A passed deadline is still thrown by `whyEmpty` as before.
  A field that is not ready (`FieldNotReadyError`) is a `ValidationError`, so it stays a refusal and does not fail a copy.
- **Totals**: the figure and the chart of a given page ask with `report: true` (`totalsBase`), so their errors throw already, as the brief says.
- **Formulas** (`watchReads`): the loader of `@erp/records` reads only with `getMany`, `list` and `totals`, all watched, and throws a store's error
  unchanged, so the comparison by identity holds. The store is a plain object, so the spread keeps every method.
- **`readList`**: skips an id already read, the first row stays; the cursor still moves on every page, so the loop ends, and a skipped row does not
  count for `max`.
- **`buildReport`**: only a given page sets the option; `makeScreenCopy` is its only caller with `page`. It and `contentsOf` pass the error on as it is.
- **Cut**: `trimScreen` asks `getMany` with no catch, and `cut.ts` has none: an error of the store comes out, not "nothing left".
- **Tests**: the cases of `wired.test.ts` use the real `cutForSender`, prove with a counter that the statement of the list failed after the cut
  had answered, and send the rows in a next run through the queue. No case of today was edited.
- **`docs/DECISIONS.md`**: the three lines of the brief and one for the choice about formulas.

The two limits the builder names (an image that cannot be loaded, a formula stopped by a limit) are right: no paper block of a screen asks for
an image or a formula of a record.

## Tried by hand and put back

- `failOnReadError: isGiven` taken out of `buildReport`: 8 failed, 58 passed; all 5 new cases of `wired.test.ts`, the new one of `copy.test.ts`, the first
  of `given-page.test.ts`, and one older case of `wired.test.ts` that found the job a failed case had left.
- The skip of a known id and the throw of the formula's read taken out of `load.ts`: exactly their two cases fail (2 failed, 14 passed).

## Run

- `pnpm test packages/server/test/share packages/server/test/print packages/server/test/reports`: exit 0, 38 files passed and 2 skipped, 556 tests
  passed and 2 skipped (with `wired`, `copy`, `load` and `given-page`), before the two trials; the files were then put back and `git diff` of `packages` is empty.
- `biome lint` of the folders the step touched: clean. Typecheck and `check` were not repeated: the code is the builder's.
