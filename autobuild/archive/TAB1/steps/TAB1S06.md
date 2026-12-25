# TAB1S06 · The tenant home

## Outcome

`packages/server/src/experiments/tenant-store.ts` moves a test about a tenant's own things through the same life as a platform test, inside the tenant: each move is one `commitChange` (test row, event, audit row and outbox entry in one transaction). Staff find it through one index row on the platform side, which holds codes only and is repaired when its write failed.

## Read

- autobuild/steps/TAB1-common.md
- packages/server-admin/test/experiments/stories/{home,life,index-row,tell}.ts (frozen specification); platform-home.ts (the adapter to follow)
- packages/server/src/experiments/{moves,row,by,errors,kinds,gates,index}.ts; packages/server-admin/src/experiments/store.ts (the home to follow)
- packages/db/migrations/tenant/4301_tenant_experiments.sql; packages/db/src/contract.ts lines 20 to 46 and 800 to 845 (`TenantDb`, `Actor`, `Change`)
- packages/server/src/schedule/book.ts lines 100 to 230 (`commitChange` with `authorize`, `validate`, `apply`); packages/server/src/schedule/calendly.ts where it claims and releases its platform route beside a tenant change

## Owns

- packages/server/src/experiments/{tenant-store,index-row}.ts (new), lines in index.ts; small additions to moves.ts or row.ts when both homes gain
- packages/server-admin/test/experiments/{tenant-home.ts,tenant-stories.test.ts}, packages/server/test/experiments/tenant-store.test.ts (new)

## Do not change

- packages/server-admin/test/experiments/stories/**, memory-home.ts, stories.test.ts, applied migrations, contract tests, `commitChange`
- A fault you find in a table or function of TAB1S03 or TAB1S04 is repaired here, not reported: a new migration in 4304 to 4309 (`create or replace`, grants repeated; the next free number) with its test, and the wrapper in packages/db/src when it must follow. Name it under `For later steps:`. The applied files stay as they are.

## Interfaces (design part 43, 7.3)

```ts
export function createTenantTest(db: TenantDb, actor: Actor, input: TestInput): Promise<{ testId: string }>;
export function replaceTenantDraft(db: TenantDb, actor: Actor, testId: string, rev: number, input: TestInput): Promise<{ rev: number }>;
export function startTenantTest(db: TenantDb, actor: Actor, testId: string, opts?: { rev?: number; now?: Date }): Promise<void>;   // without `rev`: refused, `invalid`
export function setTenantShares(db: TenantDb, actor: Actor, testId: string, shares: Stage['shares'], opts?: { now?: Date }): Promise<{ stage: number }>;
export function stopTenantTest(db: TenantDb, actor: Actor, testId: string, why: { outcome: Outcome; code: string }, opts?: { now?: Date }): Promise<void>;
export function readTenantTest(db: TenantDb, testId: string): Promise<TestRow | null>;
/** index-row.ts: writes the index rows of open tests and of those changed since `since`, at most `limit`; answers how many. */
export function resendIndexRows(db: TenantDb, opts: { since: Date; limit: number; after?: string }): Promise<{ sent: number; next: string | null }>;
```

- **How the adapter reaches inside.** A `TenantDb` only reads and `commitChange` opens its own transaction, so there is no runner to wrap. `tenant-stories.test.ts` mocks the module, `vi.mock('@erp/db', async (importOriginal) => …)` as packages/records/test/store/computed-kpi.test.ts lines 40 to 75 does: `commitChange` passes the change on with its `tx` wrapped (`killedAfterFirstWrite`: the second write statement inside `apply` throws), and `platformApi()` answers an object whose `experiment_index_put` throws while `withoutIndex` runs. The switches are off by default; product code gets no seam for it.
- The rules are those of `moves.ts`; this file adds the SQL (always `tenant_id = $1` first), the lock (`for update` on the test's row inside `validate`) and the `Change`: `action` `experiments.create`, `.replace`, `.start`, `.shares`, `.stop`; `object: { kind: 'experiment', id }`; `audit` codes, stage and rev, never content or name; one event with the topic `experiments.<action>` and the payload `{ testId, state, rev }`.
- `authorize` lets staff (`actor.staffId`) and the system (a job: both ids null) pass and refuses a person of the tenant with `ForbiddenError`: this track gives no tenant procedure. Give the check one place, because a later track may open it for a kind.
- A `key` that exists answers the first test without a change, also when two calls come at once (the unique violation of the second is caught outside its rolled-back transaction, then read).
- `subject_busy`, `changed_since` and all other refusals are thrown from inside the change, so nothing of it stays.
- **After** the commit the move calls `platformApi().experiment_index_put(tenant, test, kind, state, outcome, rev)`. When that fails the move stands: the failure is reported (`throttledReport`), nothing is thrown, and the hourly tick (TAB1S08) calls `resendIndexRows`. A lower rev never overwrites a higher one (the function refuses it). The index row is written for a draft too.
- A tenant that does not have the feature `experiments.core` is refused by the caller of these functions, not here: closing (TAB1S08) must be able to stop its tests.

## Done when

- `node autobuild/steps/tab1-checks.mjs told tenant life,index packages/server-admin/test/experiments/tenant-stories.test.ts` passes: 22 stories, none skipped
- `tenant-store.test.ts`: a start without a `rev` is refused; one audit row and one outbox entry per move and none after a refusal or a kill; a test id of tenant B given with A's `TenantDb` is `not_found` for every function and changes nothing of B; a person of the tenant is refused; an unreachable platform after the commit; `resendIndexRows` page by page; `pnpm test:split packages/server/test/experiments` passes (the tenant in another database)
- no text of a version, no name and no subject is in an audit row, an event, the index row or a report (a mark planted in each is searched)
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Units (TAB1S07), ticks (TAB1S08), totals, applying. No review follows this step: TAB1S11 reviews it, so list in the report every place where a tenant id enters SQL.
