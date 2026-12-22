STATUS: DONE

# TADBS02: Package, contract file and shared lists

Written: `packages/ads-wire-microsoft` (`package.json`, `tsconfig.json`, `src/{index,wire,constants,note}.ts`,
`test/{wire,imports,browser}.test.ts`), the shared lines in `tools/checks/layout.mjs`, `tools/checks/pins.mjs`,
`.dependency-cruiser.cjs`, `pnpm-workspace.yaml` (`"csv-parse": 7.0.3`), `pnpm-lock.yaml`, and one line in
`docs/DECISIONS.md`.

## Done when

- `pnpm test packages/ads-wire-microsoft`: 3 files, 27 tests passed.
- `node autobuild/checks/tadb-checks.mjs tests wire.test.ts:2 imports.test.ts:20 browser.test.ts:3`: `tadb tests ok`;
  `wire`: `tadb wire ok`; `scope`: `tadb scope ok`.
- `pnpm install --frozen-lockfile` exit 0; `pnpm check:licences`: `licences ok: 809 packages`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`, run once to its end, no earlier complete red run:

Verify: exit 0
Verify time: 1371 s

One run was started on a test file that did not parse and was stopped within a second, before any result; the
file was repaired and the run above is the one that counts.

Rule 14: `csv-parse` 7.0.3 (MIT, npm; new catalog entry), `@noble/hashes`, `fflate`, `libphonenumber-js` (already
in the catalog). The source rules use `tokens` of `tools/checks/lib.mjs` and `parseAst` of Vitest (MIT, installed).
No file was copied.

Deviations:

- `test/imports.test.ts` does not read the source with `tokens` alone. `tokens` knows no regular expressions and takes
  a template as one string, so `s.replace(/"/g, Buffer)` or `${Date.now()}` would pass. `parseAst` first blanks
  regular expressions and template text; `tokens` then reads the words. The same tree decides imports, `Date`,
  `Math` and names in brackets. No tokenizer was written.
- It refuses more than the brief lists: `require()`, `import =`, `randomBytes` (a random value from the allowed
  `@noble/hashes/utils.js`), `performance.now`, names written with an escape, and `Date` or `Math` used in any way
  that could reach the clock or `Math.random` (another name for them, `self.Date`, destructuring).
- Limits of a source check, not caught: a global reached through a computed name held in a variable
  (`self[name]`) or through another name for `self`, and clocks the brief does not name (`Intl.DateTimeFormat().format()`).

Skipped: none.
