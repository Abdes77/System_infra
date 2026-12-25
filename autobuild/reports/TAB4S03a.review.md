# Review of TAB4S03a

One problem found and repaired. No frozen contract file and no path the builder was barred from was changed, by the step or by this review.

## Problem

1. **Minor, correctness: two answers that do not fit could end as `failed` and not as `refused`, `shape`** (`packages/server/src/experiments/propose/ask.ts`, `mayAsk` in `askProposal`). After the second finished step the function asked first whether the caller or the clock had ended the question, and only then whether both requests were used. An abort or the time limit that came just after the second misfit gave `stopped` or `timed_out`, although nothing was left to stop. The same happened after a misfit and a refusal with `AI_FALLBACK_MODEL` set. The brief says: two answers that do not fit are `refused`, `shape`. What was spent was right in both cases.
   - Changed: the count is asked first.
   - Test: `ask.test.ts`, "stopped after the second answer that does not fit: both were given, so it is `shape`", for both ways. It was red before the repair and is green after it.

## What I checked, by the brief

- **At most two requests: holds.** I read the loop of the installed SDK (`ai` 7.1.1). `stopWhen` is asked once per finished step that called tools, and not after a step without a tool call. The tool factory is called before the first request of each run, so a fallback run cannot send a third one. `maxRetries` is 0.
- **`spent`: holds.** An error with a status of 400 or above counts zero; a status below 400, or none, makes the usage null. So do a step with 0 input tokens and two models. Checked against `providerFailure` and `usageOf` of `model.ts`.
- **What fits: holds.** The size is counted by the engine's own `checkTest`; `canonicalJson` of what the shape returns is compared with the input; texts the database cannot store are found in values, keys and the reason. The 1,000 characters of the reason are counted as `char_length` of migration 4330 counts them.
- **The prompt: holds.** 32,000 characters with the tool included, the oldest tests left out first and said so, no cut inside a surrogate pair. The words for each `op` of a limit say the same as `holds` in `packages/experiment-rules/src/limits.ts`.
- **Attack 15: holds.** The texts of a subject, its facts, its versions and its limits go through `dataText` or `dataLine`. The kind's schema stands in the tool and not in a block; it comes from code, not from data.
- **Nothing of the texts leaves: holds.** Only codes leave `ask.ts`; the provider's error is neither passed on nor logged.
- **Tenants: hold.** No module state, `route` is required by the type, and `eu` is never answered by the default route.
- **`Proposer`, the task, the exports, docs/DECISIONS.md: as the brief says.** No second copy of code that exists here, no stub, no weakened test. The entry in `model-callers.test.ts` is an exact list that grew by one.

## Left as it is

- An answer that ends at the output limit with a complete tool call ends the question after one request as `shape`, because the SDK does not run a tool then (`isToolExecutionAllowedFinishReason`). The builder's report says so; I confirmed it in the SDK's source, not by a test.
- For an input that is no JSON the second request holds the SDK's own error text and not our paths and codes. It holds the model's own words only and goes to the model only.

## Commands run after the repair

- `node autobuild/steps/tab4-checks.mjs tests --attacks '15' packages/server/test/ai packages/server/test/experiments packages/server/test/ai-eval`: 1364 tests passed, with every story, attack and count asked for.
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'TAB5' 'TAB6' 'TWS6' 'madeByStaff'`: has 4 texts.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: the full `pnpm verify`, as `TAB4-common.md` ("For every reviewer") says. The builder's full run was before this repair. The gate's `verified` and `report` commands were not run either.
