# TADWS10b · Write, check, repair: `writeAdTexts`

Covers Q41.312, Q41.313 (autobuild/SPEC.md), and the test over all cases of Q41.314.

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS10b: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/server/test/ai-eval/ads-text.test.ts`.
- Write the line `Verify: exit 0 in <s> s` in your report, with the counts of files and tests.
- A failing test is never `exit 0`. If a test this step cannot touch fails, run its file alone; if it
  passes alone, run the whole script again and name the test in the report. No test, limit,
  timeout or check is weakened, skipped or raised.
- **For the reviewer** (this replaces reviewer rule 4 as far as the full `pnpm verify` goes): if you change
  nothing but your report, do not run it. If you change only docs/DECISIONS.md or docs/research/**, run
  `node tools/verify.mjs --only check`. If you change anything else, run the step's "Done when" commands and then
  the script above once, at the very end.

Stop every process you started. Lint also checks the format of JSON files:
`pnpm exec biome check --write <your folders>`.

## Outcome

`writeAdTexts` turns a brief into ad texts that pass every rule, or says why not, within 17 seconds, for the
tenant's allowance and on the tenant's route. No returned text ever has an `error`, whatever a model answers or a
website says, and every case of the evaluation passes. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.312, Q41.313, "Decisions taken by default"; docs/design/part-41.md 14.7, 10.1
- packages/server/src/ai/ads-text/{types,input,prompt}.ts; packages/ads-text/src/index.ts, src/types.ts
- packages/server/src/adapters/model.ts (`AskModelInput`, `ModelUnavailableError`, the stand-in, `providerFailure`, `declinedStructured`,
  `sdkTurn`, `runTurn`, `askModel`: lines 99 to 240, 240 to 378, 459 to 590 and 707 to 792; not `runModelSteps` below them),
  src/knowledge/extract.ts lines 85 to 105 and 497 to 545, src/inbox/ai/model.ts, src/ai/usage.ts,
  src/ai/route.ts, src/ai-limit.ts, src/usage.ts, src/middleware/tenant-state.ts
- packages/server/test/knowledge/extract.test.ts lines 175 to 240 (`runtimeWith`, hooks), test/ai/route-refusal.test.ts
  lines 1 to 130 (a stubbed provider)
- packages/server/test/ai-eval/ads-text/run.ts, check.ts, first-try.ts; packages/server/test/ai-eval/eval.test.ts

## Owns

- packages/server/src/ai/ads-text/index.ts, repair.ts (new); packages/server/test/ai/ads-text/write.test.ts and
  helpers beside it (`support.ts` there has `adsInput`, `adText`, `stringsOf`: reuse them, add to it); packages/server/test/ai-eval/ads-text.test.ts (new)
- repairs of a fault found here, each with a test and a line under `Repaired elsewhere:` in the report: `run.ts`, `check.ts`;
  packages/ads-text/** with a named example; `input.ts`
- a scripted case whose expectation contradicts the spec, listed with the sentence of the spec under
  `Corrected expectations:` ("none" otherwise), never to get a pass
- docs/DECISIONS.md: `- TADWS10b:` lines at the end of the section `## Final build, track TADW`

## Do not change

- packages/server/src/adapters/model.ts, src/knowledge/**, src/inbox/**; the prompt of the first request (the recorded
  answers belong to it; a test holds its hash); the 60 briefs and packages/server/test/ai-eval/ads-text/recorded/**, case.ts, recording.ts;
  packages/ads-text/src/types.ts.

## Existing code first (builder rule 14)

The model call, structured answer and errors are the AI SDK's through `askModel`; allowance, route, usage and runtime
are the modules above. From TADWS08 reuse (builder rule 15) `firstRequest(input)` (the whole first call; add `route`, `timeoutMs`, `maxRetries`),
`adsTextAnswer`, `businessNameOf` and `boundedInput`. The bounded repair of Q41.312 is this feature's own rule, not an agent loop: at most three
calls of `askModel`, `maxRetries: 0`.

## Interfaces

- `writeAdTexts(db, actor, input)` as in design 14.7, in the points of Q41.312, in that order. Points that need care:
  - The checks that need no model ask the checker itself (an empty text gives `not_supported` and `political`; it gives `too_few` as
    well, which says nothing here), and
    `businessNameOf` settles the name: both before the runtime is read, a request is counted or a model is asked. A name
    that is not ok gives `not_valid` with its issues.
  - The name stands in every text before it is checked, so no issue of `businessName` can arise later; should one, it is
    never sent to a repair: the text counts as failed.
  - The checker and `businessNameOf` get the caller's uncut input; the model gets `boundedInput(input)`, which `firstRequest` applies itself.
  - An answer without `object`, or one that `adsTextAnswer` refuses, or stop `max_tokens`, is a failed try; the repair
    message then says the shape was wrong and asks for all texts. An assistant message is never empty.
  - A live refusal that wrote some text arrives as a turn with stop `refusal`, not as an error (`declinedStructured`).
  - `ModelUnavailableError` has `usage` and `tokens` (a declined first ask whose fallback failed): count them.
  - `NoObjectGeneratedError` carries `usage`; map it to the figures `countModelUsage` takes (the adapter's `usageOf` is
    not exported and that file is not edited).
  - The user message of repair n starts with the marker `<repair n>` (n is 1 or 2), which no input can write because `<` is
    escaped; failed lines are quoted as JSON with `<` and `>` escaped too. It holds no `<brief>`.
  - A refusal at a repair ends the asking: go to point 7 with what is there (`- TADWS10b:` line).
  - Point 7 drops lines, then checks the whole text again; the check that decides runs on the very object returned.
- Time (Q41.313): `ADS_TEXT_TOTAL_MS = 17_000`; each try gets what is left as `timeoutMs`; no repair with less than
  4,000 ms left. The adapter hands a timeout through as an abort or timeout error: recognise your own deadline by the
  clock and the error's name; before any answer it becomes `ModelUnavailableError('provider')`.
- `ModelUnavailableError('route')` is `ai_off`; `'provider'` before any answer is thrown, after one it leads to point 7.
- **Any other error is not thrown as it came.** An `APICallError` of status 400 carries `requestBodyValues`, which is the
  whole prompt, and the adapter returns it unchanged. Throw a new `Error` with the original's name and status only: no
  `cause`, nothing of its message.
- Usage: one `ai_requests` per call and `countModelUsage(counters, 'ads.text', …)` of every try, failed ones as far as
  the error carries figures, written with `writeUsage` in a `finally`. Never inside a transaction.
- `adsTextHooks`: `runtime`, `usage`, `now` as in `inbox/ai/model.ts`, and `ask` (default `askModel`) as in
  `knowledge/extract.ts`: the stand-in cannot throw or take time.
- No log line and no error holds input or text. `actor` is taken and not used. No tool is in the request.
- `ads-text.test.ts`: one test per case through `runAdsTextCase` with the real `writeAdTexts`, titled `[<kind>] <id>`,
  asserting that `judgeAdsTextCase` finds no failure and putting its `figures` in the test's `meta` (vitest's JSON report
  carries it; TADWS11 reads it); one more test for the rate over the 60 briefs: at least `FIRST_TRY_FLOOR`, and the
  same number as `first-try.ts` finds.

## Done when

- `pnpm test packages/server/test/ai/ads-text packages/server/test/ai-eval` passes. `write.test.ts` shows: each reason; each point; counted once per
  call and not at all when the input or the name is refused; both routes; a provider error before and after an answer; the
  clock at 13,001 ms (no repair) and a timeout before any answer; a stubbed provider that answers 400 (as in
  `route-refusal.test.ts`): the thrown error, with every property and its `cause` followed, holds nothing of the input;
  usage after success, refusal, a throw and an answer outside the schema; nothing of the input in a log line; 200
  generated wrong answers (fixed seed) from which nothing with an `error` comes out
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

**For your reviewer** (independent: you did not see this work; the review runs on opus at high in place of Fable, and
TADWS14 writes the line in `autobuild/FABLE_OWED.md`): examine what design 10.1 names. Website text and CRM data are
untrusted input: follow every string of the input to every place it reaches (system text, first message, repair message,
assistant turn, business name, error, log, output). No tool that writes is in reach. The tenant is `db.tenantId` and
nothing else; the route is never the default one for a tenant with `ai.route_eu`; the allowance cannot be passed by. Say
in the review report that you looked at each.

## Out of scope

- `pnpm ai:eval` and KAD9 (TADWS11); any caller (TADA).
