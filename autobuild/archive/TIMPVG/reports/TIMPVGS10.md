STATUS: DONE

# TIMPVGS10: acceptance, the live test file, the readings and the acceptance commands

Verify: exit 0 in 3269 s

Second attempt, on top of TIMPVGS10a, 10b and 10c. All commands exit 0, the one full run included. Google was not called.

## Done when

### The live test runs without its variables, makes no request, exits 0: holds

`env -u INTAKE_GOOGLE_ACCESS_TOKEN -u INTAKE_GOOGLE_SPREADSHEET pnpm test:live intake-google`: exit 0, 10 s.

```
live intake-google sheets: skipped, INTAKE_GOOGLE_ACCESS_TOKEN or INTAKE_GOOGLE_SPREADSHEET is not set
live intake-google contacts: skipped, INTAKE_GOOGLE_ACCESS_TOKEN is not set
 Test Files  1 skipped (1)
      Tests  2 skipped (2)
```

Both describes are skipped, so no request is built or sent.

### docs/KPI_LOG.md has the four rows, only rows added: holds, with one point to know

- KIMP20: 100 %. `google_sheets` 3,321 rows, 0 missing, 0 repeated, 12 pages, 12 stops; `google_contacts` 1,625 rows, 0 missing, 0 repeated, 10 pages, 10 stops.
- KIMP21: 0 other requests, 0 bad builds (821 and 382 requests).
- KIMP22: 0 planted secrets found (2 planted for each source).
- K6: navigation p95 69.5 ms, shell 320.88 kB gzip, target met; written by the command.

The KIMP figures are those of today's `pnpm test packages/server/test/intake/sources` and equal the first attempt's, so in these three rows of this step only the date changed (24 to 25 December). They say "fake only: Google was not called". The request count of Contacts can differ by one between runs (383 in an earlier run, 382 in this one).

Against the merge base with `origin/main` the file has 5 lines added, 0 removed. The fifth is the K6 row of the first attempt (106.8 ms, 24 December), which I kept as a real earlier measurement. Against the last commit of the branch git shows 4 added and 3 removed: the three dates.

### All commands exit 0, and the verify line: holds

| Command | Exit | Time |
| --- | --- | --- |
| `node tools/db/ensure.mjs` | 0 | under 1 s |
| `pnpm test packages/server/test/intake/sources` (20 files, 1,447 tests) | 0 | 115 s |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (all three `pass`) | 0 | 25 s |
| `K6_STEP=TIMPVGS10 pnpm kpi:k6 --gate` | 0 | 150 s |
| `verify.mjs --only typecheck` and `--only lint`, two at once | 0 and 0 | 45 s together |
| `env -u ... pnpm test:live intake-google` | 0 | 10 s |
| `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS10.json` | 0 | 3 s |
| `node tools/verify.mjs --only check` | 0 | 80 s |
| `pnpm verify`, full, once, last, in the background, to its end | 0 | 3,269 s |

While the sources test, `accept:run` and the start of K6 ran, my trial of the live test against the fakes (below) ran beside them. Nothing ran beside the full run.

## The full run

Before it: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (deleted 1,056, failed 0), `vacuum analyze` on erp_test, `pg_ctlcluster 16 main restart`, then `pg_isready` and a `select 1` that answered. State at 02:30:39 UTC:

- `uptime`: up 41 min, load average 2.06, 3.33, 3.44
- `free -m`: total 16087, used 667, free 13569, shared 31, buff/cache 2201, available 15419; swap 0
- `df -h /`: 252G, used 13G, available 56G, 19 %
- databases (not templates): 13
- tenants in erp_test: 14 (11 active, 3 closed)

It began at 02:30:40 UTC, after the last commit of TIMPVGS10c (a887c02a3, 02:19:16 UTC), and ran on the tree as it is now: the checksums of the five changed files were the same before and after it.

```
 Test Files  2494 passed | 35 skipped (2529)
      Tests  111300 passed | 65 skipped (111365)
verify: ok in 3269.2 s
```

- `google-harden.test.ts` passed (126 tests); so did the other Google files and `connectors/call.test.ts` (85).
- The three files that were red in the first attempt passed: `inbox/ai/kpi.test.ts` (KINB9 p95 6,962 ms against 8,000; 20 conversations, missing 0, double 0), `isolation/reports.test.ts` (5 tests), `intake/decide/speed.test.ts`. So none of them was run alone.
- Those three remain timing tests. In the first attempt `speed.test.ts` was red alone too, 2 of 3 times (2,224 and 2,256 ms against 2,000). One green run does not show that it will stay green.

Files: JSON `.tmp/google-verify-TIMPVGS10.json`, log `.tmp/google-fullverify-TIMPVGS10.log`, exit code `.tmp/google-verify-exit`.

## The live test, read again

`packages/server/test/live/intake-google.live.test.ts`. Two things changed:

1. **A gap closed.** If a later page of the full read of contacts failed, the read ended and the test could still pass. It now names that as a failure.
2. The groups line also prints whether the answer has a sync token (1 or 0). Since TIMPVGS10b the source uses that to accept a last page of labels without rows.

What it prints was read line by line: statuses, byte counts, counts, lengths, 1 or 0, and our own codes. A failed call is reported by its code only, and an answer of the wrong shape becomes `bad_answer`.

Tried once against the made-up vendors through a temporary file, now removed: both describes passed. With the second page of the full read answered by 500, the contacts half failed with "a page of the full read failed". This shows that the code runs; it says nothing about Google, and the real gate was replaced in it.

`.env.example` has both variables, empty, each with a comment; unchanged since the first attempt.

Reading cannot settle: what a revoke ends, the limits, the status of an expired sync token, whether a deleted person carries the source id, an Excel file that only lies in Drive, the life of a new sync token, the classes of the scopes. The head of the file lists them, with what the test sheet and address book need, for the `docs/HUMAN_TODO.md` line of TIMPVGS11.

`docs/acceptance/suites.json` and `autobuild/kpi.json` changed as the commands wrote them. Rule 14: nothing generic was built, so nothing was searched for.

Deviations:

- Beyond the brief's list, the test counts cells with 0 and FALSE, asks for one tab name that does not exist, and prints the groups' sync token. Behaviour that no source relies on is printed, not asserted. `TIMPVGS10` lines in `docs/DECISIONS.md` say so.
- `docs/KPI_LOG.md` has two K6 rows of this step, see above.

Skipped:

- The live call, `INTAKE_GOOGLE_ACCESS_TOKEN=... INTAKE_GOOGLE_SPREADSHEET=... pnpm test:live intake-google`. It is out of scope here; its `docs/HUMAN_TODO.md` entry belongs to TIMPVGS11.

PostgreSQL was running when I began and still runs. No server of mine is left.
