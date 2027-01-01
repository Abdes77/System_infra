# TINB4S10a · Acceptance run of the track, the browser suite read on GitHub

## Outcome

TINB4S10 (its brief `autobuild/steps/TINB4S10.md` holds here too, except for what this file says) took every reading and stopped
on one: the local `pnpm test:e2e`. It is not run again. Two orders of the board settle it (`node autobuild/coord.mjs orders | grep -E '^(1186|1255)\. '`):

- 1186: a local `test:e2e` stopped by its 2,400 s is not run again; GitHub's three browser jobs green on the same head prove the
  tests; the local reading is recorded as "missed on time", never as a pass; no limit is raised.
- 1255: `e2e/admin/tenants.spec.ts:65` red in a whole run on one machine is main's own fault (`acme` is looked for on the first page
  of the staff's list, and the suite makes more than 20 workspaces before it). TBLK1 repairs it; it is recorded with the order's number.

This step takes over the readings and their record, and changes no code, test, tool or configuration:

1. Take the work of TINB4S10 back from `autobuild/failed/TINB4S10.patch` (`docs/KPI_LOG.md`, `autobuild/kpi.json`,
   `docs/acceptance/suites.json`; its report too if the patch holds it, otherwise `git log --all -- autobuild/reports/TINB4S10.md`
   or `/tmp/claude-0/s/700689894326/scratchpad/TINB4S10.md`). Every reading stays as it was measured. The entry of `test:e2e` in
   `docs/acceptance/suites.json` stays `fail`.
2. `docs/KPI_LOG.md`: one more row, main's K1 reading that the merge 288e7cf4f8 left out of `autobuild/kpi.json`: 30 December 2026, commit
   f2e9848e3e (track TUI16), 0 leaks, 4908 cases, tables 164 of 164, procedures 360 of 360, jobs 83 of 83 (its row's form as the others').
3. `docs/DECISIONS.md`: in the last line ("TINB4, merge of main (ac70546ee, ...") say that K1 of main (17:18 UTC, later than the
   track's 14:59 UTC) was left out of `autobuild/kpi.json` and stands in `docs/KPI_LOG.md`, and that TINB4S10 has read K1 and K2 on the
   joined tree since. Then add one line at the end: TINB4S10 was replaced by TINB4S10a; its check `test:e2e` in the acceptance
   command became a check that GitHub's jobs `browser (1)` to `(3)`, `second-factor`, `e2e` and `verify` are green on a commit that differs from
   the tree only in `docs/` and `autobuild/`; why (orders 1186 and 1255); the local reading (stopped twice at 2,400 s; once complete
   in 2,544 s, 274 passed, 1 failed) is a miss, not a pass.
4. Copy the independent review of that merge, byte for byte, from `/tmp/claude-0/s/700689894326/scratchpad/review/TINB4mergemain8.review.md` to
   `autobuild/reports/TINB4mergemain8.review.md`.
5. Correct `autobuild/steps/TINB4-common.md` in the two places the report of TINB4S10 names (KINB1 no longer stops at 200 passes; migration 3639 is used).
6. Write `autobuild/reports/TINB4S10a.md`: the report of TINB4S10 with `STATUS: DONE`, the browser suite as items 1186 and 1255 say, finding
   F-TINB4-S10-2 with its cause and order number, and the unchanged `Verify:` line. A reading is quoted as measured, a miss stays a miss.
   It also says under "Unproven" that the slow answers of K4 (F-TINB4-S10-3) were not compared with main.

## Read

- `autobuild/steps/TINB4S10.md`, `autobuild/steps/TINB4-common.md` sections 1, 2, 6 and 7, the report of TINB4S10

## Owns

- the files named above, nothing else. Start no measurement: the gate repeats all of them but `test:e2e`.

## Do not change

- as TINB4S10; also `docs/BUILD_REPORT.md` (TINB4S11)

## Done when

- the gate's checks pass: those of TINB4S10 without the local `test:e2e`, and the check of GitHub's browser jobs on the commit of the `Verify:` line

## Out of scope

- The documents (TINB4S11); any repair.
