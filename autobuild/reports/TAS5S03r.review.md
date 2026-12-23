# Review of TAS5S03r

One small fault fixed, three proofs added. No frozen contract file was changed by the step or by me.

Verify: exit 0 in 1802 s

## Found and changed

1. **Minor, correctness: `tabs` that repeat a tab id were printed.** `tabsSource` in `packages/server/src/share/page.ts` did
   not have the rule of the block's own settings that tab ids are unique. The slot was printed once for each repeat, and
   nested tabs multiplied it (20 tabs at 5 levels: 3.2 million copies of the content). Such settings now "do not fit": one part
   not in the copy, its content printed once. New test in `page.test.ts` (5 levels of 20 tabs).
2. **Missing proofs, no fault behind them** (`copy.test.ts`):
   - a `detail` prints the named record and no other (before, the same values also stood in the list beside it);
   - for `limited`, a list with a condition on the hidden amount prints no row and counts as one missing part;
   - more on paper than one document may hold (`PrintLimitError`) is `too_large`, and nothing is rendered.
   The search for amounts in the copy of `limited` also looks for the plain decimal forms (`1234.56`).

## Run

- `pnpm test` with the step's two files: `Test Files 2 passed (2)`, `Tests 38 passed (38)` (34 before).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- One full `pnpm verify` after the last change: `Test Files 1582 passed | 26 skipped`, `Tests 62411 passed | 48 skipped`.

## Checked by reading

- **Access:** every read goes through `access.store` with that person's schema and policy; a hidden measure prints empty, and a
  hidden or unknown field in a sort is refused by the store and counted.
- **Filters:** passed on unchanged; a block whose filter does not fit is left out whole. A condition that fails hides its block.
- **Limits and errors:** deadline before and after the build, the time left given to the renderer, no transaction held. A
  `ScreenCopyError` holds a code only.
- **The table of the brief:** each row against the settings of the screen block and of the paper block.
- **Scope, licences:** only owned paths and lines in `docs/DECISIONS.md`. No package, no copied file, no screen.

## Left as it is (outside the step)

- `packages/server/src/print/load.ts` (may not be changed here): a list whose read fails with an error that is neither a limit nor
  a refusal (a lost database connection, for example) prints empty without a notice, so `missing` does not count it. Totals
  throw in the same case. Report exports have the same gap.
- A renderer's answer above 50 MiB is `renderer_failed`, not `too_large`: the adapter stops reading there.
