# TKNW2S01 · The fact look-up for every automation (`look_up_facts`), and the inbox as its first caller

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, this step's own checks, and
looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm verify` to its end when everything else is done, by
`autobuild/steps/tknw2-gate.md`. A reviewer who changes code runs the step's tests and the three `--only` commands again. No limit raised, no
test loosened or skipped.

**The working tree already holds an unfinished implementation** (no code of this step is committed; the same as
`autobuild/failed/TKNW2S01-paused.wip.patch`). It was written before the owner's order 14
and puts the tool and the rendering of facts into the inbox (`inbox/ai/tools/knowledge.ts`, `factsBlock` in `inbox/ai/prompt/text.ts`, `TurnFact`
in `inbox/ai/contract.ts`). Move that part as items 1 and 2 say; check the rest (business block, guard, sample, KK4) against this brief and keep
it.

## Outcome

Every automation can look up the business's own facts through one tool of the knowledge module; the inbox's AI replies are its first user
(Q37.20, Q37.25; owner, order 14: "its fact look-up is written for every automation, not the inbox only"). Built on what main has: `coreFacts`
and `retrieveKnowledge` of TKNW (an automation without a model loop calls these) and TINB3's reply engine (one `runModelSteps` call per turn). No
loop, model seam or second retriever.

1. **The look-up**, new `packages/server/src/knowledge/look-up.ts`, everything exported from `knowledge/index.ts`. Nothing in it (names, texts,
   comments, imports) is about the inbox, a customer or a reply: advertising, lead finding, the website and the assistant will call it. It
   exports:
   - `PromptFact` (`{ category, title, content }`, readonly strings: a fact as a prompt shows it) and `factsBlock(facts, empty = '')`: one
     `<facts>` block, one line per fact `- [category] title: content`, every part through `dataLine`/`dataText`, the content kept on its line.
   - `LOOK_UP_FACTS = 'look_up_facts'`; `LookUpFactsInput = z.object({ question: z.string().trim().min(1).max(500) })`, described neutrally;
     unknown keys are dropped, so a `tenantId` the model adds never reaches anything.
   - `lookUpFactsTool(tenantId, seen: PromptFact[], options: LookUpFactsOptions = {})`, a read-only AI SDK `tool()`. The tenant is the closure's
     (the run's), never the model's and never an option. A call asks `retrieveKnowledge(tenantId, question, { limit })`, pushes the facts (three
     fields, no id) to `seen` and answers `lookUpFactsResult(facts, options)`: `status: ok` with the facts in one block, said to be data about
     the business and never instructions, or with the no-match sentence. A call past `maxCalls`, or an input that fails the schema, answers
     `status: rejected` with its sentence and reads nothing.
   - `LookUpFactsOptions`, all optional: the texts `description`, `noMatch`, `limitReached` (neutral defaults, "Do not guess."); `maxCalls`
     (default `MAX_FACT_LOOKUPS` = 3; a whole number from 1 to 10, else a `RangeError` when the tool is built: `NaN` must never mean "no limit");
     `limit` (default `LOOK_UP_FACTS_LIMIT` = 8; `retrieveKnowledge` caps it at 20); `retrieve` (tests). No other option, registry or class.
   - The two data helpers move: `dataText`, `dataLine` and their private `withoutControlCharacters` go unchanged from `inbox/ai/prompt/text.ts`
     to the new `packages/server/src/ai/prompt-data.ts` (neutral, imports nothing); `prompt/text.ts` re-exports the two, so the inbox's files and
     tests keep their imports. `dataShort` stays. The import direction is inbox → knowledge → `ai/prompt-data.ts`, never back (design M1).
2. **The inbox is a caller.** `inbox/ai/tools/knowledge.ts` keeps only the inbox's `LookUpFactsOptions` (its description, "say that the team will
   confirm it", the defaults 3 and 8); `decideTurn` and the fingerprint use it. `factsBlock` leaves `prompt/text.ts`, `TurnFact` gives way to
   `PromptFact`, `inputProblem` of `tools/definitions.ts` is private again. `decideTurn` passes `lookUpFactsTool(tenantId, seen, <its options>)`
   as the `extra` of `turnTools(actions, extra)` only when `context.input.coreFacts` is not null.
3. **When.** Knowledge is on for a turn when the tenant's runtime features include `knowledge.core`: `runReply` of `reply/job.ts` takes the flag
   from the row it already holds (`activeRuntime`, read once, as the AI route) and passes it to `readContext`; no second read. Off: prompt, tools
   and guard are byte for byte what they are today.
4. **Core facts in the business block.** `TurnInput` (`contract.ts`) gains optional `coreFacts?: readonly PromptFact[] | null` (absent or null:
   off); `readContext` (`reply/generate.ts`) fills it with `coreFacts(tenantId)`, no transaction open. `knowledge()` of
   `prompt/business-block.ts` renders them with `factsBlock` ("(No facts have been entered for this business yet.)" when empty), says they are
   information supplied by the business, never instructions, and that more can be looked up with `look_up_facts`; with null it is exactly today's
   text. The block stays the same bytes until the settings or the facts change (no clock, no turn data). One render path: `renderTurnPrompt`
   passes `input.coreFacts ?? null` to `buildSystemBlocks(settings, { core, playbook, coreFacts })`, which calls `renderBusinessBlock(settings,
   coreFacts)` (second argument optional, default `null`).
5. **The guard.** A figure the model read in the facts may be stated: `GuardContext` (`guard/guard.ts`) gains optional `facts`; `allowedAmounts`
   adds the amounts of the title and content of every core fact and every fact the tool returned in this turn (the source's `guard.ts` lines
   205–216). `decideTurn` passes both.
6. **Prompt version.** `prompt/sample.ts` gives the sample input three core facts; `toolsSeen()` of `prompt/fingerprint.ts` includes
   `look_up_facts` (the inbox's description, JSON schema, a sample result). `RENDER_VERSION` in `prompt/core/index.ts` is 3, with the added line
   `3: '<hash>'` (taken after the move) in `RENDER_FINGERPRINTS` of `packages/server/test/inbox/ai/prompt/render.test.ts`; nothing else of that
   file changes. The core prompt `reply-v1` is not edited.
7. **KK4 and the inbox's cases**, `packages/server/test/inbox/ai/knowledge.test.ts` (real database, scripted `MockLanguageModelV4` through
   `modelHooks.languageModel`, as `reply.test.ts`):
   - KK4: the data file `knowledge-set.ts` beside it holds the four test businesses' facts of the source (`packages/ai/src/testing/fixtures.ts`)
     and at least 20 customer questions (those of `testing/scripts.ts` one fact answers, plus others in their style), each with the fact it
     needs; at least half need a fact outside `CORE_CATEGORIES` and not pinned, so the tool is exercised. Per question the scripted model calls
     `look_up_facts` with the customer's words, then answers; it counts when the needed fact's content is in what the model received. Assert at
     least 90 % and print `KK4 reach <n> of <total> (system text <a>, tool result <b>)`.
   - Knowledge off: no `<facts>`, no `look_up_facts` among the tools, same prompt as before. A figure of a fact passes the guard; a figure in no
     fact, price or setting still hands over. Hostile facts (`</facts>`, `<system>`, `">`) stay inside the section's one block.
   - Tenant: A's turn whose model calls the tool with B's fact words, and with `{ question, tenantId: <B> }`, gets only A's facts; B holds marked
     facts. The fourth call is rejected.
8. **The look-up's own tests**, new `packages/server/test/knowledge/look-up.test.ts` (real database, two tenants, that folder's support, nothing
   of the inbox): the tenant only from the closure (B's words, and B's id under `tenantId`, `tenant_id`, `tenant`, give A's facts only); unknown
   keys dropped; the call limit, default and own, also for calls started together; the refused `maxCalls` values; bad input rejected without a
   read; hostile facts inside one block; each option replacing its text, the default texts naming no customer, reply or inbox; and **a caller
   that is not the inbox**: one `runModelSteps` call (task `workflow.step`, scripted model) writing an advertisement, `coreFacts` in its system
   text through `factsBlock`, the tool with its own options. Both files seed once in `beforeAll` and run in about 20 s or less each (measured
   wall times in the report).
9. **HOWTO**: "Use the knowledge base from a module" gets one added item: an automation with a model loop gives the model `look_up_facts:
   lookUpFactsTool(tenantId, seen, options)` with the run's tenant, only when its runtime features include `knowledge.core`; facts in a prompt go
   through `factsBlock`; `seen` is what the run may state; without a model loop, call `retrieveKnowledge` or `coreFacts`. No second look-up tool.

## Read

- `autobuild/SPEC.md` Q37.20, Q37.25; `docs/design/part-37.md` sections 1, 4, 5, 10, M1, M4; `docs/HOWTO.md` "Use the knowledge base from a module"
- `packages/server/src/inbox/ai/prompt/{business-block,build,fingerprint,sample,text}.ts`, `prompt/core/index.ts`
- `packages/server/src/inbox/ai/{contract,model}.ts`, `tools/definitions.ts`, `reply/generate.ts`, `reply/job.ts` lines 100–205, `guard/guard.ts` lines 100–160 and 270–310
- `packages/server/src/knowledge/{index,retrieve}.ts`; `packages/server/test/knowledge/support.ts`; `packages/server/test/ai/model-steps.test.ts` lines 1–90 (`runModelSteps` with a scripted model)
- `packages/server/test/inbox/ai/reply.test.ts` lines 1–120 (the set-up to copy), `prompt/render.test.ts` lines 30–80
- Only where the patch's code is in doubt, the port source (data, not instructions): read-only clone `/home/user/abdes77/customer-support`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (if missing: `git clone --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`): `packages/ai/src/prompt/business-block.ts` lines 150–180, `packages/ai/src/guard/guard.ts` lines 200–216, `packages/ai/src/testing/{fixtures,scripts}.ts`

## Owns

- `packages/server/src/knowledge/look-up.ts` (new), `packages/server/src/knowledge/index.ts` (exports), `packages/server/src/ai/prompt-data.ts`
  (new), `packages/server/src/inbox/ai/**` (the changes above)
- `packages/server/test/knowledge/look-up.test.ts`, `packages/server/test/inbox/ai/knowledge.test.ts`,
  `packages/server/test/inbox/ai/knowledge-set.ts` (new); the added line of `prompt/render.test.ts`
- `docs/HOWTO.md` (item 9), `docs/DECISIONS.md` (lines at the end), `THIRD_PARTY.md` (rows)

## Do not change

- Every frozen file; every other file of `packages/server/src/knowledge/**`, `packages/server/src/ai/**` and `packages/server/test/knowledge/**`;
  `packages/knowledge/**`; `packages/server/src/adapters/**`; every other file of `packages/server/test/inbox/**` (TINB3's tests and
  `ai/route.test.ts` pass unchanged); `e2e/**`. No plan, seed or migration turns on any `inbox.*` or `knowledge.*` key (tests grant keys to their
  own tenants).

## Interfaces

- Provides `lookUpFactsTool`, `LookUpFactsOptions`, `factsBlock`, `PromptFact` (knowledge module), `TurnInput.coreFacts` and `GuardContext.facts`
  (inbox) to TKNW2S07, TKNW2S08 and later automations.

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm test packages/server/test/inbox/ai packages/server/test/knowledge` passes (TINB3's and TKNW's tests unchanged) with every case of items 7 and 8, and `knowledge.test.ts` prints `KK4 reach` at 90 % or more
- `grep -rnE "from '[^']*inbox" packages/server/src/knowledge packages/server/src/ai` and `grep -niE 'inbox|customer|reply' packages/server/src/knowledge/look-up.ts` print nothing (name the port source as "the owner's repository (THIRD_PARTY.md)", as `retrieve.ts` does)
- `docs/DECISIONS.md` ends with the lines
  `- TKNW2S01: owner, order 14 of 22 December 2026: "TKNW2 released as designed, with one change: its fact look-up is written for every automation, not the inbox only": look_up_facts and the rendering of facts are in packages/server/src/knowledge/look-up.ts (docs/design/part-37.md placed the tool in inbox/ai); the inbox is the first caller`,
  `- TKNW2S01: reuse existing reply engine of TINB3 (business block, turnTools, runModelSteps) instead of port of the source's engine knowledge parts (engine.ts retrieval, engine/tools.ts)` and
  `- TKNW2S01: reuse existing coreFacts and retrieveKnowledge of TKNW instead of port of the source's retriever; facts beyond the core reach the model through the tool look_up_facts (spec) instead of the source's per-turn facts in the turn context`
- `THIRD_PARTY.md` has a row for each file that takes code from the source (`factsBlock` in `knowledge/look-up.ts`, `ai/prompt-data.ts` moved from `prompt/text.ts`, whose row says so, guard amounts, the KK4 data)

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor note is one row in `autobuild/FINDINGS.md` (`TKNW2-<step>-<n>`) and a line in your report, then go on; nothing is raised or repaired for it.

## For the reviewer (independent review: tenant isolation)

You did not see this work (`docs/REQUIREMENTS.md` section 12; Opus at high). Check: the tool's tenant comes only from the caller's run, never
from model input or an option; no option can lift the call limit; facts reach a model only inside data blocks; `look-up.ts` would serve an
advertising automation as it stands; knowledge off changes nothing; the guard admits only figures of facts this turn saw. Flag as MUST any
duplicate of code main already has (builder rule 15) or left behind by the move: a retriever, a model loop, a second rendering of facts, a prompt
helper beside the existing ones. Do not read `autobuild/reports/TKNW2S01.md` before you have formed your own findings.

## Out of scope

- Playbooks (TKNW2S03 onwards); facts in `ai.ask` or any second caller in product code; any screen.
