# TAB3S02c · The touch: a refused act drops a version or asks for its return

## Outcome

Any process can report that a limit refused an act, and for a `never` limit the same transaction makes sure that the version is not given out again: while `running` or `waits` it is dropped with a new stage that gives its share to `a`, while `watching` its return is wanted. Open tests show this mark to every process.

## Read

- autobuild/steps/TAB3-common.md
- docs/HOWTO.md: "How to add a definer function"
- packages/db/migrations/platform/{4300_experiments,4303_experiments_functions,4320_experiment_policy}.sql (and later repairs 4304 to 4309 of `experiments_open`), packages/db/migrations/platform/0913_email_tenant_info_resumed.sql (how a function gains an output column), packages/db/migrations/tenant/4301_tenant_experiments.sql
- packages/db/test/experiments-functions.test.ts lines 1 to 120 and where it names `experiments_open`; `experiments_open` and `ExperimentRow` in packages/db/src/{contract,platform-api}.ts; packages/server/src/experiments/row.ts and open.ts where they set `returnWanted`
- packages/experiment-rules/src/policy.ts (`touchEffect`); the entries `experiment*` in isolation-inputs/platform-api.ts, client-functions.test.ts and world.ts

## Owns

- packages/db/migrations/platform/4323_experiment_touch.sql, packages/db/migrations/tenant/4324_tenant_experiment_return.sql; packages/db/test/experiment-touch.test.ts and packages/server-admin/test/experiments/touch-parity.test.ts (new; the comparison with the two pure packages stands there, because packages/db may import none)
- packages/db/test/experiments-functions.test.ts of TAB1: only the new last column in its exact rows and its list of columns, everything else as strict as it is
- `ExperimentRow`, the wrapper and drizzle columns; `row.ts` and `open.ts` of the server where `returnWanted` was null; added entries in client-role.extras.json, the isolation inputs and client-functions.test.ts
- packages/db/test/contract/platform-api.test.ts: **only** the name `experiment_touch`; tools/contract-frozen.json by the command; a record line in docs/DECISIONS.md

## Interfaces

- `return_wanted text` null (1 to 80, as every code) on `platform.experiments` (4323) and `tenant.experiments` (4324). `experiments_open()` answers it as its last column: dropped and created again in the same transaction with its settings and grants, as 0913 does. An old process that reads the function by column names goes on working.
- **`experiment_touch(p_kind text, p_test uuid, p_version text, p_code text, p_never bool, p_tenant uuid)`** returns text: `counted`, `dropped` or `return_wanted`. Design 7.5 has no `p_never`: the function cannot know which code is a `never` limit, because the limits stand in code. A caller that lies about it can only bring back the version in use.
  Order (TAB3-common.md, "One lock order"): with `p_never` and without `p_tenant` the test's row is locked first, then the touch is counted, then the test is moved.
  1. It adds one to the row of today (UTC) in `platform.experiment_touches`, `last_at` now. Without `p_test` the row's `test_id` is the tenant's id or the nil uuid.
  2. With `p_tenant` that is all: the server does the rest in the tenant (TAB3S05). An unknown tenant is `TENANT_NOT_FOUND`; a test that the index holds under another tenant is `TEST_TAKEN`.
  3. Without `p_tenant` and with `p_never` it does with the locked test's row what `touchEffect` of `@erp/experiment-rules` says: the drop sets `droppedAt` and `dropCode` of the version, appends a stage (`no` + 1, `from` now, its share moved to `a`, 0 for itself), `rev` + 1 and an event `dropped`; the return sets `return_wanted` once (the first code stays), `rev` + 1 and an event `return_wanted`. Events: origin `watch`, codes and numbers only. A test that is not open is counted and not moved.
  The wrapper is `experiment_touch(kind, testId, version, code, never, tenantId): Promise<'counted' | 'dropped' | 'return_wanted'>`. A code longer than 80 characters or a version that is no key is refused (`INVALID_TOUCH`, a new `PlatformErrorCode`).
- The SQL is the second place that says what `touchEffect` says, because the client role cannot run TypeScript on the platform. `touch-parity.test.ts` therefore walks every combination of state, watcher, version, winner, dropped and `never` through both and compares.

## Done when

- `needs TAB3S02c` passes; `pnpm db:migrate` for the three targets; `pnpm test packages/db` passes
- `pnpm test packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/experiments packages/server-admin/test/experiments` passes, the stories of TAB1 among them
- `touch-parity.test.ts` compares with `touchEffect`, and the stages and marks after a drop pass `checkTest` of `@erp/experiments`; `experiment-touch.test.ts` has: ten calls at once on one version (ten counts, one drop, one stage, one event); a touch at once with a new stage, with a stop and with a start of another test; a touch of a version dropped already, of `a`, of an unknown test, of a draft and of an ended test; a test with three challengers of which one is dropped (shares still sum to 10,000); two days; a unit noted at once with the drop
- `pnpm contract:record` ran and its line stands at the end of docs/DECISIONS.md: clause "§3, the list of platform functions", reason "tests of everything: a process of the client role reports an act that a limit refused", review `autobuild/reports/TAB3S07.review.md`; `pnpm check:frozen` exits 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Frozen files changed:`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The tenant's side of a touch and the tick (TAB3S05); applying and undoing. No review follows: TAB3S07 reviews it.
