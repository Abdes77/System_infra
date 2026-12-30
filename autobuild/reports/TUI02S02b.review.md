# TUI02S02b · Review

Verify: exit 0
Verify seconds: 1929

Two problems found and fixed, both in `sentenceOf` (`packages/builder/src/condition/words.ts`). `model.ts`, the entries and the catalog needed no change.

## Found and changed

1. **Medium, wrong meaning.** Brackets were left out when a group stood inside a group of one part. The stored condition `and[A, or[or[B, C]]]` read "A and B or C", and so did `or[and[and[A, B]], C]`: two different rights, one sentence. The engine accepts such conditions and the lines cannot show them, so the words are all a person gets. A group of one part now counts as what it holds, and the first reads "A and (B or C)".
2. **Low, broken sentence.** A comparison of a hidden field (`field: null`, `values: null`, as `access.explain` gives it) read "a field you cannot see is one of" and stopped there. It now reads "a field you cannot see", as TUI02-CONDITION.md says. "is empty" and "is not empty" stay, as they need no value.

Tests for both: `packages/builder/test/condition/sentences.test.ts` (new, 4 tests). The files of TUI02S02a are unchanged.

## Checked without a finding

- Read against `vars.ts` and the expression schema: `fromLines` and `toLines` (unfinished lines at any depth, empty groups, `ne` with a variable that may be empty, list variables only in `in`, size and depth limits, variables of another caller), `roleVariables`, `mayReachAll`, `idsIn`, `treeOf`, `treeOfLines`.
- Run in a scratch test, since removed: texts holding `$1`, `$t(...)` and `{{...}}` come out as written; malformed amounts give `null` from `toLines`, not an exception; amounts in currencies with 0, 2 and 3 decimals and in an unknown one.
- `expr-rules.ts`: only two `export` words added. No dependency, copied file, frozen contract file or secret in the change.

## Runs

- `pnpm test packages/builder/test/condition packages/builder/test/forms packages/builder/test/roles-editor`: 15 files, 1276 tests passed.
- `pnpm verify` after the last change, log `.tmp/TUI02S02b-verify.log`: `exit 0 in 1929 s`; 1801 files passed, 27 skipped; 73801 tests passed, 50 skipped; typecheck, lint and check ok.
