STATUS: DONE

# TEVL2S01: own-key lookups, and the bot's input and output tokens

## Done when

1. Full verify exited 0: `pnpm verify` (detached, common file section 1, log `.tmp/tevl2-verify-TEVL2S01.log`), last line `exit 0 in 1488 s`. Run on the final code; afterwards only this report and one line of `docs/DECISIONS.md` were written. Also before it: `pnpm typecheck` 0, `pnpm lint` 0, `pnpm check` 0.
2. `own-keys.test.ts`: passes (27 tests, 9 per id `constructor`, `toString`, `__proto__`), as part of `pnpm test packages/ai-evals` (18 files, 216 tests passed).
3. Each case fails without its repair:
   - With the original `src` files put back (from `git show HEAD:`, then restored), every case of `own-keys.test.ts` failed, 27 of 27 (`(groups[name] ?? []) is not iterable`, `(cues[key] ?? []) is not iterable`, `NaN` means, inherited functions as scores, a missing fact counted as recorded).
   - Some cases crashed there on an earlier repair, so two repairs were also reverted alone: the truth read in `standInMove` (the three truth cases failed) and `recordOf` back to `z.record` (the `__proto__` run-file and baseline cases failed). 5 failed, 22 passed; 27 passed after restoring.
4. A bot that reports `usage`: `test/conversation.test.ts` "the tokens the bot reports" (sums with and without cache figures; tokens only gives `{tokens, input: 0, output: 0}`, strict equality) and `test/files.test.ts` "keeps the bot's input, output and cache figures" (row `usage.bot` holds the sums; run file and transcripts file read back unchanged).
5. No existing case changed: the diffs of `conversation.test.ts` and `files.test.ts` only add lines.

## Indexed reads by an id in `src/**`

| Place | Result |
| --- | --- |
| `run/summary.ts` `group()` | repaired (Map, `fromEntries`) |
| `run/summary.ts` `aggregateScenarios`, `summarizeRun` criterion reads | repaired |
| `run/summary.ts` `errorCounts[error.class]` | safe: closed union `FailureClass` |
| `simulate/stand-in-customer.ts` `cues[key]`, `hints.truth[key]` | repaired |
| `scenarios/oracle.ts` `factsFromTruth` | repaired (`fromEntries`, so `__proto__` stays) |
| `scenarios/oracle.ts` `{ ...full, [signal]: true }` | safe: a computed key defines an own property |
| `grade/checks.ts` `facts_captured` | repaired |
| `grade/checks.ts` `numberSetting`, `textsSetting` | safe: the number and array type tests reject anything inherited |
| `grade/judge.ts` `settleAnswer` `answer.criteria[...]` | repaired; `byRule` is a Map |
| `grade/score.ts` `judge.criteria[...]`, `scores[...]` reads and writes | repaired (built in a Map) |
| `run/runner.ts` `verdict.criteria[id]` | safe: `settleAnswer` gives every rubric id as an own key |
| `run/runner.ts` `transcript.facts[key]` | safe: the key comes from `Object.keys` of the same object |
| `run/baseline.ts` `pairs` scores, `summary.criteria`, the comparison's `criteria[id] =` | repaired; `savedOf` was already safe and now uses the helper |
| `calibration/calibrate.ts` `verdict.criteria[finding.criterion]` | repaired |
| `report/html.ts` summary, comparison, row and judge reads by criterion | repaired; `icon[kind]` safe (literal union) |
| `report/markdown.ts` summary and comparison reads | repaired |
| `testing/rows.ts` `criterion.id in given` | repaired |
| `testing/verdicts.ts` `spec.scores?.[id]` | repaired |
| `run/files.ts` and `run/baseline.ts` Zod `z.record` on reading back | repaired (not an indexed read: it dropped a `__proto__` key) |

The helper `own` and `recordOf` are in `packages/ai-evals/src/own.ts`, not exported by the package.

## Part B

`BotReply.usage` (`src/ports.ts`), optional `cacheRead` / `cacheWrite` on `Usage`, `usageOf` and `addUsage` (`src/simulate/transcript.ts`), the conversation driver, and `usageSchema` (`src/run/files.ts`). The cache fields appear only when a turn reported them.

Existing code: no search; this is small glue inside the package, no dependency added.

Deviations: a criterion named `__proto__` works in summaries, grading, comparison and reports, but the judge's answer schema and the baseline file's per-criterion `z.object` still drop it. `defineRubric` refuses that id, so only a hand-built rubric could reach this (line in `docs/DECISIONS.md`).

Skipped: none.

UI deferred: none (no screen in this step).

Verify: exit 0 in 1488 s
