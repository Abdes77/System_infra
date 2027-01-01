STATUS: DONE

# TAS1S02e · One call of a turn

Verify: exit 0 in 2468 s

This was the second full run (`.tmp/tas1/verify-TAS1S02e.log`: `Test Files 2626 passed | 34 skipped`, `Tests 114361 passed | 63 skipped`; this step adds no skip). The first ended with one red test, `test/ai/model-callers.test.ts`, caused by this step; see Deviations.

## Done when

All cases are in `packages/server/test/assistant/turns.test.ts` (56 tests) unless another file is named. Command: `npx vitest run packages/server/test/assistant/turns.test.ts packages/server/test/assistant/turn-tools.test.ts`: `Test Files 2 passed (2)`, `Tests 96 passed (96)`. The AI SDK's own loop runs with a scripted model against the real table. The timers of the step limit and of `AbortSignal.timeout` run on a scripted clock, so the limits themselves cut the steps.

- **Scripted model and clock**: "after three reads: one write for them, and the last step is in `last` alone"; "starts no step from second 13 on, neither the first nor a further one"; "cuts a step of 21 seconds at 20: slow once, then the turn is stopped"; "cuts everything at second 25, whatever the step still had"; "forgets a slow step after a finished one, also when the call is killed after its write"; "does not call a step slow that had 12 seconds"; "measures the time of the step that was cut, not of the first one".
- **Tokens of a step without an end**: the cut by `stepTimeoutMs` in "cuts a step of 21 seconds", by `timeoutMs` in "cuts everything at second 25", by a cancel in "are estimated once when our own end cut it, though nothing is written"; "are none when the provider answered %i" (429, 529, 400; `cut_steps` unchanged); "are counted when the connection broke, and the steps before it only once". Each cut by a limit is asserted to be `slow` or `time`.
- **Lost lease, cancel, `off`, busy**: three tables of four: "%s, found in a tool", "%s, between tool and step", "%s, before the first step". Each checks the number of requests. For lost and cancelled the stored row or the audit trail is compared, so nothing was written after it.
- **429 with `retry-after: 30`; provider down; no route; prompt too long; 150,000 tokens**: "that is overloaded leaves the turn working after one request"; "that is down (%s): thrown on, the lease given back" (500 and no status); "that has no route: failed, without a request"; "that refuses a prompt as too long in step %i" (1 and 3; reported once, neither the text nor the prompt in the report); "tokens: the next request is counted before it is sent" (150,000 used, a result of 60,000 bytes behind 44,980 input tokens).
- **Declined**: with an empty turn, after a tool, twice, without a fallback model; "then slow: the turn remembers both, and the fallback model answers"; "between two slow steps does not make them one: the turn is stopped"; and no fallback request after a stop, a cancel or second 13. **Limits**: each of the four before a request, one after a step with and without a text, the twelfth step. **No price**, **`max_tokens`**: one case each.
- **Thirty calls**: "thirty calls run one after the other, the 31st is refused, and the answer is `done`"; "counts the calls that the SDK answered itself, never past the thirty".
- **No transaction while the model runs**: the scripted model asserts `tenantWorkInUse(tenant) === 0` at every request of the file (the places that open transactions hold).
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Do the tests see a fault?** I broke the code in 22 places, one at a time. 18 were found; for the other 4 (the signal not passed, the time of a later step, the count of answered calls per step, a read run again after thirty calls) I added or sharpened a test and repeated them: found.

## Repairs in earlier files

- `turns/tools.ts`: `ToolRun` has `deps` (asked for) and `given` (calls answered and bytes of their results, needed to count the calls the SDK answered itself and to measure the next request); the refusal `limit_calls`; `reasonOf` and `countedCalls` exported; a write held up by a restore ends a run as `busy`. `readAgain` also takes `deps`, and what it runs is no call of the turn.
- `turns/store.ts`: `ownTurn` reads the row by the rule of `lockTurn`, without a lock; both use one function.
- `turn-tools.test.ts`: the new members, and one case for `readAgain` after thirty calls.

Deviations:

- **`packages/server/test/ai/model-callers.test.ts` changed** (outside "Owns"). It lists every file that asks a model and who asks the month's AI allowance first. `call.ts` is a new one, but the procedures that will ask (`assistant.send`, `assistant.continue`) come with TAS1S04. The new entry kind `nobody` checks that no other source names `runCall`; I tried it with a file that does, and it turned red. **TAS1S04 must change the entry to `request` with its two procedures.**
- **`packages/server/src/workflows/ai-step.ts`**: `refusedRequest` is exported and used here instead of a second copy of the rule.
- **`retryAfterMs` of a busy provider is always 10,000**: `ModelUnavailableError` does not carry the header, and `adapters/model.ts` is frozen for this step.
- **The estimate of the next request** takes what the model wrote from the provider's count of output tokens, not from bytes, because that count holds its thinking.
- **A declined step does not reset `cut_steps`**: "any finished step sets it back to 0" and the case "slow, declined, slow: `stopped`" cannot both hold otherwise.
- **The usage a `ModelUnavailableError` carries is not added again**: with `onRefusal: 'return'` it is the sum of steps already counted one by one.
- An answer cut at its output limit without any text is `stopped` with `limit_tokens`; the brief names no code.
- Refused calls past thirty get an entry in `calls` (outcome `limit_calls`), but are not in `toolCalls`.

For later steps:

- **TAS1S03b**: with `lastStepOnly`, a step that is cut or declined is given back as `working`, as in any call. If the turn must end there with the lease still held, `call.ts` needs that rule.
- **TAS1S03a**: a tool that writes `run.waiting` itself passes `countedCalls(run)` as `toolCalls`, plus its own call, and replaces `held.row`; tokens of the step under way are not known yet and stay with `runCall`.
- **TAS1S03c**: `failed` with `ai_request` or `internal` is reported already.

Skipped: none; the step has no live check.

Rule 14: no search; the step is special to the product. The loop, its limits and its tool calls are the AI SDK's through `runModelSteps`. Nothing was copied.

Reuse: `runModelSteps`, `isTimeout`, `fallbackModel`, `ModelUnavailableError`, `routeOf`, `countModelUsage`, `callClock`, `overLimit`, `microUsdOf`, `assistantTools`, `assistantSystem`, `commitTurn`, `addCalls`, `releaseTurn`, `refusedRequest`, `reportError`, `parseStack`; in the tests `crmWorkspace`, `contextOf`, `turns-support.ts`.
