# TFX1S02 · ping.test.ts race removed; permissions units.test.ts made fast within its 30 s limit

## Outcome

`packages/db/test/ping.test.ts` passes every time because the race it had is gone (QFX1.1), and
the case "keeps the closure exact through 500 random creates and moves" of
`packages/permissions/test/org/units.test.ts` runs in under 15 s in a full `pnpm test` run, half
of its 30 s limit, which stays as it is (QFX1.2). Both are proven by 20 runs in a row.

**ping.test.ts** ("timeout race", T14R closing; no output kept). The case "rejects when the
database is slower than the limit, and the pool answers the next ping" holds a TCP relay's
answers, expects `pingDb('client', env, 300)` to reject within 2 s, releases the relay and
expects the next ping within 1 s. Leads to confirm: `pingDb`
(`packages/db/src/platform-api.ts`) cancels the query on its timer; the cancel request opens a
connection through the same relay, whose answers are held; the pooled connection stays busy
until Postgres answers the cancelled query, so the next ping may queue behind it. Remove the race
in the test (wait for the event: the cancel answered, the pending answers flushed, the
connection idle) or in `pingDb` (a cancelled ping leaves the pool in a known state), with a test
for a code change. The bounds stay exactly as they are: `did not answer within 300 ms`,
`toBeLessThan(2000)`, `toBeLessThan(1000)`.

**units.test.ts** ("28.8 s of its 30 s limit", TSEC1 closing, in a full run). Measured while
this plan was written, on an idle machine: 3.2 s on the first run after `pnpm db:setup`, then
19.5 s, 15.4 s and 21.1 s for the same file alone after the server and database suites had run
against `erp_test` (`pg_stat_user_tables` then showed `tenant.org_unit_closure` with 293 live
rows, 4,713 dead rows and 2,118 sequential scans). So the time depends on the state of the
database, not only on the load. Find what grows: per operation, `saveOrgUnit`
(`packages/permissions/src/server/org.ts`, through `commitChange`) and the one check query of
`expectExactClosure`; count the round trips and read the plans (`explain analyze`) of the
closure statements with the dead rows present. Cut the cause; keep everything the test asserts.
Kept as they are: the case's title, `const OPERATIONS = 500;`, `const SEED = 0x12b502;`,
`timeout: 30_000`, the comparison of the stored tree and closure after every operation, and all
46 cases of the file. A faster store is permissions product code: it is fine with a test, and
this step's reviewer is an agent that did not see your work (CLAUDE.md, independent review).

- **Reproduce first**, and report before and after: the case's duration alone (fresh database
  and after `pnpm test packages/server/test packages/db/test`, about 130 s) and in a full
  `pnpm test` run; for ping, how the failure was made to show (for example the loop of 20 while
  `pnpm test packages/db/test` runs in the background).
- Not allowed: a longer limit, a smaller run, a different seed, a fixed sleep, `retry`, `skip`,
  `todo`, a vitest setting (`vitest.config.ts` is protected), dropping an assertion.
- No migration (spec: none in this track). If the cause can only be removed by a new index or
  another schema change, stop: report `STATUS: BLOCKED` with the measurements and the statement.
- Rule 14 of `autobuild/RULES.md`: no generic code is expected; add no dependency.

## Read

- `packages/db/test/ping.test.ts`; `packages/db/src/platform-api.ts` lines 50 to 100 (`poolOf`, `pingDb`)
 
- `packages/permissions/test/org/units.test.ts` lines 1 to 160 and 440 to 540
- `packages/permissions/src/server/org.ts` (the save path, `closureAdd`, `closureMove`, the
  checks before a save)
- `docs/contracts/permissions.md` only if the store's behaviour is in question (frozen)

## Owns

- `packages/db/test/ping.test.ts`, `packages/db/src/platform-api.ts` (`pingDb` only)
- `packages/permissions/test/org/units.test.ts`, `packages/permissions/src/server/org.ts`, and
  a new test under `packages/permissions/test/org/` for a code change
- `docs/DECISIONS.md`: lines `- TFX1S02: …` at the very end, only for a choice you made

## Do not change

- `vitest.config.ts`, `package.json`, `tools/checks/**`: a limit or a setting would loosen the suite.
- Frozen contract files (`packages/*/test/contract/**`, among them the `support.ts` files this
  test imports, and `docs/contracts/**`); `packages/db/migrations/**`.
- `e2e/**`, `packages/server/test/**`, `tools/accept/**`, `docs/BUILD_REPORT.md`: other steps.

## Interfaces

- Consumes: `pingDb(role, env?, limitMs?)`, `saveOrgUnit(db, actor, input, options?)`,
  `listOrgUnits`; their signatures stay as they are.
- Provides: for TFX1S06, in your report, the cause of each and the readings before and after.

## Done when

- `pnpm verify` exits 0.
- `for i in $(seq 1 20); do pnpm test packages/db/test/ping.test.ts || exit 1; done` passes 20 of 20.
- 20 runs in a row of `pnpm test packages/permissions/test/org/units.test.ts --reporter=json --outputFile=.tmp/tfx1-units.json`,
  each with 46 or more cases, all passed, the 500-operation case under 15,000 ms (the plan's check).
- In a full `pnpm test --reporter=json --outputFile=.tmp/tfx1-all.json` the 500-operation case
  passes in under 15,000 ms.
- The plan's source check passes (limit, operations, seed, title, the three ping bounds) and its
  no-loosening search prints nothing.
- `pnpm kpi:k2 --gate` exits 0 (the permission matrix is still 100 %).
- The report has, per test: how it was reproduced, the cause, the change, product bug yes or no,
  the readings before and after, and the database round trips per operation before and after.

## Out of scope

- Other slow or flaky tests: name them in the report for the chain session.
- The browser tests (TFX1S01), the server tests (TFX1S03), `report.mjs` (TFX1S04).
