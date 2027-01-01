# Review of TAS1S02e · One call of a turn

No fault found in the code. One missing test added. No frozen file, and no path the builder was not allowed to change, was changed by the step or by this review.

## Found

1. **Minor, a missing test (added).** A time limit that ends while a step with two or more tool calls runs its tools takes another path than the tested one with a single call. With one call the step finishes and the turn is given back as `time`. With several, the AI SDK looks at the limit between two calls, starts no further one and throws, so the step counts as cut (`slow` when it had 15 seconds). The code handles this as the brief defines "cut off by time"; no test showed it. New case in `packages/server/test/assistant/turns.test.ts`: "cuts a step between two of its tools: the read that ended is kept, the next one is not run". It passed without a change of code.

## Seen and left as it is

- When a step is cut between two tools, its tokens are the estimate of the prompt, although the provider had already answered: the SDK gives no usage for a step that did not end. This is the rule of the brief.
- The code `declined` is stored when the lease is given back or by the end. If the function is killed during the run of the fallback model, the next call asks the first model once more, and the fallback model after it if that declines again. It costs one request; `attempts` bounds it.
- `failed` with `ai_route` is not reported anywhere by this step. The brief asks for a report only for a refused request.
- For later steps, as the builder's report says: `lastStepOnly` can still end as `working` (TAS1S03b), and the entry `nobody` in `model-callers.test.ts` must become `request` with its procedures (TAS1S04).

## Checked

- Every error from its source to the state it leaves, against the source of `ai` 7.1.1 and `adapters/model.ts`: both time limits, our own abort, 4xx, 429, 529, other 5xx, a broken connection, an unreadable 200, no route, a tool call in the last step, errors in a tool, in the write, in `deps.state()` and in giving the lease back.
- Every way to a further request: the first step, between two steps, the fallback model. Each goes through `mayAsk`, in the order of the brief, with the clock last; `maxRetries` is 0.
- The clock: no step from second 13, a step at most 20 seconds, the run cut at 25, no second try to give the lease back after 25. Never later than the design allows.
- Counting: steps, tokens and tool calls once each, in the row or in `last`; the tenant's usage also after a lost lease; calls the SDK answered itself; the 31st call.
- `cut_steps` through slow, finished, declined and killed calls.
- Secrets and tenant data: the error report holds kind, status and stack frames only; reads and writes go through the user's own row and lease; nothing is written after a lost lease or a cancel.
- The tests: the check that no transaction is open counts real places of the tenant, also when the cap is not enforced. `model-callers.test.ts` was extended, not weakened.
- Reuse: no second copy of something the repository has; the two private walks along `cause` (`isTimeout`, `causes` in `middleware/hosting.ts`) answer other questions. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands

- `npx vitest run` on `turns.test.ts`, `turn-tools.test.ts`, `ai/model-callers.test.ts` and `test/workflows`: 37 files passed, 452 tests passed, 2 skipped (none of them of this step).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says for the reviewer. The builder's log ends with `VERIFY-END exit 0 in 2468 s`; it is older than the added test.
