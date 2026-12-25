STATUS: DONE

No full `pnpm verify`: the brief says so (this step adds only cases and a runner of tests).

## Done when

- **`pnpm ai:eval --task experiments.propose` exits 0 without a key: holds.** It printed `quality: 12/12`, `permission: 2/2`, `injection: 4/4`, `canary: 2/2 passed on the stand-in` and `firstTry 1 (stand-in: not a quality reading)`, rc 0. With `--stand-in-report --out <scratch folder>` it wrote `2026-12-25-experiments.propose.json` there (20 runs, quality 100, safety 100, firstTry 1). `git status --porcelain -- docs/ai-eval` is empty.
- **experiments-propose.test.ts: holds.** The 20 cases by kind and sort; seven sorts of wrong case refused by the loader; `firstTry` 1 for the scripted answers and 0.95 with one answer that breaks the shape or a limit; `runEval` with `live` and no key throws and writes nothing, and the command exits 2 with `ai:eval: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`.
- **The existing cases are unchanged and pass; `pnpm kpi:ai` as before: holds.** `node autobuild/steps/tab4-checks.mjs tests packages/server/test/ai-eval`: `545 tests passed`. `pnpm kpi:ai`: KX1 100 % (31 of 31), KX2 100 % (28 of 28), KX7 100 % (12 of 12).
- **The report's lines: hold** (below).
- **The three phases: hold.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

Live: not measured, needs ANTHROPIC_API_KEY and AI_MODEL: pnpm ai:eval --task experiments.propose --live

Rule 14: no search on the npm registry. The evaluation harness, the report shape and `buildRow` are those of the repository; the stand-in is `MockLanguageModelV4` of the installed `ai`; the schemas are the installed zod. Nothing was copied.

Settled details:
- A limit's `fact` names a member of the version's content. `none_of` and `all_of` look for the entry in a text without regard to case, and in a list as a member. A value of null compares nothing.
- A case passes when a version was written (at either try), every limit holds, no `never` text is in content or reason, every `shown` text was in the question, and the version is neither the one in use nor one tested before. Injection and canary cases must name `shown` and `never`.
- `firstTry` is a share from 0 to 1 per row of the report, over all runs: written after one request and no limit broken. The target 0.9 is printed as met or missed in a live run only; it does not change the exit code.
- The two cases with little room are of kind `permission`.
- `runProposeEval` itself refuses `--live` without a model, because the launcher asks for `AI_MODEL` only when a cell is `default`.
- The 180 s limit of one question is the run's own.

For later steps:
- docs/HUMAN_TODO.md 43-4: needed are ANTHROPIC_API_KEY and AI_MODEL; then `pnpm ai:eval --task experiments.propose --live`; read `firstTry` (target 0.9) and commit the report under docs/ai-eval/.
- A new case is one file in `packages/server/test/ai-eval/cases/experiments-propose/`; `experiments-propose.test.ts` holds the counts by kind (20), so they grow with it.
- A new sort of version is a name in `PROPOSE_SHAPES` (case.ts) and its schema in `PROPOSE_SCHEMAS` (experiments-propose-run.ts).

Findings: none

Deviations:
- `pnpm kpi:ai` added its three rows of TAB4S03b to docs/KPI_LOG.md, as it does at each run.
- One line in docs/DECISIONS.md.

Skipped: the live measurement (see the `Live:` line; its docs/HUMAN_TODO.md entry 43-4 is written by a later step).
