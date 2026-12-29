# TAB2S03b · Results of units, inside a tenant

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

The same slice for a tenant's own test, in one `commitChange` of that tenant. Its figures never leave the tenant.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, sections "Totals" and "Units"
- packages/server/src/experiments/{measure,reading,tenant-store,row,index}.ts; packages/server-admin/src/experiments/measure.ts (the home to follow)
- packages/db/migrations/tenant/{4301_tenant_experiments,4311_tenant_experiment_totals}.sql; packages/db/src/contract.ts lines 20 to 46 and 800 to 845 (`TenantDb`, `Actor`, `Change`)
- packages/server-admin/test/experiments/tenant-home.ts (TAB1's adapter with its mock of `commitChange`), figure-stories/{home,units,tell}.ts

## Owns

- packages/server/src/experiments/tenant-measure.ts, its index line; packages/server-admin/test/experiments/{figures-tenant-home.ts,tenant-figures.test.ts}, packages/server/test/experiments/tenant-measure.test.ts (new); small additions to measure.ts when both homes gain

## Do not change

- The stories, applied migrations, `commitChange`, packages/experiment-rules, packages/experiments

## Interfaces

```ts
export function measureTenantSlice(db: TenantDb, commit: typeof commitChange, actor: Actor, testId: string, now: Date, opts?: { limitMs?: number; size?: number }): Promise<{ settled: number; postponed: number; asked: number; more: boolean }>;
/** Only tests of `measuredKinds('tenant')`; without `except`. */
export function dueTenantTests(db: TenantDb, now: Date, limit: number, opts?: { except?: readonly string[] }): Promise<string[]>;
```

- `commit` is passed in: a job gives its own `ctx.commit` (as TAB1's `purgeTenantUnits` does), others `commitChange`.
- The due units are read and the kind is asked **outside** the change, with `{ scope: 'tenant', tenantId, db }`: a change is cut off after 5 seconds outside the workers, and a kind that reads through `db` needs a second connection. Inside the change the units are locked, compared with what was read, and added, as on the platform. A slice that settled and postponed nothing makes no change, no audit row and no outbox entry.
- `Change`: action `experiments.figures`, object the test, audit `{ goal, settled, missing }` (counts and codes; no value, unit or name), one event `experiments.figures` with `{ testId, settled }`. `authorize` as in tenant-store.ts: staff and the system pass, a person of the tenant is refused.
- Every statement begins with `tenant_id = $1`; a test id of another tenant finds nothing.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'tenant FS01..07: ' packages/server-admin/test/experiments/tenant-figures.test.ts` passes
- `tenant-measure.test.ts`: one audit row and one outbox entry per slice that settled something, none otherwise; two slices at once over the same units; a kind that takes 7 seconds; a test whose kind has no `measure` is never named; a kill between the two writes; B's test id through A's `TenantDb`; a mark planted in a unit's name and in the kind's answer is in no audit row, event, outbox entry or log line; `pnpm test:split packages/server/test/experiments` passes
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`, and every place where a tenant id enters SQL

## Out of scope

- The job (TAB2S07b), handed-in totals. No review follows this step: TAB2S09 reviews it.
