STATUS: DONE

`defineAutomation`, `checkContent`, `differences` and `mayAct` are built (`src/define.ts`, `src/content.ts`, `src/limits.ts`, new `src/text.ts` and `src/currencies.ts`). No case file and no frozen file was changed; no case was found wrong.

Done when:

1. `node autobuild/steps/tsi0-checks.mjs tests cases/define.run cases/content.run cases/limits.run define content limits pure surface` -> `Test Files 8 passed (8)`, `Tests 331 passed (331)`, `tsi0 tests ok`.
2. `test/content.test.ts` (fast-check, seed 44103): `fc.anything()` and contents made from the reply definition never make `checkContent` throw and are accepted again unchanged; a forbidden piece of every code at a random place of an allowed text is found. Passed in the run of 1.
3. `test/define.test.ts` (seed 44102: one random fault put into the reply definition of `starts.json` throws) and `test/limits.test.ts` (seed 44104: `mayAct` against a second plain evaluation, for reply and ads). Passed in the run of 1.
4. Times (`pnpm exec vitest run packages/automations/test/{define,content,limits}.test.ts --reporter=verbose`): the slowest `it` took 78 ms. The test of 8,000 times `a`, `1`, space, `{`, `_`, `.` asserts under 200 ms; each took 0 to 2 ms.
5. `node tools/verify.mjs --only typecheck` exit 0; `--only lint` exit 0; `--only check` exit 0 (`check ok`, `verify: ok`). The full `pnpm verify` was not run, as the brief says.

Existing code (rule 14): none searched or added. `src` may import no package (`test/pure.test.ts`), and the ISO 4217 list is written as a constant as the brief asks.

Deviations (all stricter than the rule table; in `docs/DECISIONS.md`):
- The telephone check also counts other dashes and spaces and digits of any script.
- `invisible` also covers `\p{Default_Ignorable_Code_Point}`.
- The currency list leaves out BGN, ANG and CUC (withdrawn).
- A proxy that behaves like a plain object is read like one.
- `mayAct` answers `fact_missing` for a staff limit when the object of staff values is not there at all.
- `defineAutomation` also refuses a value that is both fixed and staff, and unknown kinds.

Skipped: none.
