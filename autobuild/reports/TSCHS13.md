STATUS: BLOCKED

One "Done when" item cannot hold as written: `git diff --stat origin/main -- apps packages/blocks packages/blocks-staff packages/ui packages/builder` prints 6 files of `packages/blocks`. This track changed none of them (see item 4). Everything else below passed.

## Done when

1. Accept run of item 1 (earlier attempt, log `autobuild/logs/TSCHS13.build.1.log`):
   `K4_STEP=TSCHS13 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,kpi:k1,kpi:k2,kpi:k4 --strict` exited 0:
   pass verify 767.2 s, test:e2e 1988.9 s (under the 2,100 s cap), check:selftest, kpi:k1 105.6 s, kpi:k2, kpi:k4, frozen:reviewed, e2e-gate:reviewed, egress:attacks, connectors:leak.
   - K1: 0 leaks (1573 cases, 0 failed); tenant tables covered 68 of 68; tenant procedures 140 of 140; tenant jobs 34 of 34. `k1.mjs` counts no routes or platform tables: the route `POST /api/schedule/hooks/calendly/<key>` and `platform.schedule_hook_routes` are proven by `TSCH attack 1:` to `TSCH attack 6:` of `packages/server/test/isolation/schedule.test.ts` (unsigned, signed with B's key, 181 s skew, uniform 401, host-independent routing, claim/release/find by B). Attacks 7 to 12 prove the booking, slot-race, system-store and job isolation.
   - K2: 100 % (12177 of 12177 matrix cases, `part-37.test.ts` included).
   - K4: 0 failed of 5104; old session worked; jobs 1531 events, 0 lost, 0 twice; 0300_record_versions 210 rows, 0301_record_links 258 rows; p50 27 ms, p95 510 ms. Target met.
2. `K3_STEP=TSCHS13 K5_STEP=TSCHS13 K6_STEP=TSCHS13 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` exited 0: K3 list p95 48.5 ms, total 526.7 ms (index ready 3 of 3); K5 signup 4.04 s, provisioning 0.72 s; K6 navigation p95 48.8 ms, shell 298.88 kB gzip; K7 100 % (68 of 68). All within target, not worse than main (an earlier run in the same attempt: K3 62.9 ms/728.3 ms, K5 5.6 s, K6 73.6 ms, all in target). All rows are in `docs/KPI_LOG.md` (added lines only), `autobuild/kpi.json` and `docs/acceptance/suites.json` were written by the measurements.
3. KS1: `pnpm test packages/scheduling`: 2 files, 29 tests passed, 0 differences. KS2: `pnpm test packages/server/test/schedule/book.test.ts`: 13 tests passed (the `KS2` case: 10 bookings, 0 overlaps).
4. `git diff --stat origin/main -- e2e` prints nothing (re-run in this attempt). The screen check fails only against the current `origin/main`:
   `git diff --stat origin/main -- apps packages/blocks packages/blocks-staff packages/ui packages/builder` prints 6 files of `packages/blocks` (contract.ts, hooks.ts, index.ts, test/calendar/component.test.tsx, test/calendar/helpers.tsx, test/list/helpers.tsx; 12 insertions, 55 deletions). They are main's own newer changes, seen in reverse: `origin/main` (83b8b561) moved ahead of the merge base 3f8d8bec after the branch was cut, and this branch has no commit touching `packages/blocks` (`git log origin/main..HEAD -- packages/blocks` is empty). Against the merge base, `git diff --stat $(git merge-base HEAD origin/main) -- apps packages/blocks packages/blocks-staff packages/ui packages/builder e2e` prints nothing, so no screen and no browser test was added. The command will only print nothing after main is merged, which is the closing of the track session (out of scope here; git belongs to the orchestrator). Nothing in this step can fix it.
5. Latest GitHub run on main (`gh api repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5`): run 50236381322 `ci`, sha 83b8b561, 2026-12-18 05:59, completed success. Jobs: verify success, e2e success, migrate success, deploy success. The previous four runs on main are also success.
6. `node tools/checks/frozen.mjs --reviewed` exit 0; `node tools/checks/findings.mjs --schema` exit 0. No open finding in `docs/security/findings.json`; the track's only finding, F-29 (low), is closed by TSCHS12.
7. Reviews exist and are not empty (bytes): TSCHS03a 4826, TSCHS03b 3873, TSCHS04a 5166, TSCHS07a 4532, TSCHS07b 4710, TSCHS09 4632, TSCHS12 4097. `autobuild/FABLE_OWED.md` names each of the seven.
8. Requirements (proof):
   - Q37.30: `packages/scheduling` tests (KS1: source cases + DST cases Europe/Stockholm and America/New_York, 29 tests).
   - Q37.31: `templates/crm/objects/schedule_booking.json` and its roles; template open and upgrade tests of `templates/crm`; matrix `packages/permissions/test/matrix/part-37.test.ts`.
   - Q37.32: `packages/db/test/schedule-tables.test.ts`, `schedule-routes.test.ts`; K1 `tenant tables covered 68 of 68`; TSCH attacks 1 to 6.
   - Q37.33: `packages/server/test/procedures/schedule.test.ts` (bind, settings get/set) and the settings tests in `packages/server/test/schedule/`.
   - Q37.34: `TSCH attack 11` (system store refuses other type ids and other tenants' types); the frozen clause, `system-importers.allow.json` and review `TSCHS04a.review.md`.
   - Q37.35: KS2 (10 bookings, 0 overlaps), the race cases of `packages/server/test/schedule/book.test.ts`, and `TSCH attack 8` (concurrent books give one booking and one hold); `TSCH attack 9` (same span in A and B).
   - Q37.36: `TSCH attack 1` to `6` (route, signature, 181 s window, uniform refusal); `packages/server/test/schedule/` Calendly tests; `connectors:leak` and `egress:attacks` in the accept run.
   - Q37.37: `TSCH attack 12` (both jobs change nothing of B or C, no key in any output); K1 `tenant jobs 34 of 34`; sweep tests in `packages/server/test/schedule/`.
   - Q37.38: `packages/server/test/procedures/schedule.test.ts`; K1 `tenant procedures 140 of 140` (nine `schedule.*`); K2 matrix.
   - Q37.39: `TSCH attack 1` to `12` of `packages/server/test/isolation/schedule.test.ts` and `part-37.test.ts` (attack 7: member without create cannot book).
   - Q37.40: item 4 (no e2e change, no screen change against the merge base); `autobuild/UI_DEFERRED.md` (TSCHS10); `THIRD_PARTY.md` rows of the ported files.

Deviations: none in code; this step changed only measurement outputs (`docs/KPI_LOG.md` rows, `autobuild/kpi.json`, `docs/acceptance/suites.json`). `docs/KPI_LOG.md` holds extra rows from an earlier run of the same attempt; they were not removed (added lines only).

Skipped: nothing; no live check was needed.

Failing command and output: `test -z "$(git diff --stat origin/main -- apps packages/blocks packages/blocks-staff packages/ui packages/builder)"` exits 1 with the 6-file `packages/blocks` listing above, cause: `origin/main` is ahead of this branch, not a change by this track. It needs a merge of main (closing of the track session), then the command prints nothing.
