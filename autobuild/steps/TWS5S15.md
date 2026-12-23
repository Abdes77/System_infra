# TWS5S15 · Acceptance of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and its KPIs on this branch, and the readings are written down. The gate runs these commands again, but for the full `pnpm verify`, which you run once to its end by the common
file, and the speed. Run each long command once, in the background, one at a time, and wait. In this order, the cheap ones first:

1. `git rev-parse --is-shallow-repository | grep -qx false || git fetch --unshallow origin`. Then: `git diff --stat origin/main...HEAD -- e2e` is empty; `node tools/checks/frozen.mjs --reviewed`, `node
   tools/checks/e2e-gate.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0; no finding of the track open at high; `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TKNW2' ':!autobuild/specs/T21C' ':!autobuild/specs/TAS9' ':!autobuild/specs/T09A'` prints nothing;
   a review report, not empty, for every step TWS5S01 to TWS5S14 (a step that `autobuild/state.json` has as `blocked` or
   `skipped` has none: name it and what is missing because of it in your report); `autobuild/reports/TWS5-fable.review.md`, or its row `| TWS5 | TWS5S14 (review) |` in `autobuild/FABLE_OWED.md` (neither: do not write the row, say it first in your report
   under `For the orchestrator:`).
2. `KWS_STEP=TWS5S15 node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: 0; 0 and 0. Then `KWS_STEP=TWS5S15 node tools/kpi/knowledge.mjs --only TWS5-SPEED` (about 2 minutes, 30 is the hard stop; the reading has little room, so nothing else runs beside it): target 20 ms p95. A miss does not stop the track; it stands in the
   first lines of your report with the reading, and TWS5S16 and the closing message repeat it.
3. `K4_STEP=TWS5S15 pnpm accept:run --only check:selftest,kpi:k1,kpi:k2,kpi:k4 --strict`. K1: 0 leaks, `knowledge_profile`, `knowledge_images` and the two `knowledge.profile.*` procedures covered, the job `knowledge.extract` covered. K2: 100 %
   (it measures roles on records; this track's grants are cases of `procedures/knowledge*.test.ts` and `TWS5 attack 9`). K4: 0 failed requests with 4540 to 4543 (and 4544 if it exists) held back and applied under
   load beside the old build; the detail names the files.
4. `pnpm accept:run --only test:e2e --strict`.
5. `K3_STEP=TWS5S15 K5_STEP=TWS5S15 K6_STEP=TWS5S15 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`: not worse than on `main` (compare with `git show origin/main:autobuild/kpi.json`). A K3 reading without a ready record index is "not measured", never a
   reading.
6. Each of Q45.501 to Q45.508: one line in the report naming the test or file that proves it.

Each reading, with target and verdict, is a row of `docs/KPI_LOG.md` (added lines only). A missed target is reported, not hidden. A failure caused by this track's code is not repaired here: name case and cause, and report the step as not done.

## Read

- `autobuild/steps/TWS5-common.md`; `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements" and "KPIs of this track"; `tools/accept/run.mjs` lines 1 to 30

## Owns

- `docs/KPI_LOG.md` (rows), `autobuild/kpi.json` and `docs/acceptance/suites.json` (written by the measurements), rows in `autobuild/FINDINGS.md`

## Do not change

- Code, tests, migrations, tools and limits of any kind. No suite is added to `tools/accept/suites.json`, so no time budget changes.

## Done when

- `Verify: exit 0` (common file) is in the report
- the commands of items 1 to 4 exit 0, and `autobuild/kpi.json` holds a reading of `TWS5-SPEED`, not null, with this step's name
- `docs/acceptance/suites.json` has `pass` or `missed` for `kpi:k3`, `kpi:k5`, `kpi:k6` and `kpi:k7` with a time of this run, and the report compares each with `main`
- the report has every reading and the eight lines of item 6

## Out of scope

- Documents (TWS5S16); merging `main` (the closing of the track session).
