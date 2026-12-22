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
