# Review of TIMPU2S01

No wrong behaviour found. Two small gaps against the brief, both fixed; no line that runs was changed.

## Found and changed

1. Minor, brief not fully met: the brief asks for a short comment on each entry of `LIMITS`; nine had none (`turnsPerDocument`, `charsPerDocument`, `pagesPerDocument`, `rowsPerDocument`, `columnsPerTable`, `tables`, `linesPerRow`, `stateBytes`, `openingTries`). Added in `packages/server/src/intake/documents/types.ts`, worded after the design (D6, D14). The comment of `smallestLines` could be read as "a piece of 6 lines may be split"; it now says that no part gets fewer lines. No value changed, so no new test.
2. Minor, missing decision line: `types.ts` re-exports `DocLine`, `FoundTable`, `Place`, `Turn` and `SourceTable` beyond the brief's names. The report named it, `docs/DECISIONS.md` did not, though the brief wants every departure there. Line added at its end.

## Seen and left

Both follow the brief to the letter:

- `cutName` joins spaces first and cuts after, so a name whose 80th character is a space keeps that space at its end. `sameName` still finds it; a comparison with `===` against a trimmed name would not.
- `sameName` applies NFC and then lower case, so a capital with no composed form of its own (J with caron) does not equal its composed small letter. Very rare in names of columns.

## Checked

- Diff against the brief: every type, the 26 limits and their values, the task row, the key, the two test-plan lists, the dependency lines, the lock file.
- `knowledge/model.ts`: two changed lines, the word `export` only.
- The key is in no plan: no product code puts all keys into a plan, and both test-plan lists leave it out.
- `@erp/intake-docs` is imported with `import type` only, and the wiring test fails on any other import from `src/intake/documents`.
- Tests: none weakened; the two existing ones only gained the new entries. Counts: wiring 5, names 8, key-off 1.
- The builder's claim `Verify: exit 0` agrees with its log.
- No secrets, no copied files, no stubs, no new screen, no second copy of existing code.
- Frozen contract files changed: none.

## Commands

- All 13 checks of the step in `autobuild/plan.json`, after the changes: exit 0 each.
- Full `pnpm verify` on the final tree, because the coordinator asked for it after a change of code (the brief leaves it out for reviewers): `Test Files  1620 passed | 26 skipped (1646)`, `Tests  65217 passed | 48 skipped (65265)`, `verify: ok in 1536.0 s`, `exit 0`. Log: `.tmp/timpu2s01-review-verify.log`.
