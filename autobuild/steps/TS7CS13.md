# TS7CS13 · Acceptance: run and record

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

## Outcome

The track's acceptance is measured once on the final code and written down from the files. This step **repairs nothing**: when a suite fails for a reason of the track, write `STATUS: BLOCKED` with its name and reading. In this order, long commands in the background with waits of at most about 9 minutes:

1. **Suites.** Two entries at the end of `tools/accept/suites.json`, each with the generous timeout 900 for now: `standby-registry` (`"step": "TS7CS11"`), command `ERP_SLOW_TESTS=1 pnpm test packages/db/test/platform/database-standbys.test.ts packages/db/test/registry/standby-seal.test.ts packages/db/test/registry/fenced.slow.test.ts packages/db/test/migrate/standby-order.slow.test.ts packages/db/test/migrate/standby-lost.slow.test.ts packages/db/test/migrate/standby-versions.slow.test.ts packages/db/test/migrate/standby-generated.slow.test.ts packages/db/test/registry/reporting-switched.slow.test.ts packages/db/test/hosts/standby-roles.slow.test.ts packages/db/test/hosts/standby-hosts.slow.test.ts packages/db/test/hosts/standby.slow.test.ts tools/db/migrate.test.ts tools/db/create-standby.test.ts`;
   `rehearse:standby-registry` (`"step": "TS7CS10"`), command `pnpm rehearse:standby --registry --gate`. Without the leading `ERP_SLOW_TESTS=1` vitest leaves the slow files out **without a word**. TS7A's suite `standby` runs the whole folder `tools/standby/test`, so it holds this track's files there and takes longer than before: 900 for now too.
2. `node autobuild/steps/ts7c-checks.mjs frozen`.
3. **Strict run**, over an hour, which is also the measurement of the suites above: `pnpm accept:run --only standby,rehearse:standby,standby-registry,rehearse:standby-registry,migrate-all,hosts,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e --strict` (`migrate-all` and `hosts` are TS6B's: this track changed the code they prove), then `node tools/accept/run.mjs --floor`.
4. **Room in the time budget.** Set the timeout of `standby`, `standby-registry` and `rehearse:standby-registry` to at least 1.5 times the `seconds` just recorded, rounded up to 10 s. The caps (12,600 s core, 16,200 s with the extras) are never raised, no suite is dropped, no command and no `minPassed` changes. Main's list is at the cap, so lower suites that run far under their timeout by what the new ones need. Each one you lower is run once in this step (`pnpm accept:run --only <ids>`) and keeps at least 1.5 times its measured time. Known slack, timeout / last seconds on 22 December 2026 (TS7CS02b refreshed it):
   core: `kpi:k1:selftest` 300/54, `rehearse:split` 600/278, `kpi:jobs` 600/304, `kpi:rollout` 180/37, `kpi:billing` 420/199, `records:slow` 150/14, `kpi:fleet` 130/19; extras, which free only the total: `S097:kpi:k1` 220/12, `S099:kpi:k1` 220/13. Take as few as needed. The measurements go into the report and one docs/DECISIONS.md line.
5. **Not worse than main**, once: note main's readings (`git show origin/main:autobuild/kpi.json`), then `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and after (a K3 reading without a ready record index is "not measured"). A KPI you could not measure gets main's entry back in autobuild/kpi.json, and the report says so.
6. **docs/KPI_LOG.md**, one row with step `TS7CS13` for each of KSB1 to KSB6, K1, K2 and K4: KSB1 to KSB3 and KSB6 from `pnpm rehearse:standby --gate --log` and `pnpm rehearse:standby --registry --gate --log`, once each (the strict run writes no row); KSB4 from `pnpm test tools/standby/test/tables.test.ts`, KSB5 from TS7CS11's report and the suite `standby` (secrets found: 0; commands and outputs searched), K1, K2, K4 from the strict run where their tools have not written it.
7. The full `pnpm verify`, as the common file shows, as the **last** verify command: the gate reads its record `.tmp/verify/vitest.json`, and any other verify command empties that folder. Not as the suite `verify` of `accept:run`, which stops at 1,000 s. One docs/DECISIONS.md line says that the full run was made once by the builder and that the gate read its record.

**On a retry**, suites in docs/acceptance/suites.json newer than the last commit that changed anything outside `autobuild/` are kept, and so is a passed full verify the gate has read once; only what failed is run again.

## Read

- autobuild/steps/TS7C-common.md; autobuild/CHAIN.md "A track is finished when" and "Room in the acceptance time budget"; autobuild/SPEC.md "KPIs of this track" (the step ids of its outline are void: autobuild/plan.json holds)
- tools/accept/run.mjs lines 1 to 60, the last entries of tools/accept/suites.json; docs/HOWTO.md "Check that K3's record index is ready"; the last rows of docs/KPI_LOG.md

## Owns

- tools/accept/suites.json, docs/acceptance/** and autobuild/kpi.json (written by the commands), docs/KPI_LOG.md, docs/DECISIONS.md and autobuild/FINDINGS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, every other file of tools/**, package.json, vitest.config.ts, playwright.config.ts

## Done when

- `node autobuild/steps/ts7c-checks.mjs fullrun TS7CS13` prints ok, and the report has the line `Verify: exit 0 in <n> s`
- `node autobuild/steps/ts7c-checks.mjs suites` prints ok: both suites, every suite of items 3 to 5 recorded after the last change of code, main's list otherwise unchanged, every lowered timeout measured, the caps, and the rows of item 6
- `node autobuild/steps/ts7c-checks.mjs relook` prints ok (the second look at the repairs, ORCHESTRATOR_NOTES.md, stop 5); `node tools/accept/run.mjs --floor` exits 0
- the report gives every reading of the KPI table with target and verdict, K3 and K5 to K7 against main's, the timeouts measured and changed, and `Not verified:` (Neon's and Vercel's real answers, RDS, a replica bucket, a second worker host)
- the report has the `Deploy:` line for the chain session: migration 3105, the changed command of job `migrate`, the four secrets the hourly workflow `generated-migrations` now reads, the variables nothing needs to start
- no server, cluster or folder under `.tmp/standby/` is left

## Out of scope

Repairs of any kind; the documents (TS7CS14).
