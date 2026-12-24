# Plan review of track TKNW2

## Round 1 (coordinator, 18 December 2026): applied

- A. The generation is not in the fleet tick or the admin cron route: it is its own runner loop in
  the staff worker (`startPlaybookRunner`, beside `startFleetTicks` in `apps/admin/server/worker.ts`),
  call timeout 8 min, lease 10 min (parameters; the runner refuses a lease shorter than the timeout
  plus 60 s). Tests: lease > timeout; `runFleetTick` never claims a playbook row (TKNW2S05b), and
  attack 10 (TKNW2S08). DECISIONS line of TKNW2S05b and TKNW2S10's architecture text updated.
- B. One generation is one `runModelSteps` call; research advances through the client tool
  `finish_research_step`, repairs through `submit_playbook`'s results, `prepareStep` gives the phase
  note and tool choice, `done` stops, step limit 12, the SDK's own retries. No slices, no checkpoint:
  the platform table has no `research` column; a lost lease starts again from `brief` (attempts
  counted on the row, the third fails it).
- C. TKNW2S05 split: TKNW2S05a (adapter task `knowledge.playbook`, `model-task.test.ts`, `pause_turn`
  handling read from the installed provider, review opus high) and TKNW2S05 (research conversation,
  KK5, strict-subset unit test, a scripted paused step; adapters protected).
- D. The segment is `tradeSegment(InboxAiSettings.playbook.trade)` (helper in
  `@erp/knowledge/playbooks`, the normalisation `placeholderPlaybook` applies); 3710 has no
  `segment` section; attack 5 reworded; DECISIONS "reuse existing inbox setting playbook.trade
  instead of a segment override row (spec default)" in TKNW2S07.
- E–H, SHOULD 1–16 applied as listed in the coordinator's message (S10 keeps kind `accept`, as
  TKNW and TSET did, to keep the last step an accept step without a warning).

## Rule for the orchestrator: timings near a limit

A gate or accept-suite failure whose only cause is `pnpm verify` or `pnpm test:e2e` timing out is a
timing near a limit (`autobuild/CHAIN.md` "Keep going"): one row in `autobuild/FINDINGS.md`, the
gate is run again, nothing is raised and nothing is repaired. Every brief says so.

## Models

`plan.models` lists `haiku`, `sonnet`, `opus` only: no step and no review uses Fable (owner, 9
December 2026). If any tooling ever prints `fable` for a step or a retry, that agent runs on `opus`
at `high` and a row goes into `autobuild/FABLE_OWED.md` (track, step, what Fable was to do).

## Rejected

- Builders running only narrow parts of `pnpm verify`: builder rule 7 of `autobuild/RULES.md`
  already governs that.
- TKNW2S09 on sonnet: kept on opus medium (spec).
- `skip_verify` on TKNW2S10: kept off; a documents step runs the full `pnpm verify` (CLAUDE.md).

## Validate

`node autobuild/ab.mjs validate`: valid, 11 steps, no errors, no warnings.

## Round 2: merge of main, 22 December 2026

Main (about 40 pull requests, merge commit 370f41d1) is in the branch. The plan and briefs were read against the
code as it is now; what is required did not change. Where this section and round 1 differ, this section holds.

### Reuse: T13C and T13E are in main

- **TKNW2S05a is dropped.** `runModelSteps` now has a task, `stopWhen`, `lastStepNote`, a tools factory, `onStep`,
  `spent`, `usage`, `stop` and the refusal fallback. TKNW2S05 adds only the task row `knowledge.playbook`
  (`packages/server/src/ai/tasks.ts`) and the provider's web search tool (`adapters/web-search.ts`), and does not
  change `model.ts`. Its DECISIONS line says that T13C has merged and its adapter and task table are reused.
- Not added: `prepareStep` (the tool results drive the research; the adapter keeps its own last-step rule, and the
  model always thinks, so no tool choice is forced), `modelHooks.webSearch` and `webSearchReady` (`stepsModelReady`
  answers it), `sources` and `responseMessages` (the SDK gives a tool's `execute` the earlier messages).
- `pause_turn`, read in the installed SDK: `generateText` goes on by itself while a web search call waits for its
  result, and ends otherwise. Nothing is added; TKNW2S05 has a scripted case.
- The runner's loop (TKNW2S05b) is main's `startFleetTicks({ tick, everyMs, budgetMs })` with `withFleetTicks` for a
  list of loops (T11E), instead of a loop of its own. `FLEET_TICKS=off` turns it off with the others.

### Corrected against the merged code

- TKNW2S01: the runtime row is `activeRuntime` and `decideTurn` takes the route; `ai/route.test.ts` joined the
  protected tests; `RENDER_VERSION` is still 2, so 3 stands; a partial build may be in the working tree.
- TKNW2S02: an own row `CF-8 (TKNW2S02)` in `docs/THREAT_MODEL.md` (its table has five cells, and later tracks add a
  row instead of editing the first one); the shared lists are not sorted; not one of `ACROSS_TENANTS`.
- TKNW2S06: the description of `staff.playbooks.generate` is redacted from the audit row, as `templates.aiPropose`'s.
- TKNW2S07: the key goes after `ai.builder` and is left out of the two test plans (`testing.ts`, `billing/support.ts`).

### Rules in force since 21 and 22 December (`autobuild/COORDINATION.md` 3, 7, 10; `autobuild/CHAIN_C.md` 8, 9)

- Every step but TKNW2S09 has `skip_verify` and, as checks, `node tools/verify.mjs --only typecheck|lint|check`, its
  own checks and the report line `Verify: exit 0 in <n> s` of one full run (`autobuild/steps/tknw2-gate.md`; the form
  of T13E). This replaces round 1's "`skip_verify` on TKNW2S10: kept off": its builder still runs the full verify.
- TKNW2S09 keeps the full verify in `accept:run`, as a run of its own at the end. **Risk for the orchestrator:** main's
  last recorded reading of that suite (`docs/acceptance/suites.json`, 21 December) is a timeout at 1,001 s. If
  TKNW2S09 fails there on time only, replan it to the form of T14SS08 (the `verify` suite left out for time only, the
  `Verify: exit 0` line of a full run required), never a raised limit.
- Ids: rows of `autobuild/FINDINGS.md` `TKNW2-<step>-<n>`, KPIs `TKNW2-KK4` and `TKNW2-KK5`, HUMAN_TODO `9.TKNW2-1`.
  `findings.mjs --schema` accepts only `F-` and digits (and digits for the item of an open finding), so security
  findings take the track's migration block: `F-3710` and on, `12.3710` and on, titles starting `TKNW2: `.
- Nothing stops the staff worker when a key is missing: the runner stays off, says so and ends waiting rows.
- TKNW2S10 writes the `Deploy:` line; `origin/main` is not merged before the closing.
- The commit trailer names Claude Opus 5.6.

`node autobuild/ab.mjs validate`: valid, 10 steps, no errors, no warnings.

## Round 3: order 14, 22 December 2026

The owner's order: "TKNW2 released as designed, with one change: its fact look-up is written for every automation, not
the inbox only." Where this section and rounds 1 and 2 differ, this section holds.

### The look-up

- TKNW2S01 puts it in the knowledge module: `packages/server/src/knowledge/look-up.ts` with `lookUpFactsTool(tenantId,
  seen, options)`, `LookUpFactsOptions`, `LookUpFactsInput`, `lookUpFactsResult`, `factsBlock`, `PromptFact`,
  `LOOK_UP_FACTS`, `MAX_FACT_LOOKUPS`, `LOOK_UP_FACTS_LIMIT`, exported from the module's index. Texts and limits are
  options with neutral defaults; the tenant is never an option. An automation without a model loop calls the existing
  `retrieveKnowledge` and `coreFacts`: no second retriever.
- The inbox is the first caller and keeps only its wording. `dataText` and `dataLine` move to the neutral
  `packages/server/src/ai/prompt-data.ts`; the inbox's `prompt/text.ts` re-exports them, so its other files and TINB3's
  tests stay as they are. Rejected: putting them in the knowledge module (the inbox uses them for customer text) and the
  cleaning functions of `@erp/knowledge` (other bytes, so another prompt).
- The patch `autobuild/failed/TKNW2S01-paused.wip.patch` has the older shape (tool in the inbox): the brief says what is
  moved and that the rest is checked and kept. The hash of render version 3 is taken again after the move.
- TKNW2S07: `playbookFor(tenantId, segment)` is read from the knowledge module by any automation; its first caller, the
  inbox, gives the segment from its own setting. TKNW2S08 has attack 13 for the look-up without the inbox. HOWTO: TKNW2S01
  writes the item on the look-up, TKNW2S10 checks it and adds the line on `playbookFor`.
- `docs/design/part-37.md` still says the tool is in `inbox/ai`; designs are not edited by a track, a DECISIONS line of
  TKNW2S01 quotes the order.

### Models (`autobuild/COORDINATION.md` section 13 of 22 December, on the owner's plan branch; order 14 puts it in force)

| Work | Model | Steps |
| --- | --- | --- |
| Written spec, one package (or measurements and documents), named tests | sonnet, medium | S01, S09, S10 |
| Across packages, on the database, on concurrency | opus, high | S02, S03, S05, S05b, S06, S07, S08 |
| Every step review, by an agent that did not see the work | opus, high | all |
| The one independent review before the merge: tenant isolation and permissions | fable, high | whole track, below |

This replaces "Models" of round 1, its "TKNW2S09 on sonnet: kept on opus", and for this track the section "Fable reviews
wait for the owner" of `autobuild/CHAIN.md`. TKNW2S01, S02, S06 and S07 write no `FABLE_OWED.md` row any more.

### The Fable review of the whole track (the orchestrator starts it; the plan cannot)

`ab.mjs` refuses a review on `fable` while `plan.models` lacks it (`review model "fable" is not in plan.models`), and
with it in the list the retry ladder sends every third and fourth build attempt to Fable. So `models` stays `haiku`,
`sonnet`, `opus`, TKNW2S08's planned review is opus at high over the whole track, and the orchestrator adds one agent:

1. **When.** In TKNW2S08's review phase: the opus reviewer has written `autobuild/reports/TKNW2S08.review.md`, and
   `gate` has not been run yet. So the same gate proves the Fable reviewer's repairs and the same commit holds them.
   Not after that gate: it issues TKNW2S09 at once, whose protected paths would undo a repair.
2. **Usage first.** Read the account's Fable usage of the week from the session's rate-limit events. Under 70 %: start
   the agent (`subagent_type` as printed for the review, `model` `fable`, `effort` `high`), wait for it, then run the gate.
3. **At 70 % or more, or when no agent can be started on Fable or it ends on a usage limit:** do not wait. The opus
   review stands, and only then write this row at the end of the table of `autobuild/FABLE_OWED.md`, then run the gate:
   `| TKNW2 | TKNW2S08 (review) | independent whole-track review (look_up_facts for every automation, playbook tables, tenant and staff procedures, generation runner) done on Opus at high; Fable at high owed: <usage n % / no Fable agent> | autobuild/reports/TKNW2S08.review.md |`
4. If the gate later drops the review's changes (two failed tries), the Fable reviewer's went with them: start it again
   in the next try, by the same rules.

TKNW2S09 checks that the report or the row exists. The prompt:

> You are the independent reviewer of a whole track of an unattended software build, before its merge. You saw none of
> the work; nobody can answer a question. The repository root is /home/user/System_infra; work there. 1. Read
> `autobuild/RULES.md`, "Rules for reviewers", and follow it. 2. Read `autobuild/SPEC.md` (Requirements, Order 14) and, in
> `autobuild/steps/TKNW2S08.md`, the outcome and "For the reviewer": that section's scope and checks are yours. 3. The
> changes are `git diff origin/main...HEAD` and what `git diff HEAD` shows (the last reviewer's repairs). Look for ways one
> tenant's data or wording reaches another, a person or tenant does what its permissions do not allow, or a model's input
> or a web page changes what the code does: the general fact look-up as the inbox and as any other automation would call it,
> the two tables and the definer function, `playbookFor` and `knowledge.playbook.*`, `staff.playbooks.*`, the generation
> runner. 4. Form your own findings before you read anything in `autobuild/reports/`. 5. Repair each defect in the working
> tree with a test that fails without the repair, record it as the brief's builder does (`docs/security/findings.json`, ids
> of the block `F-3710` on, `"step": "TKNW2S08"`), weaken no test or limit, run the tests of the brief's "Done when" that
> touch what you changed and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. No commit, no
> `ab.mjs`, no edit of the plan or the briefs. 6. Last, write `autobuild/reports/TKNW2-fable.review.md`: each finding, how
> serious, what you changed, or `No changes needed.` and what you checked.

### Scale and reliability (section 15, only where a line was missing)

- TKNW2S05b had the lease, the restart from the brief and the stale holder that writes nothing. Added: a process killed
  in its third attempt leaves a row that the next pass fails (test); `FLEET_TICKS=off` with a restart turns the runner
  off without a new build, open rows wait; there is no switch per tenant because it works for none.
- TKNW2S07: added that `overrides.setFeature` (one tenant) and `plans.setFeature` (all) switch the playbooks off without
  a deployment, stored overrides stay, and a turn killed or run twice only reads. The facts hang on `knowledge.core` the
  same way.

`node autobuild/ab.mjs validate`: valid, 10 steps, no errors, no warnings.

## Notes carried into the briefs, 23 December 2026

The reports and reviews of TKNW2S03, S05 and S05b held notes for later steps, and a builder reads only its own brief. They
were added to the briefs of TKNW2S06, S07, S08 and S10 as a section "Carried over". No requirement, check or step changed.

## TKNW2S09 and the time of verify, 23 December 2026

Eleven full `pnpm verify` runs of this track took 1,287 to 1,691 s here, so `accept:run --only verify` (limit 1,000 s) can
only end on time. Its place is taken by the stand-in `main` already has, `autobuild/verify-split.mjs` (track T20E): the gate
runs every phase and every test file, each part under the unchanged limit. The builder also runs one full `pnpm verify` to
its end. No limit was raised and no test left out. GitHub's `verify` decides before the merge (COORDINATION.md section 3).

## TKNW2S09, the first review gate, 23 December 2026

The one strict accept run of seven suites failed twice in a row on two different suites (K4 one lost request, then K1 on its
240 s limit). It is split into one check per suite, and K1 runs as `pnpm kpi:k1 --gate` as in the earlier gates of this track. Same
suites, same targets, no limit raised. The review was issued again as its first try, because no reviewer had failed.
