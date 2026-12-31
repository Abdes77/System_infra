# Review of TIMPU1S01

Two problems in the tests, both fixed. No problem found in `src`.

## Problems found and fixed

1. **Medium, a check that could not fail** (`packages/intake-docs/test/packages.test.ts`). The PDF test proves the folders of `src/assets.ts` by expecting no pdf.js warning, but it watched `console.log`; pdf.js 6.5.438 warns through `console.warn`. With `standard_fonts` pointed at a wrong folder all 24 tests still passed (pdf.js drew with another font). It now watches `console.warn`, and the spy is restored after a failure too. Tried again: a wrong `standard_fonts` and a wrong `cmaps` folder each make the test fail; the folders were put back.
2. **Low, holes in the import scan** (`packages/intake-docs/test/imports.test.ts`), which guards every later step. `import('node:' + name)` and `import.meta.resolve('@erp/' + name)` were not seen as computed, and a string such as `'image/*'` opened a "comment" that hid the imports after it. Both are now refused or seen, with cases for each.

## Checked, nothing to change

- `src/types.ts`, `src/table.ts`, `src/limits.ts` and `src/testing/index.ts` against design 10.1, 14.1 and the brief; all three entries load in plain `node`.
- The shared files have added lines only; `tesseract.js` is neither installed nor locked (only the override); the lines in `docs/DECISIONS.md`; the report's `Existing code:` table.
- No reader, stub, copied file or new screen. No secret, no tenant data.
- `wasm/` and `iccs/` are only checked to exist and hold files: the small PDF of this step does not use them. TIMPU1S09 (drawing) is the place for a picture that needs them.

## Commands run after the last change

- `pnpm test packages/intake-docs`: 3 files, 25 tests passed
- `timpu1-checks.mjs guard`, `tests` and `report` for TIMPU1S01: exit 0
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0

The full `pnpm verify` was not run: the review changed only files in `packages/intake-docs` (gate note). No frozen contract file changed.
