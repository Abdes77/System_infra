STATUS: DONE

# TPO9S05: Kinds

Built: `packages/posts/src/kinds.ts` (`POST_KINDS`, `checkPostKind`), `packages/posts/test/kinds.test.ts`; both names added to `src/index.ts` and `test/surface.test.ts`; `src/kinds.ts: ['zod']` added to `test/pure.test.ts`; `freeze` of `src/rules/index.ts` is now exported and used again; four lines in `docs/DECISIONS.md`.

## Done when

1. `test/kinds.test.ts` (the eight without a fault and as the table says; each part of each code row with path and code; hostile inputs without an exception; frozen at every depth):
   `pnpm exec vitest run packages/posts` -> `Test Files 11 passed (11)`, `Tests 735 passed (735)`.
2. The gate, all exit 0:
   - `node autobuild/steps/tpo9-checks.mjs step TPO9S05` -> `tpo9 step TPO9S05: ok`
   - `node tools/verify.mjs --only typecheck` -> `verify: ok`
   - `node tools/verify.mjs --only lint` -> `verify: ok`
   - `node tools/verify.mjs --only check` -> `check ok: ... no-crm-code, ...`

Package tests: 2.6 s

No full `pnpm verify`, as the brief says.

Existing code: no search; `zod` (installed) checks the form, the rest are this product's own rules. BCP 47 is one regular expression, as `src` may not use `Intl`.

Deviations: `about` has the value `business` where `docs/design/part-58.md` writes `company` (the type already in the code; rule `no-crm-code`).

Skipped: none.
