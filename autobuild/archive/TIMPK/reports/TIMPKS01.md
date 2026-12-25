STATUS: DONE

# TIMPKS01 · Package skeleton, the chosen packages, the types and the table shape

`packages/intake` (`@erp/intake`) exists with `package.json`, `tsconfig.json`, `src/index.ts`, `src/types.ts`,
`src/table.ts` (with `assertTable`), `test/imports.test.ts` and `test/table.test.ts`. It is listed in
`tools/checks/layout.mjs` and `.dependency-cruiser.cjs`; the new packages are in the catalog and in `allowedMajor`
of `tools/checks/pins.mjs`; the decisions are in `docs/DECISIONS.md` under `## Final build, track TIMPK`.

Verify: exit 0
Verify time: 1371 s

Verify notes: the first full run ended with exit 1 at `pnpm test` (5 failed, 50,174 passed). All 5 were
"Test timed out in 5000ms" in two files outside this step:
`packages/server/test/auth/signin-password.test.ts` (4) and
`packages/server/test/request-path/request-path.test.ts` (1). Run alone, both passed (37 of 37). The second full
run passed (1,357 files passed, 26 skipped; 50,179 tests passed, 46 skipped). No test, limit or timeout was changed.

## Done when

- `pnpm verify` exits 0: run in the background to its end; last lines `verify: ok in 1370.7 s`, `exit 0`.
- `node tools/verify.mjs --only check`: exit 0, `check ok: layout, pins, licences, imports, ... ai-tasks, selftest`.
- `pnpm install --frozen-lockfile`: exit 0.
- `pnpm test packages/intake/`: `Test Files 2 passed (2)`, `Tests 13 passed (13)`. `table.test.ts` has a good
  table, one test per broken rule (empty name, repeated name, row length, cell type) and one for their order.
- `pnpm exec esbuild packages/intake/src/index.ts --bundle --platform=browser --format=esm --outfile=.tmp/intake.js`:
  exit 0.
- The step's other checks (typecheck, lint, the file list, no `packages/intake-files`, the DECISIONS heading):
  exit 0 each.
- The `Used:` table, the `Rule 14:` line and the `For the chain session:` line are below.

Used:

| Need | Code or package used | Version | Licence | Why |
| --- | --- | --- | --- | --- |
| minor units, ISO codes, zone names, half away from zero | `@erp/money`: `currencyDigits`, `isCurrency`, `isTimeZone`, `roundHalfAway` | workspace | workspace | already there |
| phones | `libphonenumber-js`, with the calls of `normalizePhoneKey` | 1.13.17 (catalog) | MIT | already there |
| dates by pattern | `date-fns` | 4.4.0 (catalog) | MIT | already there |
| parsing without the process's zone | `@date-fns/utc` | 2.1.1 (new) | MIT | 7 µs a parse against 117 µs with `@date-fns/tz` as context (planner's measurement, not repeated) |
| offset of a zone | `@date-fns/tz`, only `tzOffset` | 1.5.0 (new) | MIT | its parsing picks repeated times inconsistently between zones (planner's finding), so it does not parse |
| likeness of two strings | `leven` | 4.1.0 (new) | MIT | maintained, ESM, `maxDistance`; `fastest-levenshtein` 1.0.16 last released in 2022 |
| SHA-256 | `@noble/hashes` | 2.4.0 (catalog) | MIT | already there |
| the plan's format | `zod` | 4.6.7 (catalog) | MIT | already there |
| seeded generators in tests | `mulberry32` of `packages/tax/test/calc-generate.ts` | workspace | workspace | not needed by this step; the function is not exported there |
| headers' meaning, column kinds, the plan, applying it | none found by the planner; this track writes it | - | - | - |

Rule 14: searched the installed packages and the catalog, then the npm registry with `npm view` (version, licence,
dates) for `date-fns`, `@date-fns/utc`, `@date-fns/tz`, `leven` and `fastest-levenshtein`. The planner's choices all
held, and each new version was published more than 14 days ago. No file was copied. `pnpm check:licences`:
`licences ok: 810 packages`.

For the chain session: `tools/checks/pins.mjs` got added lines although difference 2 of `autobuild/CHAIN_D.md` does
not name it (`@date-fns/tz`, `@date-fns/utc`, `leven`), and track TIMPR probably adds lines there too; keep both
sides in a merge.

Deviations:
- The import test allows `@noble/hashes` by its entries `sha2.js` and `utils.js` (how the workspace imports it),
  not by the bare name; every other package by its root only (`docs/DECISIONS.md`).
- The import test is stricter than the brief in one point: it also refuses a dynamic `import()` whose argument is
  not a plain string.

Skipped: none.

Note for later steps: the import test reads `src` for the words `process`, `Buffer`, `require` and `__dirname`
everywhere outside comments, string literals included, as the brief words it.

UI deferred: none (this step has no screen).
