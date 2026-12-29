# TIMPKS01 · Review

No changes needed.

Verify: exit 0
Verify time: 1454 s

What was checked:

- Types: a script compared the 14 types that design 14.1 and 14.3 give as code with `src/table.ts` and
  `src/types.ts` (comments, white space and separators left out): all equal. `ColumnMatch`, `PlanIssueCode` (19
  codes, 2 of them warnings), `PlanIssue`, `ProposeHints`, `OpenItem`, `ColumnKind` and `Dictionary` were read
  against the design and the brief. `src/index.ts` exports each by name.
- `assertTable`: rule order, indexes, both lengths, sparse rows, and no cell text in a message. Each rule has a test
  that asserts its message.
- `test/imports.test.ts`: the allowed list and the refusals. The two deviations in the builder's report are sound.
- Packages: licences (MIT), versions and release dates of `@date-fns/tz`, `@date-fns/utc` and `leven` with
  `npm view`; no dependencies; no Node module or `process` in their code. A probe confirmed that parsing with
  `@date-fns/tz` picks the second repeated time in Stockholm and the first in New York, and that `@date-fns/utc`
  ignores the process's zone. The planner's 7 µs and 117 µs were not measured again.
- Set-up lines in `layout.mjs`, `pins.mjs`, `.dependency-cruiser.cjs`, the catalog and the lockfile; the lines in
  `docs/DECISIONS.md`. No frozen contract file changed, no file was copied, `packages/intake-files` does not exist.
- Commands: full `pnpm verify` (exit 0; 1,357 test files passed, 26 skipped; 50,179 tests passed, 46 skipped),
  `node tools/verify.mjs --only check`, `pnpm test packages/intake/` (13 passed), `pnpm install --frozen-lockfile`
  and the esbuild bundle: all pass.

Notes for later steps (nothing to repair here):

- TIMPKS05: `leven(a, b, { maxDistance: n })` returns `n` also when the real distance is larger
  (`leven('abc', 'xyz', { maxDistance: 1 })` is 1). To tell "exactly n" from "more than n", pass `n + 1`.
- The comment stripper of the import test does not know regular expression literals: code after a `//` or `/*` inside
  one is not scanned (for `//`, the rest of that line; for `/*`, up to the next `*/`). Low; nothing in `src` has one now.
