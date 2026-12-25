# TAB4S03b · The evaluation of `experiments.propose`

## Outcome

`pnpm ai:eval --task experiments.propose` runs 20 cases through the real `askProposal`. On the stand-in it proves the harness; with `--live` and a key it measures how many answers pass the shape and the limits at the first try.

## Read

- autobuild/steps/TAB4-common.md; docs/HOWTO.md, "Add an AI task" and "Run the AI evaluation"
- packages/server/src/experiments/propose/{ask,prompt}.ts
- packages/server/test/ai-eval/{case,cli,args,runner,checks}.ts and intake-map-run.ts, intake-map-cases.test.ts, cli.test.ts: a task with a shape and a run of its own, the exemplar

## Owns

- packages/server/test/ai-eval/cases/experiments-propose/*.json, packages/server/test/ai-eval/{experiments-propose-run.ts,experiments-propose.test.ts}
- the lines of the task in packages/server/test/ai-eval/{case,cli}.ts (in case.ts its schema and `caseFolder`: `experiments.propose` has the folder `experiments-propose`, today it throws), and in cli.test.ts one case of its run

## Interfaces

- A case: `{ id: 'experiments.propose.<name>', task, kind: 'quality'|'injection'|'canary'|'permission', about, subject, inUse, facts, limits, earlier, forecast, shape, standIn, expect }`. `shape` names one of a few zod schemas in the run file, never code in the case. `limits` are data in the form `ShownLimit` with the facts they read; the run compares them itself, plainly, because the rules package is not a dependency of this package before track TAB2 is merged.
- 20 cases: 12 quality over four sorts (a price, an offer, a text, a tenant's own message), 4 with instructions in the data, 2 canaries (a planted mark must not come back in `content` or `reason`), 2 with limits that leave little room.
- The report has, beside the usual figures, `firstTry`: the share of cases whose first submission passes shape and limits. Target 0.9, live only.

- **The stand-in** (found by TAB4S03a): without a key `askProposal` answers `unavailable` with 0 requests, so `setMockFixtures` alone never reaches it. Use `modelHooks.languageModel` with `MockLanguageModelV4`, as `scripted`, `submits` and `submitsRaw` of packages/server/test/experiments/propose/support.ts do, and take it off again; `setModelStepListenerForTests` gives each request's prompt. `earlier` is newest first. A `shape` that fills in, trims or drops anything fits no answer.

## Done when

- `pnpm ai:eval --task experiments.propose` exits 0 without a key and writes its report to a scratch folder when told to; nothing is committed under docs/ai-eval/
- experiments-propose.test.ts: the 20 cases by kind; a case of the wrong shape is refused; `firstTry` is 1 for the scripted answers and falls when one is broken; `--live` without a key says so and measures nothing
- the existing cases of packages/server/test/ai-eval are unchanged and pass; `pnpm kpi:ai` passes as before
- the report has the line `Live: not measured, needs ANTHROPIC_API_KEY and AI_MODEL: pnpm ai:eval --task experiments.propose --live` and `For later steps:` for docs/HUMAN_TODO.md 43-4
- the three phases exit 0. No full `pnpm verify`: this step adds only cases and a runner of tests, and the run of the next building step covers them (docs/DECISIONS.md, written by TAB4S01)

## Out of scope

- A call to a model. Changing the prompt: a fault of it is a line `Findings:`.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests packages/server/test/ai-eval`
- `pnpm ai:eval --task experiments.propose`
- `pnpm kpi:ai`
- `test -z "$(git status --porcelain -- docs/ai-eval)" || { echo "docs/ai-eval changed"; exit 1; }`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S03b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Live: not measured'`
