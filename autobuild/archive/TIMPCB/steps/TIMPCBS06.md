# TIMPCBS06 · Acceptance, KIMP40 and documents

## Outcome

The track's acceptance commands have run on the finished code, KIMP40 is recorded, and the shared documents say what was built,
so that track TIMPC can use it without reading the briefs. No code changes in this step.

## Read

- autobuild/SPEC.md (whole); autobuild/reports/TIMPCBS01.md to TIMPCBS05.md (TIMPCBS02b.md too) and their reviews
- packages/server/src/intake-setup/ (all files), templates/crm/intake/setup.json
- docs/ARCHITECTURE.md: the list of its `##` headings and the section `## Scheduling (track TSCH)` as a model of tone
- docs/BUILD_REPORT.md: the last section (the model for yours); docs/KPI_LOG.md: the last five rows
- docs/DECISIONS.md: the lines under `## Final build, track TIMPCB`

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md, docs/DECISIONS.md: added lines only
- docs/acceptance/** and autobuild/kpi.json: only what `pnpm accept:run` writes itself

## Do not change

- Any line another track wrote; all code, tests, templates and tools. If a command shows a defect in the track's code, report
  `STATUS: BLOCKED` with the case: a repair belongs to TIMPCBS05's files and its review.

## Interfaces

Run in this order, one at a time (database first: `pg_ctlcluster 16 main start`):

1. `git merge-base --is-ancestor d696835a6 HEAD`, which must exit 0 (`main` with pull request 103, whose repair the verify needs).
2. One full `pnpm verify` to its end, in the background as `pnpm verify > /tmp/TIMPCBS06-verify.log 2>&1; echo "exit $?" >>
   /tmp/TIMPCBS06-verify.log` (limit at least 1,800,000 ms), waiting with repeated
   `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS06-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS06-verify.log`.
   It takes 1,000 to 1,400 s here. Only a run that ended with 0 gives the report line `Verify: exit 0`.
3. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, which the gate runs too. The suite `verify` of
   `accept:run` is left out on purpose: `tools/accept/suites.json` stops it at 1,000 s, less than a green run takes here.
4. `pnpm test packages/server/test/intake-setup` for KIMP40, and
   `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must print nothing.

Then the documents:

- **docs/ARCHITECTURE.md**, a new last section `## Set-up proposals of an import (track TIMPCB)`, 40 to 70 lines: the path from
  `Wishes` over `proposeSetup`, the person's choices and `reviseSetup` to `setupOps`; who hands in what (visible objects to the first, all to the
  second; `parseTemplateHints` gets the parsed `templates/crm/intake/setup.json`); the matching rounds; stages; the order of the
  operations and one update per object; the grants and features; the problem codes; what is left to TIMPC (reading, `order: 'first'`,
  calling `reviseSetup` after a choice and storing `chosen`, checking grants, publishing) and to the builder (`config.objects`);
  that the shared expected file ties it to the builder's editor and what to do when it fails; KIMP40.
- **docs/BUILD_REPORT.md**, a new last section `## Final build, track TIMPCB`: one paragraph; the table of steps; the table of
  commands with results you read yourself (`pnpm verify` from 2, the others from 3 and 4); the table of measures with KIMP40
  and one row "K1 to K7: not run: no tenant table, procedure, migration or screen; main's readings stand"; what is not verified
  (`pnpm test:e2e` and GitHub's checks run at the closing; nothing uses the code yet). Say "the track adds no security finding";
  never "none" and "open" in one sentence. The first cell of a row is never a bare suite, KPI or requirement id
  (`node tools/checks/report.mjs` reads such rows): write `pnpm verify`, "KIMP40 set-up".
- **docs/KPI_LOG.md**: one row at the end: date, `TIMPCBS06`, `KIMP40`, the printed reading, "target met" and the command.
- **docs/DECISIONS.md**: lines `- TIMPCBS06: ...` under the track's heading: the settled details missing there; the spec's default decisions
  P6 to P11 with one reason each;
  one that says plainly: the acceptance gate of this track does not run `accept:run --only verify`, because its limit of 1,000 s is shorter
  than a green `pnpm verify` on this machine (seen in T17PS08a; no limit may be raised, CHAIN_C.md difference 8); instead the builder ran the
  full `pnpm verify` to its end with exit 0 (give the time), and the orchestrator runs it again at the closing; the KPI id (the design's file says KIMP30, the track uses KIMP40).

The report has `KIMP40:`, `Deploy: nothing` (no variable, start-up check or migration), `Deleted files:` with the output of 4,
`For the chain session:` (what TIMPC must know; anything found outside the track), and `Verify: exit 0`. The orchestrator, not you,
runs the browser suite, archives, merges `main` and sends "ready".

**Reviewer:** compare every statement of the two sections with the code and every number with its command.

- The gate looks at what you changed in the working tree. A file outside `autobuild/` and `docs/`: run the full
  verify again the same way and put `Verify: exit 0` in your review. Only files under `docs/`: run
  `node tools/verify.mjs --only check` and put `Verify: documents only, check exit 0`. Nothing: no such line. Never write a
  line for a run you did not make.

## Done when

- the four commands above ended as described, and `node autobuild/steps/timpcb-checks.mjs verify TIMPCBS06` exits 0
- `node tools/checks/kpi-log.mjs KIMP40`, `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` exit 0
- `git diff --numstat $(git merge-base origin/main HEAD) -- docs/ARCHITECTURE.md docs/BUILD_REPORT.md docs/KPI_LOG.md docs/DECISIONS.md` shows no
  removed line (against the last merged `main`, so neither this track's earlier steps nor other tracks' later changes count)
- both documents have their section, and the ARCHITECTURE one names `proposeSetup`, `reviseSetup`, `setupOps`, `parseTemplateHints`, `setup.json`, `KIMP40`
- the report has the lines named above

## Out of scope

- Any code; docs/HUMAN_TODO.md (the track needs nothing from a person); `autobuild/UI_DEFERRED.md` (its screens are TIMPC's).
