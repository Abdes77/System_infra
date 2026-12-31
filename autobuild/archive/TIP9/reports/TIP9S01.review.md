No changes needed.

Checked, for step TIP9S01 (`cebd61a0e..c2cf3fd7b`):

- **Types and `UnitsApi`**: read `types.ts`, `api.ts` and `refusal.ts` member by member against design part 48, 10.2, the `saleNet` row of 10.6, D16, D20a to D22, D26 and section 18, and against the brief. All functions are there, as properties with a function type, in the design's order with its answers. `Money`, `FieldValue` and `UnitIssue` have the shapes of `@erp/records` and `@erp/db`. The types the design left open are listed in the report.
- **Rule files**: a script of my own compared the 55 `type` and `function` declarations of the "Interfaces" blocks of S02, S03, S04 and S06 with the source: 0 missing. The constants I compared by eye.
- **`SIDE_FIELDS`, `sidesFor`, `withoutHidden`**: every row of D16's map, the need for both holder fields, absent against `null`, other tables' entries left alone, deep freeze. The tests assert each of these.
- **Registration**: `layout.mjs`, `.dependency-cruiser.cjs` (imports nothing; of the packages only `server` may import it), `packages/server/package.json`, the lock file. No new outside dependency.
- **Tests**: imports, purity, surface and side fields assert real behaviour, with samples that must be refused. `test/types/parts.ts` covers the calls the brief names for parts 49, 50, 53, 54, 55 and 57 and the two required cases that must not compile.
- **Stubs**: the throwing bodies and the empty `UNIT_MOVES` are what the brief orders, and the report lists them by step.
- **Words, copies, frozen files**: a search for the main English words of TIP1's list found none. `mulberry32` is copied from inside this repository, so no `THIRD_PARTY.md` row. No frozen contract file changed.

Ran: `node tools/db/ensure.mjs`, `pnpm vitest run packages/units` (4 files, 114 tests pass), `tsc --noEmit` in `packages/units`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0. The full `pnpm verify` was not repeated, as the brief asks; the step's report has `Verify: exit 0`.
