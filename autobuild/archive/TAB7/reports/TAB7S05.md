STATUS: DONE

`chooseVersion` (`packages/experiment-rules/src/guard.ts`) and `nextMove` (`src/move.ts`) are exported from `src/index.ts`; `src/binomial.ts` is internal. In the guard every line of the table only names a version; the one check in `chooseVersion` stands behind all of them.

Attempt 2: the gate of attempt 1 failed only on the line for TSI3 in this report. The code and tests of attempt 1 were read against rules sections 8 and 9 and kept unchanged; all commands below were run again in attempt 2.

Done when:
- `node packages/experiment-rules/test/run-cases.mjs guard move`: `guard: 79 of 79`, `move: 97 of 97`, exit 0.
- The same with all seven groups: `lead: 73 of 73`, `verdict: 69 of 69`, `split: 22 of 22`, `forecast: 24 of 24`, `limits: 86 of 86`, `guard: 79 of 79`, `move: 97 of 97`, exit 0.
- `pnpm test packages/experiment-rules`: `Test Files 13 passed (13)`, `Tests 233 passed (233)`, exit 0; with the new guard.test.ts, move.test.ts and binomial.test.ts.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. Typecheck was answered from the turbo cache (42 of 42 cached, no change since). Lint prints 93 warnings and 38 infos over the whole repository, which do not fail it.
- The two lines asked for:

For TSI3: compare harm of @erp/automations with leadOf of @erp/experiment-rules on 1,000 generated totals (same numbers, sign turned).

Wrong cases: none

`packages/automations` does not exist in this tree, so there is no harm.test.ts.

No full `pnpm verify` (rules section 12).

Search (rule 14): none beyond the brief, which settles it: `src` may import only `@erp/ads-signals`, so the binomial tail is own code. `simple-statistics` (installed) is used in its test only.

Deviations: none. Choices where the rules are silent (also in `docs/DECISIONS.md`):
- A chance of refusals counts as "at most 0.001" up to one part in 10^9 above it, so rounding does not decide a chance of exactly 0.001.
- `nextMove` checks the times, `offMs` and the rows of `refusals` in every state and also while switched off, so bad input throws there instead of answering `stay`; only a return code is answered before.
- `nextMove` refuses two rows of one version and code, and a verdict `winner` without a winner.

Skipped: none.
