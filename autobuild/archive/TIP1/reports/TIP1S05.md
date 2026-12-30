STATUS: DONE

# TIP1S05 · The check of a pack, alone

Verify: exit 0
Verify time: 3008 s
Check time: 139 to 171 ms for a good pack at every limit (200 classes with 60 fields each, 400 fields, 2,000 pieces of equipment, 1,048,478 bytes): 139 to 151 ms alone, 161 to 171 ms with `before` and `refs`, five runs each in plain `node` in this container. A pack with 249,000 broken entries: 115 ms.
Rule 14: nothing generic, no search. The rules are this product's own; only the installed `zod` and `fast-check` are used. No file was copied.

Built: `src/check/{index,plain,shape,rules,versions}.ts`; `RESERVED_PREFIXES` and the limits `pathName` and `issues` in `src/lists.ts`; `cutName` in `src/path.ts`; in `src/sections/issues.ts` the walk with a general "what is left out", the list `once` with a limit, and the stop of `sectionIssues`; in `src/sections/helpers.ts` `languageMap` and `shownText` out of `linkName`; export lines; the three test files and the additions to `test/lists.test.ts`; 12 DECISIONS lines.

## Done when

1. **The test files pass, nothing skipped, labels counted.** The step's vitest command: "648 tests passed, every label counted". Found (wanted): `code:` 76 (57), `form:` 6 (5), `where:` 18 (12), `once:` 11 (8), `plain:` 15 (12), `address anywhere:` 10 (7), `refs:` 20 (11), `never throws:` 15 (14), `order:` 1 (1), `limits:` 19 (10), `lists:` 5 (5). The seven codes of TIP1S06 stand in the named constant `CODES_OF_TIP1S06`, which the case "a code of the list without a case fails here" compares with; it is not computed from the cases.
2. **Exports and browser bundle.** The step's two import checks exit 0 (`checkPack`, `packRefs`, `RESERVED_PREFIXES`; `checkPackWith` from `testing.ts`). The esbuild command exits 0 without output. The grep for `RegExp(`, `eval(`, `from '@erp/` and the others finds nothing.
3. **Counted work, never a time.** `plain: the work of a pack four times as large is about four times as much` compares `work.steps` of 200 fields with 50; another case shows that a text of 50 MB is not read. `Check time:` stands above.
4. **docs/DECISIONS.md** has 12 lines `- TIP1S05:`, the first on "never throws".
5. **`pnpm verify` exits 0**, first and only full run, on the final code. Last line of `.tmp/tip1s05-verify.log`: `TIP1S05 verify exit 0`; 2653 test files passed, 34 skipped; 115077 tests passed, 63 skipped (none of this package).

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. Of the step's checks, the three that read this report or the log were not run again after it was written.

Deviations:

- **The cut of long names is not inside `memberPath`.** The brief wants names over 64 characters cut in `src/path.ts` and the tests of TIP1S03 left as they are, but one of those pins `memberPath` for a name of 65 characters uncut. The cut is `cutName` in `src/path.ts`, applied wherever the path of an issue is written, so every answer of `checkPack` and `sectionIssues` has it.
- **zod judges each object by itself**, not the pack as one `z.strictObject`. zod passes a part's issues on as arguments of one call, which can throw a RangeError when there are very many (over 100,000). Lists and records are walked by our own code.
- **`sectionIssues` has an optional fourth argument**, a code it passes over, used for `not_defined` when a list of keys cannot be read. It also answers a read-only list now.
- **Links that were refused are remembered by object and path**, not by path alone, because two long names can be cut to the same path.
- `docs/design/part-48.md` 10.4 writes the signature with a mutable `modules`; the brief's read-only one is built. I looked only at the lines of that file that name `checkPack`, not at the rest.

Known:

- In a section with very many broken entries zod's RangeError can still occur; `sectionIssues` catches it and answers `format` at the section, as TIP1S03 settled.
- Until TIP1S06, `versionIssues` answers `[]`: a plain `before` that is no pack (`null` too) passes without a word.

Skipped: none.

For the chain session: no findings; no red in the full run.
