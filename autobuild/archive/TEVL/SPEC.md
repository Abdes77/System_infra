# Spec of track TEVL: AI evaluation toolkit (`@erp/ai-evals`)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M4, M5, 10); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TEVLS01` to `TEVLS10`. No migration. Branch
`claude/final-build-tevl`. Suggested priority 4.

Needs, all merged: T00. The package is pure: no database, no network, no `@erp/server` import;
the model is an injected port. Port source (rule 15): `packages/evals/src/{scenarios/{types,matrix,
oracle},simulate/*,grade/*,run/{runner,retry,baseline,summary,verdict,models},report/*,
calibration/*,testing/*}` of `https://github.com/Abdes77/customer-support`, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. Not ported: `run/store.ts`
and `cli.ts` (database-bound; replaced by files), `sandbox/sandbox.ts` (the source's database
sandbox), the home-services fixtures (TEVL2).

Words: a *scenario* is one evaluated conversation (persona, goal, facts the bot should learn); a
*simulated customer* is a model playing the persona; *checks* are rules over the transcript; the
*judge* is a model grading with a *rubric*; *calibration* measures the judge against labelled
transcripts; a *baseline* is a saved run to compare with.

## Overlap with T13C

T13C (prepared) builds `packages/server/test/ai-eval/` (world, case format, runner, checks for the
`chat` task) and `pnpm ai:eval`. This track does not touch those files. It provides a library a
runner may use; T13C's KPI and command stay as they are (design M5).

## Requirements

- **Q37.100 Package.** `packages/ai-evals` (`@erp/ai-evals`), layout and dependency checks
  updated: it imports neither `@erp/server` nor `@erp/db`.
- **Q37.101 Ports.** `ModelPort` (`turn({ system, messages, tools }) → { text, toolCalls, tokens,
  model }`), `BotPort` (`reply(conversation) → { text, actions }`), `Clock`; stand-ins
  (`stand-in-customer.ts`, `stand-in-judge.ts`) that need no model.
- **Q37.102 Scenarios.** Types, matrix (scenario × persona × profile), oracle (what a correct bot
  must do); domain-free: the source's home-services values move to TEVL2 fixtures.
- **Q37.103 Simulation.** The simulated customer and the conversation driver (turn limits, wall
  clock, transcript), ported.
- **Q37.104 Grading.** Rule checks, rubric, judge (strict tool answer, reasons), score; the
  source's `checks.test.ts`, `judge.test.ts`, `score.test.ts` pass with stand-ins.
- **Q37.105 Runs.** Runner (concurrency, per-conversation ceiling, retries), summary, verdict,
  baseline comparison with tolerances; results written as JSON files to a folder the caller names
  (same shape as T13C's `docs/ai-eval/<date>-<task>.json` where the fields match).
- **Q37.106 Reports.** Markdown and a static HTML report file (a generated document, not an app
  screen), ported.
- **Q37.107 Calibration.** Probes and calibration of the judge against labelled transcripts,
  ported.
- **Q37.108 Proof.** `pnpm test packages/ai-evals` runs a full stand-in suite in under 30 seconds;
  `THIRD_PARTY.md` rows.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KE1 library | every ported test passes; a 20-scenario stand-in run finishes in at most 30 s | `pnpm test packages/ai-evals` |
| KE2 baseline | a run equal to its baseline passes; one with a worse score beyond tolerance fails with exit code 1 | `pnpm test packages/ai-evals/test/baseline.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing; it is a development tool for the AI features.

## Frozen clauses changed

None.

## Out of scope

Live runs against a real model in CI (TEVL2 adds `--live`, skipped without a key), a database
store, the inbox's fixtures (TEVL2), changes to T13C's runner.

## Decisions taken by default

- Results are files, not tables: evaluations are development artefacts.
- The HTML report is a file written to disk; no route serves it.

## Screens for later

None.

## Change of 14 December 2026 (owner: no own AI harness; rule 14 first)

Before writing anything, one quick search (installed packages, then npm; builder rule 14) for an
existing MIT/MIT-0/Apache-2.0/BSD/ISC evaluation tool for LLM features (for example a scorer and
LLM-as-judge library, or an eval runner with baselines and reports). Use what fits for the
runner, scoring, judge, baselines and reports (Q37.104 to Q37.107), record the licence and the
choice in docs/DECISIONS.md and THIRD_PARTY.md, and port from the source only what no library can
know: the scenario matrix and oracle (Q37.102), the simulated customer (Q37.103), and the ports to
our model adapter (Q37.101). Model calls go through the AI SDK on main (`ai`), never an own loop.
If no tool fits, say why in the decision and keep the ported design, smaller.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TEVLS01 | Search, decide, package and ports | build | Rule-14 search and decision (DECISIONS, THIRD_PARTY); `packages/ai-evals` skeleton, ports to the model adapter, stand-ins, checks updated. Proven by `pnpm check`, `pnpm test packages/ai-evals` | opus, high | opus, medium | Q37.100, Q37.101 |
| TEVLS02 | Scenarios and simulation | build | Scenario matrix, oracle (domain-free) and simulated customer ported; tests. Proven by the tests | opus, medium | opus, medium | Q37.102, Q37.103 |
| TEVLS03 | Grading | build | Rule checks, rubric, judge and score through the chosen library (or ported if none fits); tests. Proven by the tests | opus, medium | opus, medium | Q37.104 |
| TEVLS04 | Runs, baseline, reports | build | Runner, summary, verdict, baseline comparison, reports and calibration through the chosen library; file results; `baseline.test.ts` (KE2). Proven by the tests | opus, high | opus, medium | Q37.105, Q37.106, Q37.107 |
| TEVLS05 | Review | review | An agent on `opus` at `high` that saw none of the work: no model call outside the adapter, no secret in results, the package boundary, the library's licence. Proven by `node tools/checks/findings.mjs --closed TEVLS05` | opus, high | — | Q37.100 |
| TEVLS06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest --strict`; KE1, KE2; `e2e` untouched | opus, medium | opus, medium | all |
| TEVLS07 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Evaluate an AI feature with @erp/ai-evals"), `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.108 |

Order: as listed; TEVLS02 and TEVLS03 may run at the same time after TEVLS01. Estimate 10 → 7 steps.
