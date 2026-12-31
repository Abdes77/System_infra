STATUS: DONE

Step TIMPU2S01: the task `intake.extract`, the key `intake.documents` (off, in no plan), the two dependency lines, `types.ts` with `LIMITS`, `names.ts` and their tests.

Verify: exit 0

## Done when

1. `pnpm verify` exits 0.
   `.tmp/timpu2s01-verify.log` (run to its end at 13:51 UTC, after the last change under packages, tools, apps, .dependency-cruiser.cjs and pnpm-lock.yaml):
   `Test Files  1620 passed | 26 skipped (1646)`, `Tests  65217 passed | 48 skipped (65265)`, `verify: ok in 1566.4 s`, `exit 0`.
2. The three new test files pass with the counts.
   Check 1 of the plan (vitest on wiring, names, key-off with `wiring:#5 names:#6 key-off:#1`): `14 tests passed` (5 wiring, 8 names, 1 key-off).
3. `pnpm test packages/api-contract/test/contract.test.ts packages/server/test/ai/tasks.test.ts packages/server/test/knowledge`:
   `Test Files  8 passed (8)`, `Tests  115 passed (115)`.
4. `git diff --numstat packages/server/src/knowledge/model.ts`: `2  2` (the word `export` before `neutral` and before `cut`).
5. `docs/DECISIONS.md` ends with `## Final build, track TIMPU2` and five lines starting `- TIMPU2S01:` (`tail -n 10 docs/DECISIONS.md`).

The other plan checks before the report ones (task in tasks.ts, type-only imports, the two new source files, `tools/verify.mjs --only typecheck`, `lint`, `check`, the decision line) each ended with exit 0.

What exists:
- Adapter (server/src/adapters/model.ts): `askModel({task, system, messages, tools, toolChoice?, output?, route?, abortSignal?, signal?, timeoutMs?, maxRetries?})` gives `{object?, toolCalls, usage, tokens, stop, model}`.
- `stop` is `end | tool_use | max_tokens | refusal`; tests replay with `setMockFixtures([{match, steps}])`; `textModelReady(route, task)` says whether a model can be asked.
- Task `intake.extract`: default model, effort high, 4,000 output tokens; `AI_TASK_OVERRIDES` applies to it.
- `@erp/intake`: `SourceTable`, `Cell`, `assertTable`, `SourceBundle` (no kind `document`: `DocumentBundle` stands in until TIMPU2S08B).
- `@erp/intake-docs`, types only in product code: `ReadDocument` (pages, lines with role, found tables with places), `DocResult`, `DocResume`, `Place`, `Turn`.
- `readDocument(input, runner)` needs a `ReaderRunner` from its caller; the package ships none, and this step adds none.
- Evaluation: `@erp/intake-docs/testing` has `madeUpDocuments()`, `borderDocuments()`, `documentBytes()` and `scoreExtraction(expected, actual, documentText)`; `@erp/ai-evals` is for conversational bots.
- Shared here: `intake/documents/types.ts` (names as in the brief, `LIMITS`, `Limits`) and `names.ts` (`joinSpaces`, `sameName`, `findName`, `cutName`); `neutral` and `cut` are exported.
- The code does not differ from the brief.

Code reuse (rules 14 and 15): no package search, the step is platform wiring and small glue. `neutral` and `cut` of knowledge/model.ts are reused, not copied. Nothing was copied from elsewhere.

UI left out: none.

Deviations:
- `types.ts` also re-exports, as types, `DocLine`, `FoundTable`, `Place`, `SourceTable` and `Turn`, so the next steps have one place to import them from.
- `packages/server/test/ai/tasks.test.ts` got, besides the list of tasks, one case for the settings of `intake.extract`.

Verify notes: none. The session was cut off by an API error after the verify run had ended; no verify or vitest process was left, and no file was newer than the log, so it was not run again (as the brief says).

Skipped: none.
