# TSETS10 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

Run each long command once, in the background, and wait; the gate then reads what they wrote to
`docs/acceptance/suites.json` instead of running them again. `pnpm verify` is not in the list
(the gate runs it), nor `pnpm test:e2e` (the closing step 6c of `autobuild/CHAIN.md` runs it
after merging `main`; an untouched `e2e` folder, item 4, proves this track added nothing to it).

1. `K4_STEP=TSETS10 pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`. K1: 0 leaks, `tenant tables covered n of n` with
   `tenant.module_settings`, the three `settings.module.*` procedures covered (the two
   `platform_api.module_setting_*` functions are proven by `client-functions.test.ts` and
   `TSET attack 2`; `k1.mjs` counts no platform table). K2: 100 %. K4: passes with tenant
   `3790` and platform `3791`.
2. `K3_STEP=TSETS10 K5_STEP=TSETS10 K6_STEP=TSETS10 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
3. KT1: `pnpm test packages/settings-registry packages/server/test/settings-module` passes, and
   `KT1=1 pnpm test packages/server/test/settings-module/resolver.test.ts` passes (at most 5 ms
   after the first read); write the printed `KT1 median` in the report and as a `docs/KPI_LOG.md`
   row.
4. `git diff --stat origin/main...HEAD -- e2e` is empty and `git status --porcelain e2e` prints
   nothing (no browser test added; the 2,100 s cap untouched).
5. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high; `pnpm settings:docs` leaves `docs/SETTINGS.md` unchanged.
6. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty
   for TSETS03, 04, 05, 06, and `autobuild/FABLE_OWED.md` names each of them and TSETS08 and
   TSETS09 (TSETS08 is reviewed inside TSETS09).
7. Each requirement of `autobuild/SPEC.md` (Q37.120 to Q37.126): one line in the report naming
   the test or file that proves it.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, permission or migration code is **not** repaired here (those paths are
protected for this step): record it as an open finding in `docs/security/findings.json` with its
`docs/HUMAN_TODO.md` item and report the step as not done. Other repairs (a flaky wait in a test
of this track) are made with a test.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` and `docs/acceptance/suites.json` (written by the
  measurements); small repairs of this track's non-protected tests;
  `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; `packages/server/test/isolation/settings-module.test.ts`;
  `packages/server/src/settings-module/**`, `packages/server/src/procedures/settings.ts`,
  `packages/server-admin/src/procedures/setting-presets.ts`, `packages/db/migrations/**`.

## Done when

- `pnpm verify` exits 0 (the gate runs it; run it yourself only after a repair)
- the `--strict` accept run of item 1 exits 0, and `docs/acceptance/suites.json` holds, written in
  the last 36 hours, `pass` for its six suites and `pass` or `missed` for `kpi:k3`, `kpi:k5`,
  `kpi:k6`, `kpi:k7`
- both KT1 commands of item 3 pass; both `e2e` commands of item 4 print nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 6 exists
- the report has the readings of K1, K2, K3–K7, K4, KT1, the browser-suite line, and the requirement lines

## Out of scope

- The documents (TSETS11); merging `main` (the closing of the track session).
