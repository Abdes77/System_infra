# Spec of track TFX2: more flaky tests repaired without loosening them

A repair track of priority 1, part 0 (9 December 2026, approved by the owner's conversation after
TFX1). It needs no other track. Step ids `TFX2S01`…; requirement ids `QFX2.<n>`. No migration.
Same rules as TFX1 (`autobuild/specs/TFX1/SPEC.md`, now merged): repair by cause, never loosen.

## The tests (seen failing at random by TFX1, 9 December 2026; exact case names from its runs)

| Test | Where | What is known |
| --- | --- | --- |
| no-record-data | `packages/server-admin/test/overrides/no-record-data.test.ts` | failed at random in full verify |
| search `beforeAll` | `packages/server/test/search/search.test.ts` (and nearby search tests) | `beforeAll` failed/timed out at random |
| F-14 logo only | `packages/server/test/security/F-14-logo-only.test.ts` | failed at random |
| support sign-in audit case | a staff support sign-in test that checks the audit row (find it: grep "support" under `packages/server*/test`, e.g. `packages/server/test/staff-access/`) | audit case failed at random |
| jobs.overview shape | `packages/server-admin/test/jobs.test.ts` (procedure `packages/server-admin/src/procedures/jobs.ts`) | shape assertion failed at random |
| formula corpus, browser | the formula corpus test run in the browser project (`packages/formula/test/`, e.g. `corpus-shape.test.ts` / `generated.test.ts`) | failed at random in the browser run |

If a name above does not match a file exactly, find the test by the description and say in the
report which file and case it was. If one cannot be made to fail at all (100 runs under load),
record that with the command used, and leave it.

## Requirements

- **QFX2.1 Each flaky test is made deterministic, by its cause.** Find what it races against
  (shared tenants or rows between files, order of tests, clock, a job queue, a pool connection, a
  browser worker start) and remove the race in the test or the code. Never a longer timeout, a
  fixed sleep, a retry, `skip`/`fixme`, or a weaker assertion. Each repaired test passes 20 runs
  in a row under the full-suite load (as TFX1 did), recorded in the step report.
- **QFX2.2 Product bugs are repaired** with a test, and named in the report. A repair in tenant
  isolation, sign-in or permissions code needs the independent review of CLAUDE.md.
- **QFX2.3 Nothing else changes.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Repaired tests | 20 runs in a row each | as in QFX2.1 |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TFX2S01` (opus, medium): no-record-data, jobs.overview, support sign-in audit (staff side).
2. `TFX2S02` (opus, medium): search `beforeAll`, F-14 logo only.
3. `TFX2S03` (opus, medium): formula corpus in the browser run.
4. `TFX2S04` (sonnet, medium): acceptance and the documents.

## Added 10 December 2026 (owner's conversation)

- **QFX2.4 The acceptance readiness check for K3 works again.** The check that waits for the ready record index before measuring K3 is broken by `su` quoting, so tracks record K3 as "not measured" (seen by T08C and earlier). Fix the quoting, add a test, and show K3 measured in the acceptance step. No check is loosened.
