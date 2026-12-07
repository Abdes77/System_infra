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

## After the corrections

To be completed when the planner has applied the corrections: the validator's result, the
final model mix, and anything the planner did not apply.
