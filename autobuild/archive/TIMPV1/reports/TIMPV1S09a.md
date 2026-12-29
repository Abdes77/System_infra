STATUS: DONE

# TIMPV1S09a: Acceptance: the live test file, the readings and the acceptance commands

The finished track was measured again and every acceptance command passes. The live test `intake-pipedrive` exists and is skipped without a token. No product code changed. No call was made to Pipedrive.

Verify: exit 0 in 1846 s. 1,612 test files: 1,585 passed, 0 failed, 27 skipped. 63,014 tests: 62,965 passed, 0 failed, 49 skipped.

This was one full run, last, `taskset -c 0-2 pnpm verify` in the background with nothing else running. No file changed after it except this report. The copy is `.tmp/timpv1-verify-TIMPV1S09a.json`: `pipedrive.test.ts` passed (124 tests), `import-start.test.ts` passed too (9 of 9), and the new live test is skipped. `erp_test` was 25 MB, so it was not rebuilt.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| Live test skipped | `env -u INTAKE_PIPEDRIVE_TOKEN pnpm test:live intake-pipedrive` | "skipped, INTAKE_PIPEDRIVE_TOKEN is not set"; 1 test skipped; exit 0 |
| Sources | `pnpm test packages/server/test/intake/sources` | 10 files, 713 tests passed; exit 0 |
| S07's slow test | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/sources/long.slow.test.ts` | 4 passed, 362.9 s; exit 0. 25,000 rows, missing 0, repeated 0, 250 pages, 100 stops |
| KIMP rows | `docs/KPI_LOG.md`, from `.tmp/intake-sources/pipedrive.json` of that run | see below |
| Acceptance | `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | all three pass; exit 0 (see "Shallow clone") |
| K1 | `pnpm kpi:k1 --gate` | 0 leaks (2,510 cases, 0 failed; 96 of 96 tenant tables, 225 of 225 procedures, 49 of 49 jobs); exit 0 |
| K2 | `pnpm kpi:k2 --gate` | 100 % (13,003 of 13,003); exit 0 |
| K6 | `K6_STEP=TIMPV1S09a pnpm kpi:k6 --gate` | navigation p95 74.7 ms, shell 319.77 kB gzip; target met; exit 0 |
| Decision on the suite `verify` | `docs/DECISIONS.md` | written, the first of three `- TIMPV1S09a:` lines |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| Full `pnpm verify` | above | exit 0 |

| KPI | Figures |
| --- | --- |
| KIMP20 complete reading | rows 2,682, missing 0, repeated 0, pages 18, stops 18 |
| KIMP21 only reading | requests 885, badRequests 0, badBuilds 0 |
| KIMP22 secrets | planted 1, found 0 |

K6 against `autobuild/kpi.json` at the merge base with `origin/main` (869ea4c4: p95 80.3 ms, shell 319.71 kB): navigation p95 is not worse (5.6 ms faster). The shell is 0.06 kB larger, far inside the 350 kB target; this step changed no client code. K1 and K2 read the same as at the merge base.

## The live test

`packages/server/test/live/intake-pipedrive.live.test.ts` runs the real runner through the real gate (`egressFromEnv`, since the test environment would otherwise write calls into a folder). It reads the account, the objects, the fields and one page of each object, the first page of the archived lists, the pipelines, the users and one page of files. It prints counts and our own codes only. The token is sealed in a connection of a tenant made for the run in the local test database, and the connection is removed at the end. Its head and `.env.example` say that it must not be run before Pipedrive's terms are answered.

To see that the body works, I ran a temporary copy against the made-up vendor with a made-up token and a test gate: 1 passed, and every object gave rows. The copy was then deleted.

## Shallow clone

The first run of `frozen:reviewed` failed: "no merge commit holds ..." for ten record lines of `docs/DECISIONS.md`. The clone was shallow. `git fetch --unshallow origin` brought the history, as T06C and TADTS15 did before, and the check then passed. No file, branch or commit changed; remote-tracking refs were updated.

Deviations:

- The suite `verify` of `pnpm accept:run` was not run, as the gate note says (decision line written).
- The live test goes through the runner with a database, not through the connector alone as the Calendly pattern does, and reads the archived lists and files too (decision line written).
- `git fetch --unshallow origin`, although git belongs to the orchestrator (above).

Skipped: the live check itself. It waits for Pipedrive's answer on its terms; the `docs/HUMAN_TODO.md` entry is S10's to write (the file is protected here). It needs `INTAKE_PIPEDRIVE_TOKEN` and runs with `pnpm test:live intake-pipedrive`.

Rule 14: no search; the file only uses what the repository has. UI deferred: none.

`autobuild/state.json` was already changed when I started and is not mine.
