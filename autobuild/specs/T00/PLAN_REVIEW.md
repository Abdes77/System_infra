# Review of the plan of track T00

The plan was written by one planning agent and then attacked by three critics that did not
write it. This file says what they found, what was changed, and what was left as it was.

## The critics

| Critic | Model, effort | Findings | Must-fix |
| --- | --- | --- | --- |
| Completeness and architecture | Fable, high | 12 | 4 |
| Step design | Opus, high | 14 | 3 |
| Model, effort and cost | Opus, high | 12 | 3 |

## What they found, and what was changed

**The plan would not have started.** It named the chain's branch and an old project name.
Changed: branch `claude/final-build-t00`, project `erp-final-T00`, archive `autobuild/archive/T00/`.

**Frozen-contract guard.**
- Two tracks that change different clauses of one contract document would have blocked each
  other after a merge of `main`. Added: a merge record line, valid when both sides have their
  own complete record.
- `pnpm contract:record` now rebuilds the manifest from disk whatever state the manifest is in.
- The review of a frozen change is now checked by a command GitHub runs on every pull request
  into `main` (`node tools/checks/frozen.mjs --reviewed`), not only by a suite a later plan
  must remember. The report must name the changed file.
- More test cases: nested folders, a new package, a missing or broken manifest, the manifest
  compared with what git holds.
- The step was split: tests first (Opus), then the implementation (Sonnet, reviewed by Opus).

**The GitHub job was covered only on paper.** The plan assumed GitHub could not be reached
from the build machine. It can. Changed: the acceptance step waits for the real run of the new
`e2e` job on the track's branch and reads its result; the job cancels superseded runs so six
tracks do not queue for hours.

**The check that guards the browser suite** (`e2e-gate`) missed several ways to make a failing
test pass (`test.fail`, retries set inside a test file, ignored folders, filters). Added, with
one test case per form. It also gained a list of recorded exceptions that starts empty, so a
later track with a real reason does not have to weaken the check itself.

**Security findings.** The check accepted only the step ids of the MVP run, so no later track
could have closed finding F-01 or F-02. Changed: it accepts the step ids of every track, and
the brief states the exact edit that closes a finding. A command now writes the summary line
of the build report from the findings file, so tracks do not edit it by hand.

**Acceptance step.** It could repair product code without a review, and "no test lost" was
only prose. Changed: reviewed by Opus; a check compares the number of passed browser tests
with the number before the run and refuses failed, skipped and flaky tests; a test flagged as
flaky earlier is repeated before it is accepted; K3 is measured once for real so that a
missed KPI is seen recorded as `missed`.

**Protection between steps.** Each step now protects the files of the steps before it (the
guard, the scans, the checks), so a later step cannot quietly change them.

**Splits for cheaper models.** Five steps were split in two (guard, accessibility, GitHub job
and its gate, KPI results, documents). The plan went from 8 to 13 steps; the mechanical halves
run on Sonnet or Haiku.

**Wording.** Numbers of online steps are per part, never "the next free number"; the three
GitHub jobs are named; greps that could never match were corrected and made into checks.

## Left as it was

- No `commit_trailer` in the plan: commits of the build carry no model or tool name.
- `fable` stays in the plan's list of models. No step builds or reviews on it; it is only the
  last rung of the retry ladder.
- No hardening step at the end (the validator warns about that): this run adds no product
  feature, and every step is itself a check or a repair of one.
- Tracks other than T01 do not wait for T00. They may run beside it; `autobuild/CHAIN.md`
  (rule 9) says T00 is merged first, which settles the order the completeness critic asked for.

## After the first round of corrections

The planner applied all 33 points. `node autobuild/ab.mjs validate` reports the plan valid, with
no error and one warning (no hardening step, answered above).

- 13 steps: 10 on Sonnet (4 high, 5 medium, 1 low), 3 on Opus (2 high, 1 medium), none on
  Fable. Five steps are reviewed by Opus at high.
- Applied differently from the finding, with the reason:
  - The first step (tests of the guard) cannot protect the guard's files, because they do not
    exist yet, and the build tool switches a step's whole protect list off when one path is
    missing. The step checks instead that those files are absent, and the next step checks
    that it created them.
  - The number of browser tests that must pass is a floor written into
    `tools/accept/suites.json` by the scan step and enforced by `node tools/accept/run.mjs --floor`.
  - "K3 not worse" is fixed at a list p95 of at most 700 ms (the audit measured 570 to 627 ms);
    the real target of 300 ms belongs to track T01B. K3 and K6 are measured in the acceptance
    step; K4 and K5 are not, and the spec says why.
  - The step that adds the `e2e` gate also reads the first real run of the GitHub job and may
    repair the workflow, because the acceptance step protects those files.
- Added by the planner: a review of the findings step (its command rewrites a shared document),
  and a recorded-exception check for the `e2e` gate.

Because more than a fifth of the steps changed, the completeness critic read the plan a second
time. Its result is in the next section.

## Second reading

The completeness critic (Fable, high) read the corrected plan once more and found ten points,
four of them must-fix. All ten were applied; the plan is valid with the same single warning.

- **A check that could never pass.** The first step required that the folder `tools/contract`
  did not exist, but it exists today and other checks use it. The check now names the one file
  the step must not create (`tools/contract/record.mjs`).
- **Tests that would have blocked later tracks.** A test compared the manifest with what git
  has already committed, so the first track to add or remove a frozen file could not have
  passed its own gate. It now compares with the files on disk. The test that tied the baseline
  to the manifest for ever was dropped.
- **A slow KPI could have stopped the track.** K3 is known to miss its target until track T01B
  repairs it, and no step of T00 may repair it. K3 is now measured and reported; the gate only
  refuses a miss recorded as a pass.
- **The merge line was a way round the review.** A merge line is now valid only for a real git
  merge of two different recorded versions, each used once, and the review check verifies that
  with git.
- Reviewers are told to name each changed frozen file in their report (also added to the
  reviewers' rules of the build).
- The recorded exceptions of the browser suite are checked on every pull request into `main`.
- The findings check accepts the step ids of every track (`TS9S03`, `TF14S01`, `T01AS05a`).
- The floor of passed browser tests can be raised by a command after a merge, never lowered.
- The acceptance step may repair the GitHub workflow when a red run is caused there, and its
  report states the result of the GitHub run in one fixed line.
- Four more fixtures for the workflow check.

Final plan: 13 steps; 10 on Sonnet, 3 on Opus, none on Fable; five steps reviewed by Opus at
high. Two rounds were made, which is the limit; the plan runs as it is.
