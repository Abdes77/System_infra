STATUS: DONE

# TADWS10b: write, check, repair: `writeAdTexts`

`writeAdTexts(db, actor, input)` is in `packages/server/src/ai/ads-text/index.ts` (tenant, time, tries, errors, usage); `repair.ts`
beside it is pure (judging, the repair message, dropping lines). No migration, procedure, job, screen, account, credential or call
to a real provider.

## Done when

1. `pnpm test packages/server/test/ai/ads-text packages/server/test/ai-eval`: exit 0, `Test Files 10 passed (10)`,
   `Tests 462 passed (462)`. 68 of them are in the new `write.test.ts`, 112 in the new `ads-text.test.ts`.
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After them only a comment and one
   `export` keyword changed; typecheck was run again then, and the full run below covers all three.
3. Full `pnpm verify` with the script of the gate note, run once, after the last change of code:

Verify: exit 0 in 1520.2 s

`Test Files 1515 passed | 26 skipped (1541)`, `Tests 58834 passed | 48 skipped (58882)`, no failed test;
`packages/server/test/ai-eval/ads-text.test.ts` passed with 112 tests.
Proof: `.tmp/tadw-proof/e905437472f7b39b53fb8ac1f03b56fe6dc7dc83.json`. The hash was computed again after the run and is the same.

## What `write.test.ts` shows

| Asked for | Shown by |
| --- | --- |
| each reason | `not_valid` (political, language, platform, kind, name), `ai_off` (no tenant, key off, `restricted`, `shut`, route), `allowance`, `refused` |
| each point of Q41.312 | one `describe` for each point, 1 to 8 |
| counted once per call, not when refused | a tenant with 1 or 2 requests a day: a call with two repairs takes one, a refused input or name takes none |
| both routes | all three tries carry the tenant's route; through the real adapter all three go to `api.anthropic.com` or to Bedrock in `eu-central-1` |
| provider error before and after an answer | thrown before; after one the right text comes out |
| time | 4,000 ms left: a repair; 13,001 ms gone: none; a timeout before any answer, also with a real timer and a provider that never answers |
| a provider that answers 400 | on both routes the thrown error, with every property and its `cause` followed, holds no string of the input and nothing of the prompt |
| usage | after success, a refusal, a throw, and an answer outside the schema (figures from the SDK's error) |
| no input in a log line | every `console` call is recorded and looked through after each test |
| 200 generated wrong answers (seed 41312) | no text with an `error`, none too many, none repeated; both ends reached more than 20 times |

**The two notes of the review of TADWS10a:**
- *Wrong route in `eu_partial`:* the test sets an Anthropic key and a Bedrock setup without its secret. The answer is `ai_off` and no
  request leaves. With `route` taken out of the call, this and four other tests fail.
- *Too many or repeated texts:* "takes no more texts than were asked for", "has a repeated earlier text and a repeated variant
  written again", and the generated answers. With the limit broken on purpose, two tests fail.

`ads-text.test.ts`: all 111 cases pass; 58 of the 60 briefs are right at the first try (floor 57), the same ones as `first-try.ts`
finds. The figures are in the JSON report under `meta.adsText`, for TADWS11.

## Repaired elsewhere:

- `run.ts`, `check.ts`: `figures.firstTry` counted a text that had lost its wrong lines because no repair could be asked (no time
  left, or the provider failed at it): one request seen, `tries: 1`, no error. A live reading of KAD9 would have been too high. The
  judge now also asks `first-try.ts` about the first answer. Test: "counts no brief whose first answer only came out without its
  wrong lines" in `ads-text-run.test.ts`; it fails without the repair.

## Corrected expectations:

none

## Notes for the next steps

- An answer cut off before its first word makes the AI SDK throw `NoOutputGeneratedError` outside the adapter's own handling, without
  figures. It is a failed try here, but the tokens of that try are **not counted**. Only `adapters/model.ts` can change that.
- The adapter also loses the tokens of a declined first ask when the fallback ask then times out: that error carries none.
- The judge does not fail an answer with fewer texts than `variants` (a missing text is left out, as the spec says). TADWS11 can
  show `figures.texts` beside it.
- `packages/server/tsconfig.json` covers `src` only, so typecheck does not see the tests. I checked the ad text tests with a temporary
  configuration: nothing in the new files; three errors in lines this step did not write (`ads-text-run.test.ts`, `first-try.ts`,
  `input.test.ts`), left as they are.

## Existing code (rules 14 and 15)

Not a generic piece, so no search outside. The model call, structured answer and errors are the AI SDK's through `askModel`. Reused:
`firstRequest`, `adsTextAnswer`, `businessNameOf`, `boundedInput`, `runtimeReader`, `routeOf`, `countDaily`, `UsageCounters`,
`writeUsage`, `countModelUsage`, `checkAdText`, `lengthRules`. The random numbers of the test (`randomFrom`) repeat the few lines of
`packages/ads-text/test/generated.test.ts`, which exports nothing. No copied file.

Deviations:
- `NoOutputGeneratedError` is a failed try; the brief names only `NoObjectGeneratedError`.
- An abort or timeout error counts as the call's own deadline from 50 ms before its end, because a timer may be early.
- An answer outside the schema counts as an answer: a provider failure after it gives `not_valid` and throws nothing. This is the
  brief taken by its words.

These and the smaller choices are the six `- TADWS10b:` lines in docs/DECISIONS.md.

Skipped: none.

UI deferred: none.
