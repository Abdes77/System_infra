No changes needed.

# TAS1S02a · review

No file of the step was changed. No frozen contract file and no protected path was changed by the step.

## What was checked

- **Present callers send nothing new.** Each new option is spread in only when given. The names passed to `generateText` without them are the old list (a test compares it, with and without a task). `runModelSteps` without a task now also passes `turnSettings(undefined)`, which returns a constant. `limitOf` returns the error untouched without `stepTimeoutMs`. No caller was edited.
- **A timeout never becomes a `ModelUnavailableError`, nor the reverse.** Read in the source of `ai` 7.1.1 and `@ai-sdk/provider-utils` 5.0.88 (retries, fetch errors, body reading): a time limit is rethrown as it is, or is a bare `AbortError` in the wait before a retry, which `limitOf` turns into a `TimeoutError`. Tried with a temporary test (removed) against a local HTTP server through the real Anthropic provider and the real `fetch`. The server gave no answer at all, or a body that stalls after status 200, 400 or 529; before it came 0, 1 or 2 answers of 529, with `maxRetries` 0, 1 and 2. All 20 runs ended by `stepTimeoutMs` and all 20 ended by `timeoutMs` gave a `TimeoutError` with `isTimeout` true; all 20 aborted by the caller gave an `AbortError` with `isTimeout` false. `onCutStep` was called once in each of the 60.
- **The five facts** match `generate-text.ts`, `stop-condition.ts`, `tool-call-concurrency.ts` and the retry code, and each has its case.
- **The tests notice a loss.** With one line of `model.ts` changed at a time (then restored; `git diff` of `packages` is empty), cases of `model-steps.test.ts` fail: without `stepMs` 7, without `toolCallConcurrency` 2, with a promise of `stopWhen` not waited for 1, without `limitOf` 2, without `onRefusal: 'return'` 1.
- **The deviations** are sound: `attempt: 'fallback'` without a fallback model is refused before any request, and the two exports in `adapters/index.ts` are only wiring. The three choices are in `docs/DECISIONS.md`.
- **Reuse:** no second implementation; the limit, the order of the tools and the stop are the SDK's.
- **The tasks:** both rows are as in the brief, at the end of the list.

## Commands

- `pnpm vitest run packages/server/test/ai/model-steps.test.ts packages/server/test/ai/tasks.test.ts`: 2 files, 69 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again (the brief leaves it to the builder). The builder's log ends with `VERIFY-END exit 0 in 2042 s` and its counts are those of the report. The trial changes gave `model.ts` a newer file time than that log; its content is the committed one.

## For the steps that use this (no defect)

- `onCutStep` is also called when the provider refused the request (a 529, for example), where no tokens were spent. TAS1S02e counts by estimate from it, so it should look at the error first.
- A caller's signal that is itself `AbortSignal.timeout` and fires in the wait before a retry gives an `AbortError`, so `isTimeout` is false there, although the comment of `isTimeout` says such a signal counts as a limit. Use `timeoutMs` for limits and the signal for a person's stop.
