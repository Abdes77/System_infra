# TVSPS05 · The slowest test files by cause, until `pnpm verify` ends under 1,000 s

## Outcome

From this step on the gate runs the whole `pnpm verify` with the acceptance limit of 1,000 s
(`verify_timeout_s` of `autobuild/plan.json`, suite `verify` of `tools/accept/suites.json`; never
raised). The two 5 s tests are repaired (TVSPS02), the phases run in parallel (TVSPS03) and the
vitest layout is tuned (TVSPS04); what is left is the cost of the slowest test files. This step
repairs them by cause, slowest first, until two whole `pnpm verify` runs in a row end in **at most
900 s** here (the margin for TVSPS06's three runs in a row under 1,000 s), never by doing less
(QVSP.2, QVSP.4 of `autobuild/SPEC.md`).

**The loop, bounded.** Measure with `pnpm verify` (in the background into
`.tmp/tvsp/s05-verify-<n>.log`; blocking waits of at most 4.5 minutes, or one read at the end)
and read the phase lines and `node tools/test/count.mjs --slowest 30 .tmp/verify`. If the test
phase does not bound verify, say what does. Then repair in batches: take the next few slowest
files, find each cause by measuring the file alone and beside the suite (`tools/test/under-load.mjs`
works for one test), repair it, and prove each repair on the file alone: its time before and
after, and its tests against its entry in `tools/test/count-baseline.json` (every name, none newly
skipped). Run the full `pnpm verify`, and `count.mjs --compare` on `.tmp/verify`, only after a
batch. At most **8 full verify runs and 12 repaired files**: then stop and report what is left
(if the last two runs are not at most 900 s, report `STATUS: BLOCKED` with the numbers). Record
every full run in the report, in order, as
`Verify run <n>: <s> s | log .tmp/tvsp/s05-verify-<n>.log | tenants <t> | db <mb> MB`
(`<s>` as the log's own `verify: ok in <s> s` line says; tenants in `erp_test` and
`pg_database_size('erp_test')` taken just before the run). The gate's
`node autobuild/checks/s05-report.mjs` checks these lines against the logs.

**Seen at planning** (vitest alone, 15 December, before TVSPS02 to TVSPS04; confirm with your own
numbers): slowest files `packages/server/test/isolation/procedures.test.ts` 82 s (503 tests),
`packages/server/test/permissions/builder-grants.test.ts` 70 s (27 tests of ~8 s each),
`packages/records/test/index-plan.test.ts` 55 s, `packages/permissions/test/matrix/scopes.test.ts`
43 s, `packages/server/test/isolation/platform-api.test.ts` 43 s,
`packages/server/test/workflows/permissions.test.ts` 40 s; long single tests, several of which
look like waits on real time: `packages/jobs/test/tenant-drain.test.ts` 34 s (one test),
`tools/db/prune-test-tenants.test.ts` "cutoffs and the time limit" 22 s,
`packages/jobs/test/worker.test.ts` heartbeat 10 s, `packages/server/test/adapters/mail-socket.test.ts`
greeting timeout 10 s, `packages/jobs/test/schedules.test.ts` 12 s.

**Allowed repairs** (`docs/HOWTO.md`, "Write a test that runs beside the whole suite"):
setup repeated per case that no case changes → once per file, keeping cases independent where
they change it; a walk over every tenant of the shared database → narrowed to the file's own
tenants (a mock of the tenant list that keeps the real query); sleeping or polling on a real timer
→ an injected clock, fake timers, or waiting on the event itself; a whole inbox or folder read →
`readFakeInboxSince`; a server, `tsx` process or scratch database per case → once per file, or the
template TVSPS04 made. Product source: protected for permissions, `packages/db/src`,
`packages/records/src`, sign-in and migrations; elsewhere only for a test's cause and
behaviour-identical, listed in `Changed product files:`, and in `Changed sensitive files:` when it
touches tenant data or permissions (else `none`); any `packages/*/src` change makes the gate run
`pnpm kpi:k1 --gate && pnpm kpi:k2 --gate`, as does a change to the isolation, permission or
records tests.

**Never** (the gate's loosening, count and guard checks catch most, the review the rest): fewer
rounds, cases, rows, users, `numRuns` or loop bounds; a removed or weaker assertion; a skip,
`only`, `todo`, `skipIf`, `fails`, retry or timeout; a file renamed to `*.slow.test.ts` or moved
out of the vitest projects or into `tools/contract-pending.json`; any change to the verify runner,
the checks, the vitest configuration, the global setup, `package.json`, `turbo.json` or
`.env.test*` (all protected). Prefer repairing a file to splitting it: the gate's compare has no
`--moves`.

## Read

- `autobuild/reports/TVSPS01.md` (`Slowest files:`, `Causes:`), `TVSPS02.md`, `TVSPS03.md`,
  `TVSPS04.md`; `docs/HOWTO.md` (the section above); then only the files you repair and their helpers

## Owns

- the test files you repair and their test helpers (`packages/*/test/**`, `apps/**/test`,
  `tools/**/test`, scratch-database helpers in test folders)
- product source only as allowed above; `docs/DECISIONS.md`: `- TVSPS05: …` lines at the end (one
  per repaired file: cause, repair, seconds before and after)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `tools/verify*`, `tools/checks/`,
`vitest.*`, `tools/db/global-setup.mjs`, `package.json`, `turbo.json`, `.env.test*`, the
under-load harness, `tools/test/verify-*` and `vitest-projects.test.ts`, `packages/permissions/src`,
`packages/db/src`, `packages/records/src`, `packages/server/src/auth`, migrations, the count tool
and its baseline, `tools/accept/suites.json`, frozen contract files, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes: `.tmp/verify/` and the phase lines (TVSPS03), `count.mjs` (TVSPS01),
  `under-load.mjs` (TVSPS02), the template helper if TVSPS04 kept it.
- Provides: a tree on which `pnpm verify` ends in at most 900 s; TVSPS06 runs it three times.

## Done when

- `pnpm verify` exits 0 within the gate's 1,000 s; then the count compare on `.tmp/verify`, the
  report, guard and loosening checks, `pnpm test:legacy` (250 s), `pnpm test:split` (960 s, its
  acceptance limit; 811 s on 12 December, likely over it now), the K1/K2 check, and
  `node tools/checks/verify-selftest.mjs` (verify fails at each planted phase and passes clean) pass.
- The report has 2 to 8 `Verify run` lines in the form above, each under 1,000 s and the last two
  at most 900 s; one `Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s` line per file (at most
  12; or `Repaired: none: verify at <s> s and <s> s before any change` and the 5 slowest files
  with their cause); `test:split: <s> s`; `Changed product files:`; `Changed sensitive files:`.
- `docs/DECISIONS.md` ends with your `- TVSPS05:` lines.

Review focus (for the reviewer): compare every changed test file with its version at the plan
commit (`node autobuild/checks/base.mjs`): each assertion, case, round, row and table entry is still
there and checks the same thing; shared setup does not let one case see another's changes; every
product change is behaviour-identical, outside the protected paths and listed.

## Out of scope

- The verify runner and the licence check (TVSPS03); workers, pool and the global setup (TVSPS04;
  if a file's cause is there, say so in the report); the two tests of TVSPS02; documents (TVSPS06).
