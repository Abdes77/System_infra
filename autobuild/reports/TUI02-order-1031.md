# TUI02: a green run on GitHub is a step's full verify (order 1031, 29 December 2026)

Why a check of the gates changed: order 1031 (last section of `origin/claude/final-build:autobuild/handoff/START_29DEC.md`), not a convenience of this track.

- `tui02-checks.mjs report` accepts `Verify: GitHub` in place of `Verify: exit 0`. The step then closes only when `tui02-checks.mjs github` passes: every job of a ci run of a pull request green on a commit that differs from the working tree in nothing outside `autobuild/`. A build whose step has a review passes its first gate before that run ended; the gate of the review asks for it, whether or not the reviewer changed anything.
- A local full run stays possible: it must have begun after the last commit of code.
- The old way (`Verify: exit 0` with the step's log) is unchanged, and so is every other check. TUI02S18's gate still names the local `pnpm verify`.
- Section 8 of `autobuild/steps/TUI02-DESIGN.md` says the same to builder and reviewer.
- To be read by the independent reviewer of the merge of main that follows.
