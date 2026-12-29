STATUS: DONE

# TIMPCBS06 · Acceptance, KIMP40 and documents

Added a section each to `docs/ARCHITECTURE.md` (45 lines) and `docs/BUILD_REPORT.md`, one row to `docs/KPI_LOG.md` and lines to `docs/DECISIONS.md`.
`docs/acceptance/suites.json` holds what `accept:run` wrote. No code changed.

## Done when

- `git merge-base --is-ancestor d696835a6 HEAD` -> exit 0
- `pnpm verify`, one full run to its end on the finished code -> `verify: ok in 1494.0 s`, `exit 0`; 51,064 tests passed, 46 skipped. An earlier run was
  ended by SIGTERM when the machine was stopped and does not count. The documents were written after the run; `check` was run again on them.
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` -> exit 0; `pass` for all three (42.2 s, 0.8 s, 0 s)
- `pnpm test packages/server/test/intake-setup` -> `Tests 304 passed (304)`, 12 files
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` -> prints no file
- `node tools/checks/kpi-log.mjs KIMP40` -> `kpi-log ok: row for KIMP40`
- `node tools/checks/findings.mjs --report` -> exit 0, `findings ok`
- `node tools/verify.mjs --only check` -> exit 0, `verify: ok in 90.4 s`
- `git diff --numstat $(git merge-base origin/main HEAD) -- ...` on the four documents -> 45/0, 28/0, 68/0, 1/0 (added/removed)
- Both documents have their section; the ARCHITECTURE one names `proposeSetup`, `reviseSetup`, `setupOps`, `parseTemplateHints`, `setup.json`, `KIMP40`.
- `node autobuild/steps/timpcb-checks.mjs verify TIMPCBS06` -> `timpcb-checks verify ok` (run in the command that wrote this report)

KIMP40: `KIMP40 200 set-ups: 0 role changes, 0 doubled fields, 0 operations on a second run` (target met)

Deploy: nothing (no variable, start-up check or migration)

Deleted files: none. The command of step 4 printed only git's warning `origin/main...HEAD: multiple merge bases, using d696835a6...` and no file.

Verify: exit 0

## For the chain session:

- TIMPC: "Left to TIMPC and the builder" in the new ARCHITECTURE section is the list to build from. In short: take `objectId` and `optionIds` only from stored items;
  give `setupOps` the whole published configuration and the other two only what the person sees; store `chosen`; do not loop `reviseSetup` on `stale`;
  limit the number of wishes; pick or join values when two columns share a field.
- Outside the track: in a shallow clone `frozen:reviewed` fails on record lines of earlier tracks ("no merge commit holds ..."). This clone was shallow;
  `git fetch --unshallow --no-tags --refmap= origin main` fetched the history (no branch, ref or working-tree change). A gate in another shallow clone needs the same.
- `origin/main` (6befe96f) is ahead of the merge base (d696835a6); merging it is the orchestrator's.

## Deviations:

- The unshallow fetch above is a git command that the brief does not name. The first `accept:run` failed for that reason only, the second passed.

## Skipped:

- `pnpm test:e2e` and GitHub's checks: the orchestrator's, at the closing. The track needs nothing from a person, so no `docs/HUMAN_TODO.md` entry.
