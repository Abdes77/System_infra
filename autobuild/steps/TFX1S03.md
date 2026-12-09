# TFX1S03 · isolation-probe, connectors/leak and background/cron server tests made deterministic

## Outcome

Three server tests that each failed once at T01A closing pass every time, because what they
raced against is found and removed (QFX1.1), proven by 20 runs in a row each:

1. `packages/db/test/isolation-probe.test.ts` (the isolation probe of design part 11).
2. `packages/server/test/connectors/leak.test.ts` (KW2: a planted connector secret never leaves
   the outgoing-call gate).
3. `packages/server/test/background/cron.test.ts`: failed at T14P closing, was repaired by T02A
   (a cursor per test file, commit f7c820b), and failed again at T01A closing, so that repair did
   not remove every cause.

No output of the failures was kept. They failed in full runs, where many test files run in
parallel on the one test database `erp_test`. Each file passes alone in 2 to 6 s (measured while
this plan was written), and `pnpm test packages/server/test packages/db/test` took 131 s.

**How.**

- **Reproduce first.** Run each file in a loop while `pnpm test packages/server/test packages/db/test`
  runs in the background, and read what other files do to the shared database at the same time.
  Record in the report how the failure showed, how often, and its message.
- **Leads to confirm, not to assume.** isolation-probe: "the clean test databases give no
  defect" reads every `tenant*` schema and the roles of the cluster while other files create
  tenants, scratch roles, temporary objects (`withTempObjects`) and schemas; the pooled
  connections are probed with `pg_sleep(0.05)` concurrency. leak: the sinks include stdout,
  stderr, every table of every schema and the egress fake's folder (`FAKE_EGRESS_DIR`, shared by
  all files), and each sink must be shown live by a value found in it; something written
  asynchronously (the error reporter, a file of the fake) may arrive after the search. cron: the
  route walks every tenant of the shared database while other files create and purge tenants;
  look at the walk's `done`, the budget arithmetic (`visits.length - seen <= 3`, `calls < 20`)
  and the outbox delivery of the third case.
- **Repair the cause**: make the test wait for the event (the write committed, the file
  written, the walk finished), or scope what it reads to what it owns (its own tenants, its own
  folder, its own prefix), the way T02A gave the cron test its own cursor. Scoping must not stop
  a sink or a probe from seeing what it is meant to see: the leak suite still searches every
  sink, each still shown live; the probe still reads every `tenant*` schema it reads today.
- **A real product bug** is repaired in the product with a test, and named in the report. If
  the probe or the leak suite shows a real isolation hole or a real leak, say so on line 2 of the
  report. `packages/db/src/isolation-probe.ts` is tenant-isolation code and the connector store
  handles secrets: any change there is reviewed by an agent that did not see your work.
- Not allowed: a longer limit, a fixed sleep, `retry`, `skip`, `todo`, running a file alone
  or serially through a vitest setting (`vitest.config.ts` is protected), dropping an assertion
  or a sink.
- Rule 14 of `autobuild/RULES.md`: no generic code is expected; add no dependency.

## Read

- The three test files (all of `cron.test.ts` and `isolation-probe.test.ts`; `leak.test.ts`
  lines 1 to 120 and the sink search near its end, then what the failure points to)
- `packages/server/src/routes/cron.ts`, `packages/server/src/cron.ts` (only as the cause needs)
- `packages/db/src/isolation-probe.ts` (only as the cause needs)
- `packages/db/src/testing.ts`: `createTestTenant`, `purgeTenant`, `withTempObjects`, `tenantDatabases`

## Owns

- The three test files; helpers next to them under `packages/server/test/` and `packages/db/test/`
- For a real product bug only: the product file it is in, with a test
- `docs/DECISIONS.md`: lines `- TFX1S03: …` at the very end, only for a choice you made

## Do not change

- `vitest.config.ts`, `package.json`, `tools/checks/**`: a setting would loosen the suite.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`), `packages/db/migrations/**`.
- `e2e/**`, `packages/permissions/**`, `packages/db/test/ping.test.ts`, `tools/accept/**`,
  `docs/BUILD_REPORT.md`: other steps.

## Interfaces

- Consumes: `probeIsolation`, the connection store and `callConnector`, `cronRoute`,
  `outboxJob`; their signatures stay as they are.
- Provides: for TFX1S06, in your report, one sentence per test on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- `for i in $(seq 1 20); do pnpm test packages/db/test/isolation-probe.test.ts || exit 1; done`
  passes 20 of 20; the same for `packages/server/test/connectors/leak.test.ts` and for
  `packages/server/test/background/cron.test.ts`.
- The same three loops pass while `pnpm test packages/server/test packages/db/test` runs in the
  background (the condition of the failures); give the result in the report.
- The plan's no-loosening search prints nothing and exits 0.
- `pnpm kpi:k1 --gate` exits 0 (0 isolation leaks).
- The report has, per test: how it was reproduced, the cause, the change, product bug yes or
  no, and the summary of each 20-run loop.

## Out of scope

- `ping.test.ts` and `units.test.ts` (TFX1S02), the browser tests (TFX1S01), `report.mjs` (TFX1S04).
- Any other flaky test: name it in the report for the chain session.
