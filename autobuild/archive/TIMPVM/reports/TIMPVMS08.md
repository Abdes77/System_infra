STATUS: DONE

# TIMPVMS08 · Acceptance: the live test file, the readings and the acceptance commands

Verify: exit 0 in 2890 s

`taskset -c 0-2 pnpm verify`, in the background with nothing beside it, after `erp_test` was dropped and made again (`pnpm db:setup`, `pnpm db:migrate`). `.tmp/ms-verify-TIMPVMS08.json`: success, 73,527 tests, 73,475 passed, 0 failed, 52 skipped, 1,831 entries in `testResults`, `microsoft-harden.test.ts` among them, begun 2026-12-24T01:59:49Z. The seven shared files hash as in `.tmp/ms-verify-TIMPVMS08.sha`. One run, no repeat.

## Done when

- **The live test runs without its variable, makes no request and exits 0.** `env -u INTAKE_MICROSOFT_ACCESS_TOKEN pnpm test:live intake-microsoft`: exit 0 (7 s), `live intake-microsoft: skipped, INTAKE_MICROSOFT_ACCESS_TOKEN is not set`, `1 skipped (1)`. The whole body is in a `describe.skipIf(!token)`, so no request is built or sent.
- **docs/KPI_LOG.md has the four rows, and only rows were added.** `git diff --stat docs/KPI_LOG.md`: 4 lines added, none removed; KIMP20, KIMP21, KIMP22 and K6, all 2026-12-24 TIMPVMS08, all "target met". The KIMP figures are those of `.tmp/intake-sources/microsoft_contacts.json`: 428 rows, 0 missing, 0 repeated, 20 pages, 20 stops, 679 requests, badRequests 0, badBuilds 0, planted 2, found 0. Microsoft was not called.
- **All commands exit 0:**

| Command | Exit | Time | Result |
| --- | --- | --- | --- |
| `env -u INTAKE_MICROSOFT_ACCESS_TOKEN pnpm test:live intake-microsoft` | 0 | 7 s | skipped |
| `pnpm test packages/server/test/intake/sources` | 0 | 294 s | 16 files, 1,218 tests passed |
| `git rev-parse --is-shallow-repository` | 0 | under 1 s | `false`, so no fetch |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | 0 | 44 s | 3 of 3 pass |
| `K6_STEP=TIMPVMS08 pnpm kpi:k6 --gate` | 0 | 148 s | navigation p95 71.6 ms, shell 321.34 kB, target met |
| `node tools/verify.mjs --only typecheck` and `--only lint`, at once | 0, 0 | 1 s (cache), 6 s | ok |
| `node tools/verify.mjs --only check` | 0 | 86 s | `selftest ok: 227 fixtures of 37 checks` |
| `pnpm verify` (as above) | 0 | 2,890 s | above |

## K6 against the start of the branch

Run once. autobuild/kpi.json and the K6 row agree (71.6 ms, 321.34 kB). Against 80.3 ms and 319.71 kB before this step: the shell is **1.63 kB larger**, far under the limit of 350 kB.

The brief expects this to be the track's catalog texts and feature key. That is only a small part: the shell counts the JavaScript and CSS of the client, and the catalogs are loaded at run time, so of this track only the 5 lines in `packages/config/src/features.ts` are in it. The rest very likely comes from main's work merged into the branch since that reading (changes in `apps/client` and `packages/runtime/src`; the reading of the TIMPV1 closing, 319.76 kB, was taken before the merge of main b97228fc). I did not build the old commits to measure the split.

## The live test

`packages/server/test/live/intake-microsoft.live.test.ts`, and two lines in `.env.example` (comment and `INTAKE_MICROSOFT_ACCESS_TOKEN=`) after `INTAKE_PIPEDRIVE_TOKEN`. It goes through the connector's operations and `egressFromEnv()`, asks for every item of the brief's list and prints counts, statuses, lengths, member names and Microsoft's codes only.

Removals need two runs: the first keeps the folders' tokens of changes in `.tmp/intake-microsoft-live.json`, the second reads the changes since and looks up everyone removed.

It was also run once before the pause against the made-up vendor through a temporary harness (first run, then a move and a removal, then a second copy of the test): all passed and each line came out, with `primaryEmailAddress` refused 400 as the fake does. The harness and the state file were removed. This says nothing about Microsoft.

The header and `.env.example` point to docs/HUMAN_TODO.md; the owner's lines there are TIMPVMS09's to write.

Existing code (rule 14): nothing generic was written, so no search. No screen (rule 16).

Deviations:

- The live test keeps a local state file, so that the run after the hand-made deletion and move has a token from before them (line in docs/DECISIONS.md).
- The step was stopped by the usage limit after K6 and went on afterwards. K6 was not run again. Typecheck, lint, check and the live test were run again; the source tests and `accept:run` were not, the full verify covers the former.
- `autobuild/ahead/TIMPVMS08.patch` shows as deleted: the orchestrator's safety copy, left deleted as told.

Skipped:

- The live call to Microsoft: no app is registered and no key exists, and the brief asks for none. The command is `INTAKE_MICROSOFT_ACCESS_TOKEN=... pnpm test:live intake-microsoft`.
