STATUS: DONE

## Done when
- Accept command of item 1 (`K4_STEP=TSCHS13 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,kpi:k1,kpi:k2,kpi:k4 --strict`) exited 0: all ten suites pass (verify 756.5 s, test:e2e 1999.2 s with 184 passed 0 failed 0 flaky, check:selftest, frozen:reviewed, e2e-gate:reviewed, egress:attacks, connectors:leak, kpi:k1, kpi:k2, kpi:k4).
- KS1 `pnpm test packages/scheduling`: 2 files, 29 tests passed. KS2 `pnpm test packages/server/test/schedule/book.test.ts`: 13 passed (case `KS2`: 10 bookings, 0 overlaps).
- `git diff --stat origin/main...HEAD -- e2e` and `-- apps packages/blocks packages/blocks-staff packages/ui packages/builder`: both print nothing (only a "multiple merge bases" warning).
- `node tools/checks/frozen.mjs --reviewed` passes (suite frozen:reviewed pass); `node tools/checks/findings.mjs --schema` exits 0. The only finding naming TSCH is F-33, low, closed by the TSCHS12 review; none open at high.
- Reviews exist and are non-empty for TSCHS03a, 03b, 04a, 07a, 07b, 09, 12 (about 4 kB each); `autobuild/FABLE_OWED.md` names all seven.

## Readings (also rows of docs/KPI_LOG.md)
- K1: 0 leaks, 1573 cases, tenant tables covered 68 of 68 (includes schedule_settings, schedule_holds, schedule_calendly), procedures 140 of 140, jobs 34 of 34 (includes both schedule jobs). The route `POST /api/schedule/hooks/calendly/<key>` and `platform.schedule_hook_routes` are proven by `TSCH attack 1:` to `6:` of `packages/server/test/isolation/schedule.test.ts`. Pass.
- K2: 100 % (12177 of 12177, with part-37.test.ts). Pass.
- K3 (ready index, 3 of 3 fields): list p95 51.6 ms, grouped total 535.3 ms; target 300 / 1000 met. Earlier recorded value on this branch was 31.6 / 443.8 ms; the difference is machine load (the same run showed K4 latency and K5 times also higher), not a code change in this track; reported, not hidden.
- K4: 0 failed of 5110 requests, 0 jobs lost or twice, with tenants 3720, 3721, 3723, 3724 and platform 3722. Pass.
- K5: signup 5.67 s, provisioning 2.73 s (target 60 / 5). Met; slower than the earlier 3.37 / 0.68 under load.
- K6: navigation p95 55.3 ms, shell 298.88 kB gzip (earlier 297.79; the track adds no UI; target 150 / 350 met).
- K7: 68 of 68. Pass.
- KS1: 0 differences. KS2: 10 bookings, 0 overlaps.
- Browser suite: 184 passed, 0 new tests (e2e diff empty).
- GitHub e2e: latest run on main (run 50236381322, ci, 2026-12-18T05:59Z) completed success; jobs verify, e2e, migrate, deploy all success.

## Requirements (autobuild/SPEC.md)
- Q37.30: packages/scheduling tests (KS1; source and Europe/Stockholm, America/New_York DST cases).
- Q37.31: templates/crm/objects/schedule_booking.json, its template open and upgrade tests, and part-37.test.ts.
- Q37.32: packages/db/test/schedule-tables.test.ts, schedule-routes.test.ts; K1 table coverage.
- Q37.33: packages/server/test/procedures/schedule.test.ts (settings bind/get/set).
- Q37.34: packages/server/src/schedule/records.ts, system-importers.allow.json, TSCH attack 11, the TSCHS07 reviews.
- Q37.35: KS2, race cases of packages/server/test/schedule/book.test.ts, TSCH attack 8.
- Q37.36: packages/server/test/schedule (Calendly) and TSCH attack 1 to 6; connectors:leak, egress:attacks.
- Q37.37: schedule jobs tests in packages/server/test/schedule; TSCH attack 12; K1 jobs 34 of 34.
- Q37.38: procedures/schedule.test.ts; K1 procedures 140 of 140.
- Q37.39: TSCH attack 1 to 12 of isolation/schedule.test.ts; part-37.test.ts (K2 100 %).
- Q37.40: empty diffs of e2e and UI paths.

Deviations: none. No code was repaired (step repairs nothing).
Skipped: none (live checks live:email, live:stripe, live-ai remain skipped as before; they belong to other tracks).
