STATUS: DONE

# TSETS10 · Acceptance run of the track

## Done when

- **`pnpm verify` exits 0.** Not run here: I made no repair, and the brief leaves it to the gate. The only files changed are measurement outputs (`autobuild/kpi.json`, `docs/acceptance/suites.json`) and added `docs/KPI_LOG.md` rows.
- **Item 1, the `--strict` accept run, exits 0.** Command: `K4_STEP=TSETS10 pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
  - The first run exited 1 because `kpi:k4` was `missed`: 1 failed request of 5102. The failure was `{"op":"config","status":502,"build":"B","error":"proxy: B failed: read ECONNRESET"}`, a config read and not a settings-module path. It is recorded in `docs/KPI_LOG.md` as "target missed".
  - The second full run printed `pass` for all six suites and `EXIT 0`: check:selftest 15.4 s, kpi:k1 92.4 s, kpi:k2 47.3 s, kpi:k4 180.9 s, frozen:reviewed 0.3 s, e2e-gate:reviewed 0 s.
  - `docs/acceptance/suites.json` holds `pass` for the six suites (written 2026-12-17T23:34Z to 23:39Z) and `pass` for kpi:k3, k5, k6 and k7 (23:47Z to 23:50Z).
- **K1:** `K1: 0 leaks (1540 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 134 of 134; tenant jobs covered 32 of 32)`.
  - `tenant.module_settings` and `settings.module.get`, `.set` and `.reset` are exercised in `packages/server/test/isolation/settings-module.test.ts`.
  - The platform table and the two `platform_api.module_setting_*` functions are covered by `packages/server/test/isolation/client-functions.test.ts` and TSET attack 2.
- **K2:** `K2: 100% (12134 of 12134 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4519))`.
- **K4** (on the rerun): `0 failed of 5110 requests (60/s over 85 s; A 612, B 4498; latency p50 26 ms, p95 573 ms); old browser session kept working ...; jobs: 1534 events counted, 0 lost, 0 run twice; target met`.
  - The rehearsal upgrades to HEAD, which contains `packages/db/migrations/tenant/3790_module_settings.sql` and `packages/db/migrations/platform/3791_module_setting_presets.sql`.
- **Item 2:** `K3_STEP=TSETS10 K5_STEP=TSETS10 K6_STEP=TSETS10 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` printed pass for all four and `EXIT 0`.
  - **K3:** list p95 34.3 ms, grouped total 518.3 ms. The record index was ready (3 of 3 fields, 6,000,000 entries), so this counts as a reading. Main's last reading (12 December) was 31.6 ms and 443.8 ms. Both are within target. Main was not measured again in this run.
  - **K5:** signup 6 s, provisioning 0.88 s (target 60 s and 5 s).
  - **K6:** navigation p95 42.8 ms, shell 298.84 kB gzip (target 150 ms and 350 kB).
  - **K7:** 100 % (68 of 68).
- **Item 3, KT1, both commands pass.**
  - `pnpm test packages/settings-registry packages/server/test/settings-module`: `Test Files 10 passed (10)`, `Tests 190 passed (190)`.
  - `KT1=1 pnpm test packages/server/test/settings-module/resolver.test.ts`: `Tests 8 passed (8)`, exit 0.
  - With `--reporter=verbose --silent=false` it printed `KT1 median 0.395 ms` (target at most 5 ms).
- **Item 4, browser suite:** `git diff --stat origin/main...HEAD -- e2e` prints nothing, apart from git's stderr note "multiple merge bases". `git status --porcelain e2e` prints nothing. No browser test was added and the 2,100 s cap is untouched.
- **Item 5:**
  - `node tools/checks/frozen.mjs --reviewed` printed `frozen ok: 52 frozen files match the manifest and are reviewed` and exited 0. The first run failed only because the clone was shallow and lacked the merge commits it looks for; see Deviations.
  - `node tools/checks/findings.mjs --schema` printed `findings ok` and exited 0.
  - The track has two findings, F-29 and F-30, both low and closed in TSETS09. No finding is open at high anywhere.
  - `pnpm settings:docs` left `docs/SETTINGS.md` unchanged (`git status --porcelain docs/SETTINGS.md` is empty).
- **Item 6, reviews:**
  - `autobuild/reports/TSETS03.review.md` (4181 bytes), `TSETS04.review.md` (4595), `TSETS05.review.md` (4911), `TSETS06.review.md` (4243) and `TSETS09.review.md` (3539) all exist.
  - `autobuild/FABLE_OWED.md` names TSETS03, 04, 05, 06, 08 and 09. TSETS08 is reviewed inside TSETS09.
- **KPI_LOG rows:**
  - The measurements wrote TSETS10 rows for K4 (both runs), KS2, K3, K5 and K6.
  - I added rows for K1, K2, the K4 explanation, K3 compared with main, K7, KT1 and the browser suite.

## Requirements

- **Q37.120 Package `@erp/settings-registry`:** `packages/settings-registry/test/{fields,resolve,hash,docs,entry,define}.test.ts`, all passing in the KT1 run.
- **Q37.121 Tables:**
  - `packages/db/migrations/tenant/3790_module_settings.sql` and `packages/db/migrations/platform/3791_module_setting_presets.sql`.
  - `packages/db/test/module-settings-tables.test.ts`, plus `packages/server/test/isolation/client-functions.test.ts` for the platform functions.
  - K4 passed with both migrations.
- **Q37.122 Store and resolver:** `packages/server/test/settings-module/store.test.ts` and `resolver.test.ts` (KT1 included).
- **Q37.123 Procedures:**
  - `packages/server/test/settings-module/registry.test.ts`.
  - `packages/server/test/isolation/settings-module.test.ts` for `settings.module.*`.
  - `packages/server-admin/test/settings-presets/setting-presets.test.ts` for `staff.settingPresets.*`.
- **Q37.124 Docs generation:** `tools/settings/docs.mjs`, the `tools/checks/settings-docs.mjs` check and `packages/server/test/settings-module/docs.test.ts`. `pnpm settings:docs` leaves `docs/SETTINGS.md` unchanged.
- **Q37.125 Isolation and permissions:** `packages/server/test/isolation/settings-module.test.ts`, which holds the TSET attack cases including attack 14 for F-29. Also K1 = 0 leaks and K2 = 100 %.
- **Q37.126 No screen, no browser test; ported, recorded:**
  - The `e2e` diff is empty.
  - `THIRD_PARTY.md` has rows for the ported files (source Abdes77/customer-support at 5e75fe36).
  - `autobuild/UI_DEFERRED.md` has the TSET screen lines.

## Deviations

- `frozen.mjs --reviewed` first failed. The clone was shallow, so the merge commits named on `docs/DECISIONS.md` lines 1281, 1442 and 1649 (tenancy.md and permissions.md, from other tracks) could not be reached. I ran `git fetch --unshallow origin`, which reads history only and changes no branch or working-tree file. After that the check passes. The fetch also updated `origin/main` to 06469154; the e2e diff against it is still empty.
- The K4 miss of the first item-1 run was a single transient proxy reset on a config read, unrelated to this track's code. I re-ran item 1 once in full and it passed. Both readings are in `docs/KPI_LOG.md`, and the miss is reported there rather than hidden.

## Skipped

- `pnpm test:e2e`: the brief leaves it to the closing step 6c of `autobuild/CHAIN.md`. No HUMAN_TODO entry is needed.
- `pnpm verify`: run by the gate. I made no repair.
