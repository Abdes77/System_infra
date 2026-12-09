# TFX1S05 · isolation-probe.test.ts and connectors/leak.test.ts made deterministic

## Outcome

Two server tests that each failed once at T01A closing pass every time, because what they raced
against is found and removed (QFX1.1): each failure was made to show on the old code, the cause
is named, and each file passes 20 runs in a row while the server and database suites run beside it.

1. `packages/db/test/isolation-probe.test.ts` (the isolation probe of design part 11).
2. `packages/server/test/connectors/leak.test.ts` (KW2: a planted connector secret never leaves
   the outgoing-call gate).

No output of the failures was kept. Each passes alone in 3 to 6 s; they failed in full runs, where
many files run in parallel on the one test database `erp_test`.

**Leads to confirm, not to assume.** isolation-probe: "the clean test databases give no defect"
reads every `tenant*` schema and the roles of the cluster while other files create tenants,
scratch roles, temporary objects (`withTempObjects`) and schemas; the pooled connections are probed
with `pg_sleep(0.05)` concurrency. leak: the sinks include stdout, stderr, every table of every
schema and the egress fake's folder (`FAKE_EGRESS_DIR`, shared by all files), and each sink must be
shown live by a value found in it; something written asynchronously (the error reporter, a file of
the fake) may arrive after the search, or another file's rows may meet a search.

**How.**

- **Reproduce on the old code**, under load, each file:
  `node autobuild/steps/tfx1-proof.mjs proof probe-old --runs 50 --load --exclude isolation-probe.test.ts -- pnpm test packages/db/test/isolation-probe.test.ts`,
  and the same for `leak.test.ts` (name `leak-old`). Record the command, runs, failures, message.
- **Repair the cause**: make the test wait for the event, or scope what it reads to what it owns
  (its tenants, its own folder, its own prefix). Scoping must not stop a sink or a probe from
  seeing what it is meant to see: the leak suite still searches every sink, each still shown live,
  with every label and table name of its last case kept (the gate's `kept` guard compares them);
  the probe still reads every `tenant*` schema it reads today. **Waiting in vitest:** await the
  promise or handle of the write itself (the reporter's send, the fake's file write); if polling is
  truly unavoidable, use `vi.waitFor(fn)` or `expect.poll(fn)` with their defaults only (a 1 s
  ceiling), never with a number or an options object.
- **A real product bug** is repaired in the product with a test and named in the report. If the
  probe or the leak suite shows a real isolation hole or a real leak, say so on line 2 of the
  report. `packages/db/src/isolation-probe.ts` is tenant-isolation code and the connector store
  handles secrets: this step's reviewer is an agent that did not see your work, and K1 runs again.
- Not allowed (the gate's guard refuses them in added lines): a longer limit, `setTimeout` or a
  sleep (the existing `pg_sleep(0.05)` stays), `retry`, `skip`, `todo`, a `timeout:` option, a
  numeric limit argument, a vitest setting, dropping an assertion or a sink; in `src`, a sleep,
  a delay or a retry.
- Rule 14 of `autobuild/RULES.md`: no generic code is expected; add no dependency.

## Read

- `packages/db/test/isolation-probe.test.ts` (all); `packages/db/src/isolation-probe.ts` as the cause needs
- `packages/server/test/connectors/leak.test.ts` lines 1 to 120 and 1030 to the end, then what the failure points to
- `packages/db/src/testing.ts`: `tenantDatabases`, `createTestTenant`, `purgeTenant`, `withTempObjects`
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)

## Owns

- `packages/db/test/isolation-probe.test.ts`, `packages/server/test/connectors/**`, helpers next to them
- For a real product bug only: `packages/db/src/isolation-probe.ts`, `packages/db/src/testing.ts`,
  `packages/server/src/**`, `packages/egress/**`, with a test under `packages/db/test/` or the package's tests
- `docs/DECISIONS.md`: lines `- TFX1S05: …` at the very end, only for a choice you made

## Do not change

- Config and environment files (`.env.test` included), `tools/**`, `autobuild/steps/tfx1-proof.mjs`;
  frozen contract files; migrations; `packages/permissions/**`; the other flaky tests.

## Interfaces

- Consumes and keeps: `probeIsolation`, the connection store, `callConnector`; their signatures stay.
- Provides: for TFX1S08, in your report, one sentence per test on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- Each failure was made to show on the old code (command, runs, failures, message in the report).
- `node autobuild/steps/tfx1-proof.mjs proof probe --load --exclude isolation-probe.test.ts -- pnpm test packages/db/test/isolation-probe.test.ts`
  and `node autobuild/steps/tfx1-proof.mjs proof leak --load --exclude leak.test.ts -- pnpm test packages/server/test/connectors/leak.test.ts`
  each print `20 runs in a row passed under load`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S05 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S05 && node autobuild/steps/tfx1-proof.mjs kept TFX1S05` exits 0.
- `pnpm kpi:k1 --gate` exits 0.
- The report has, per test: the reproduction, the cause, the change, product bug yes or no, the
  proof's summary line.

## For the reviewer

Put the old version of each changed file back (`git show HEAD^:<file> > <file>`), run each
reproduction and confirm it fails as the report says; restore (`git show HEAD:<file> > <file>`);
run one 20-run proof above once more. Confirm that no sink and no probed schema was narrowed.

## Out of scope

- The other tests of this track; any other flaky test (name it for the chain session).
