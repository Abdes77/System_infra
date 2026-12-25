# TAB7S05 · Guard and next move

## Outcome

`chooseVersion` decides for one act which version is given out and in which version the unit counts; `nextMove` decides what the tick does with an open test. Together they are the guard
that lets tests run without staff: whatever is unknown, late, dropped or refused ends at the old version, and only a clean winner in the right mode is applied.

## Read

- autobuild/steps/TAB7-rules.md: sections 1 (`MoveInput`), and 8 to 13
- packages/experiment-rules/src/contract.ts, src/constants.ts, src/index.ts, test/surface.test.ts, test/cases-run.ts

## Owns

- packages/experiment-rules/src/guard.ts, src/move.ts, src/binomial.ts, their exports in src/index.ts (not those of binomial.ts)
- packages/experiment-rules/test/guard.test.ts, move.test.ts, binomial.test.ts, the list `VALUES` of test/surface.test.ts, disputed.json (rules section 13); harm.test.ts only as said below
- docs/DECISIONS.md: `- TAB7S05: …` lines under `## Final build, track TAB7`

## Do not change

- packages/experiment-rules/test/cases/, test/reference.ts, test/cases-run.ts, test/run-cases.mjs, test/cases.test.ts: the specification from S02b. A case that is
  wrong by the rules file goes into `disputed.json`, as rules section 13 says.
- src/lead.ts, verdict.ts, rates.ts, split.ts, forecast.ts, limits.ts.

## Interfaces

- `chooseVersion(input: GuardInput): GuardAnswer`, `nextMove(input: MoveInput): Move`.
- Write the guard so that the check stands in one place that every line passes, not once per line: a line added later must not be able to skip it.
- `binomial.ts`: P(Binomial(N, p) ≥ k), exact, also for N of a million and p near 0 or 1 (sum in logarithms, no overflow, no loss for a tail of 1e-300). Tested against the
  examples of rules section 9 and `simple-statistics`. Rule 14: a known algorithm, but `src` may import only `@erp/ads-signals`, so it is own code; copy nothing.
- Tests beside the cases, with `fast-check` (fixed seed, at least 10,000 inputs each):
  - guard: never gives a version in `dropped` (generated lists never hold `a`), never one whose `check` refuses; paused, off or returning gives `a` or `none` and never calls `draw`; `check` is called for the version given in every
    answer but `none`; at most two calls; `counts` is the drawn version whenever `draw` answered one; a time that cannot be read pauses.
  - next move: `apply` only from `running` with a winner, `ai_applies`, `limitsComplete` and not `leadsDiffer`; from `waits` only `stay`, `declined` or `return`; `off` gives only `stay` or `return`; a return code always
    gives `return`, also with times or figures that cannot be read; never `drop` or `apply` for a key in `dropped`; when each `drop` is added to `dropped` and asked again, it ends with another answer; changing `mode` never changes the answer in `waits` or `watching`.
- If `packages/automations` exists in this tree: `test/harm.test.ts` compares its `harm` with `leadOf` on 1,000 generated totals (same numbers, sign turned). If not, the report has the line
  `For TSI3: compare harm of @erp/automations with leadOf of @erp/experiment-rules on 1,000 generated totals (same numbers, sign turned).`

## Done when

- `node packages/experiment-rules/test/run-cases.mjs guard move` exits 0, and so does the command with all seven groups
- `pnpm test packages/experiment-rules` passes, with the three new test files
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the line `For TSI3:` or names harm.test.ts, and a line `Wrong cases:` (or "none")

## Out of scope

- The draw (TAB1), storing touches and moving a test (TAB3), histories (S06b). This step is reviewed with S07.
