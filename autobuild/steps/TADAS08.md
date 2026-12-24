# TADAS08 · The AI task

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1414 Q41.1415 Q41.1416 Q41.1408`

## Outcome

The AI can be asked for campaign ideas of one account in one bounded request, its answer is checked member by member, and the
instruction is one constant that is passed in.

## Read

- autobuild/steps/TADA-contract.md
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
- The contract file, section 3, "Never edited".

- That folder was neither in this branch nor in main on 24 December 2026, and a protect list with one missing path protects
  nothing. If `git ls-files packages/server/test/ai/ads-text` prints nothing when the other tracks are merged, the path is
  corrected in plan.json (replan) before this step starts.

## Interfaces and what is settled

- **The two helpers cannot move "unchanged"** as Q41.1415 says: `askOnce` uses the hooks, the task name and the answer schema of
  the ad text. Settled: `ask-once.ts` exports `askOnce(request, { task, answer, end, counters, ask?, now })` and
  `withoutContent(error, task)` with the same behaviour, and `ads-text/index.ts` passes its own; its `adsTextHooks` stay. One
  DECISIONS line.
- `instruction.ts` exports `ADS_PLAN_INSTRUCTION` and nothing else, no template, no import. No length, count or allowed kind
  stands in it: they are in the user message and checked in code. It says that everything between the markers is untrusted data,
  that places are quoted word for word **and named as the quote writes them, never translated**, that numbers name services and
  pages, and that nothing about money is asked or answered.
- **One call of `askPlan` is one request**: two of 16 seconds do not fit the 20 seconds of a job run. `options` is
  `{ instruction, signal, counted, before? }`: `before` `{ said, problems }` is the answer that failed, and makes this the
  repair; `not_valid` also gives `said`, for the caller to store. The repair is the run's next slice (TADAS10d); one repair, as
  Q41.1415 says, is its rule. Problems are named by path and code and quote only the model's own words, escaped. One DECISIONS
  line.
- `PlanAskInput` is filled **only from the stored `GatheredBrief`**, never from facts read anew: persons are left out there
  (TADAS04d), and this step has no rule of its own for it; `running` and `business.name` are our own words and the tenant's
  name.
- `counted: () => Promise<boolean>` is asked before the request, after `countDaily` (false: `allowance`): it is the run's own
  count.
- `ask.ts`: `PlanAskInput`, `PlanIdeas` of Q41.1415 word for word; `MAX_KEYWORDS_PER_GROUP` = 30; `instructionHash(text)`
  (SHA-256), which TADAS10d stores with the run; `limitsFor({ platform, accounts, campaigns, restricted })` with the 16 ad
  groups of the whole run shared over the accounts. **`campaigns`, 1 or 2, is a plain input: nothing here reads a budget row or
  knows an amount**; TADAS07c decides it.
- The answer: a strict zod schema (an unknown member at any depth refuses), then every number exists, lengths, counts, no
  control characters, `kinds` and `facets` allowed, no keyword outside `search`, negatives only at Google and Microsoft. In a
  restricted trade no facet, but `job_function` at LinkedIn for `employment`.
- `<` and `>` as in the ad text (`\u003c`); `neutral` of the knowledge model is private and that folder is not changed.
- Task row `{ model: 'default', effort: 'high', maxOutputTokens: 6000 }`. `pnpm ai:eval --task ads.plan` and its case folder
  come with TADAS14a; the eval's own tests must still pass until then.

## Done when

- `ask.test.ts` with the stand-in: a right answer; each refused member (budget, bid, limit, date, platform, account, address,
  file); each check of the answer, the facets of restricted trades among them; the repair with `before`; time-out, provider
  failure, wrong shape, refusal; key off, no route, stage `restricted`; `countDaily` false; `counted` false; no error text holds
  the prompt
- exactly one request per call, whatever the answer
- the request's `system` equals the text passed in, byte for byte, also with another text, and `instructionHash` is its hash; a
  fact that closes the marker stays data; the names, addresses and numbers of persons planted in the facts (as in TADAS04d)
  stand nowhere in the request; tenant B's words are in no request of tenant A
- the tests of the ad text pass unchanged
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS08` passes, last of all your `save TADAS08` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Texts (TADAS09b), the evaluation (TADAS14a), turning ideas into a plan (TADAS09c).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the moved helpers with the old ones line by line. Write
five facts that try to give orders and read the request they make.
