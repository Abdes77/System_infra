# TIMPCBS06 · Review

No wrong number and no serious error. Five imprecise or missing statements in the documents were corrected; no code changed.

## Found and changed

`docs/ARCHITECTURE.md`, "Set-up proposals of an import (track TIMPCB)":

1. **Low.** The list of matching passes gave the key `pipeline` as a pass for every wish. It is for pipeline wishes only, and finds `x_pipeline` too. The rule
   that a match by key counts only when the key lost no letter of the label (`keyKeeps`, `keyIsName`) was missing; both are stated now.
2. **Low.** Won and lost: a stage meets an option of its own label first, and only then goes to the closing option (`planOptions`). The section also
   left out that a label one wish has both as won and as lost gets a new option (`closingPick`). Both are stated now.
3. **Low.** `shared_stage` is not set when all stages that met are won, or all are lost (`sharedStages`). Added.

`docs/DECISIONS.md`:

4. **Low.** Settled details that had no line of their own (types many to one, fields one to one within one source, `map` without `order`): one line added at the end.
5. **Low.** The fetch command in the line about the shallow clone lacked `--no-tags`, which the step report has. This corrects a line of this step.

## Left as it is

- `docs/acceptance/suites.json` says 45.8 s and 0.9 s where BUILD_REPORT says 42.2 s and 0.8 s. BUILD_REPORT has the builder's own run
  (`/tmp/TIMPCBS06-accept.log`, 07:50 UTC); the file has a later run (07:53 UTC). Both passed.
- `/tmp/TIMPCBS06-verify.log`, the file the brief names, holds the run that ended by SIGTERM. The full run is in `/tmp/TIMPCBS06-v2.log`:
  `verify: ok in 1494.0 s`, `exit 0`, 51,064 passed, 46 skipped, as reported.

## Checked

- Both sections read against all files of `packages/server/src/intake-setup/` and `templates/crm/intake/setup.json`: the path, matching, stages, order of the
  operations, batches, role rule, grants, features and problem codes. The advice to TIMPC was compared with the earlier reports and reviews of the track;
  P6 to P11 with the design; the table of steps with the commits.
- Run in this review: `pnpm test packages/server/test/intake-setup` -> 304 passed in 12 files, KIMP40 0 / 0 / 0; `git merge-base --is-ancestor d696835a6 HEAD` -> 0;
  the deleted-files command -> no file; `--numstat` on the four documents after my changes -> 45/0, 28/0, 1/0, 69/0 (no removed line);
  `kpi-log.mjs KIMP40`, `findings.mjs --report`, `report.mjs` -> ok; `timpcb-checks.mjs verify TIMPCBS06` -> ok, run before my changes;
  `node tools/verify.mjs --only check` after my changes -> exit 0.
- Not run again: the full `pnpm verify` and `pnpm accept:run`; their results were read in the logs.
- No frozen contract file changed, no file copied, no dependency added, no line of another track changed.

Verify: documents only, check exit 0
