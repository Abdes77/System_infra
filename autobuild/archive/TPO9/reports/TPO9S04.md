STATUS: DONE

TPO9S04 "States, and time": `packages/posts/src/target.ts` (nextTarget, postState, NEEDS_YES_HOURS, needsYesMark), `src/time.ts` (msOf, instantOf, isDay; not exported by the entry), four exports added to `src/index.ts` and `test/surface.test.ts`, six lines in `docs/DECISIONS.md`.

Done when:

1. All 221 pairs against a hand-written table, and the searches: `packages/posts/test/target.test.ts` (table by from-state, 31 arrows of 221 pairs, unknown names answer null; every state reached from `waiting`; every state leads to an outcome; from `unsure` no single arrow to `held`, `lapsed`, `sending`, and to `waiting` only `not_sent` and `again`).
2. `postState` for all groups of 1 to 4 states alike in every order and never undefined, a written case for each of the eight lines and each of the eleven answers: same file, passing.
3. Times: `packages/posts/test/time.test.ts` (leap days, 24:00, offsets, missing `Z`, half texts, no text, `instantOf(msOf(x))` is `x`), passing.
   - `npx vitest run packages/posts`: `Test Files 10 passed (10)`, `Tests 636 passed (636)`, 2.34 s.
4. Gate commands, all exit 0:
   - `node autobuild/steps/tpo9-checks.mjs step TPO9S04`: `tpo9 step TPO9S04: ok`
   - `node tools/verify.mjs --only typecheck`: `Tasks: 47 successful, 47 total`, `verify: ok`
   - `node tools/verify.mjs --only lint`: `verify: ok` (`npx biome check packages/posts`: no findings; the warnings of the whole run are not in this package)
   - `node tools/verify.mjs --only check`: `verify: ok`

Package tests: 2 s

No full `pnpm verify`, as the brief says.

Existing code: no search. The tables are product-specific and the UTC parser is small glue; `@erp/posts` takes no further package.

Deviations:
- `instantOf` throws a TypeError for a number that is no instant of the years 0000 to 9999 (NaN, infinite, out of range), so that it never writes a text `msOf` refuses. The brief does not say what happens there.

Skipped: none.
