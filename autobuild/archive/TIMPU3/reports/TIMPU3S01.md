STATUS: DONE

# TIMPU3S01 · Pictures in the adapter

`askModel` takes up to four JPEG or PNG pictures with a user message, on the default route, the eu route and the stand-in. This is attempt 2: the code and tests are those of attempt 1, read again against the brief and left unchanged. What was missing was a full verify run to its end, and this report.

## Done when

**1. Every check of this step passes, and `pnpm verify` exits 0.**

Verify: exit 0

- `taskset -c 0-2 pnpm verify` into `.tmp/timpu3s01-verify.log`, 30 December 2026: `Test Files 3299 passed | 41 skipped (3340)`, `Tests 146889 passed | 89 skipped (146978)`, `verify: ok in 7871.2 s`, last line `exit 0`. No file was changed during or after it.
- The step's checks were run after it, by hand, in the order of the plan. Checks 1 to 5 and 7 to 9 ended with exit 0. Checks 6 and 10 read this report, so they could not pass before it was written and were not run again after it.
- Check 1: `182 tests passed`. Of these: `files:` 17 (8 asked for), `refused:` 10 (6), `counts:` 4 (3), `leak:` 37 (10), `unchanged:` 30 (14).
- `pnpm typecheck`, `pnpm lint` and `pnpm check`: exit 0 each (check 7).

**2. The lines the report must have.**

Interface:
- `model-files.ts`: `ModelFile`, `MAX_FILES` (4), `MAX_FILE_BYTES` (3,750,000), `pictureTokens`, `checkFiles`, `fileTokens`, `cleanMessage`, as in the brief; also `cleanError(error)` and `TOO_LARGE` (see Deviations).
- `model.ts`: the user form of `ModelMessage` is `{ role: 'user'; content: string; files?: readonly ModelFile[] }`; the type `ModelFile` is given out from here and from `adapters/index.ts`.

Reused:
- The AI SDK's file part (`type: 'file'`), its Anthropic and Bedrock providers and its error classes.
- `image-dimensions`, already a dependency of packages/server, for kind and size from the header. No new dependency. No search beyond the installed packages was needed.

Recorded from: 4117a99956
- Proved in this attempt: that commit was unpacked into a scratch folder (`git archive`), and the test and the fixture were copied in. `vitest run packages/server/test/ai/model-unchanged.test.ts` gave `Tests 30 passed (30)`. Recording again there with `RECORD_MODEL_FIXTURE=1` gave a file identical to the fixture (`cmp`). The scratch folder is deleted.
- The reviewer's own proof, which the brief asks for, is still to be done.

Errors kept: (what a cleaned error still has, only for an input with files)
- `APICallError`: status, `isRetryable`, the cleaned message, and `data.error.type` when it is a plain type name. `url` is empty and `requestBodyValues` is `{}`; no response body, headers or cause.
- `NoObjectGeneratedError`: message, the model's text, usage, finish reason, and of the response its id, time and model; no cause, no headers.
- `NoOutputGeneratedError`: the message, no cause.
- `ModelUnavailableError`: as it is (reason and status; it has no cause).
- `TimeoutError`, `AbortError`: a new error of the same name with the cleaned message, no cause.
- Anything else: `model: a request with files failed (<name>)`.

Tests corrected: none

Verify notes:
- Five earlier runs did not reach exit 0. Runs 1 and 2 (attempt 1) ended red on tests outside this step: `packages/server-admin/test/revenue/deletion.test.ts` (both), `packages/server-admin/test/restore/imports.test.ts` (run 1), `packages/ads-wire-google/test/media.test.ts` (run 2). Main's repairs came in with d494fdefae and dfb6362755.
- Run 3 was cut off. Before that, `media.test.ts` had failed again, and in `packages/db/test/experiments-functions.test.ts` the test '20 calls of one unit on 20 connections' had passed its 5 s limit (5,002 ms).
- Run 4 was stopped. Run 5 was started in this attempt on all four CPUs and stopped by me after ten minutes, with no failure until then, to start again with one CPU left free as the orchestrator asked.
- Before the last run these four files passed together in one run with this step's two new test files, `json-body.test.ts` and `ai.test.ts` (8 files, 214 tests). They were not each run alone.

Time notes: none of this step. The last run took 7,871 s on three CPUs, more than the 50 minutes the brief expects.

Deviations: (each has its line in docs/DECISIONS.md)
- `TOO_LARGE` moved unchanged from `model.ts` to `model-files.ts`, because `cleanMessage` needs it and the other direction would be an import circle.
- `cleanError` is exported from `model-files.ts` beside the functions the brief names.
- `cleanMessage` also cuts at a lone carriage return, and its cut at 500 characters never falls inside a word.
- A picture whose header gives 0 for width or height is refused as one without a size.
- `fixtures/model-unchanged.json` carries a `match` and an empty `steps`, because `ai.test.ts` reads every file of that folder.
- `.env.example`, outside "Owns", has `RECORD_MODEL_FIXTURE`, because `pnpm check` asks for every variable that is read.

Risk:
- `cleanMessage` finds repeated data by runs of 24 or more characters and by quotes, tags and line breaks. A provider that repeats base64 in shorter pieces divided by spaces only would get those pieces through, up to 500 characters.
- The text of a `NoObjectGeneratedError` is the model's own reply, which may describe what the picture shows; the brief keeps it.
- No live call was made: that a provider takes these pictures is proved on the request body only.

Skipped: none
