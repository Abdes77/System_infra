# Review of TUI06S15c

One problem found and repaired, one small point left open.

## Problems

1. **Minor, repaired: a wrong audit row when two people make the same rate at once** (`packages/server/src/money/manual-rates.ts`, `setRate`). A rate that does not exist yet has no row to lock, so both writers read "nothing before". The second one's audit row then said that there was no rate before, and that a note it never sent went from nothing to the first one's text. The stored row was right. The wrong old rate is older than this step; the wrong note came with it.
   - Repair: an advisory lock of tenant and key before the read, the pattern `currencies.ts` and `entities.ts` use.
   - Test: `keeps the note of another person who writes the same row at the same time` now also reads the audit rows. Without the repair it was red (17 rows said "no rate before", 12 are right).
   - The rule is in `docs/design/part-14.md` 4.2, with a line in `docs/DECISIONS.md`.

2. **Low, left open: the text of an import that did not start.** `IMPORT_NOT_STARTED` has no text of its own in `packages/blocks/src/blocks/list/import-model.ts`, so the dialog says "The file could not be processed." and lets the person try again. That is not false, but it points at the file when the code could not be loaded.

## The three questions

- **Answer screens (point 2)**: `convertMoney` shows nobody a value they could not see before.
  - The setting is a boolean in the four blocks, and `checkScreen` refuses every other value.
  - The amounts come from `records.totals` with `convert`. It sums through the caller's own record store, so rows and hidden fields are cut before anything is converted, and it is refused without `money.currencies`.
  - A hidden measure is refused with the same answer with and without the switch.
  - Leaving out the three other settings of TUI09 is right: the blocks here do not have them.
- **"Add rate" (point 3)**: every statement names `tenant_id` from the transaction, and the lock key holds the tenant. The other tenant's row is neither read nor changed. The audit row is now right in the race too. `setRate` has one caller in product code, `money.rates.set`; the contract and its rights are unchanged.
- **The merge `a0c6b3e43`**: no line of either side is lost without a reason.
  - A script compared both sides' added and removed lines with the result, for the code files both sides changed. What differs is only what was joined by hand, and I read each of those.
  - Every catalog key of `en` and `ar-XB` has the value of the side that changed it.
  - `packages/server/test/isolation/world.ts` is main's, whole. Against main, the merge changes one file in the server, database, permission, record, contract and config packages: the generated `block-catalogue.json`. This confirms order 449: the track built no procedure that answers about a draft.

Frozen contract files changed: none.

## Ran

- The step's tests before my change: 68 files, 1,552 tests passed.
- After it: `packages/server/test/money`, `packages/server/test/isolation`, `tools/bundle/test`, `packages/runtime/test/money`: 4,286 passed. `apps/client/test`, `packages/blocks/test/standard.test.ts`, `packages/runtime/test/data`, `packages/server/test/assistant`: 1,562 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node tools/checks/frozen.mjs --reviewed`: exit 0.
- Three planted faults, each caught and taken out again (`git diff` shows only the repair):
  - following does not stop on unmount: 3 tests red
  - the imports of another user are kept: 3 tests red
  - `convertMoney` of the board classed as text: 2 tests red
- Not run: a full `pnpm verify` (the brief says so), browser suites, `kpi:k6`. The `Verify:` line of the builder's report is from before my change, which touches one server file, its test and two documents. The size and browser figures are the builder's; I did not measure them again.

## Read

- The brief, the builder's report and the whole diff of the step.
- `git show --remerge-diff a0c6b3e43` for the code files. Of the documents, I read the joined parts of the smaller ones; `docs/DECISIONS.md` was compared by script only.
- `manual-rates.ts`, `convert-totals.ts`, `import-jobs.ts` and `use-import-jobs.ts` whole; the parts of `screens.ts`, `ConvertGate.tsx`, `ImportDialog.tsx`, `import-model.ts`, `procedures/money.ts` and `write-path.ts` that the changes reach.
