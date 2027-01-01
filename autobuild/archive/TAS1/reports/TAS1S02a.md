STATUS: DONE

# TAS1S02a · What a run of model steps must be able to do, and the two AI tasks

Built: six options of `runModelSteps` (`stepTimeoutMs`, `toolCallConcurrency`, a `stopWhen` that may be a promise, `onRefusal`, `attempt`, `onCutStep`), the exports `isTimeout` and `fallbackModel`, and the tasks `assistant` and `assistant.permit`.

## Done when

Command for items 1 to 5: `pnpm vitest run packages/server/test/ai/model-steps.test.ts packages/server/test/ai/tasks.test.ts`: `Test Files 2 passed (2)`, `Tests 69 passed (69)`. The names below are the cases' groups in `model-steps.test.ts`.

1. **The time of a step** ("the time of a step", and SDK fact 2): a step over the limit rejects at the limit and `isTimeout` is true; two steps of 900 ms under a limit of 1,000 ms finish; a tool that runs longer ends the run; `timeoutMs` still bounds the whole run beside a limit per step; the fallback run has the limit too. The step limits run on fake timers, so the times are exact; `timeoutMs` (`AbortSignal.timeout`) needs real time.
2. **Concurrency** ("the tools of one step"): with 1 the events are start 1, end 1, start 2, end 2, start 3, end 3; without it all three start first. "a caller that gives none of the new options" watches the real `generateText` and compares the option names passed with the exact list from before, with and without a task; the request carries no signal.
3. **`stopWhen`, `onRefusal`, `attempt`, `onCutStep`**: the second request is sent only after the promise answered. On the live default route with a stubbed `fetch`, `return` asks `primary-model` only and `attempt: 'fallback'` asks `fallback-model` only. `onCutStep` is called once with the prompt of the cut step, tool results included.
4. **The five facts** ("what the installed AI SDK does"): 1a, 1b, 2, 3, 4, 5, one case each.
5. **`isTimeout` is false** for the caller's own abort (`abortSignal` and `signal`, in a request and in the wait before a retry), for `ModelUnavailableError` and for a plain error.
6. **The commands**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full run `.tmp/tas1/verify-TAS1S02a.log`: 2367 test files passed and 34 skipped, 96882 tests passed and 63 skipped (the same skipped numbers as in TAS1S01). No file of the step was changed after it.

Verify: exit 0 in 2042 s

Present callers: `packages/server/test/ai`, `test/inbox/ai`, `test/intake` and `packages/server-admin/test/playbooks.test.ts`: `Test Files 89 passed`, `Tests 3180 passed`; no caller was edited.

## For the steps that use this

- A tool that runs past the limit: the SDK waits for it, the step **does** reach `onStep`, then `stopWhen` is asked, then the run rejects with the time-out. `onCutStep` is not called (the tokens are counted already). If `stopWhen` is true at that moment the run ends well, without an error.
- With `toolCallConcurrency: 1`, tools still queued when the limit passes never start; that step does not reach `onStep`, and `onCutStep` is called.
- `onCutStep` is called for any error during a step, a provider failure and the caller's abort included; ask `isTimeout` to know which.
- The text the model reads of an error thrown in a tool is `Error: <message>`, name included.
- The SDK swallows an error thrown in `onStep` or `onCutStep`.
- A caller's signal that is itself `AbortSignal.timeout` counts as a time-out for `isTimeout`.

Deviations:
- `attempt: 'fallback'` without a fallback model on the route, or without a task, is `ModelUnavailableError('route')` before any request. The brief does not name the case; the default route would otherwise have asked `AI_MODEL`.
- With `stepTimeoutMs` only: a limit that passes in the SDK's wait before a retry is given as a `TimeoutError`, because the SDK throws a bare `AbortError` there that reads like the caller's own abort. It is inferred: an `AbortError` while no signal of the caller is aborted. Without `stepTimeoutMs` the error stays what it was, so `isTimeout` is false for a `timeoutMs` that passes in such a wait (a test holds this).
- `packages/server/src/adapters/index.ts` (not under "Owns") exports the two functions beside `runModelSteps`.
- All three choices about behaviour are in `docs/DECISIONS.md` under `## Final build, track TAS1`.

Skipped: none. No live provider was asked; the brief asks for none.

Rule 14: no search made; the installed `ai` 7.1.1 has it all: `timeout.stepMs`, `toolCallConcurrency`, an asynchronous `stopWhen`, `onStepError`. They are passed on; nothing was copied and no dependency added.

Reuse: `fallbackModel` exported instead of a second check; `StepPrompt` and the kept prompts serve `onCutStep`; the refusal run, `providerFailure` and `callSignal` are unchanged. `endedByTime` of `ai/loop.ts` stays: it compares with that loop's own end time and serves `askModel`.
