STATUS: DONE

# TADBS14b · Acceptance run: licences, whole verify, KPI readings (attempt 3)

Verify: exit 0
Verify time: 1378 s

## Why attempt 2 failed

`frozen:reviewed` failed because the clone was shallow during that gate, so the old merge commits it looks up were out of
reach (`autobuild/FINDINGS.md`, TADB-F7; history fetched afterwards). The clone is now whole
(`git rev-parse --is-shallow-repository` prints `false`). `node tools/checks/frozen.mjs --reviewed` prints
`frozen ok: 53 frozen files match the manifest and are reviewed` and exits 0 (also 10 times in a row under `CI=true`).
Nothing was changed for it.

## Done when

All on HEAD `2b30bc28b`, merge base `6befe96fa`.

- `pnpm check:licences`: exit 0, `licences ok: 810 packages`.
- `node autobuild/checks/tadb-checks.mjs kpi`, `surface`, `fixtures all`, `changed`, `wire`, `scope`: each exit 0
  (`tadb kpi ok`, `tadb surface ok`, `tadb fixtures ok`, `tadb changed ok`, `tadb wire ok`, `tadb scope ok`).
- docs/KPI_LOG.md: `grep -c` gives 1 for `| TADBS14b | KAD14 |` and 1 for `| TADBS14b | KAD14-plain |` (rows from
  attempt 1, no second pair added); `node tools/checks/kpi-log.mjs KAD14`: `kpi-log ok: row for KAD14`.
- Full `pnpm verify`, third run of this attempt (`.tmp/v.log`): `Test Files 1523 passed | 26 skipped`,
  `Tests 61689 passed | 48 skipped`, `verify: ok in 1378.3 s`, `exit 0`.
- Earlier red runs of this attempt, each one failed test outside this package, each file green when run alone, nothing
  repaired:
  1. 1531.6 s: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, ... (d)", timed out in
     120000 ms. Alone: 40 of 40 passed in 26 s.
  2. 1528.1 s: `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; ..."
     (TADB-F6). Alone: 9 of 9 passed.

KAD14: 31 of 31 operations with build, answer and error fixture; 9 confirmed, 22 unconfirmed
Plain contact data: 0 in 560 requests

KPI_LOG rows:
| 2026-12-22 | TADBS14b | KAD14 | 31 of 31 operations, 9 confirmed on the page | target met |
| 2026-12-22 | TADBS14b | KAD14-plain | 0 plain e-mail or phone in 560 built requests | target met |

Before (main): K6 `{"value":{"navP95Ms":98.9,"shellKb":319.71},"target":"navigation p95 <= 150 ms, shell <= 350 kB gzip","pass":true,"detail":"navigation p95 98.9 ms (visited 98.9 ms over 60, hovered 43.1 ms over 20, 7 pages); shell 319.71 kB gzip (production build)"}`

Deleted files: none

Deploy: nothing
No app imports the package; nothing new runs until a feature key is on and the platform's variables are set.

Rule 14: nothing copied. This step copied no file and searched nothing; `THIRD_PARTY.md` needs no row from it.

For the chain session: the only note of an earlier step is TADBS13b's, "none". This step adds: (1) the acceptance gate runs `pnpm verify` as its phases, the tests in two halves of 1,000 s each, because the whole takes longer than the suite's 1,000 s limit on this machine (T18PS11a's form; no limit raised, no test left out). (2) At closing, move `autobuild/checks/` to `autobuild/archive/TADB/checks/` with the run. (3) Two tests outside this package failed once each under the full run on this machine: `tools/db/prune-test-tenants.test.ts` (120 s limit) and `packages/server-admin/test/plans/billing-policies.test.ts` (TADB-F6). (4) `frozen:reviewed` needs a clone with full history (TADB-F7).

## Deviations

- None. No code, tool, shared list or document was changed by this attempt; only this report was written. The
  `docs/acceptance/suites.json` in the working tree is the earlier gate's output (it still holds the failed
  `frozen:reviewed` reading) and is left for the gate to write again.

## Skipped

- None. Not run, as the brief asks: `pnpm accept:run`, `pnpm kpi:k6`, `pnpm test:e2e`.
