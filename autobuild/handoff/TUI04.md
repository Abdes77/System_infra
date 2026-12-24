# Hand-over of track TUI04, 24 December 2026, 07:50 UTC

The account pauses until Tuesday 29 December 2026, 16:00 UTC. Branch `claude/final-build-tui04`. The run is
paused (`autobuild/state.json`). Nothing runs, nothing is uncommitted.

## Where the track is

- **Closed and reviewed (3 of 22):** S01 (who saved a record; reviewed on Fable), S02a, S02b.
- **Built, NOT reviewed:** S03, commit `f7b2116d9`; its gate passed and its full verify was exit 0. Its review was
  not started, because it could not end before the pause.
- **Not started:** S04 to S19. No pull request exists. Main was not merged since the start of the track.

## Carry on

1. In another session: `node autobuild/ab.mjs takeover`. In every case: `node autobuild/ab.mjs resume`, then `next`:
   it prints the review of S03. If the board says another chain holds the track, start nothing.
2. Then the loop of `autobuild/ORCHESTRATOR.md`, with `autobuild/SPEC.md` section 6 "For the track session only",
   which goes before it: which agents may run on Fable (only the reviews of S01 and S17), the second attempt of a
   Sonnet step on Opus, when main is merged (before S15, again before S18).

## Traps

- **A protected path changed by anybody fails the step,** the track session included. S02a lost an attempt to an edit
  the track session made in `autobuild/SPEC.md`; S02b and S03 changed `packages/config/src` (S02b also
  `packages/server/src`). Since today every open brief names its protected product paths.
- **To change a brief, the spec or to merge main between steps:** `ab.mjs pause <reason>` **before** the gate that
  closes a step or its build, then the gate, the change, a commit, `ab.mjs resume`, and `next` (or `replan`).
  Otherwise the gate issues the next step at once and guards the files as they are.
- **The rights change of `f8da3a179`** (made by the reviewer of S01 himself: `triggerWriteIssues` in
  `packages/server/src/workflows/publish-check.ts`) has no independent review yet. The brief of S17 orders it; the
  track must not close without it.
- **The full verify** takes 1,600 to 2,100 s. By the builder of S02a, `packages/server/test/isolation/world.ts` books the
  next half hour, so isolation tests that cross :00 or :30 can go red. The test database `erp_test` had grown to
  985 MB; it was rebuilt by hand. Main does that by itself since pull request 186, which this branch does not hold.
- **Browser proof** (orders 112 and 132): the suite is split on GitHub since pull request 175. For the pull request the
  proof is GitHub's `e2e` on the head that holds main, plus the track's own specs run locally.
- **S02b keeps a copy** of about 25 lines of the draft checks of `workflows.check` in
  `packages/builder/src/workflow-editor/browser-check.ts` (the server does not export them);
  `packages/server/test/workflows/browser-check.test.ts` compares both.
- **From other tracks at S15:** TUI01's shell (`registerShellEntries`), TUI05's formula editor, TUI08's plan page. Our
  requests are order 131.
