# Review of the plan of track TCI

The plan (three steps) was written by one planning agent and then read by three critics that
did not write it (completeness and architecture; step design; model, effort and cost). One
round. This file says what was changed, what was left as it was, and where the plan departs
from `autobuild/SPEC.md`. The spec itself was not edited.

## Deviations

Read by every builder. Where the spec and this section differ, this section is the plan.

1. **Three steps, not four.** The spec's first paragraph says `TCIS01` to `TCIS04`; its outline
   has three steps, and so has the plan.
2. **`autobuild/RULES.md` and the two generated agent files are not changed by a step**
   (QCI.3 names them). A track may not edit them: `autobuild/CHAIN.md`, "Folders" (the build
   tooling is the same on every branch); rule 11 of the build rules; and `guardFiles` in
   `autobuild/ab.mjs`, which puts `autobuild/RULES.md`, `.claude/agents/autobuild-builder.md`
   and `.claude/agents/autobuild-reviewer.md` back and fails the attempt. The sentence is
   `autobuild/RULES.md` line 104 ("GitHub runs the workflow on every push."); the generator is
   `node autobuild/ab.mjs agents`. The track session itself, not a step, hands both to the
   chain session, as with `autobuild/CHAIN.md`. `plan.requirements.QCI.3` says so.
3. **`docs/RUNBOOK.md` and `docs/HOWTO.md` stay untouched.** QCI.3 lists them, but neither
   says when GitHub runs (searched for "push", "workflow" and "github" on 8 December 2026).
   `docs/ARCHITECTURE.md` had no such sentence either: it gets one added. The one wrong
   sentence in a document of today is `docs/HUMAN_TODO.md` item 10.1 ("on each push and pull
   request"), which the spec does not list; TCIS02 corrects it.
4. **The check's required jobs stay `verify` and `e2e`.** QCI.2 lists `migrate` among "the
   required jobs", but `tools/checks/ci-workflow.mjs` never required it, and QCI.2 also says
   nothing else in the check changes. The parsed `jobs` of the workflow are held by a hash in
   the gates of TCIS01 and TCIS03, which covers `migrate`.
5. **There is no "existing passing fixture".** All twelve fixtures are violations (the
   self-test requires each to fail). The passing case is the real workflow, checked by
   `pnpm verify` and by the first row of the new test. All twelve get the new trigger section;
   the gate holds a hash of each one's jobs and the text of each `expect.txt`.
6. **Two comment lines of the workflow change** besides the trigger (QCI.1 says nothing else
   changes): line 1 says "on every push and pull request", and the comment above
   `concurrency:` says every gate of every track pushes. Both would be untrue. The same lines
   change in the fixtures.
7. **The acceptance search has more exclusions than the spec's three folders.** The words also
   stay in `autobuild/specs/**` (never edited by a step), in this run's own files (the spec,
   the plan, this file, the briefs, the reports and the state quote them; they move to
   `autobuild/archive/TCI/` at closing) and in the three files of point 2. The command is in
   `autobuild/steps/TCIS03.md`, "Out of scope", and in the gate of TCIS03. It is `git grep`,
   so `node_modules` and other ignored folders are not searched.
8. **Beyond the letter of QCI.2:** the check also refuses a branch filter on `pull_request`
   (QCI.1: "no branch filter, so a pull request into any branch is checked"), with a third
   fixture `pull-request-branch-filter`, and anything under `push:` other than the one line
   `branches: [main]`. A test file `tools/checks/test/ci-workflow/ci-workflow.test.ts` holds the
   accepted and refused spellings; three fixtures alone would prove three shapes.
9. **Additions to documents the spec does not name:** a section `## Final build, track TCI` in
   `docs/BUILD_REPORT.md`; `docs/HUMAN_TODO.md` item 10.3 (the owner settles the GitHub
   billing) and one sentence of item 10.2 that track T00 made untrue ("has never run on a
   hosted runner").

## What the critics found, and what was changed

- **A, O.** QCI.3 in the plan names its exception (point 2); every brief reads this file; the
  KPI's reading lives in `docs/BUILD_REPORT.md` only.
- **B.** The acceptance search excludes only history, the prepared specs, the run's own files,
  `autobuild/RULES.md` and `.claude/agents` (before: all of `autobuild/`).
- **C.** TCIS03 may not change the check, its fixtures or its test (`protect`); it may repair a
  wrong line of the workflow only. Anything else is `STATUS: BLOCKED` and goes to rescue.
- **D.** TCIS01 owns an optional line in `docs/DECISIONS.md`, and its search covers that file.
- **E.** TCIS03 checks that `.github/workflows` holds `ci.yml` only and that `docs/ci/ci.yml`
  does not exist. The check reads `docs/ci/ci.yml` first when it exists, so a file put there
  would be checked in place of the real workflow: named for the chain session, not repaired.
- **F, K, R.** Third fixture for the `pull_request` rule. The gate runs the check on each new
  fixture and requires exit 1 with exactly one error line holding the text of `expect.txt`
  (this replaced the count of self-test lines). Empty lines in the trigger section are
  ignored, with a test row. The gate no longer runs `node tools/checks/ci-workflow.mjs` for
  TCIS01: `pnpm verify` does.
- **G.** `docs/ARCHITECTURE.md` says "one run per pull request, and one on `main`, at a time"
  and "limited to `main` alone"; both are checked. The line for `docs/DECISIONS.md` uses the
  same words.
- **H.** The gate of TCIS03 looks for `Not verified`, `.claude/agents/autobuild-builder.md`,
  `push-no-branch-filter` and `TCIS03` in the track's section of the build report, and for
  `spending limit` in section 10 of the checklist. TCIS03 owns the sentence of item 10.2.
- **I.** The gate of TCIS01 holds the sha256 of the parsed jobs of each of the twelve earlier
  fixtures and the text of each `expect.txt`, and runs `git diff --quiet HEAD` on those files.
- **J.** The new `concurrency` comment is checked, and the old one must be gone from
  `.github` and `tools`. The comment lines stand in a code block in the brief.
- **L.** TCIS01's report quotes the failing self-test and test lines seen before the check was
  changed. The reviewer runs the old check on the three new fixtures. The critics wrote
  `git show HEAD:tools/checks/ci-workflow.mjs`; at review time `HEAD` is the built commit, so
  the brief names the first hash of the diff in the reviewer's prompt.
- **M.** A failure that has nothing to do with the track is `STATUS: BLOCKED` with the
  evidence. The gate no longer runs `pnpm test:e2e` (ten minutes, twice): the builder runs it
  once in the background, and `autobuild/CHAIN.md` step 6c runs it again after `main` is
  merged. Added by the planner so that the run leaves a proof: the gate reads the builder's
  log `.tmp/tci-e2e.log` (exit 0, at least the 96 tests of `minPassed`, none failed, flaky,
  skipped or not run). The lean builder has no Monitor tool, so the brief also allows looking
  at the end of the log now and then.
- **N.** TCIS03 finds TCIS02's commit with `git log --format=%H -1 --grep='^TCIS02: '`.
- **P.** `max_attempts` is 3. `fable` stays in `models`: no step builds or reviews on it; it is
  only the last rung of the retry ladder, which three attempts rarely reach.
- **Q.** TCIS02 changes documents only: `skip_verify`, with `pnpm check` among its checks.
- **S.** TCIS03 runs the acceptance first and writes the documents from its results. One agent
  for both is cheaper than two, and the documents need the results anyway.

## Left as it was

- **TCIS01 stays on Opus, TCIS02 on Sonnet, TCIS03 on Opus** (the cost critic proposed Sonnet,
  Haiku and Sonnet). The spec's outline sets the models, and three short steps cost little.
- **No hardening step** (the validator warns about that): the track changes no product code;
  its one behavioural change is a stricter check, proved by fixtures, a test file and a parser
  in the gate, and reviewed.
- **No `commit_trailer`**, as in track T00: the track session adds one if it wants its
  attribution lines on the build's commits.
- The checks of the plan were run against a copy of the tree with the work done (all pass;
  `pnpm` commands and the three checks that need the whole repository left out) and against
  the tree as it is (they fail, except those that already hold today).
