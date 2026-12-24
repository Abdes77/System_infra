# Hand-over of track TUI04, renewed 24 December 2026

Branch `claude/final-build-tui04`. How far the run is, exactly: `node autobuild/ab.mjs status`.

## Where the track is

- **Closed and reviewed (4 of 23):** S01, S02a, S02b, S03.
- **Next: S01b, HALF BUILT, not gated, not reviewed** (attempt 1 was stopped by the account's pause on 24 December): a
  template upgrade gives a workflow no more than its publisher may do (from the independent review
  `autobuild/reports/TUI04S01.rights-review.md`). The work so far is `autobuild/handoff/TUI04S01b-wip.patch`: code,
  tests, contract text and record lines. No report was written and no full verify was run; whether its tests pass is
  not known. Opus builds it, Fable reviews it.
- **Then** S04 to S19, one step at a time. No pull request exists. Main was not merged since the start of the track.

## Carry on

0. `pg_ctlcluster 16 main start`. In a new container: `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`. When `git status`
   does not show the changes of the patch, put them back: `git apply autobuild/handoff/TUI04S01b-wip.patch`. Then `next`
   prints the build of S01b again (as already issued; no agent is running): start it. Delete the patch when S01b closes.
1. In another session: `node autobuild/ab.mjs takeover`. When it is paused: `node autobuild/ab.mjs resume`; then `next`. If the board says another chain holds the track, start nothing.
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
- **The rights change of `f8da3a179`** was reviewed independently on Fable: right as it stands; what it left open on the
  upgrade path is S01b. The track must not close without S01b and its review.
- **The full verify** takes 1,600 to 2,100 s. By the builder of S02a, `packages/server/test/isolation/world.ts` books the
  next half hour, so isolation tests that cross :00 or :30 can go red. The test database `erp_test` had grown to
  985 MB; it was rebuilt by hand. Main does that by itself since pull request 186, which this branch does not hold.
- **Browser proof** (orders 112 and 132): the suite is split on GitHub since pull request 175. For the pull request the
  proof is GitHub's `e2e` on the head that holds main, plus the track's own specs run locally.
- **S02b keeps a copy** of about 25 lines of the draft checks of `workflows.check` in
  `packages/builder/src/workflow-editor/browser-check.ts` (the server does not export them);
  `packages/server/test/workflows/browser-check.test.ts` compares both.
- **From other tracks at S15:** TUI01's shell (`registerShellEntries`), TUI05's formula editor (built and reviewed; its shape is
  board order 302; it comes to main by chain D's early pull request, do not copy the folder), TUI08's plan page. Our
  requests are order 131.
