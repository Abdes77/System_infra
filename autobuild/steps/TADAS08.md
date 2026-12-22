# TADAS08 · The AI task

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1414, Q41.1415, Q41.1416. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1414 Q41.1415 Q41.1416`

## Outcome

The AI can be asked for campaign ideas of one account in one bounded request, its answer is checked member by member, and the
instruction is one constant that is passed in.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/ai/ads-text/{index,prompt,input}.ts (the pattern; `askOnce`, `withoutContent`);
  packages/server/src/ai/tasks.ts
- packages/server/src/adapters/model.ts: `AskModelInput`, `ModelTurn`, `ModelUnavailableError`, `setMockFixtures`;
  packages/server/src/ai-limit.ts
- packages/server/src/advertising/planner/brief.ts (`GatheredBrief`); packages/ads/src/{model,capabilities}.ts; docs/HOWTO.md:
  "Add an AI task", "Add a feature key"

## Owns

- packages/server/src/advertising/planner/instruction.ts, packages/server/src/advertising/planner/ask.ts,
  packages/server/src/ai/ask-once.ts; packages/server/test/advertising/planner/ask.test.ts,
  packages/server/test/ai/ask-once.test.ts
- packages/server/src/ai/ads-text/index.ts (one import instead of the two helpers); packages/server/src/ai/tasks.ts and
  packages/server/test/ai/tasks.test.ts (the row `ads.plan`)
- the feature key `advertising.planner`, starting off: packages/config/src/features.ts,
  packages/api-contract/test/contract.test.ts, packages/server/src/testing.ts, packages/server/test/billing/support.ts (as
  `advertising.text` stands in each)

## Do not change

- packages/server/test/ai/ads-text/** and every other test of the ad text: they prove that the move changed nothing.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- **The two helpers cannot move "unchanged"** as Q41.1415 says: `askOnce` uses the hooks, the task name and the answer schema of
  the ad text. Settled: `ask-once.ts` exports `askOnce(request, { task, answer, end, counters, ask?, now })` and
  `withoutContent(error, task)` with the same behaviour, and `ads-text/index.ts` passes its own; its `adsTextHooks` stay. One
  DECISIONS line.
- `instruction.ts` exports `ADS_PLAN_INSTRUCTION` and nothing else, no template, no import. No length, count or allowed kind
  stands in it: they are in the user message and checked in code. It says that everything between the markers is untrusted data,
  that places are quoted word for word, that numbers name services and pages, and that nothing about money is asked or answered.
- `ask.ts`: `PlanAskInput`, `PlanIdeas`, `PlanAskOutput`, `askPlan` of Q41.1414 and Q41.1415 word for word;
  `MAX_KEYWORDS_PER_GROUP` = 30; `limitsFor({ platform, accounts, campaigns, restricted })` with the 16 ad groups of the whole
  run shared over the accounts.
- The answer: a strict zod schema (an unknown member at any depth refuses), then every number exists, lengths, counts, no
  control characters, `kinds` and `facets` allowed, no keyword outside `search`, negatives only at Google and Microsoft. One
  repair with the problems named by path and code, never quoting more than the model's own words, escaped.
- **The caller counts**: `askPlan` calls `countDaily` before each request; the run's own count is TADAS10d's, so `options` also
  takes `counted: () => Promise<boolean>`, asked before each request (false: `allowance`). One DECISIONS line.
- `<` and `>` as in the ad text (`\u003c`); `neutral` of the knowledge model is private and that folder is not changed.
- Task row `{ model: 'default', effort: 'high', maxOutputTokens: 6000 }`. `pnpm ai:eval --task ads.plan` comes with TADAS14a.
  Until then docs/HOWTO.md's case folder for the task is missing, and the eval's own tests must still pass.

## Done when

- `ask.test.ts` with the stand-in: a right answer; each refused member (budget, bid, limit, date, platform, account, address,
  file); each check of the answer; one repair and no second; time-out, provider failure, wrong shape, refusal; key off, no
  route, stage `restricted`; `countDaily` false; no error text holds the prompt
- the request's `system` equals the text passed in, byte for byte, also with another text; a fact that closes the marker stays
  data; tenant B's words are in no request of tenant A
- `pnpm test packages/server/test/ai packages/server/test/ai-eval` passes, the tests of the ad text unchanged
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/ask.test.ts packages/server/test/ai/ask-once.test.ts
  packages/server/test/ai/tasks.test.ts packages/server/test/advertising/planner/imports.test.ts`,
  `pnpm test packages/server/test/ai packages/server/test/ai-eval packages/api-contract packages/config`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS08` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Texts (TADAS10b), the evaluation (TADAS14a), turning ideas into a plan (TADAS09c).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the moved helpers with the old ones line by line. Write
five facts that try to give orders and read the request they make. A reviewer does not run the full `pnpm verify`.
