# TCIS03 · Acceptance of track TCI, and the documents that describe what is built

## Outcome

The track's acceptance commands pass on this machine, the documents are true, and the build
report says what the track did, what was measured and what is left to others. Three parts, in
this order: the documents are written from the results of the run.

**1. Acceptance run.** Run the commands under "Done when" and note each result. The track
changed no product code, so nothing in the app should fail.

- If a command fails because of a wrong line in `.github/workflows/ci.yml`, repair that line.
- If the repair belongs in `tools/checks/ci-workflow.mjs`, its fixtures or its test (the gate
  protects them in this step), or a failure has nothing to do with the track (a browser test
  that fails, say): change nothing, report `STATUS: BLOCKED` with the command and the last
  thirty lines of its output. Never weaken a test or a check.

**2. Read TCIS02's texts against the code** (nobody reviewed them). Its commit is
`git log --format=%H -1 --grep='^TCIS02: '`; read `git show <hash>` and compare it with
`.github/workflows/ci.yml` and `tools/checks/ci-workflow.mjs` as they are. Correct a sentence
of this track that is untrue or unclear; leave what other tracks wrote. For
`docs/RUNBOOK.md` and `docs/HOWTO.md` read only the output of
`grep -n -i "push\|workflow\|github" docs/RUNBOOK.md docs/HOWTO.md`: if a line there became
untrue through this track, correct that line; otherwise leave both files alone.

**3. Additions.**

- `docs/BUILD_REPORT.md`: a section `## Final build, track TCI` at the very end, in the shape
  of the section `## Final build, track T00` above it:
  - one paragraph: GitHub starts the workflow `ci` on pull requests and on pushes to `main`
    only; why (255 workflow runs from 7 to 8 December 2026, after which GitHub stopped starting
    jobs); nothing in the app changed;
  - the step table (`| Step | Title | Status |`, TCIS01 to TCIS03);
  - a table `| Command | Result |` with each acceptance command, its exit code, the count of
    passed browser tests and the date;
  - one line for the track's own measure, "workflow runs started by a push to a track branch:
    0", read from the trigger and proved by the fixtures `push-no-branch-filter`,
    `push-all-branches` and `pull-request-branch-filter`. This line is the only place the
    reading is kept; K1 to K7 were not measured, `main`'s readings stand;
  - a paragraph that starts `Not verified`: the checks `verify` and `e2e` of the track's pull
    request (GitHub starts no job until the owner has settled the billing, checklist item 10.3);
  - a paragraph "Left to the chain session": `autobuild/RULES.md` (Environment section, the
    sentence "GitHub runs the workflow on …") and the two files generated from it,
    `.claude/agents/autobuild-builder.md` and `.claude/agents/autobuild-reviewer.md`
    (`node autobuild/ab.mjs agents` writes them): a track may not edit build tooling.

  In your tables the first cell of a row is never a bare suite, KPI or requirement id
  (`verify`, `test:e2e`, `K1`, `R1`): write the command in full (`pnpm verify`). The report
  check takes the first row that starts with such an id.
- `docs/HUMAN_TODO.md`, section "## 10. CI workflow":
  - a new item `10.3 (from TCIS03)` after item 10.2 and its "Confirm" lines, in the form of the
    items around it, for the owner (plain words, no command): GitHub stopped starting the
    checks on 8 December 2026 with the message "recent account payments have failed or your
    spending limit needs to be increased"; the owner settles the failed payment or raises the
    spending limit for Actions in the billing settings of the GitHub account that owns the
    repository; the workflow now runs on pull requests and on pushes to `main` only, so far
    fewer runs are made. "Confirm": the checks `verify` and `e2e` of the newest pull request
    start and turn green;
  - in item 10.2, the sentence "The workflow has never run on a hosted runner, so watch the
    first run." (untrue since track T00) becomes "Watch the first run that migrates the hosted
    database."

None of your texts may contain the words "every push". Do not write that a run on GitHub was
green: none was read in this track.

## Read

- `autobuild/SPEC.md` (68 lines); `autobuild/PLAN_REVIEW.md`, "Deviations"
- `autobuild/reports/TCIS01.md`, `TCIS01.review.md`, `TCIS02.md` (status and deviations)
- `.github/workflows/ci.yml`, lines 1 to 10 and the `concurrency` block of job `e2e`;
  `tools/checks/ci-workflow.mjs` (header, `candidates`, the trigger rule); TCIS02's diff
- `docs/BUILD_REPORT.md` from the line `## Final build, track T00` to the end;
  `docs/HUMAN_TODO.md`, section "## 10. CI workflow"

## Owns

- `docs/BUILD_REPORT.md` (the new section at the end only)
- `docs/HUMAN_TODO.md` (item 10.3, the sentence of 10.2; 10.1 only to correct TCIS02's sentence)
- `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`: only a sentence this track wrote
  or made untrue
- `docs/DECISIONS.md`: only new lines at the very end, under `## Final build, track TCI`
- `.github/workflows/ci.yml`: only to repair a wrong line of TCIS01

## Do not change

- `tools/checks/ci-workflow.mjs`, `tools/checks/fixtures/ci-workflow/**`,
  `tools/checks/test/ci-workflow/**`: reviewed in TCIS01; a repair there is `STATUS: BLOCKED`.
- `autobuild/kpi.json`, `docs/acceptance/**`: `main`'s readings are kept; run no
  `pnpm accept:run` and no `pnpm kpi:*`. The gate puts all of these back and fails the attempt.
- `autobuild/RULES.md`, `autobuild/CHAIN.md`, `.claude/**`, `autobuild/specs/**`,
  `autobuild/archive/**`, `docs/design/**`, `docs/plan/**`, `CLAUDE.md`, `docs/README.md`,
  `docs/REQUIREMENTS.md`; `apps/**`, `packages/**`, `e2e/**`, `templates/**`, every other tool.

## Interfaces

- Consumes: the workflow and the check of TCIS01, the texts of TCIS02.
- Provides: the section and the checklist item the track's pull request is written from, and
  in your report a list "For the chain session": the three build-tooling files above; that the
  check reads `docs/ci/ci.yml` before `.github/workflows/ci.yml` (`candidates`), so a file put
  there would be checked in place of the real workflow (the gate only proves there is none
  today); anything broken outside the track.

## Done when

Before the commands: `pg_ctlcluster 16 main start`. The browser suite takes about ten minutes
and the gate does not run it again; it reads your log. Start it in the background with
`mkdir -p .tmp && (pnpm test:e2e > .tmp/tci-e2e.log 2>&1; echo "exit=$?" >> .tmp/tci-e2e.log)`
and wait for the line `exit=` (the Monitor tool on the log where you have it, otherwise look
at `tail -n 3 .tmp/tci-e2e.log` now and then). One browser suite at a time, never
`playwright install`; stop every server you started.

- `pnpm verify` exits 0
- `.tmp/tci-e2e.log` ends with `exit=0`, shows at least 96 passed and no failed, flaky,
  skipped or not-run test; the count is in the build report
- `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and
  `node tools/checks/ci-workflow.mjs` exit 0; `ls .github/workflows` prints `ci.yml` only and
  `docs/ci/ci.yml` does not exist
- The search under "Out of scope" finds nothing
- `python3 -c "import yaml;print(yaml.safe_load(open('.github/workflows/ci.yml'))[True])"`
  prints `{'push': {'branches': ['main']}, 'pull_request': None}` (the track's own measure: 0)
- `docs/BUILD_REPORT.md` ends with the section `## Final build, track TCI`, which holds
  `TCIS03`, `push-no-branch-filter`, `Not verified` and
  `.claude/agents/autobuild-builder.md`; `node tools/checks/report.mjs --extras` prints `report: ok`
- Section 10 of `docs/HUMAN_TODO.md` has one item `10.3 (from TCIS03)` with the words
  `spending limit`, and "first run that migrates the hosted database" in place of "has never
  run on a hosted runner"
- `git status --short` lists only paths under "Owns" (and your report), and your report gives
  each command with its result and the list "For the chain session"

## Out of scope

- The spec's search "finds nothing outside `docs/design/`, `docs/plan/decisions/` and
  `autobuild/archive/`" cannot hold as written (`autobuild/PLAN_REVIEW.md`, "Deviations"). The
  command that counts leaves out history, the prepared specs, this run's own files and the
  three build-tooling files:
  `git grep -n -I -i --untracked "every push" -- . ':!docs/design' ':!docs/plan/decisions' ':!autobuild/archive' ':!autobuild/specs' ':!autobuild/SPEC.md' ':!autobuild/plan.json' ':!autobuild/state.json' ':!autobuild/PLAN_REVIEW.md' ':!autobuild/steps' ':!autobuild/reports' ':!autobuild/failed' ':!autobuild/RULES.md' ':!.claude/agents'`
- The pull request, the merge of `main`, a second run of the browser suite after it and
  GitHub's checks: the track session does them after this step (`autobuild/CHAIN.md`, step 6).
- Any new measurement of K1 to K7, any product code.
