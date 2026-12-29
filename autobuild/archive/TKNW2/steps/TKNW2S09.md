# TKNW2S09 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. This step has `skip_verify`: the
gate runs all of `pnpm verify` in parts (`autobuild/verify-split.mjs`, item 4). Run each accept run once, in the
background, and wait; write its readings down. The gate then runs this step's checks again, and that gate run is
the proof (it does not read your results from `docs/acceptance/suites.json`).

Order: the cheap checks first, so a missing row fails in seconds, then the long runs.

1. History: `git rev-parse --is-shallow-repository | grep -qx false || git fetch --unshallow
   origin` (the `e2e` diff and the frozen check need the merge base).
2. Cheap checks: `git diff --stat origin/main...HEAD -- e2e` is empty and `git status --porcelain
   e2e` prints nothing (no new browser test; the 2,100 s cap untouched); `node
   tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0 and no
   finding of the track is open at high; `git diff --name-status --diff-filter=D origin/main...HEAD -- .
   ':!autobuild/archive'` prints nothing (no other track's file deleted); each independent review happened:
   `autobuild/reports/<id>.review.md` exists and is not empty for TKNW2S01, S02, S06, S07, S08,
   and the whole-track Fable review is there (`autobuild/reports/TKNW2-fable.review.md`, not empty) or, only when
   Fable could not run, its row `| TKNW2 | TKNW2S08 (review) |` in `autobuild/FABLE_OWED.md` (the orchestrator writes
   it; TKNW2S01, S02, S06 and S07 have none). Neither there: do not write the row; say it first in your report under
   `For the orchestrator:`, and go on.
3. KK4: `pnpm test packages/server/test/inbox/ai/knowledge.test.ts` passes; the printed `KK4 reach`
   is at least 90 %. KK5: `pnpm test packages/server-admin/test/playbooks.test.ts` passes; the
   printed KK5 line says every fixture document passes and 0 money figures outside price norms.
4. `K4_STEP=TKNW2S09 pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`,
   then one full `pnpm verify` to its end, alone and last, by `autobuild/steps/tknw2-gate.md`, with its line `Verify:
   exit 0 in <n> s` in your report. Not `accept:run --only verify`: eleven full runs of this track took 1,287 to 1,691 s
   on this machine, so its 1,000 s limit ends it on time alone (the T20E case). The gate proves verify itself: every
   phase and every test file through `node autobuild/verify-split.mjs phases`, `test 1`, `test 2` and `merge`, each under
   the unchanged 1,000 s. No limit is raised, no test skipped. Write one `docs/DECISIONS.md` line that says so
   (`- TKNW2S09: ...`). K1: 0 leaks, `tenant.knowledge_playbook_overrides` and the three
   `knowledge.playbook.*` procedures covered (`k1.mjs` counts no platform table: the platform table
   and its function are proven by `client-functions.test.ts` and `TKNW2 attack 8`; the generation
   is the staff worker's runner, not a job, `docs/DECISIONS.md` TKNW2S05b). K2: 100 %. K4: passes
   with tenant `3710` and platform `3711`. `test:e2e`: passes with its count.
5. `K3_STEP=TKNW2S09 K5_STEP=TKNW2S09 K6_STEP=TKNW2S09 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
6. This track adds no suite to `tools/accept/suites.json`, so no timeout changes ("Room in the
   acceptance time budget").
7. Each requirement Q37.20 to Q37.26: one line in the report naming the test or file that proves it.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only),
with the track's own KPIs named `TKNW2-KK4` and `TKNW2-KK5`. A missed KPI target is reported, not hidden,
and does not stop the documents step. A failure caused by this track's isolation, permission or
migration code is not repaired here (those paths are protected for this step): record it as an
open finding in `docs/security/findings.json` (an id of the track's own block, `F-3710` and on, not used yet; a
title that starts with `TKNW2: `) with its `docs/HUMAN_TODO.md` item (`12.3710` and on) and report the step as not done.

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor note is
one row in `autobuild/FINDINGS.md` (id `TKNW2-<step>-<n>`) and a line in your report, then go on. `origin/main` is not merged here (the closing does it).

## Read

- `autobuild/CHAIN.md` "A track is finished when", "Room in the acceptance time budget", "Keep going"
- `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` and `docs/DECISIONS.md` (lines); `autobuild/kpi.json` and `docs/acceptance/suites.json` (written by the
  measurements); small repairs of this track's non-protected tests; `docs/security/findings.json`,
  `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only); `autobuild/FINDINGS.md` (rows)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; the track's code, migrations and tests (protected for this step).

## Done when

- every cheap check of item 2 passes
- the KK4 and KK5 commands of item 3 pass with their printed lines at target
- the `--strict` accept run of item 4 exits 0, one full `pnpm verify` exits 0 (its line in the report), and the run of item 5 has `pass` or `missed` for
  `kpi:k3`, `kpi:k5`, `kpi:k6`, `kpi:k7`
- the report has the readings of K1, K2, K3–K7, K4, KK4, KK5, the browser-suite line and the
  requirement lines, and `docs/KPI_LOG.md` has their rows

## The first review gate, 23 December 2026 (orchestrator)

It failed twice on different suites, no leak and no failed test in either: run 1 `kpi:k4` lost 1 request of 5,115 (`kpi:k1`
passed in 227.5 s); run 2 `kpi:k1` was ended by the runner's 240 s limit (`timedOut` in `docs/acceptance/suites.json`), `kpi:k4`
lost 0 of 5,105. K1 run alone afterwards on a compacted database: 0 leaks, 2,548 cases, 0 failed, in 233 s. K1 had 1,560
cases on `main` on 18 December and 2,200 on 19 December; this track adds one table and three procedures. The limit is not
raised. The gate now runs each suite of item 4 as a check of its own, and K1 as `pnpm kpi:k1 --gate` (same cases, same
target 0), as the gates of TKNW2S02, S07 and S08 did.

The first review is lost with that try, its records are in the working tree (K3 row, `TKNW2-09-3`, `TKNW2-09-4`): K3 missed
its absolute target in the gate run of 08:10 UTC (grouped total 1,033.9 ms, target 1,000 ms) and is not worse than the merge
base 6befe96f (medians 855.7 and 821.4 ms, ratio 1.042, limit 1.05). Check those records, do not measure K3 again, write the
review again, and add one row `TKNW2-09-5` to `autobuild/FINDINGS.md`: K1 has no room left under 240 s, for the keeper; and K4's one
lost request, seen here for the second time (first: `TKNW2-02-1`).

## For the reviewer

Do not run `pnpm accept:run`, `pnpm test:e2e` or `pnpm verify` again: the gate has. Compare the
readings in `docs/acceptance/suites.json` (written in the last 36 hours) and the rows of
`docs/KPI_LOG.md` with the targets of `autobuild/SPEC.md` and the report's claims; a reading the
report calls met that misses its target is a finding. Check that no protected file changed
(`git diff` of this step against its base touches only the files under "Owns"), and that every
requirement line names a real test. Flag as MUST any duplicate of code main already has (builder
rule 15) that this step introduced.

## Out of scope

- The documents (TKNW2S10); merging `main` (the closing of the track session).
