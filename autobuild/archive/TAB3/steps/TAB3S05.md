# TAB3S05 · Touches in both homes, and old tests under a new list

## Outcome

One function reports that a limit refused an act, in the platform's home and in a tenant's, and for a `never` limit the version is dropped or its return wanted in the call that reports it. The ticks check every open test again when the staff's list has a newer revision, and only then write the new revision on it.

## Read

- autobuild/steps/TAB3-common.md
- packages/db/migrations/platform/4323_experiment_touch.sql and its wrapper; packages/experiment-rules/src/{policy,limits}.ts
- packages/server/src/experiments/{moves,row,tenant-store,index-row,open,policy,tenant-tick,errors}.ts and `steps/`; packages/server-admin/src/experiments/{store,tick,policy}.ts and `steps/`
- the tests that pin the ticks: packages/server-admin/test/experiments/tick.test.ts lines 140 to 270, packages/server/test/experiments/tenant-tick.test.ts lines 100 to 170

## Owns

- packages/server/src/experiments/touch.ts and steps/recheck.ts; packages/server-admin/src/experiments/steps/recheck.ts (new); in moves.ts `dropMove`, `returnWantedMove`, `recheckedMove` with their events in `MoveEvent` and `PROCEDURES` (store.ts); in open.ts the function that forgets a list; the seam `kinds` in packages/server-admin/src/fleet/tick.ts and experiments/tick.ts; `recheck` in the two guard homes of packages/server-admin/test/experiments; one line in each list of tick steps; index lines
- packages/server/test/experiments/{touch,recheck}.test.ts, packages/server-admin/test/experiments/recheck.test.ts (new)

## Interfaces

```ts
export interface Touch { kind: string; test: OpenTest | null; key: VersionKey; answer: Extract<LimitAnswer, { ok: false }> }
export function reportTouch(where: { scope: 'platform' } | { scope: 'tenant'; db: TenantDb }, touch: Touch, now: Date): Promise<'counted' | 'dropped' | 'return_wanted'>;
```

- `touchEffect` answers `count` when `state` or `watchedBy` is missing, and the version would stay in the test: always pass both, with `winner` and the dropped keys.
- **Platform**: `experiment_touch` with `never` = the answer's kind is `never`. **Tenant**: when `touchEffect` says `drop` or `return`, first one `commitChange` with the system actor in the tenant (`moveStored` of tenant-store.ts: test row locked first, `touchEffect` asked again on the row as it is, so no `rev` is passed; the move of moves.ts, event with origin `watch`, audit row, outbox entry, then the index row), then the count through `experiment_touch` with the tenant's id. The platform learns the count and nothing else. A test that moved on in between is only counted.
  - From TAB3S02c: a touch of a tenant's test always passes the tenant id to `experiment_touch`. Without it the count is stored as the platform's and stays after the tenant is deleted. Test it: the row carries the tenant, and is gone after the deletion.
- After a report the process forgets its cached open tests (platform: `openTests`; tenant: that tenant's), so that it gives `a` itself at once. open.ts can only forget everything, for a test: add `forgetOpenTests(tenantId?)`, which puts an empty slot in the place of the old one, so that a read that began before the report cannot bring the old list back.
- `dropMove` makes the same marks and stage as the SQL of 4323 (a test compares both on 200 generated tests); stages numbered on, shares to `a`.
- A `reportTouch` that fails throws to its caller; TAB3S06a refuses the act all the same.
- **`recheck`**, a step in both ticks. Platform: a `PlatformTickStep`, between `closingStep` and `purgeUnitsStep`. Tenant: a `TenantTickStep`, **before** `resendIndexStep()`, which may take 8 of the 20 seconds and fails when the platform is away. (The order in the end: platform `returns, closing, recheck, watch, purge-units, upkeep`; tenant `returns, recheck, watch, resend-index, purge-units`.) No step gives another one its result: what a later step has to know it reads from the row (`limits_rev`, `return_wanted`). Each open test watched by the engine whose `limits_rev` differs from the kind's, read once per kind in this tick. Every version not dropped is checked with the act `use` and its facts, `a` and a watched winner with `'skip'`, a challenger with the test's waived codes. **Broken** is a refusal of kind `never` or `most`: a challenger is dropped with that code, a watched winner gets `return_wanted`; a missing fact or value drops nothing, because every act of it is refused anyway; a broken `a` is only counted as a touch, after the transaction ended (for a platform kind staff could not have saved such a list, TAB3S03c). Then the new revision is written, in the same transaction as the last drop. The facts are read before the transaction opens, and the move is made with the `rev` that was read (TAB3-common.md, "`rev`"): a test that moved meanwhile is left for the next tick; until then `chooseVersion` pauses it. One kind whose `facts` throws holds up only its own tests.
- The platform's step uses the budget as the other steps do (nothing begins under `FLEET_STOP_MARGIN_MS`, constants from `fleet/budget.ts`); the tenant's ends after one query when no test has an old revision.
- **The platform's steps over tests meet the tests of every file** that runs beside them in the one test database, which `closing` with its `tenantIds` did not. `FleetContext` gets the seam `kinds?: readonly string[]`: with it a step looks only at tests of these kinds; without it, but with `tenantIds` (every software test passes them), it looks at none. The product passes neither. A test whose kind this process does not know is left as it is and reported once: it stays paused.

## Done when

- `needs TAB3S05` passes; `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` passes, all stories among them
- `touch.test.ts`: every effect in both homes; two reports at once in a tenant (one drop, two counts); the platform out of reach after the tenant's commit (the drop stands, the count is missing, the caller hears an error); a kill between the two; the next `openTests` and `openTenantTests` of this process shows the mark; a touch without an open test in both homes; no name, subject or content in an event, audit row or touch
- `recheck.test.ts` (both): a list that breaks `b` and not `c`; one that breaks nothing; one saved again while the tick checks; a winner being watched; a waived code that got a value the version breaks; a kind that is not registered any more; a run with `tenantIds` and without `kinds` touches no platform test; 1,000 open tests of which 3 are old (count the statements); two ticks at once
- `pnpm test:split packages/server/test/experiments` passes; `pnpm test packages/server/test/isolation/jobs.test.ts` passes
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Asking which version acts (TAB3S06a, S06b), returning a version (TAB3S09a). No review follows: TAB3S07 reviews it.
