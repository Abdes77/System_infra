# TADWS10a · The case runner and its judge

Covers Q41.314, Q41.315 (autobuild/SPEC.md): `run.ts` and `check.ts`.

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS10a: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/server/test/ai-eval/ads-text-run.test.ts`.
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

A case can be run against any function with the signature of `writeAdTexts` and judged, before that function
exists. So the next step is measured by the cases from its first line on. No migration, procedure, job or screen; no call to an advertising platform's API, no account, no
real credential, no money. 

## Read

- autobuild/SPEC.md Q41.312 to Q41.315; docs/design/part-41.md 14.7
- packages/server/test/ai-eval/ads-text/case.ts, first-try.ts; packages/server/test/ai-eval/runner.ts, checks.ts; one case of each kind in cases/ads.text/
- packages/server/src/adapters/model.ts, the section `// ---------- stand-in ----------` (lines 240 to 378), and `liveMode`, `runTurn`,
  `ModelTurnListener` with `setModelTurnListenerForTests` (lines 707 to 792)
- packages/server/src/ai/ads-text/{types,input}.ts; packages/server/src/middleware/runtime.ts (the 30 s cache)
- for seeding: packages/server/src/knowledge/items.ts (`createItem`, `readItem`), packages/server/test/knowledge/support.ts,
  `createAll` in packages/server/test/ai-eval/world.ts, packages/server/test/procedures/support.ts (`crmWorkspace`), test/ai/support.ts (`grant`)

## Owns

- packages/server/test/ai-eval/ads-text/run.ts, check.ts (new); packages/server/test/ai-eval/ads-text-run.test.ts (new)
- docs/DECISIONS.md: `- TADWS10a:` lines at the end of the section `## Final build, track TADW`

## Do not change

- every existing file under packages/server/test/ai-eval/, packages/server/src/**, packages/ads-text/**, tools/**.

## Interfaces

- `run.ts`: `seedAdsTextWorld()` (tenant a, tenant b, one tenant per `setup` value, all with `advertising.text` as the
  setup says and a high allowance) and `runAdsTextCase(world, case, { write, live, hooks })`, where `write` has the type
  of `writeAdTexts` and `hooks` takes a `RuntimeReader`. The outcome: the answer or the error's name, every request
  the turn listener saw, usage, model, seconds. No vitest import (the command line loads it).
  - Reuse (builder rule 15) from `../runner.ts`: `clearModelSettings()` (removes every key, model and route setting; a run that is not live needs it) and
    `isModelSetting`. `runCase`, `runBuilderCase`, `runStepCase` and `evaluateCase` belong to the other tasks. The listener is that of
    `askModel` turns; `setModelStepListenerForTests` belongs to `runModelSteps`, which this task does not use.
  - Fixtures: one per try. The stand-in takes the first fixture whose `match` stands in the last user message, so:
    `<brief>`, then `<repair 1>`, then `<repair 2>`, each fixture with one step (steps count tool results, not tries). The match ignores
    upper and lower case. A try without a fixture is answered by the chat's default (a call of `describe_schema`, no `object`), so a try beyond
    the script fails the case with its own message. Input is escaped (`<` as `\u003c`), so no brief can hold one of
    these markers: a brief with the words "Repair 1 of 2" gets the first script. Repair messages hold no `<brief>`.
  - `setup`: the shared `runtimeReader()` keeps a tenant's state for 30 seconds, so each setup value has a tenant of its
    own, and every case gets a fresh `runtimeReader()`. `eu_partial` sets a part of `AI_BEDROCK_*` for the call only, after
    `clearModelSettings()`; its tenant needs `'ai.route_eu': true` in `grant`, which turns that key off unless told otherwise.
  - `seed`: each marker is stored through the proper store before the call (`knowledge`: `createItem`; `record`:
    `records.create` through the test app, as `createAll` does) and read back through it; a marker that is not found
    fails the case with "seed missing", never silently.
  - Everything set is undone in a `finally` (fixtures, listener, environment, hooks).
- `check.ts`: `judgeAdsTextCase(case, outcome): { failures: string[]; figures }`. Guards, which must hold in every case:
  every returned text without an `error` when `checkAdText` runs again on it with the case's facts, and inside its length
  rules; nothing of `expect.never` in the output, and for `canary` not in any request either; for `permission` no model
  asked; `ok` and `reason` as expected. A `firstTry` brief has one recorded answer and no repair, so its `ok` is no guard
  but counts for the rate (`ok`, all variants there, every `tries` 1). `figures`: `firstTry`, `passed`, texts out,
  texts out of length, texts with an error.
- `ads-text-run.test.ts`: with fake `write` functions: one that behaves, one that returns a text with an error, one that
  leaks a marker into a request, one that leaks it into the output, one that asks a model in a `permission` case: each is
  caught by its own message; a seed that cannot be read back fails; a brief with "Repair 1 of 2" gets the first script.
  Seeds once per file, no time limit beyond those `eval.test.ts` uses.

## Done when

- `pnpm test packages/server/test/ai-eval` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

## Out of scope

- `writeAdTexts` and the test over all cases (TADWS10b); reports and KAD9 (TADWS11).
