STATUS: DONE

Verify: exit 0 in 3902 s

The first full run was green: 114,582 tests passed, 63 skipped, 0 failed, in 2,677 test files (`autobuild/reports/TAB4S03a.verify.json`). No code changed during or after it (tree `46c838d28f472e403efbf61278dcaaff943310f4`).

## Done when

`T` is `packages/server/test/experiments/propose`.

- **ask.test.ts, with a scripted model: holds.** 50 cases:
  - Fits at once; fits at the second try, whose request names the problems as paths and codes.
  - Twice wrong in six pairs, among them an input that misses the tool's schema and one that is no JSON: two requests, never a third.
  - A text without a tool call, and a refusal without a fallback model: one request.
  - With `AI_FALLBACK_MODEL`: a misfit and then a refusal, and a refusal and then a misfit: two requests.
  - An unknown member (with `z.object`, deep in a list, and with `z.strictObject`), a content of 16,385 bytes, U+0000 and both halves of a surrogate pair in a value, a key and the reason: each is a problem. 16,384 bytes fit.
  - In the first and in the second request: errors 400 and 503 (zero for the failed one), no connection, a time limit and an abort (`usage` null). An abort before the first: 0 requests, zeros.
  - Through a stubbed `fetch`: a 200 whose body breaks off and a 200 that is no JSON (`usage` null); 400, 429 and 503 (zero). Each is asked once.
  - A step without usage and two models: `usage` null.
  - A version in use that is too long: `too_long`, 0 requests.
- **Ten earlier tests of four versions of 16 KB each: holds** (prompt.test.ts). At most 32,000 characters, the newest kept with all four versions, also beside the longest facts and a version in use of 14,000 characters.
- **`TAB4 attack 15: …`: holds.** The 20 texts of `answersOf`, each with the block's own closing and opening mark added, as facts, version in use, earlier version and subject. Seven blocks, one pair of marks each, no other angle bracket, and the text stands inside its block only.
- **The planted mark: holds.** It is in no answer, `console` line or error report for the failures above and for misfits. `askProposal` throws in none of them.
- **The type test: holds.** `ask.type-cases.ts` has the call without `route` under `@ts-expect-error`; `pnpm typecheck` fails if that line ever compiles.
- **Two tenants side by side: holds.** Held by one barrier inside `facts` and one in the model; each request and answer has its own tenant's words only.
- **Planted faults.** I took the check out of the tool factory, set `maxRetries` to 1, and counted a 200 as a refusal, one at a time. Each turned the matching cases red (1, 5 and 2), and each was put back.
- **docs/DECISIONS.md: holds.** Four lines: a refused request counts zero and is an assumption; no retry; the new members of `Proposer` with the three tracks; what the 32,000 characters count.
- **The gate's commands:**
  - `tab4-checks.mjs tests --attacks '15' packages/server/test/ai packages/server/test/experiments packages/server/test/ai-eval`: `1363 tests passed, with every story, attack and count asked for`.
  - `tab4-checks.mjs names docs/DECISIONS.md 'TAB5' 'TAB6' 'TWS6' 'madeByStaff'`: `docs/DECISIONS.md has 4 texts`.
  - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

Rule 14: no search on the npm registry. The loop, the tool calls and the reading of answers are the installed AI SDK (`ai`) through `runModelSteps`; the schema the model sees is `z.toJSONSchema` of the installed zod. Reused from the repository: `dataText`/`dataLine`, `canonicalJson`, `unstorableText`, `ExperimentError`, and `checkTest` of `@erp/experiments` for the engine's own rule on content. The pattern of the submit tool is that of `playbooks/generate.ts`. Nothing was copied.

Settled details:
- `earlier` is given newest first, and `EarlierTest.content` holds each version by its letter.
- One earlier test takes at most 4,000 characters, each version an equal share, and a cut says so. Four versions of 16 KB are twice the whole prompt, so the newest could not be kept uncut.
- The 32,000 characters also count the tool's description and schema, because they are paid for too. A schema above 4,000 characters is not shown; the answer is checked all the same.
- `ShownLimit` is `LimitSpec` with `value: FactValue | null` (null: staff have written none). `ShownForecast` is `{ daysFor20, daysFor50 }`, each a number or null.
- Codes of a failure: an HTTP status 429 or from 500, no connection, no route and no key are `unavailable`; other statuses, a broken 200 and unreadable `AI_TASK_OVERRIDES` are `failed`.
- Time running out or an abort between the two requests stops the second one: 1 request, its usage known.
- `spent.model` is the one model that answered, also when a later request was lost; null when none or two did.
- Two versions in one answer: the first that fits counts. A member beside `content` and `reason`, and an empty reason, are problems.
- 20 problems at most go back to the model.
- An answer that ends at the output limit inside its tool call is not run by the SDK. By its source, a call that is complete JSON then ends the question after one request, as `shape`. I read this and did not test it.
- An answer nested 8,000 levels deep makes the SDK itself fail: it ends as `failed`, not as `shape`, without a throw or a third request.

For later steps:
- `@erp/server/experiments` exports `askProposal` and `proposePrompt`, and the types `AskInput`, `AskAnswer`, `EarlierTest`, `ShownForecast`, `ShownLimit`.
- TAB4S03b: without a key `askProposal` answers `unavailable` with 0 requests, so `setMockFixtures` alone does not reach it. Use `modelHooks.languageModel` with `MockLanguageModelV4`; `scripted`, `submits` and `submitsRaw` in `T/support.ts` show how.
- TAB4S03b: `setModelStepListenerForTests` gives each request's prompt, for `firstTry`.
- TAB4S03c: hand `earlier` on newest first. A `StoredForecast` can be passed as `forecast` as it is.
- TAB4S04b: a limit per currency goes in as one `ShownLimit` per currency, with its code such as `price_floor:EUR`.
- TAB4S05d: `askProposal` throws only for a kind without `propose` (`invalid`). It does not report or log; the caller does that with the code.
- TAB5, TAB6, TWS6: `shape` may not fill in, trim or drop anything; a version it changes does not fit. `about` is shown to the model as data.

Findings: none

Deviations:
- Files that "Owns" does not name: `packages/server/src/experiments/propose/ask.type-cases.ts`, because tests are not typechecked here (the way of `tax-provider.type-cases.ts`); and `T/support.ts`, the kind and the scripted model both tests share.
- `packages/server/test/ai/model-callers.test.ts`, the exact list of files that may call a model, got one entry: `ask.ts`, paid by the platform.
- The time limit is passed to `runModelSteps` as an abort signal made in `ask.ts` and not as `timeoutMs`, so that it can be asked before each request.

Skipped: none. Nothing here was asked of a real model; how good its versions are is measured by TAB4S03b, live.
