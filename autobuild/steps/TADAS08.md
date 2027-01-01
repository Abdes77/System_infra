# TADAS08 · The AI task

- Mark: after TADK and TADW (contract file, section 2: `needs` first). TADS, TADM and TADC are not in `main`: nothing here reads,
  stubs or guesses one of them.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1414 Q41.1415 Q41.1416 Q41.1408`

## Outcome

The AI can be asked for campaign ideas of one account in one bounded request that is counted and refused like every other call, its
answer is checked member by member, and the instruction is one constant that is passed in.

## Read

- autobuild/steps/TADA-contract.md (its section 1 on `save` and `Verify:` does not count here: "Done when" says what does)
- packages/server/src/ai/ads-text/{index,prompt,input}.ts (the pattern; `askOnce`, `withoutContent`); packages/server/src/ai/tasks.ts;
  **packages/server/src/ai/allowance.ts (`refuseAiCall`, `writeAiUsage`)**; packages/server/src/ai/usage.ts (`countFailedAsk`)
- packages/server/src/adapters/model.ts: `AskModelInput`, `ModelTurn`, `ModelUnavailableError`, `setMockFixtures`
- packages/server/test/ai/model-callers.test.ts; packages/server/src/automations/exceptions.json (`callers`)
- packages/server/src/advertising/planner/{brief,knowledge}.ts (`GatheredBrief`, `factsMayLeave`); packages/ads/src/{model,capabilities}.ts;
  docs/HOWTO.md: "Add an AI task", "Add a feature key"

## Owns

- packages/server/src/advertising/planner/{instruction,ask}.ts, packages/server/src/ai/ask-once.ts;
  packages/server/test/advertising/planner/ask.test.ts, packages/server/test/ai/ask-once.test.ts
- packages/server/src/ai/ads-text/index.ts (one import instead of the helpers); packages/server/src/ai/tasks.ts and
  packages/server/test/ai/tasks.test.ts (the row `ads.plan`, last in `AI_TASKS`)
- **the two registers of who asks a model**, one entry each for `packages/server/src/advertising/planner/ask.ts`: `CALLERS` of
  packages/server/test/ai/model-callers.test.ts, `{ by: 'job', in: <the same file> }`, and `callers` of
  packages/server/src/automations/exceptions.json, `"track": "TSI6"`, as `ads-text/index.ts` stands there (`automations-registered`)
- **the feature key `advertising.planner`**, starting off, in four lists: the end of `KEYS` in packages/config/src/feature-keys.ts; the
  end of `FEATURES` in packages/config/src/features.ts, with a description that ends "off unless granted"; the list **and the title** of
  the test "feature keys" in packages/api-contract/test/contract.test.ts; `FEATURES_OF_PART_41` and the word "nine" in
  packages/server/test/connectors/ads-connectors.test.ts. Not in packages/server/src/testing.ts or packages/server/test/billing/support.ts: the prefix
  `advertising.` there covers it. Not in `STAFF_ONLY_FEATURES`; no plan and no seed gets it
- docs/ARCHITECTURE.md: in "Advertising: the planner" the request to the AI, the key, and "What waits"

## Do not change

- packages/server/test/ai/ads-text/** and every other test of the ad text: they prove that the move changed nothing. The folder is in
  `main` and protected.
- tools/test/count-baseline.json (the keeper's). The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **The two helpers cannot move "unchanged"** as Q41.1415 says: `askOnce` uses the hooks, the task name and the answer schema of
  the ad text. Settled: `ask-once.ts` exports `withoutContent(error, task)` and `askOnce(request, { task, answer, ask, counters, end?,
  now?, failed? })`, which gives `answer` (with `value` and `said`), `misshapen` (with `said`), `refused` or `unavailable`.
  - `ask` is **required** and each caller passes its own (`hooks.ask ?? askModel`), so that both files that ask a model name `askModel`,
    stand in the two registers and ask `refuseAiCall` themselves; `ask-once.ts` names none of the adapter's functions.
  - Without `end` and `now` the helper takes its own clock at its start and `request.timeoutMs`; `ads-text/index.ts` passes its own.
  - `failed(error)`, when given, gets the original error in place of the helper's own counting. The ad text gives none: its tests
    hold that a request that timed out leaves `{ ai_requests: 1 }` and nothing else.
  - Its `adsTextHooks` stay. One DECISIONS line.
- `instruction.ts` exports `ADS_PLAN_INSTRUCTION` and nothing else, no template, no import. No length, count or allowed kind
  stands in it: they are in the user message and checked in code. It says that everything between the markers is untrusted data,
  that places are quoted word for word **and named as the quote writes them, never translated**, that numbers name services and
  pages, and that nothing about money is asked or answered. Its examples name no trade: `neutral-words` refuses "car", "garage",
  "dealer" and the like in packages/*/src, and `no-crm-code` "contact" and "company".
- **What `askPlan` does, in this order** (the order of `writeAdTexts`); each "no" ends it, with no model asked:
  1. the tenant's state by `runtimeReader()` (a hook for tests): none, `advertising.planner` not among `features`, or `billing.stage`
     `restricted` or `shut`: `ai_off`, nothing counted;
  2. `factsMayLeave(db)` false: `ai_off`, nothing counted. The words in the request are stored ones, so the setting `ai.sends` is asked
     again here: the tenant may have switched it off since `gather`;
  3. `refuseAiCall({ tenantId, limits: state.limits, billing: state.billing, at, counters })` gives a refusal: `allowance`. It asks the AI tokens
     of the month first and then counts one of the tenant's requests of the day. **Never `countDaily` alone**, which knows no month;
  4. `counted()` false: `allowance` (it is the run's own count);
  5. `counters.add('ai_requests', 1)`, the one request on `routeOf(state.features)`, and in `finally` one
     `writeAiUsage(hooks.usage ?? defaultUsageWriter, tenantId, counters, at)`, also after a refusal of the model or a throw.
     `failed` is `countFailedAsk(counters, 'ads.plan', error, signal)`: a request cut off is one `ai_turns_unmetered`, as for every caller but the ad text.
  `ModelUnavailableError('route')` is `ai_off`, `('provider')` is thrown on; so is the plain error of `refuseAiCall` when the month's use
  cannot be read: the job tries again. No transaction is open meanwhile.
- **One call of `askPlan` is one request**: two of 16 seconds do not fit the 20 seconds of a job run. `options` is
  `{ instruction, signal, counted, now, before? }`: `now` is the caller's UTC instant, for the day and the month (this folder reads no
  clock, and `adsNow` is TADS's); `before` `{ said, problems }` is the answer that failed, and makes this the
  repair; `not_valid` also gives `said`, for the caller to store. The repair is the run's next slice (TADAS10d); one repair, as
  Q41.1415 says, is its rule. Problems are named by path and code and quote only the model's own words, escaped. A live answer of the
  wrong shape comes back as `misshapen` with `said` alone: `ask.ts` reads `said` itself to name path and code. One DECISIONS line.
- `PlanAskInput` is filled **only from the stored `GatheredBrief`**, never from facts read anew: persons and facts for members only are
  left out there (TADAS04d), and this step has no rule of its own for either; `running` and `business.name` are our own words and the
  tenant's name.
- `ask.ts`: `PlanAskInput`, `PlanIdeas` of Q41.1415 word for word; `MAX_KEYWORDS_PER_GROUP` = 30; `instructionHash(text)`
  (SHA-256), which TADAS10d stores with the run; `limitsFor({ platform, accounts, campaigns, restricted })` with the 16 ad
  groups of the whole run shared over the accounts. **`campaigns`, 1 or 2, is a plain input: nothing here reads a budget row or
  knows an amount**; TADAS07c decides it.
- The answer: a strict zod schema (an unknown member at any depth refuses), then every number exists, lengths, counts, no
  control characters, `kinds` and `facets` allowed, no keyword outside `search`, negatives only at Google and Microsoft. In a
  restricted trade no facet, but `job_function` at LinkedIn for `employment`. It stands as one pure function, exported with the closed list of
  its codes: `checkIdeas(value, input): { ideas: PlanIdeas } | { problems: { path, code }[] }`. TADAS02c plays its bad answers against it.
- `<` and `>` as in the ad text (`\u003c`); `neutral` of the knowledge model is not used, since only `knowledge.ts` may import that folder.
- Task row `{ model: 'default', effort: 'high', maxOutputTokens: 6000 }`, `tools: {}`, `timeoutMs` 16,000, `maxRetries` 0. `pnpm ai:eval --task
  ads.plan` and its case folder come with TADAS14a; the eval's own tests must still pass until then.

## Done when

- `ask.test.ts` with the stand-in: a right answer; each refused member (budget, bid, limit, date, platform, account, address,
  file); each check of the answer, the facets of restricted trades among them; the repair with `before`; time-out, provider
  failure, wrong shape, refusal; key off, no route, stage `restricted` and `shut`; `ai.sends` set to `off` after `gather`; the tokens of the month used up,
  with no request of the day taken; the requests of the day used up; `counted` false; no error text holds the prompt
- the usage: one `ai_requests` and the tokens under `ai_tokens.ads.plan`, written once, after an answer, a refusal and a throw; a
  time-out also one `ai_turns_unmetered`
- exactly one request per call, whatever the answer
- the request's `system` equals the text passed in, byte for byte, also with another text, and `instructionHash` is its hash; a
  fact that closes the marker stays data; the names, addresses and numbers of persons and the facts for members only planted as in
  TADAS04d stand nowhere in the request; tenant B's words are in no request of tenant A
- the tests of the ad text pass unchanged; `model-callers.test.ts`, `ads-connectors.test.ts` and `contract.test.ts` pass;
  `node tools/checks/automations-registered.mjs`, `feature-keys.mjs`, `ai-tasks.mjs` and `neutral-words.mjs` there exit 0
- **the gate** (order 1263 of the board: a step runs the tests of the packages it touches and of those that use them; the whole
  `pnpm verify` comes after TADAS02c, the third step): every command of `node autobuild/steps/tada-checks.mjs gate TADAS08` without
  `--shard` passes in your hands. Those with `--shard` take 65 to 130 minutes together, because nearly every package uses `@erp/config`,
  and are run by the gate; do not run them twice, a red one comes back to you. No `save`. The report has `Rule 14:`, `Provides:`,
  `Size:` and `Whole run:` (with TADAS02c)

## Out of scope

- Texts (TADAS09b), the evaluation (TADAS14a), turning ideas into a plan (TADAS09c). Switching the key on.

## Review

By an agent that did not see the work, on Opus at high effort. Compare the moved helpers with the old ones line by line. Write
five facts that try to give orders and read the request they make. Look for a way to a request that is not counted, not refused at
the end of the month or not stopped by `ai.sends`. Confirm that nothing of the step reads or assumes TADS, TADM or TADC, and write in
the review report, under `Look again when TADS is in main:`, what must be looked at again then, or "none".
