# TAB2S11b · KTB 4, the platform tick within 2 seconds

Needs in the tree: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB1S10 TAB1S12 TAB7` must pass; else `STATUS: BLOCKED`.

## Outcome

TAB2S11 measured the longest platform tick at 18.0 s; the target is 2 s. After this step a tick at that size (5,000 tenants, 200 open platform tests, 10 million units) ends within 2 s, because the reads are cheaper and because work that can wait goes on at a later tick from where it stopped. It is measured again at full size. The target, the size and the number of ticks stay as they are.

## Conditions of the chain session, quoted

> - TAB2 repairs all three causes. Of TAB1's files only `walk.ts` and `steps/mend-index.ts` may change (and migration 4313 on its table); nothing else of TAB1's, so not `close.ts`, `steps/upkeep.ts`, `steps/purge-units.ts`, `open.ts`. Solve `closing` and `upkeep` inside `walk.ts` behind its present signature. TAB2's own files (`figures.ts`, `report.ts`, the harness) are free. TAB1's existing tests stay; new cases are added.
> - Tenants are still read only through `getTenantDb` or the platform's existing read of `tenant_runtime`; one query for a slice of tenants is fine; no SQL joining platform and tenant schemas.
> - A slice remembers where it stopped, so every tenant is still reached after a crash or a lease change, with a test for it.
> - The target stays 2 s and is measured again at full size.
> - The index is built `concurrently if not exists` if the table can hold rows at release.
> - An independent review by an agent that did not see the work, with the isolation of the walk as a question of its own. Its commit goes to the chain session for TAB3.

`tick.ts` is TAB1's too: it stays as it is.

## Read

- autobuild/steps/TAB2-common.md; autobuild/reports/TAB2S11.md ("What the reading says", "Causes")
- packages/server-admin/src/experiments/{walk,tick,close,figures,report}.ts, steps/{upkeep,mend-index}.ts; packages/server-admin/src/fleet/{budget,cursors}.ts
- packages/server-admin/test/experiments/tick.test.ts from `describe('closing'` on: it counts how often `left()` is asked, and pins the cursor's shape and which tenants `tenant_runtime` is asked for
- tools/kpi/experiments-child.ts: `ticks`; tools/kpi/experiments.mjs: `seedUnits`, `ktb4TickReading`, `measureKtb4Ticks`
- packages/db/migrations/platform/0502_signin_session_index.sql, the form of the new migration

## Owns

- `packages/db/migrations/platform/4313_experiment_units_count_idx.sql`; one line in `packages/db/test/experiments-tables.test.ts` (the exact list of the platform's indexes)
- `packages/server-admin/src/experiments/`: `walk.ts`, `figures.ts`, `report.ts`, a new `pace.ts`; `steps/mend-index.ts` only if the design below cannot do without it
- new test files `walk.test.ts` and `pace.test.ts` in `packages/server-admin/test/experiments/`. Every existing test file there stays unchanged
- the harness and its test in tools/kpi (the part `tick` only); the records its command writes; added lines, never a changed or removed one, in docs/DECISIONS.md (TAB2S12's gate counts removed lines in four documents)

## Design

**1. Counting units (`FIGURES`, 43 ms and 50,655 pages a test).** Migration 4313, one statement, first line `-- erp:no-transaction`, like 0502:
`create index concurrently if not exists experiment_units_count_idx on platform.experiment_units (test_id, stage, goals_done) include (seen_at, due_at) where counted;`
Expected: 4 to 7 ms a test. This migration may name TAB1's table: the track is merged after TAB1. It is not in the Drizzle file, as 1101 is not (Drizzle has no `include`).
- An index-only scan is cheap only where the table's pages were vacuumed. Read `Heap Fetches` with `explain (analyze, buffers)` right after the seed, after a `vacuum`, and after the 60 ticks. PostgreSQL's autovacuum starts by itself after 10 million inserts, so without a rule the reading depends on chance: the harness may run `vacuum (analyze)` once between the seed and the ticks, says so in the detail, and one unrecorded run without it stands in the report. Never vacuum between ticks. Do not change the table's storage settings (a second migration on TAB1's table is not allowed): if the numbers ask for it, write the statement under `For the chain session:`.
- `newCounts` in report.ts compares each of up to 25,600 rows with each size. Count each row once and add up: `width_bucket(place - 1, $sizes::bigint[])`, group by version and bucket, then join the sizes `with ordinality s(size, no) on s.no > bucket` and sum. Same rows for `splitCountsOf`.
- **Rule for the first pass.** All 200 tests with all their sizes to count must end within 10 ticks of the start of the pass (five minutes). Expected per test: about 6 ms for the units, 45 ms for the split, 5 ms for the rest, 11 s in all, which is close. If it does not hold, 4313 is instead `(test_id, stage, seen_at, unit) include (goals_done, due_at, version) where counted`, which serves both reads without the table (about 30 ms a test, 6 s). One of the two, never both; the report has both readings.
- **What the index costs.** Before 4313 and after it: `node tools/kpi/experiments.mjs --only KTB4 --part ask --units 9999800` (a smaller set is printed, never recorded, so TAB1's reading stays). Report p95 of the kept and the fresh list, the time of the seed and the size of the index. `experiment_unit_note` has a target of 10 ms; if the index moves the kept list's p95 by more than 1 ms, say so under `For the chain session:`.
- The tenant's table gets no index (4314): a tenant's test has hundreds of units and p95 of the tenant's tick is 200 ms of 1,000. Report the new p95.

**2. `closing` and `upkeep` (3.0 to 3.7 s a pass).** In walk.ts the page of tenants also says who has the feature, by the function that decides it everywhere, in one statement on the platform database (as `tenantRestoreList` in procedures/tenant-restore.ts):
`exists (select 1 from platform_api.tenant_runtime(i.tenant_id) r where r.status <> 'closed' and r.features ? $n) as has`.
- Do not write the rule of plans and overrides a second time. A walk without `withFeature` looks at 500 tenants per statement (`mend-index` stays at 100) and passes by those that have the feature without another call. Expected under 0.1 ms a tenant, 0.5 s for all 5,000; report the number.
- **For every tenant that is visited `platformApi('admin').tenant_runtime(id)` is still asked right before the visit, and that answer decides.** So a mistake or an old answer of the set read can only leave a tenant for the next pass, never close the tests of one that has the feature. A tenant without a row has no runtime and is visited, as now.
- `Walk`, `walkTenants`, `answerOf` and `reportFailure` keep their names, types and meaning.

**3. Time per tick.** New `pace.ts`:

```ts
/** `ctx.left()`, and notes what was left when the first step of this tick asked: all steps of a tick get one `ctx`. */
export function leftOf(ctx: StepContext): number;
/** Whether work that can wait goes on: the budget has its margin, and the tick has had less than TICK_MS since that
 *  first question or this step less than `leastMs`. Each call asks `ctx.left()` exactly once. */
export function paced(ctx: StepContext, leastMs: number): () => boolean;
```
- `TICK_MS` 1,400; the noted value in a `WeakMap` with `ctx` as its key. `leastMs`: verdicts 400, a daily walk 50. So no step starves behind another: verdicts get at least 4 s in five minutes and need about 2, a daily walk at least 144 s in a day and needs about 14. The fullest tick is then about `closing` 0.5 s, due units 0.76, verdicts 0.46, the daily walks 0.2: 1.9 s. That is little room, so measure; other numbers only with a measurement.
- `verdicts` asks `paced(ctx, 400)` where it asks `left()` today. `due-units` only reads its time through `leftOf`; its limits stay.
- walk.ts: a walk with `everySeconds` of a day or more (`upkeep`, `mend-index`) goes on while `paced(ctx, 50)()`; `closing` keeps the budget as now, because a tenant that lost the feature is closed at once, even if that tick takes longer.
- The position is written when a slice ends, after each page, and at the latest after 100 visited tenants. The cursor keeps its fields `start`, `after`, `done`. A slice that leaves work answers `stopped: 'budget'`, so nothing is left out silently.
- Within one tenant `upkeep` and `mend-index` go on to the budget as now. Name that, and the time `purge-units` (TAB1's, unchanged) takes for one ended test of 50,000 units, measured once, under `For the chain session:`.

**4. The harness.** The detail also names the longest pass of verdicts in ticks and the longest time between two looks at the same test, both counted from the cursor or the steps. The record's fields stay.

## Promises that stay, each with a case

Use these names; the gate looks for them. `walk.test.ts`:
- `the set read and tenant_runtime agree`: plan with and without the feature, override on and off, closed, gone, each database
- `tenant_runtime is asked again right before a visit`: the feature comes back between the two reads; nothing is closed
- `500 tenants cost one statement`; `closing does not stop for the time of the tick`
- `a daily walk goes on with the first tenant not done`: over several ticks each tenant once
- `a walk killed in the middle reaches every tenant`; `a lease that changed hands leaves no tenant out`: a second holder after 120 s, and two at once
- `a daily pass of 5,000 tenants ends within its day`: a clock on which each visit takes its time and each tick gives only the least share

`pace.test.ts`:
- `verdicts have their share in a tick that due units filled`
- `a pass over several ticks judges each test once`, and it ends within five minutes at 200 tests
- `the split is counted as before`: the old statement against the new one, on several stages, sizes, equal `seen_at` and units that do not count

## Done when

- the cases above pass, every existing test passes unchanged, and `git diff` shows no TAB1 file but `walk.ts` (and `mend-index.ts`)
- `KTB_STEP=TAB2S11b node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` ran to its end on the final code (in the background, about 6 minutes, nothing beside it), and `node autobuild/steps/tab2-checks.mjs reading TAB2S11b KTB4-tick` passes. **A target still missed is written as a miss**; then `KTB4-tick:` is followed by the step that takes the time, with its numbers, and what would remove it. Never repeat a run until it passes: name every run and why
- `KTB_STEP=TAB2S11b node tools/kpi/experiments.mjs --only KTB2 --part results --gate` exits 0
- `psql` lists no `erp_experiments_kpi`; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `KTB4-tick:`, `KTB2-results:`, `Exit code:`, `Index cost:`, `Verdict pass:` (longest in ticks, longest time between two looks, first pass), `Set read:` (ms for 5,000 tenants), `Rule 14:`, `Settled details:`, `For later steps:`, and `For the chain session:` (what TAB3 must know: `paced` and `leftOf` for its own steps, that its steps count into the 1.4 s, any exported name that changed)

## For the reviewer

You did not see the work. **First, as a question of its own: the isolation of the walk.** Can any path close, purge or mend a tenant because of another tenant's answer, a wrong or old set read, a cursor another worker wrote, or an id from the index that is not the tenant's? Is every tenant reached after a kill at each `await`? Does a statement name a table of schema `tenant` on the platform's connection, or a tenant's row go anywhere but its own database? Answer in your report under `Isolation of the walk:`, with a case you wrote yourself.
Then: are all 60 ticks in the number and is the set full; is the vacuum of the harness fair and named; can a step starve; does a verdict wait longer than the brief says; is `WeakMap` by `ctx` right for the cron route and the worker? If you change product code or the harness, measure again with `KTB_STEP=TAB2S11b` and correct the builder's report lines.

## Out of scope

- `open.ts` and the reading `KTB4` of the part `ask` (TAB1); a limit on `due-units` after an outage; storage settings; the documents (TAB2S12).
