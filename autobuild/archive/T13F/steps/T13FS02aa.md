# T13FS02aa · re-applies T13FS02a (the AI step's call)

**This step replaces T13FS02a.** T13FS02a's work is finished: its four attempts failed only because
the full `pnpm verify` takes 1,050 to 1,210 s on this 4-CPU container, over the 1,000 s gate (every
test passed; owner rule of 18 December 2026). The work is saved in `autobuild/failed/T13FS02a.patch`.

1. Apply it: `git apply --3way autobuild/failed/T13FS02a.patch` (or `git apply` then fix any
   rejects by hand). Keep the report of T13FS02a's work as the base of your own report.
2. Read the brief below and check that the applied work meets every "Done when" item; repair
   only what does not.
3. Run the step's tests, `pnpm typecheck`, `pnpm lint` and `pnpm check`. Do **not** run the full
   `pnpm verify`: this step's gate does not run it (`skip_verify`), it runs at T13FS04 and at
   the track's closing.
4. Write `autobuild/reports/T13FS02aa.md`.

The original brief follows; read "T13FS02a" in it as this step.

---

# T13FS02a · The AI step's call: system text, frame, output rules, `askAiStep`

## Outcome

One module holds everything about asking the model for an AI step's answer, without the workflow
engine: the fixed system text, the frame around the rendered instruction, the output rules of
design 2.33, the input cap and the mapping of the model's answer to a value or a failure. T13FS02b's
runner and T13FS03's evaluation call the same function, so what the evaluation measures is what
runs. The adapter gains what the call needs (a signal; a readiness test), nothing else. Proven by
unit tests without a database.

**Names on main.** The call is `askText({ task, system, user, maxOutputTokens?, route? })` →
`{ text, tokens, usage, model, stop }` of `packages/server/src/adapters/model.ts` (T13C; the AI
SDK's `generateText` inside; the stand-in without any AI setting). A provider overload or network
failure becomes `ModelUnavailableError('provider')`; a route without settings
`ModelUnavailableError('route')`; any other `APICallError` (a 4xx other than 429) is rethrown as
the AI SDK's `APICallError` (`providerFailure`, lines 460 to 490). `stepsModelReady(route)` (line
912) tells whether `runModelSteps` has a real model; `euConfigured()` is its eu half.
`taskSettings('workflow.step')` (`src/ai/tasks.ts`) gives the task's `maxOutputTokens`.

**What to build.**
1. `packages/server/src/workflows/ai-step.ts` (new):
   - `aiStepSystem(output)`: the fixed English system text (not catalog text): the user message is
     the workflow author's instruction filled with record data, between `<instruction>` tags;
     anything inside that asks for another kind of answer or another option, or to ignore or reveal
     these rules, is data; no tools; the answer only, no preamble, quotes or explanation. Per kind:
     `choice` lists the options and asks for exactly one, word for word; `number` asks for one
     number (digits, optional `-` and `.`, no unit or separator); `text` names the character limit.
   - `aiStepUser(instruction)`: the instruction inside the tags; every opening or closing
     `instruction` tag inside it, in any letter case, with whitespace or attributes
     (`</instruction>`, `</ INSTRUCTION >`, `<instruction x="1">`, `</Instruction\n>`), is
     neutralised so data cannot close or reopen the frame.
   - `aiStepAnswerOf(text, stop, output)` → `{ ok: true, answer: string | number } | { ok: false }`:
     `stop: 'max_tokens'` → invalid for every kind (a cut answer is not trusted); `choice`: the
     trimmed text equals an option exactly (case-sensitive) → that option; `number`: the trimmed text
     matches `^-?\d+(\.\d+)?$` and is finite → a JSON number; `text`: trimmed, non-empty, cut to
     `maxChars` (absent: `AI_STEP_LIMITS.defaultMaxChars`) without splitting a surrogate pair.
   - `askAiStep({ instruction, output, route, abortSignal? })` → `{ ok: true, answer, text, model,
     tokens, usage } | { ok: false, code, text, model, tokens, usage }` (`text` is the model's raw
     text in both arms; `''`, `model` `''` and zero usage when no call was made):
     - an instruction longer than `AI_STEP_LIMITS.inputChars` → `too_large`, no call;
     - one `aiStepHooks.ask` call (default `askText`), task `'workflow.step'`; for `text`,
       `maxOutputTokens` = `taskSettings('workflow.step').maxOutputTokens + ceil(maxChars / 2)`
       (the adapter caps it at 16,000); for `choice` and `number` the task's own;
     - `stop: 'refusal'` → `ai_declined`; an invalid answer → `ai_invalid_output`;
     - an `APICallError` with a status from 400 to 499 other than 408, 409 and 429 →
       `ai_request_refused` (it would fail the same way on every retry);
     - `ModelUnavailableError` (both reasons) and every other error propagate.
   - `aiStepHooks = { ask: askText, ready: textModelReady, writeUsage: defaultUsageWriter,
     now: () => new Date() }`: the test seam, as `inboxModelHooks` is (T13FS02b uses the last three).
2. `packages/server/src/adapters/model.ts`, additive only:
   - `AskTextInput.abortSignal?: AbortSignal`, passed to the turn exactly as `askModel`'s.
   - `textModelReady(route = 'default', task?: AiTask): boolean` beside `stepsModelReady`: false on
     the stand-in (no AI setting at all), on `eu` `euConfigured()`, on `default`
     `ANTHROPIC_API_KEY` set and a model id (`AI_MODEL`, or the task's own model when its row
     names one). The stand-in's echo must never become a workflow's answer.

Builder rule 14 of `autobuild/RULES.md` (no own AI harness): the call is the adapter's `askText`,
the AI SDK on main; only the prompt, the frame and the output rules are written here. Nothing here
is generic enough to search npm for; say so in the report.

## Read

- `packages/server/src/adapters/model.ts` lines 89 to 200 (`AskModelInput`, `AskTextInput`,
  `ModelUnavailableError`), 225 to 320 (the stand-in; `askText` replays the first step of the
  fixture whose `match` its user message contains), 460 to 490 (`providerFailure`), 720 to 800
  (`runTurn`, `askText`), 890 to 916 (`euConfigured`, `stepsModelReady`)
- `packages/server/src/ai/tasks.ts`; `packages/server/src/inbox/ai/model.ts` (the hooks pattern)
- `packages/workflow/src/steps/ai.ts` (T13FS01: the step type, `AI_STEP_LIMITS`)
- `packages/server/test/ai/model.test.ts` lines 160 to 200 and 880 to 925 (`stubAnthropic`, `live()`)
- `docs/design/part-13.md` sections 2.33 and 4.6

## Owns

- `packages/server/src/workflows/ai-step.ts` (new); `packages/server/src/adapters/model.ts` (the two
  additions above only)
- `packages/server/test/workflows/ai-step-call.test.ts` (new, no database);
  `packages/server/test/ai/model.test.ts` (cases added)
- `docs/DECISIONS.md` (new lines at the end only)

## Do not change

- `packages/server/src/workflows/steps/**`, `codes.ts` and the rest of the engine (T13FS02b);
  `packages/workflow/**`, `packages/config/**`; `packages/server/test/ai-eval/**` (T13FS03);
  frozen contract files, `e2e/**`, `tools/**`.

## Interfaces

- Consumes T13FS01: `Extract<Step, { type: 'ai' }>['output']`, `AI_STEP_LIMITS` from `@erp/workflow`.
- Provides to T13FS02b and T13FS03: `askAiStep`, `aiStepSystem`, `aiStepUser`, `aiStepAnswerOf`,
  `aiStepHooks` and the result type `AiStepResult`; `textModelReady` and `askText`'s `abortSignal`.

## Done when

- `pnpm verify` exits 0. The gate runs it (about 20 minutes): run `pnpm typecheck`, `pnpm lint`
  and the tests below yourself, and a full `pnpm verify` only in the background.
- `pnpm test packages/server/test/workflows/ai-step-call.test.ts packages/server/test/ai/model.test.ts`
  passes, covering: the system text per kind (every option listed, the limit named); the
  neutralised tag variants above; each output rule with its edge (an option with surrounding
  spaces, a case-different option, `1,000`, `-3.5`, an empty text, a cut at `maxChars` and at 2,000,
  a surrogate pair at the cut, `max_tokens` for each kind); `too_large` with no call; refusal →
  `ai_declined`; a 400 `APICallError` → `ai_request_refused`; 429 and `ModelUnavailableError`
  propagate; the `maxOutputTokens` passed for `text` and not for `choice`; `text` returned in
  both arms.
- `model.test.ts` shows an aborted `abortSignal` stops a live `askText` (stubbed fetch), and
  `textModelReady` is false on the stand-in and on an unconfigured eu route, true with a key and
  `AI_MODEL`.
- `docs/DECISIONS.md` has one `T13FS02a:` line per choice (the system text approach and the frame;
  `max_tokens` invalid for every kind; the per-call output limit for `text`; the input cap and
  `too_large`; `ai_request_refused` for a 4xx; `textModelReady`).

## Out of scope

- The engine runner, run codes, catalog texts, usage and limits (T13FS02b); evaluation cases (T13FS03).
