STATUS: BLOCKED

# TIMPVGS10: acceptance, the live test file, the readings and the acceptance commands

Everything of the step is built and every short command exits 0. There is no green full run: the one `pnpm verify` ended
with exit 1 and 3 failed tests, all in files outside the track. So there is no `Verify: exit 0` line, and the red JSON was
not copied to `.tmp/google-verify-TIMPVGS10.json`.

The work is in commit 176654afb ("unfinished", made while the full run was still going). After it, only one
`docs/DECISIONS.md` line and this report were added.

## Done when

### The live test runs without its variables, makes no request, exits 0: holds

`env -u INTAKE_GOOGLE_ACCESS_TOKEN -u INTAKE_GOOGLE_SPREADSHEET pnpm test:live intake-google`: exit 0, 12 s.

```
live intake-google sheets: skipped, INTAKE_GOOGLE_ACCESS_TOKEN or INTAKE_GOOGLE_SPREADSHEET is not set
live intake-google contacts: skipped, INTAKE_GOOGLE_ACCESS_TOKEN is not set
 Test Files  1 skipped (1)
      Tests  2 skipped (2)
```

Both describes are skipped, so no request is built or sent.

The body of the test was also run once against the made-up vendor. A temporary file replaced `egressFromEnv` with the
fakes of Sheets and Contacts, both describes passed (44 s), and the file was removed. This shows that the code runs. It
says nothing about Google, which was not called.

### docs/KPI_LOG.md has the four rows, only rows added: holds

Rows of 2026-12-24, step TIMPVGS10 (`git show --stat 176654afb`: 4 insertions, no deletion):

- KIMP20: 100 %. `google_sheets` 3,321 rows, 0 missing, 0 repeated, 12 pages, 12 stops; `google_contacts` 1,625 rows,
  0 missing, 0 repeated, 10 pages, 10 stops.
- KIMP21: 0 other requests, 0 bad builds (821 and 382 requests).
- KIMP22: 0 planted secrets found (2 planted for each source).
- K6: navigation p95 106.8 ms, shell 319.2 kB gzip, target met (written by the command).

The three KIMP rows say "fake only: Google was not called".

### All commands exit 0, and `Verify: exit 0 in <s> s`: does NOT hold (verify is red)

| Command | Exit | Time |
| --- | --- | --- |
| `env -u ... pnpm test:live intake-google` | 0 | 12 s |
| `pnpm test packages/server/test/intake/sources` (20 files, 1,384 tests) | 0 | 144 s |
| `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS10.json` | 0 | 5 s |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, first try (shallow clone) | 1 | 27 s |
| the same after the history was fetched: all three `pass` | 0 | 29 s |
| `K6_STEP=TIMPVGS10 pnpm kpi:k6 --gate` | 0 | 174 s |
| `verify.mjs --only typecheck` and `--only lint`, two at once | 0 and 0 | 71 s together |
| `node tools/verify.mjs --only check` | 0 | 99 s |
| `pnpm verify`, full, in the background, to its end | **1** | **4,234 s** |

## The full run

Before it, `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (deleted 466, failed 0), then `vacuum analyze` on
erp_test. Then, at 20:15:36 UTC, with no test or server running:

- `uptime`: up 9:30, load average 2.62, 3.67, 3.05
- `free -m`: total 16087, used 737, free 12908, shared 162, buff/cache 2922, available 15349; swap 0
- `df -h /`: 252G, used 13G, available 57G, 19 %
- databases (not templates): 13
- tenants in erp_test (`platform.tenants`): 14 (6 active, 8 closed)

It started at 20:15:42, after the last commit of TIMPVGS09 (39a1f182c, 19:13:13 UTC).
`pnpm typecheck`, `lint` and `check` passed inside it; `pnpm test` failed:

```
Test Files  3 failed | 2192 passed | 35 skipped (2230)
     Tests  3 failed | 89620 passed | 65 skipped (89688)
```

| Failed test | What it said |
| --- | --- |
| `packages/server/test/intake/decide/speed.test.ts`, "decides 100,000 rows in under 2 s of CPU time" | line 214: expected 2078.792 to be less than 2000 |
| `packages/server/test/isolation/reports.test.ts`, "T10B case 3" | test timed out in 5000 ms |
| `packages/server/test/inbox/ai/kpi.test.ts`, KINB9 | line 215 (the time, not line 166): p95 8127 ms against 8000; 20 conversations, missing 0, double 0 |

Kept: the log `.tmp/google-fullverify-TIMPVGS10.log` and a copy of its JSON, `.tmp/google-verify-red-TIMPVGS10.json`.
`google-harden.test.ts` is not among the failures.

## The three files alone, three times each, nothing else running

Load average 0.30 (1 minute) just before the first of them.

| File | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| `intake/decide/speed` | exit 1, 35 s, 2224.149 ms | exit 0, 18 s, 1 passed | exit 1, 21 s, 2256.275 ms |
| `isolation/reports` | exit 0, 32 s, 5 passed | exit 0, 27 s, 5 passed | exit 0, 31 s, 5 passed |
| `inbox/ai/kpi` (`--silent=false`) | exit 0, 53 s, p95 7880 ms | exit 0, 51 s, p95 7926 ms | exit 0, 48 s, p95 7740 ms |

All three KINB9 runs had missing 0 and double 0. Logs: `.tmp/google-alone-<speed|reports|kpi>-<1|2|3>.log`.

What the orchestrator should know:

- **`speed.test.ts` is red alone too**, 2 of 3 times, 11 to 13 % over its 2,000 ms. It is not only a matter of load in
  the full run, and a second full run may well fail on it again. This step changed no file under `src` and no other test.
- `reports.test.ts` passed alone each time.
- KINB9 passed alone each time, with 74 to 260 ms to spare under 8,000 ms.
- No limit was raised, no test changed, and no second full run was started.

## The shallow clone

The first `accept:run` failed in `frozen:reviewed` ("no merge commit holds docs/contracts/...") because
`git rev-parse --is-shallow-repository` said `true`: the merge commits that the record lines name were not in the clone.
`git fetch --unshallow --no-tags --refmap= origin main` brought the history, as TIMPCBS06 did before. No branch or ref
moved, HEAD stayed, and no check or contract file was changed. After it the command passed.

## The live test

`packages/server/test/live/intake-google.live.test.ts`. It calls the connectors' own operations through
`egressFromEnv()` with the token as `oauthAccessToken`, and prints statuses, counts, lengths, 1 or 0, and our own codes.
`.env.example` has `INTAKE_GOOGLE_ACCESS_TOKEN` and `INTAKE_GOOGLE_SPREADSHEET`, empty, each with a comment.

For every answer to be seen, the test sheet and address book need (also in the head of the file, for TIMPVGS11's
`docs/HUMAN_TODO.md` line):

- a first tab with at least 4 rows;
- among its first 20 rows a cell with 0, one with FALSE and one with a date and time;
- at least 3 contacts.

Reading cannot settle: what a revoke ends, the limits, the status of an expired sync token, whether a deleted person
carries the source id, an Excel file that only lies in Drive, the life of a new sync token, the classes of the scopes.

Deviations:

- Beyond the brief's list, the test counts cells with 0 and FALSE and asks for one tab name that does not exist.
- Behaviour that no source relies on (a range past the grid, another page size with a page token, that tab) is printed,
  not asserted. Both points are `TIMPVGS10` lines in `docs/DECISIONS.md`.
- The shallow clone fetch above, also a line there.

Skipped:

- The live call, `INTAKE_GOOGLE_ACCESS_TOKEN=... INTAKE_GOOGLE_SPREADSHEET=... pnpm test:live intake-google`. It is out
  of scope here; its `docs/HUMAN_TODO.md` entry belongs to TIMPVGS11.
