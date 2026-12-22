STATUS: DONE

# TVSPS02 · The two tests that time out at 5 s under load, repaired by cause, and the under-load harness

All readings 15 December 2026, 19:36 to 20:30 UTC, on this machine (4 CPUs). Logs are in `.tmp/tvsp/`
(`s02-before-cd.log`, `s02-before-perm.log`, `s02-load-1.log`, `s02-load-2.log`,
`s02-load-full-inbox.log`, `s02-sampler-*.log`, `s02-shard-<n>.log`, `s02-shards.log`, `s02-check.log`).
"Under load" means `tools/test/under-load.mjs` running typecheck `--force`, lint, check and the whole
vitest suite beside the target (load average 15 to 24 on 4 CPUs).

Cause custom-domains: `readFakeInbox(to)` lists and opens every file of the shared `.tmp/inbox`. The
test called it seven times (five `before` counts, the admin's mail, the four "nobody else" reads, the
re-read after the second drain), and the inbox holds the mail of every test since the last prune (5
minutes). Confirmed by filling the inbox with copies of a real message sent to other addresses and
running the test alone (`-t`). Before the repair: 0.29, 0.33, 0.33 s with about 30 files, 0.45 and
0.46 s with 46, **4.08 and 4.25 s with 2,064, failed at 5.02 and 5.02 s (timeout) with 5,082**.
Under load early in the suite (inbox 36 to 54 files) 5/5 passed, max 1,097 ms, median 649 ms. The
other leads were checked: `crmWorkspace` runs in `beforeAll` (part of the setup time, not of the
test); `rules()` and both `processOutbox` calls are a few database round trips, about 0.3 s together,
flat in the inbox size. Repair: the test takes `since = Date.now()` at its start and reads through
`readFakeInboxSince(to, since)` (the `docs/HOWTO.md` rule). Every assertion, the `before` counts and
`slice`, the "nobody else" addresses (sales, viewer, limited, mover) and the `emails_sent` checks are
unchanged; any message to those addresses after the snapshot is written after `since`, so nothing the
old reads caught can slip. After: alone 0.34 and 0.29 s (100 files), 0.39 and 0.39 s (2,118), 0.41
and 0.40 s (5,136), 0.43 and 0.39 s (10,154); under load 20/20, max 863 ms, median 577 ms; under
load with 5,181 files in the inbox 4/4, max 740 ms, median 500 ms.

Cause permissions: pure CPU in `evaluate` of `@erp/records/expr`, which parses and checks the
condition (`checkExpr` → `parseExpr`) on every call. The test judged each of the 14 rows against the
run-as-role (service) policy once per user, 150 rounds × 4 users × 14 rows = 8,400 calls, although
that judgment depends on the row only. Profiled with `performance.now()` around each part (temporary,
removed), alone: generation and the `accepted` loop 142 ms, `buildServicePolicy` 185 ms,
`buildAccessPolicy` 191 ms, the `evaluate` calls 1,022 ms (8,400 service + 1,603 user), the failure
label `JSON.stringify(roles)…` 17 ms, `expect` 25 ms. The label was not the cost, so it stays built as
before. Repair: the rows the service policy allows are judged once per round (`allowedRows`, 2,100
calls); each user not refused is then checked on exactly those rows, with the same label and
assertion. The generator draws in the same order. The counts are equal before and after, printed
temporarily: 1,603 checked rows and 12 refused unions alone, 1,365 and 20 in the whole file. After,
alone: generation 140 ms, `buildServicePolicy` 197 ms, service judgments 305 ms, `buildAccessPolicy`
183 ms. Durations: before, alone (`-t`) 1.75, 1.74, 1.65 s, in the whole file 1.68, 1.66, 1.67 s;
after, alone 0.97 s, in the whole file 0.91, 0.89, 0.92 s. Under load before 5/5, max 2,841 ms, median
2,502 ms; after 20/20, max 1,998 ms, median 1,698 ms. The rest of the cost is in `packages/records/src`
(`evaluate` parses on every call) and `packages/permissions/src` (`buildAccessPolicy` per user), both
outside this step, so not changed. Note: with `-t` the sibling (300 rounds) is skipped, so the shared
seeded generator gives this test other data than in a whole-file run. That is how the harness is
specified, and both data sets pass.

Changed sensitive files: none (two test files, the new harness and its test, `docs/DECISIONS.md`;
`packages/server/src/adapters/email.ts` and `packages/permissions/src` unchanged).

under-load: packages/permissions/test/service.test.ts "nor through the union of several roles": 20/20 passed, max 1998 ms, median 1698 ms
under-load: packages/server/test/custom-domains-safety.test.ts "email the admins of the tenant, and nobody else, once per event": 20/20 passed, max 863 ms, median 577 ms

## Done when

- Verify is not this step's gate. I ran the gate's commands:
  - `node autobuild/checks/guards.mjs`: `guards ok: count tool since 46b779308397, limits/CI/contracts since ba97655a0392`.
  - `node autobuild/checks/loosening.mjs`: `loosening ok: 933 files compared with ba97655a0392, flags 0 -> 0`.
  - `pnpm typecheck`: exit 0 (`25 successful, 25 total`). I also forced the permissions and server packages: `turbo run typecheck --force --filter=@erp/permissions --filter=@erp/server` gave `11 successful, 11 total`, `0 cached`.
  - `pnpm lint`: exit 0 (`Found 86 warnings.`, the same as TVSPS01).
  - `pnpm check`: exit 0 (`check ok: layout, pins, licences, … deploy-build, selftest`).
  - The three shards (`--shard=<n>/3 --reporter=dot --reporter=json --outputFile.json=.tmp/tvsp/s02-<n>.json`): `shard 1 exit 0`, `shard 2 exit 0`, `shard 3 exit 0`.
  - The count compare: `count: 902 files, 32391 tests (30 skipped); baseline 901 files, 32377 tests (30 skipped); added 14 tests in 2 files`, `compare exit 0`.
- `pnpm exec vitest run packages/permissions/test/service.test.ts packages/server/test/custom-domains-safety.test.ts tools/test/under-load.test.ts`: `Test Files 3 passed (3)`, `Tests 60 passed (60)`.
- The two 20-run harness runs ran in the background to `.tmp/tvsp/s02-load-1.log` and `s02-load-2.log`, after the last change to the harness. Both exit 0, and their summaries are above (20/20 each). Per-run lines show setup times of 3.7 to 6.1 s (permissions) and 8.0 to 13.9 s (custom-domains, including `crmWorkspace`). An earlier pair of 20-run runs, before the signal handling was hardened, was also 20/20 (max 2,050 and 635 ms). I checked the stop paths by hand. With `--name 'no such test anywhere'` the harness printed `NOT COUNTED (no test named …)` and `0/1 passed` and exited 1. SIGTERM while waiting for the first results, SIGINT while waiting, and SIGTERM during a target run (`exit 143`) each left 0 vitest/turbo/biome/check processes.
- `grep -qE 'round < 150;' … && grep -qE 'round < 300;' …`: prints `rounds-ok`.
- This report has `Cause custom-domains:`, `Cause permissions:`, `Changed sensitive files:` and the two `under-load:` lines. `docs/DECISIONS.md` ends with three `- TVSPS02:` lines.

Harness (`tools/test/under-load.mjs`). It runs the four load phases with `spawn(..., { detached: true })`, so each has its own process group. Each phase is started again on exit, and its output goes to `.tmp/tvsp/load-<phase>.log`; nothing goes to `.tmp/verify/`. The harness waits until the vitest log shows its first dot (`·`/`×`) or `Test Files`, then runs the target `n` times with `pnpm exec vitest run <file> -t <escapeRegex(name)> --reporter=json --outputFile.json=<tmp>`, with no timeout option. `judge()` counts a run only when vitest exited 0 and there is exactly one test whose full name contains the name, that test `passed` with `duration` < 5,000, and no other test passed or failed. To stop, it sends SIGTERM and then SIGKILL to each process group, and to every descendant found with `ps`; the target run is in its own group as well. This happens at the end, on an error, on SIGINT/SIGTERM and on exit. `tools/test/under-load.test.ts` has 13 tests on fake reports (missing, no report, two matches, another test passed or failed, skipped/pending/todo, failed, 5,000/5,000.1/7,200 ms, non-zero exit, one passed match at 4,999.9 ms counts), plus the regex escaping (also under the `u` flag), the summary and the arguments. It never starts the suite.

Rule 14: no installed package stops a process tree. I searched `node_modules` for tree-kill, pidtree, ps-tree, terminate and fkill. A registry package (for example tree-kill) would need a dependency in `package.json`, which this step protects, so the stop is a process-group kill plus a `ps` walk. Nothing copied, no `THIRD_PARTY.md` row.

Deviations:
- Setup time: vitest 5's JSON report has no per-test start, so the setup time is taken as the file's `endTime` minus the test's `duration` minus the run's spawn time (recorded in DECISIONS).
- Wall time: each run's wall time is measured from spawn to exit.
- Load output: the load processes inherit the environment and print vitest's colours into the logs; the first-results detection matches the dot inside them.
- Permissions label: the failure label is still built for every checked row, because it measured 17 ms of 1.7 s.

Skipped: none.

UI deferred: none (no screen in this step).
