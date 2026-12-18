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
