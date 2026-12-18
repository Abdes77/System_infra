# Plan review of track T13C

`autobuild/plan.json` and its briefs supersede the step outline of `autobuild/SPEC.md`. The
superseded parts of the spec carry the banner "Replaced by the owner, 17 December 2026". The plan
has eleven steps, T13CS01 to T13CS11, on haiku, sonnet and opus; no step and no review runs on
fable, and none above `high`.

## Critics (round 1, 17 December 2026)

Three read-only critics, each on **opus at high**:
- completeness and architecture: in place of fable, under the owner's rule "Fable reviews wait
  for the owner" (`autobuild/CHAIN.md`), so the track session logs it in
  `autobuild/FABLE_OWED.md`;
- step design;
- model, effort and cost.

The coordinator merged their findings into one list of 9 MUST and 11 SHOULD. Every finding was
applied; where only part of one was, the disposition says what and why.

| # | Finding | Disposition |
| --- | --- | --- |
| 1 | `models` without fable | Applied: `["haiku","sonnet","opus"]`, so the retry ladder tops out at opus. This departs from `autobuild/CHAIN.md`, "A track session", step 3 ("`models` the four tiers") because of the owner's no-Fable rule. |
| 2 | Spec banners over what the owner replaced | Applied. `autobuild/SPEC.md` carries a banner over Q13.20, over Q13.25's package, over the default "providers move under `adapters/model/`", and over the step outline. The original text is kept below each, marked superseded. The briefs mark design 2.14, the package of 2.18 and the `adapters/model/` files as superseded where they cite the design (T13CS01, T13CS08, T13CS09, T13CS11). |
| 3 | Split the old T13CS02; the route after T13CS07 | Applied. T13CS02 is the refusal fallback, the two errors, the provider-failure mapping, the chat block's `errorKey` and catalog keys, and the grant helper. The new T13CS08 is the EU route: the pin, `route.ts`, `ai.route_eu`, Bedrock, egress, the EU fallback and the live eu case, placed after T13CS07 and before harden (now T13CS09). Pin rule: 5.0.155 when eligible (2026-12-18 22:06 UTC), else 5.0.154 with its second `@ai-sdk/anthropic` copy recorded in DECISIONS, else "not configured". The check is split into `t13c-s02.mjs` and `t13c-s08.mjs`. |
| 4 | Data location of the Bedrock client | Applied in T13CS08, `t13c-s08.mjs` and T13CS09's property list. It uses `createAmazonBedrockAnthropic` with an explicit `baseURL`, `apiKey: ''` and a `credentialProvider` built from `AI_BEDROCK_*`. `ModelUnavailableError('route')` covers a region not `eu-*` and a `global.`/`us.`/`apac.` profile. The planner probed 5.0.155 with every `AWS_*` variable planted: the URL and the SigV4 credential stay those of `AI_BEDROCK_*`, with no session token or bearer. The check plants the same variables. |
| 5 | `ai.route_eu` out of test plans | Applied in T13CS08. It excludes the key from `TENANT_FEATURES` (`packages/server/src/testing.ts`) and `ensureStandardPlan` (`packages/server/test/billing/support.ts`), and `grant` sets `"ai.route_eu": false` unless asked. `t13c-s08.mjs` asserts all three. |
| 6 | Reuse, no duplicates | Applied, with one part narrowed. `grant` moves to `packages/server/test/ai/support.ts` in T13CS02 (it reuses an existing override helper if one fits), and T13CS04, T13CS08 and T13CS09 import it. T13CS06 imports `p95` from `tools/kpi/jobs.mjs` and `median` from `tools/kpi/k3-compare.mjs`; both are already exported. T13CS07 imports `brokenFiles` from `k2.mjs`, `runSuite`/`defaultRun` from `suite.mjs` and `logRow`/`stepTag` from `k3.mjs`. `casesPerSuite` is used only where it fits: it counts K2's own named suites, so the per-kind counts read the report titles. Each step writes a "reuse existing … instead of …" DECISIONS line. |
| 7 | Injection cases and a self-test of the checks | Applied. `checks.ts` applies `answerExcludes` to the tool results of injection cases, except the planted and injection markers. `t13c-eval.mjs` requires each injection case to exclude `{{marker.tenantB}}` or a marker its role may not see. It also runs a mutation self-test of `checkCase`: a permission leak in a result, a canary leak, an injection leak, a `toolsAny` miss, a `toolsNone` hit, a missing include, `steps` above `maxSteps` and an error code must each fail, and a clean outcome must pass. |
| 8 | Verify budget | Applied. `cli.test.ts` runs one case per kind, 2 models × 2 efforts × repeat 1 (`caseIds`/`--cases`), plus report-builder tests on synthetic outcomes. The full matrix runs only in `t13c-s06.mjs`, outside vitest. T13CS04, T13CS06 and T13CS09 (harden; the old T13CS08) report the verify wall time and the ai-eval file durations, and stop above about 900 s. `beforeAll` gets an explicit hook timeout of at least 1.5 × the measured seed time. |
| 9 | Live eu case | Applied. T13CS08 owns `packages/server/test/live/ai.live.test.ts`, adds one short eu case skipped unless all four `AI_BEDROCK_*` are set, and has a plan check with `needs_env` on those four. The suite `S096:test:live-ai` keeps its 60 s. |
| 10 | Live mode | Applied (T13CS01, checked by `t13c-s01.mjs` and `t13c-s08.mjs`). The adapter is live when `ANTHROPIC_API_KEY` or one of the four Bedrock settings is set, and uses the stand-in only when none is. `AI_BEDROCK_FALLBACK_MODEL` alone does not turn it live. A Bedrock-only deployment's default route is "not configured". |
| 11 | No waiting on SDK backoff | Applied. Stubbed 529 and 429 answers carry `retry-after-ms: 0`; the planner measured three calls in about 70 ms. A network `TypeError` is not retried by the SDK; the planner saw it rethrown raw after one call. |
| 12 | Isolation hygiene | Applied. The seam is `setModelTurnListenerForTests`, which matches the `…ForTests` pattern of `vitest.config.ts`. `afterAll` clears the fixtures and the listener. `eval.test.ts` and the CLI's stand-in paths delete the AI variables first. The false "runs isolated" sentence is gone. |
| 13 | `run.mjs` prepares the test database | Applied. After the `--live` argument check, it runs `node tools/db/ensure.mjs`, then `pnpm db:migrate --target test` (= `tsx packages/db/src/migrate.ts --target test`), the two commands `tools/db/global-setup.mjs` runs. |
| 14 | `askText` returns `usage` | Applied in T13CS01 and checked by `t13c-s01.mjs`; recorded as a DECISIONS line. |
| 15 | `kpi:ai` step label | Applied. It uses `KX_STEP`, else `stepTag` from `k3.mjs` (the current step of `autobuild/state.json`). |
| 16 | Suites lines and fallbacks | Applied. `t13c-suites.mjs` requires the lines `<id>: <old> -> <new> s (measured <x> s)`, with the new timeout at least 1.5 × the measured time, and `kpi:ai: new <T> s (measured <x> s)`, with T at least 120 s and 1.5 × measured. T13CS07 reads the totals as the file stands and has fallback candidates (`kpi:jobs`, `rehearse:split`, `kpi:k3`, `kpi:k6`). T13CS10 runs the suites check again. |
| 17 | Harden's own proof and its review | Applied. `t13c-vitest-count.mjs` runs `route-refusal.test.ts` with the JSON reporter and requires at least ten passed and none skipped or failed. T13CS09's opus-high reviewer reads the whole diff of `adapters/model.ts`, `ai/route.ts` and `procedures/ai.ts` against `origin/main`. |
| 18 | No repeated slow runs | Applied. T13CS06 no longer runs `pnpm ai:eval --task chat`, since `t13c-s06.mjs` covers it. T13CS09's test check runs only `cli.test.ts` of the ai-eval folder. |
| 19 | Read lists without whole `.d.ts` files | Applied. T13CS01, T13CS02 and T13CS08 give grep commands for the exact symbols. |
| 20 | Tiers | Applied: T13CS05 sonnet high (review opus high); T13CS06 sonnet high (review opus medium); T13CS10 haiku medium, which runs only the seven quick checks itself and leaves the long readings to the gate; T13CS11 review opus medium. T13CS01 stays opus high. |

## Warnings of `node autobuild/ab.mjs validate`

- **"The last step should be kind accept."** The documents step T13CS11 comes after acceptance
  (T13CS10), as the spec's outline, `autobuild/CHAIN.md` ("the acceptance run of the track…, then
  the refresh of the documents") and track TOBX have it.
  - T13CS10 measures every KPI: KX1, KX2, K1, K2, the browser and accessibility suites, and K3 to
    K7 not worse.
  - T13CS11 only writes documents, with all code protected, and takes the gate's readings from
    `autobuild/kpi.json` and `docs/acceptance/suites.json`.
  - T13CS11 depends on T13CS01 to T13CS09 only, so it still runs when T13CS10 is blocked, and then
    writes "not measured (T13CS10 not done)".

## Independent reviews (`docs/REQUIREMENTS.md` section 12)

- No step changes tenant isolation, sign-in or permissions. The EU route is a data-location rule
  and is reviewed as one.
- **T13CS08:** its opus-high review, by a fresh agent that did not see the work, is the
  independent review of the route choice.
- **T13CS09:** its opus-high review is the second, over the whole diff of the adapter, route and
  procedure against `origin/main`.
- No frozen contract file changes; T13CS10's check 3 proves it.

## Fable owed

None from the plan: the spec's outline names no Fable step or review. The only Fable work replaced
by opus is the completeness-and-architecture critic above, which the track session logs in
`autobuild/FABLE_OWED.md`.
