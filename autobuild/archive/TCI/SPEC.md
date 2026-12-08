# Spec of track TCI: GitHub runs its checks on pull requests and on `main` only

A small repair track, part 0, started ahead of the queue on 8 December 2026 at the request of
the owner's conversation. It needs no other track. Step ids are `TCIS01` to `TCIS04`;
requirement ids `QCI.<n>`. No migration, no online step, no product code.

## Why

From 7 December 2026 to the early hours of 8 December, 255 workflow runs were made on this
private repository: every gate of every track pushes, and every push runs `verify` and `e2e`
(`.github/workflows/ci.yml`, `on: push` with no branch filter, and `pull_request`). GitHub
then stopped starting jobs ("recent account payments have failed or your spending limit needs
to be increased"). A track already proves each step on its own machine (the gate runs
`pnpm verify`; the acceptance step runs the browser suite); its pull request proves the whole.

## Requirements

- **QCI.1 GitHub runs the workflow on pull requests and on pushes to `main` only.** In
  `.github/workflows/ci.yml` the trigger becomes `push` limited to `branches: [main]`, plus
  `pull_request` (no branch filter, so a pull request into any branch is checked). Nothing
  else in the workflow changes: the jobs `verify`, `migrate`, `e2e`, their steps, conditions,
  services and secrets stay as they are. `migrate` still runs only on a push to `main`.
- **QCI.2 The workflow check agrees and keeps the cost from creeping back.**
  `tools/checks/ci-workflow.mjs` requires the new triggers and refuses a workflow that runs on
  every branch push (a `push` trigger without a `branches` filter, or with a filter that
  admits other branches than `main`, such as `'**'` or `'*'`). New fixtures under the check's
  fixture folder: one with `push:` and no filter (refused), one with `branches: ['**']`
  (refused), and the existing passing fixture updated to the new triggers. Nothing else in the
  check changes: the required jobs `verify`, `migrate`, `e2e`, the steps
  `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`,
  the refusal of retries and of secrets where the check refuses them today. The check's own
  tests pass and `pnpm verify` exits 0.
- **QCI.3 The texts say the same.** Every text that says GitHub runs "on every push" is
  corrected to "on pull requests and on pushes to `main`": `docs/ARCHITECTURE.md`,
  `docs/RUNBOOK.md`, `docs/HOWTO.md`, the Environment section of `autobuild/RULES.md`, and the
  generated agent files (`.claude/agents/autobuild-builder.md`,
  `.claude/agents/autobuild-reviewer.md`; regenerate them with the generator the repository
  uses if there is one, otherwise edit them to match `autobuild/RULES.md`). Design documents
  and decision records under `docs/design/` and `docs/plan/decisions/` are history and are not
  rewritten. One line goes into `docs/DECISIONS.md` under a section `## Final build, track
  TCI`: the trigger change, with the reason (the run count and the stopped jobs of
  8 December 2026). Never write to `.claude/settings.json`.
- **Out of scope:** anything else in the workflow or in the check; `autobuild/CHAIN.md` (the
  chain session corrects it on `claude/final-build`).

## Steps (outline)

1. `TCIS01` (opus, medium): QCI.1 and QCI.2 together, test first: new fixtures, the rule in
   `tools/checks/ci-workflow.mjs`, the trigger in `.github/workflows/ci.yml`.
2. `TCIS02` (sonnet, medium): QCI.3, the texts and the `docs/DECISIONS.md` line.
3. `TCIS03` (opus, medium): acceptance: `pnpm verify`, `pnpm test:e2e`,
   `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`,
   `node tools/checks/ci-workflow.mjs` all exit 0; `grep -rn "every push"` finds nothing
   outside `docs/design/`, `docs/plan/decisions/` and `autobuild/archive/`.

No step touches tenant isolation, sign-in or permissions; no frozen contract file is expected
to change (if `tools/checks/frozen.mjs` reports one, the step writes its record line as
`docs/HOWTO.md` says).

## KPIs

K1 to K7 untouched; `main`'s readings are kept. The track's own measure: the workflow runs on
a push to a track branch: 0 (read from the trigger and proved by the check's fixtures).

## Acceptance

The commands of step 3, and the pull request's `verify` and `e2e` checks green (possible only
once the owner has fixed the GitHub billing).
