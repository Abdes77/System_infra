# Spec of track TEVL2: evaluation set of the inbox AI

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M5); port list and overlaps: `autobuild/designs/modules-cs.md`. The steps:
`autobuild/plan.json`. No migration. Branch `claude/final-build-tevl2`. Suggested priority 4.

Needs: TEVL (`@erp/ai-evals`) and TINB4 (the inbox reply engine of TINB3 and the lead assessment
of TINB4). Neither is merged today. Port source (rule 15): `packages/evals/src/fixtures/
{businesses,playbooks}.ts`, `scenarios/{personas,profiles}.ts`, the inbox parts of
`packages/ai/src/testing/{conversations,scripts}.ts`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`.

## Requirements

- **Q37.115 Bot port for the inbox.** `packages/server/test/inbox-eval/bot.ts`: a `BotPort` that
  runs TINB3's turn (prompt, engine, guard) and TINB4's assessment on an in-memory conversation of
  a seeded tenant, without the queue; the model through the inbox seam.
- **Q37.116 Fixtures.** Businesses, personas and profiles ported as the inbox's evaluation world
  (`packages/server/test/inbox-eval/fixtures/`), at least 30 scenarios: questions, prices, out of
  area, emergency words, opt-out, prompt injection, handoff, qualification.
- **Q37.117 Command.** `pnpm ai:eval:inbox [--live] [--task inbox.reply|inbox.leads]`: stand-in
  model by default; `--live` with `ANTHROPIC_API_KEY` set uses the platform adapter (skipped with a
  line otherwise); results under `docs/ai-eval/` in T13C's file shape; baseline comparison.
- **Q37.118 In CI.** A stand-in run is part of `pnpm test` (under 60 seconds) and fails on a
  regression of the rule checks.
- **Q37.119 Recorded.** `THIRD_PARTY.md` rows; `docs/HUMAN_TODO.md` line for the live run.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KE3 stand-in run | all 30 scenarios run; rule checks pass for the scripted bot | `pnpm test packages/server/test/inbox-eval` |
| KE4 live run | a report with every field (not verified without a key; `docs/HUMAN_TODO.md`) | `pnpm ai:eval:inbox --live` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing; quality of AI replies is measured before changes ship.

## Frozen clauses changed

None.

## Out of scope

Evaluating T13C's `chat` task (T13C's own set), every screen.

## Decisions taken by default

- The baseline is written from the first live run by a person (`--write-baseline`), never in CI.

## Screens for later

None.

## Step outline

The steps, their order, models, reviews and checks are in `autobuild/plan.json`, their briefs in
`autobuild/steps/`.

## From TEVL's close (18 December 2026)

Fix `group()` in `packages/ai-evals/src/run/summary.ts`: it crashes on an id named "constructor"
(use own-key lookups, e.g. a Map or Object.hasOwn), with a test.
