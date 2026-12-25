# TIMPS1S12a · Acceptance and documents, with two repairs

## Outcome

The work of TIMPS1S12 stands as the last step of the track, confirmed against its evidence.

## Why this step exists

TIMPS1S12 was built in full by an Opus agent (brief: `autobuild/steps/TIMPS1S12.md`; report: `autobuild/reports/TIMPS1S12.md`). Its gate refused it for one reason: the plan protected
`packages/server/package.json`, from when the step was documents only, and the repair of the restore hook needs two lines of `exports` there. The finished work is committed as it was.
`autobuild/steps/timps1-exports.mjs` holds that these two lines are all that changes in that file.

## Read

- autobuild/steps/TIMPS1S12.md, autobuild/reports/TIMPS1S12.md, autobuild/reports/TIMPS1-isolation.review.md

## Do

1. Read both files above and `autobuild/reports/TIMPS1-isolation.review.md`.
2. Confirm that each item of "Done when" of `TIMPS1S12.md` has its evidence, and that the documents say what the report says. The whole `pnpm verify` counts: `.tmp/timps1-verify-TIMPS1S12.json` is the copy of that run,
   and no file of `packages`, `tools` or `templates` changed after it, except that `packages/server/package.json` was put back with the same content (it was reverted by the tool in between).
3. Correct a document only where it contradicts the evidence. Change no code. If code is wrong: `STATUS: BLOCKED` with the reason.
4. Write `autobuild/reports/TIMPS1S12a.md`: what you compared, what you corrected, and the full list of what is not verified.

## Do not change

All code; every path under `protect`; `autobuild/reports/TIMPS1S12.md`.

## Done when

- The checks of the plan pass; they read the labels and the `Verify:` line in the report of TIMPS1S12.

## Note for the reviewer

The code of this step was committed before the step was issued, so the diff printed to you leaves it out. **Review all of it: `git diff 556afb7fa HEAD -- . ':!autobuild'`**, as the brief TIMPS1S12 describes in its note for the reviewer:
run the tests of the step, take each new condition out, see a test fail, put it back. First of all: the renamed lock `intake_projects.version` (migration 4000, `REMOVALS`, a second restore, the undo of a restore), the step `before` of `intake.stop`,
and the narrow entries of `@erp/server`. A reviewer who changes code runs the whole `pnpm verify` again.
