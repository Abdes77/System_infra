# TFX1S03 · Permissions units.test.ts made fast within its unchanged 30 s limit

## Outcome

The case "keeps the closure exact through 500 random creates and moves" of
`packages/permissions/test/org/units.test.ts` runs in under 15 s in a full `pnpm test` run, half
of its 30 s limit, which stays as it is (QFX1.2), because what made it slow is found and cut.
Every case and assertion of the file stays.

What is known: "28.8 s of its 30 s limit", TSEC1 closing, in a full run. Measured while this plan
was written, on an idle machine: 3.2 s on the first run after `pnpm db:setup`, then 19.5 s, 15.4 s
and 21.1 s for the same file alone after the server and database suites had run against
`erp_test` (`pg_stat_user_tables` then showed `tenant.org_unit_closure` with 293 live rows, 4,713
dead rows and 2,118 sequential scans). So the time depends on the state of the database, not only
on the load.

**How.**

- **Reproduce and measure first**: the case's duration on a fresh database and after
  `pnpm test packages/server/test packages/db/test` (about 130 s), and in a full `pnpm test`.
  Count the database round trips per operation of `saveOrgUnit`
  (`packages/permissions/src/server/org.ts`, through `commitChange`) and of the check query of
  `expectExactClosure`, and read the plans (`explain (analyze, buffers)`) of the closure statements
  with the dead rows present. Find what grows.
- **Cut the cause.** Possible places, each with a test and without slowing or changing any other
  suite: the store's statements (fewer round trips, statements the planner can serve from the
  indexes that exist); the database write path or pool in `packages/db/src`; the test database's
  housekeeping (`tools/db/global-setup.mjs`, `tools/db/prune-test-tenants.mjs`,
  `packages/db/src/testing.ts`), such as pruning or analysing what tests leave behind.
- **Kept as they are** (the gate's `kept` guard reads them): the case's title,
  `const OPERATIONS = 500;`, `const SEED = 0x12b502;`, `timeout: 30_000`, the call of
  `expectExactClosure(db)` after every operation inside the loop, all 46 cases and every `expect`.
- **No migration and no frozen contract change** in this track. If the cause can only be removed
  by a new index or another schema change, or sits in a frozen contract file (for example a
  `support.ts` under `test/contract/`), stop: report `STATUS: BLOCKED` with the measurements and
  the statement or clause.
- Changes to `packages/permissions/src` or `packages/db/src` are permissions and tenant-isolation
  code: this step's reviewer is an agent that did not see your work, and K1 and K2 run again.
- Not allowed (the gate's guard refuses them in added lines): a longer limit, a smaller run, a
  different seed, a fixed sleep, `retry`, `skip`, `todo`, a vitest setting, dropping an assertion;
  in `src`, a sleep, a delay or a retry.
- Rule 14 of `autobuild/RULES.md`: no generic code is expected; add no dependency.

## Read

- `packages/permissions/test/org/units.test.ts` lines 1 to 160 and 440 to 540
- `packages/permissions/src/server/org.ts` (the save path, `closureAdd`, `closureMove`, the checks before a save)
- `tools/db/global-setup.mjs`, `tools/db/prune-test-tenants.mjs` (what is cleaned between runs)
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22 (how the proofs and guards work)

## Owns

- `packages/permissions/test/org/**`, `packages/permissions/src/server/**`
- `packages/db/src/**` (not `isolation-probe.ts`) and tests for it under `packages/db/test/`
  (not `ping.test.ts`, `isolation-probe.test.ts`)
- `tools/db/global-setup.mjs`, `tools/db/prune-test-tenants.mjs`, `tools/db/prune-test-tenants.test.ts`
- `docs/DECISIONS.md`: lines `- TFX1S03: …` at the very end

## Do not change

- `vitest.config.ts`, `package.json`, `.env.*`, every other file under `tools/`,
  `autobuild/steps/tfx1-proof.mjs`; frozen contract files; migrations; the other flaky tests.

## Interfaces

- Consumes and keeps: `saveOrgUnit(db, actor, input, options?)`, `listOrgUnits`, `commitChange`,
  `getTenantDb`; their signatures and behaviour stay as they are.
- Provides: for TFX1S08, in your report, the cause and the readings before and after.

## Done when

- `pnpm verify` exits 0.
- The slowness was measured before the change (the report gives the durations and round trips).
- `node autobuild/steps/tfx1-proof.mjs proof units --load --exclude units.test.ts --assert units -- pnpm test packages/permissions/test/org/units.test.ts`
  prints `20 runs in a row passed under load` (46 or more cases, all passed, the case under 15 s each run).
- `node autobuild/steps/tfx1-proof.mjs units-full` reports the case under 15,000 ms in a full `pnpm test`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S03 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S03 && node autobuild/steps/tfx1-proof.mjs kept TFX1S03` exits 0.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- The report has: the cause, the change, product bug yes or no, durations alone (fresh and after
  the suites) and in a full run before and after, round trips per operation before and after.

## For the reviewer

Put the old version of each changed file back (`git show HEAD^:<file> > <file>`), measure the
case after `pnpm test packages/server/test packages/db/test` and confirm it is slow; restore
(`git show HEAD:<file> > <file>`) and run the 20-run proof above once more. Check that no other
suite became slower or changed behaviour, and that the store still refuses and audits as before.

## Out of scope

- `ping.test.ts` (TFX1S02) and the other tests of this track; other slow tests (name them).
