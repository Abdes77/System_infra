# TEVL2S01 · `@erp/ai-evals`: own-key lookups everywhere, and the bot's input and output tokens

## Outcome

Two repairs of the evaluation library that the inbox's evaluation needs. No step after this one
changes `packages/ai-evals`.

**A. Own keys only** (`autobuild/SPEC.md`, "From TEVL's close"). An id chosen by a caller (suite,
persona, profile, scenario, fact, criterion) that happens to be the name of a property of
`Object.prototype` must behave like any other id. Found by running the code:

| Where | Today with the id `constructor` (or `__proto__`, `toString`) |
| --- | --- |
| `src/run/summary.ts`, `group()` | throws `(groups[name] ?? []) is not iterable`, so `summarizeRun` and `runSuite` crash |
| `src/run/summary.ts`, `aggregateScenarios` (`row.grade.scores[criterion.id]`) and the same read in `summarizeRun` | an inherited function counts as a score, the mean is `NaN` |
| `src/simulate/stand-in-customer.ts`, `asksFor` (`cues[key]`) | throws `(cues[key] ?? []) is not iterable` |
| `src/simulate/stand-in-customer.ts`, `standInMove` (`hints.truth[key]`) | the customer writes the source text of a function |
| `src/scenarios/oracle.ts`, `factsFromTruth` (`truth[key]`, `facts[key] = value`) | an inherited function becomes a fact; `__proto__` is lost |
| `src/grade/checks.ts`, `facts_captured` (`transcript.facts[key]`) | an unrecorded fact counts as recorded |

Repair these with `Map` or `Object.hasOwn` (as `savedOf` in `src/run/baseline.ts` and
`placeholderPlaybook` in `packages/server/src/inbox/ai/prompt/placeholder-playbooks.ts` do), and
build result objects so that `__proto__` stays an own key (`Object.fromEntries` does). Then go
through every other indexed read by an id in `src/**`
(`grep -rnE '\[(id|key|name|criterion\.id|finding\.criterion|[a-z.]+Id)\]' packages/ai-evals/src`):
`run/runner.ts`, `run/baseline.ts` (`pairs`, `summary.criteria`), `grade/judge.ts`, `grade/score.ts`,
`grade/checks.ts` (`numberSetting`, `textsSetting`), `calibration/calibrate.ts`, `report/html.ts`,
`report/markdown.ts`, `testing/rows.ts`. Repair each that can read an inherited property; the report
lists each place with "repaired" or why it is safe. One small internal helper is fine; it is not exported.

**B. Input and output tokens of the bot.** `BotReply` (`src/ports.ts`) gains an optional
`usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number }`, and `Usage`
(`src/simulate/transcript.ts`) optional `cacheRead?` and `cacheWrite?`. The conversation driver
passes `reply.usage` with `reply.tokens` to `usageOf`; `addUsage` adds the cache figures. The two
cache fields are present in a `Usage` only when some turn reported them, so every existing result,
file and test stays exactly as it is; `usageSchema` in `src/run/files.ts` accepts them as optional
and keeps them on reading back. Reason: the inbox's report states tokens and list price as T13C's does.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it: the gate, the full verify, the track's rules)
- `packages/ai-evals/src/run/summary.ts`, `src/simulate/{stand-in-customer,transcript,conversation}.ts`,
  `src/scenarios/oracle.ts`, `src/grade/checks.ts`, `src/ports.ts`; `src/run/files.ts` lines 200-260
- `packages/ai-evals/test/imports.test.ts` lines 1-60 (what `src` may import; the first line every test needs)

## Owns

- `packages/ai-evals/src/**`; `packages/ai-evals/test/own-keys.test.ts` (new); cases added to
  `test/conversation.test.ts` and `test/files.test.ts` for part B

## Do not change

- Existing cases of `packages/ai-evals/test/**` (they keep passing as they are); `packages/server/**`;
  every path under `protect` (frozen files, checks, `e2e/`).

## Interfaces

- Provides `BotReply.usage` to TEVL2S02 and the row's `usage.bot` with input, output and cache figures to TEVL2S05.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/ai-evals/test/own-keys.test.ts` passes: for each of `constructor`, `toString` and `__proto__`, a
  suite, a persona and a profile of that name are grouped as such by `summarizeRun`; a scenario so
  named plays through `runSuite` with the stand-ins; a cue, a truth key, a fact and a criterion so
  named behave as any other (a missing one is missing)
- each case of `own-keys.test.ts` fails without its repair (say in the report how you saw it)
- a bot that reports `usage` gives rows whose `usage.bot` holds the sums; one that reports only
  `tokens` gives exactly the row of today; a run file with the cache figures reads back unchanged
- `pnpm test packages/ai-evals` passes with no existing case changed

## Out of scope

- Anything of the inbox (TEVL2S02 on); new checks or rubrics in the package.

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.
