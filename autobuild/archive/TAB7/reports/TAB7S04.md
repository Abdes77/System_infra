STATUS: DONE

`packages/experiment-rules/src/limits.ts` has `checkFacts`, `missingCodes` and `limitsComplete`, exported from `src/index.ts`. `checkFacts` and `missingCodes` both take a staff limit's key and value from the one function `staffLimit`. `test/limits.test.ts` holds the property tests (fast-check, fixed seed) and the doubts the cases do not name; the three names are in `VALUES` of `test/surface.test.ts`.

Done when:
- `node packages/experiment-rules/test/run-cases.mjs limits`: `limits: 86 of 86`, exit 0.
- `pnpm test packages/experiment-rules`: `Test Files 10 passed (10)`, `Tests 191 passed (191)`, limits.test.ts included.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0 (lint's warnings and infos do not fail it; `biome check` on the package reports nothing).
- Wrong cases: none

No full `pnpm verify` (rules section 12).

Search (rule 14): none, as the brief says (platform-specific rules).

Deviations: none. Choices where the rules are silent (also in `docs/DECISIONS.md`): an empty currency text counts as no currency; a limit value that does not fit its `op` refuses; `min`/`max` of a staff value are not checked here.

Skipped: none.
