# TUI02: a green run on GitHub is a step's full verify (order 1031, 29 December 2026)

Why a check of the gates changed: order 1031 (last section of `origin/claude/final-build:autobuild/handoff/START_29DEC.md`), not a convenience of this track.

- `tui02-checks.mjs report` accepts `Verify: GitHub` in place of `Verify: exit 0`. The step then closes only when `tui02-checks.mjs github` passes: every job of a ci run of a pull request green on a commit that differs from the working tree in nothing outside `autobuild/`. A build whose step has a review passes its first gate before that run ended; the gate of the review asks for it, whether or not the reviewer changed anything.
- A local full run stays possible: it must have begun after the last commit of code.
- The old way (`Verify: exit 0` with the step's log) is unchanged, and so is every other check. TUI02S18's gate still names the local `pnpm verify`.
- Section 8 of `autobuild/steps/TUI02-DESIGN.md` says the same to builder and reviewer.
- To be read by the independent reviewer of the merge of main that follows.

## Repairs after an independent review (30 December 2026)

The review found ways to close a step without a proof. Changed in `autobuild/steps/tui02-checks.mjs`, with a test for each in `autobuild/steps/tui02-checks.test.mjs` (`node --test`, no database); each refusal it names was accepted by the script before:

- **B1, the review's own changes.** The gate of the review compares every file outside `autobuild/`, untracked ones included, with the commit of the build's gate (`current.built` in `state.json`). Any difference, a missing commit, or a build that was judged on `Verify: GitHub` needs a proof, whatever the reports say. The build's report is read as it was committed. `report` answers only for the step under way.
- **B2, an old local log.** No file time is read any more (`begunAfterCode` is gone). `run-verify <step>` runs `pnpm verify` on a commit and writes the commit and the state of the tree at start and end. The log counts only when both are the same clean commit and the working tree does not differ from it. This replaces "the old way is unchanged" above; a log made without `run-verify` no longer counts.
- **B3, red until green.** Each failed run and each earlier attempt on the same code needs `Red before green: <run id> <job>: <cause>` in the report or review report, one line per red job (`verify` and `e2e` only repeat the others). Runs that a later push took off the branch count too. See C1.
- **B4.** Every job is asked for by its exact name, `tests (1)` to `(8)` and `browser (1)` to `(3)`; the test compares the parts with `.github/workflows/ci.yml`.
- **B5.** The green run stands on the plan's branch.
- **B6.** The open briefs TUI02S07b to TUI02S19 ask for `Verify: GitHub` as section 8 does; TUI02S19 changes no code and keeps its own proof. The gate of TUI02S18 runs `report TUI02S18` in place of the whole `pnpm verify`: `github` cannot pass in the gate of a build, whose readings are committed only after it.
- Section 8 of `autobuild/steps/TUI02-DESIGN.md` tells the session how to give the proof. TUI02S09 got one item more: units on answer and shared screens (`AnswerScreen.tsx`), found by the same review.

Known and not repairable here: `ab.mjs` keeps a build without a gate after three failed tries of its review; the session then runs `github <step>` by hand (section 8).

Second round, the same day:

- **C1, a red could still be hidden** by a proof of the other kind, by cancelling the red run, or by a new local run over the red log. One function (`explained`) now asks for the line, for a proof on GitHub and for a local one: every attempt that did not succeed is read job by job (in a cancelled run `verify` and `e2e` alone are no red), and `run-verify` keeps each log that did not end green, a killed run's too, for which `Red before green: local <n>: <cause>` is asked. When GitHub does not answer, a local log proves nothing either.
- **C2**: section 8 says that a step without a review (TUI02S15) is committed, pushed and proven before its only gate.
