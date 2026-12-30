# TIP1S01 review

One problem found and fixed; no change to `src`.

## Found

1. **Minor, fixed: the import test could miss a forbidden import.** `specifiers()` in `packages/industry-packs/test/imports.test.ts` removed block comments before line comments. A line comment with a path such as `packs/*.json` therefore opened a "block comment" that hid every import up to the end of the next doc comment, `node:fs` included. No file of `src` has such a comment today, but later steps write about exactly these paths. Line comments now go first, and the case stands among the refused sources of the second `imports:` test. I ran the old and the new order on that source: the old one drops the import, the new one keeps it.

## Seen, not changed

- `classCondition('not', …)` gives a text the formula parser refuses, because `not` is an operator. The name comes from a module's `extensible`, never from a pack, and the only one planned is `class`, which parses.

## Checked

- Every type, list, limit and issue code against the brief, and `UNIT_FIELDS` against design 3.2: no cost and no holder among them.
- `PackObject` and `PackFieldBody` against `FieldBody` and `fieldBodySchema` of `@erp/config`; `PACK_LIMITS.formula` against `FORMULA_TEXT_MAX` and `FORMULA_LIMITS.textMax` (all 4000). A condition for 200 classes with short keys parses.
- `classCondition` refuses quotes, brackets, line breaks, holes and values that are no text.
- The sample pack read against the rules of TIP1S05 and TIP1S06: nothing found that they would refuse.
- `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`: added lines only; no other list of packages needs the new one. No file under "Do not change" and no frozen contract file was touched. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Run after the change

All 12 checks of the step exit 0: typecheck, lint, check, the four test files (17 passed), frozen install, browser bundle without output, load in plain Node, the grep of `src`, and the checks of the documents, the report and the log. The full `pnpm verify` was not run again, as the brief says; the last line of the builder's log is `TIP1S01 verify exit 0`, from before this change to one test file.
