STATUS: DONE

TIP1S08 Registry. The packs of the repository are checked once, copied, frozen and found by key; a faulty set is refused with all its issues. The "Faster" work for TIP8 is done.

Verify: exit 0
Verify time: 3413 s

(One full run of `pnpm verify`: 2659 test files passed, 34 skipped; 115,255 tests passed, 63 skipped. None of the skips is in this package.)

## Done when

- Both environments, nothing skipped. `pnpm exec vitest run packages/industry-packs/`: 19 files, 793 tests passed. The brief's label check: `793 tests passed, every label counted` (`registry:` at least 12 in each environment, there are 14; `shipped:` 1; `shortcut:` 3).
- `node -e "import('./packages/industry-packs/src/index.ts').then(m=>console.log(m.PACKS.length))"` prints `0`.
- `src/index.ts` exports `PACKS`, `createPackRegistry`, `shippedPacks`, `PackRegistryError` and the types `PackRegistry`, `PackRegistryIssue` (export check exit 0). The esbuild browser bundle builds with no warning.
- docs/DECISIONS.md has three `- TIP1S08:` lines (ids across packs; how `PACKS` is made; the message).
- `pnpm verify` exits 0 (above).
- Also the gate's `--only typecheck`, `--only lint`, `--only check` and the forbidden-text grep: exit 0.

## Faster:

For TIP8: `looksLikeAddress` and `tooLong` answer at once for the common text; the two slow cases of `checkPack` are split. Every input stays, no limit raised, nothing skipped.

Times of the two changed test files alone, on this machine:

| What | Before | After |
| --- | --- | --- |
| good sample through `checkPack` (mean of 1,500 calls) | 0.96 ms | 0.60 ms |
| `never throws: for a member removed, renamed or given another JSON value` (1,500 runs) | 3962 ms | removed 769 ms, renamed 835 ms, given 904 ms (500 runs each) |
| `limits: 1,000 different issues, ...` | 1985 ms | per part: modules 134, fields 305, roleSets[0].roles 173, fields[1].options 140, unit.states.forbidden 151, name 489, ai.avoid 135, words 212, sections 267, sections.market 21, sections.suppliers.gifts 18 ms; 999/1,000/1,001: 16 ms |

`readsAsAddress` is exported from `src/sections/address.ts` for the test only.

Rule 14: nothing generic, no search (the registry and the shortcuts are specific to this package).

Deviations:
- `test/lists.test.ts`: the count of exported lists is 20 (`PACKS`), as the brief says.
- Beyond the brief: the type `PackRegistryIssue` is exported for the issues of the error.
- `shortcut:` length test: besides `ß`, `ﬃ`, `ΐ` and `ij` it also takes `ĳ` (U+0133) and `a`. The capital of `ij` is not longer in UTF-16 units; the case is kept as the brief names it.
- docs/design/part-48.md describes no registry of files in this detail; no difference to name.

Skipped: none.
