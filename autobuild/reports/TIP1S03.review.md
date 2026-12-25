# TIP1S03 review

One problem found and repaired.

## Found and changed

1. **A second finding of another package's check was lost** (medium). `sectionIssues` kept one issue per path and code. Every foreign code of a `checkedBy` part has the code `format` and differs only in `detail`, so of two different foreign codes at one place only the first was told. The brief says that its issues become issues of the pack. `packages/industry-packs/src/sections/issues.ts` now compares `detail` too; the same issue twice is still told once. New test in `test/sections.test.ts`: `checked by: two foreign codes at one place are both told, the same one twice is told once`.

## Read and left as it is

- **Deviation of the builder:** what follows a dotted name no longer decides whether it counts. The brief asks for punctuation only up to the end of the word. The code refuses more than the brief (`example.com,example`), never less, and `docs/DECISIONS.md` has it.
- **Deviation of the builder:** `schemaRules` refuses more than the brief lists (tax names, names further up for numbers, free record keys, defaults). A later section sees it in its own test at once. One effect to know: a record with free keys under a name of money (`prices: z.record(z.string(), startingAmount())`) is named at its key.
- **Small and harmless:** a word such as `-.pdf` counts as a dotted name, because the hyphen is cut off as punctuation while the name is still taken for two labels. It is a false alarm in a text nobody writes.
- The identifier rule for links judges unbroken runs, so a number with separators passes. This is the rule of the brief, and DECISIONS records it.

## Checked

- The whole diff against the brief: interfaces, codes, paths, exports, the accepted-link `WeakSet`, the raw walk after a failed parse, unions, record keys, optional and absent `checkedBy` parts, the double-encoded and percent-encoded link cases. About 80 further values were put through `sectionIssues`, `schemaRules` and `looksLikeAddress` in a throwaway test, which is deleted.
- Changed paths: all are owned by the step, `docs/DECISIONS.md` or build files. No frozen contract file and no file of the "not allowed" list was changed, by the step or by me. No file was copied, so `THIRD_PARTY.md` needs no row.

## Run after the change

All checks of the step in `autobuild/plan.json` exit 0: typecheck, lint, check, the package's tests (456 passed, every label counted), browser bundle, exports, `src/path.ts`, the grep, and the lines in the report and the log. The full `pnpm verify` was not run again, as the brief tells the reviewer; the log of its last run is the builder's, from before this change.
