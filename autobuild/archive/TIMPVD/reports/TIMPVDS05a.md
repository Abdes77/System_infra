STATUS: DONE

# TIMPVDS05a · Acceptance: the live test file, the readings, the commands

`main` is merged: `git merge-base origin/main HEAD` is `cf5644d00`, which is `origin/main` and the commit named in `.tmp/mo-shell-main.json`. No request to `api.monday.com`, no account, no key; `intake.monday` stays off.

Verify: exit 0 in 4518 s

Shell against main: +0.03 kB gzip (main 324.63, here 324.66)

Before the full run (25 December 2026, 11:14:45 UTC, on `85d4b2c96` with this step's files uncommitted): `up 3:48, load average: 3.10, 3.38, 3.01`; `free -m` 16,087 total, 839 used, 12,942 free, 15,247 available, no swap; 118 tenants in erp_test, after `prune-test-tenants --all` (258 deleted) and `vacuum analyze`. It ran once, on `taskset -c 0-2`, by the lines of the gate note.

## Done when

1. **The live test runs without its variable, makes no request and exits 0.** `env -u INTAKE_MONDAY_TOKEN pnpm test:live intake-monday`: exit 0 in 6.4 s; the line `live intake-monday: skipped, INTAKE_MONDAY_TOKEN is not set`; `Test Files 1 skipped (1)`, `Tests 1 skipped (1)`. Everything that could make a request is inside `describe.skipIf(!token)`. The type check by the gate's `tsc` line: exit 0.
2. **`.env.example`** has `INTAKE_MONDAY_TOKEN=` with its comment, after `INTAKE_PIPEDRIVE_TOKEN`.
3. **docs/KPI_LOG.md** has the rows KIMP20, KIMP21, KIMP22 (from `.tmp/intake-sources/monday.json`: rows 1737, missing 0, repeated 0, pages 16, stops 16, requests 949, badRequests 0, badBuilds 0, planted 1, found 0; the file after the full run holds the same) and the K6 row that `kpi:k6` wrote.
4. **The difference of the shell** is above and in docs/DECISIONS.md.
5. **The commands**, each exit 0:

| Command | Exit | Time | Result |
|---|---|---|---|
| `env -u INTAKE_MONDAY_TOKEN pnpm test:live intake-monday` | 0 | 6.4 s | skipped, as above |
| `pnpm test packages/server/test/intake/sources` | 0 | 74 s | 19 files, 1,439 tests passed |
| `git rev-parse --is-shallow-repository` | 0 | | `false`, so no fetch |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | 0 | 23 s | the three suites `pass` |
| `K6_STEP=TIMPVDS05a pnpm kpi:k6 --gate`, once | 0 | 123 s | navigation p95 68.7 ms; shell 324.66 kB gzip |
| `typecheck` with `lint` (`tools/verify.mjs --only`), two at once | 0 | 44 s together | |
| `node tools/verify.mjs --only check` | 0 | 66 s | 41 checks, 219 fixtures |
| `taskset -c 0-2 pnpm verify`, once, last | 0 | 4,518 s | 2,663 files and 115,505 tests passed, 35 files and 64 tests skipped, none failed |

6. **The full run's copy** `.tmp/mo-verify-TIMPVDS05a.json`: 115,569 tests in 2,698 files, success, 0 failed; the eight monday files hold 721 passed tests and none other; it began at 11:14:47 UTC, after the shared files were noted, after the merge (11:05:39) and after the last commit of TIMPVDS04 (11:00:43); the seven shared files have the same hashes before and after.

The gate's other checks that need no report (KPI rows against the file, `.env.example`, the catalogs, the files of the track, the merge of main, the K6 values) were run by their own lines after the full run: each exit 0. The K6 line was run without its test of the line in this report, which did not exist yet.

## The live test

`packages/server/test/live/intake-monday.live.test.ts`; its head says it must not be run before monday.com's terms are answered. It prints counts, our own codes and lengths; boards and objects are named by their place. It reads the account, the boards by kind and the rows of each page of 100 boards, the fields and two pages of the first three boards, of the first multi-level board and of the first object of subitems (through the runner), a cursor made with 100 rows and used with 500 against a second walk by 500, `items_count` against the rows (on a multi-level board against the top rows too), one group by itself, `boards(ids:)` for a sub-item board, subitems against `subitems_ids` with the parents that came with `ids: null`, the `key`s of leaf items that are no `id` in the column's settings, and the users. Whether `updated_at` moves with a change of group or place is left to the person of 12.TIMPVD-4, as the brief says.

So that the file is not merely untried, a temporary copy of it was run once against the made-up vendor `fakes/monday.ts`, with the gate pointed at `127.0.0.1` and the fake's token (the copy was checked to hold no `egressFromEnv`, and was deleted afterwards). It passed: 112 boards in pages of 100, 12 and 0; cursor 100 then 500 and pages of 500 both 1,640 rows, none lost or twice; `items_count` 1,640; a group of 1,000 rows; a multi-level board of 6 rows with 2 top rows; 4 leaf keys, none unknown; 4 parents, 3 subitems listed and nested; 512 users. These are the fake's figures and say nothing of the vendor. The file itself was never run with a token.

## Deviations

- SPEC's K6 ("not worse than at the start") is missed by 0.03 kB gzip: the texts of the connector, its notices and one feature key. Within the 2 kB of the gate. The words "target met" in the row of `kpi:k6` speak of 350 kB and 150 ms only.
- The live test also calls `import_objects` directly, beside the three operations of the brief, since only the raw rows of a page of boards show a cap below 100 (docs/DECISIONS.md).
- Its walks are bounded to 20 pages and to one board for each point, because the smallest plan has 200 calls a day; what does not fit is printed as such (docs/DECISIONS.md).
- It fails on a refused call, and also if the cursor of another size loses or repeats a row, since the source is built on that.
- `autobuild/state.json` was changed before this step began; it is not mine.

## Skipped

- The live check `INTAKE_MONDAY_TOKEN=... pnpm test:live intake-monday`: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its entries in `docs/HUMAN_TODO.md` (the terms line first, then the test account and the token) are written by TIMPVDS05b; this step does not own that file.

Rule 14: nothing generic was written (the test uses our runner, connector and cell functions), so nothing was searched; no dependency added, no file copied. No server was left running.
