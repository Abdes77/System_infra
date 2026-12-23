# TAB3S08b · Putting a version into use and taking it back: a tenant's home

## Outcome

The same as TAB3S08a for a tenant's own things, inside the tenant: every apply, undo and end is one `commitChange` with its audit row and outbox entry. A tenant that loses the feature gets back what was in use before, before its tests are closed.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/src/experiments/{apply,close}.ts; packages/server/src/experiments/{apply-fns,moves,tenant-store,index-row,policy,touch,index}.ts
- packages/server-admin/test/experiments/guard/{home,apply}.ts (frozen), tenant-guard-home.ts, apply.test.ts and apply-kinds.ts
- packages/db/migrations/tenant/{4322_tenant_experiment_applies,4324_tenant_experiment_return}.sql

## Owns

- packages/server/src/experiments/{tenant-apply,tenant-verdict}.ts (new) with their index lines; the marked place in packages/server-admin/src/experiments/close.ts; `hasApply` and the stop from `watching` in tenant-store.ts
- packages/server/test/experiments/tenant-apply.test.ts, packages/server-admin/test/experiments/close-watching.test.ts (new); `apply` in tenant-guard-home.ts, the group `apply` in tenant-guard.test.ts

## Interfaces

```ts
export function registerTenantApply(kind: string, fns: ApplyFns<TenantWriteTx>): void;
export function applyTenantVersion(db: TenantDb, actor: Actor, input: { kind: string; subject: string; testId: string | null; version: VersionKey | TestVersion; reason: string;
  /** Default: from the actor. The tick acts for the AI. */ by?: 'ai' | 'kind' | 'watch' }, now?: Date): Promise<{ applyId: string }>;
export function undoTenantApply(db: TenantDb, actor: Actor, applyId: string, reason: string, opts?: { by?: 'ai' | 'kind' | 'watch'; now?: Date }): Promise<'done' | 'changed_since'>;
export function endTenantApplied(db: TenantDb, actor: Actor, testId: string, now?: Date): Promise<void>;
```

- Order, refusals, moves and marks are those of `apply.ts`: `in_test`, the check of the version, the verdict read by the server (`tenantVerdictOfTest(db, testId)`, from TAB2's report of a tenant's test when it is in the tree, else null, with the same seam for tests), the lock order (points 1 and 2 inside `validate`, so TAB1's `stopTenantTest` now takes `lockSubject` before the row), and a stop while `watching` by its outcome: `applied` is `endTenantApplied` without an undo, every other undoes first and keeps the outcome asked for; `changed_since` as there. What both files do goes into moves.ts or apply-fns.ts; a rule in one of them only is a fault. The lock on kind and subject is taken with the tenant's id.
- **The mode lives in another database.** It cannot be read in the tenant's transaction, so `policyOf(kind, { fresh: true })` is awaited inside `validate`, after the locks: a mode changed after that moment did not hold when the AI decided. When the platform cannot be read, every origin but staff is refused (`staff_first`); staff may go on, and their check uses the fixed limits and the values read last, at most 10 seconds old, else it refuses.
- An `actor` with a staff id is staff whatever `by` says; a person of the tenant is refused with `ForbiddenError`, as in tenant-store.ts.
- After the commit the index row is written, as every move does.
- `audit` and event: codes, stage, rev and the apply's id, never `before`, `after`, content or subject. Topics `experiments.applied`, `experiments.returned`, `experiments.ended`.
- **`closeTenantTests`** (design 7.6): for each open test in `watching` with an apply that stands, `stopTenantTest` with the code `feature_off`, which undoes first and ends the test as `stopped` in the same change (design 7.6). `changed_since` ends it as `stopped`, `undo_blocked`. A kind that is not registered in this process cannot undo: that is reported (`throttledReport`), the test stays, the guard gives `a` because the feature is off, and the next pass tries again; it is not ended with its winner in use. Killed at any point, the next pass goes on. The daily pass `upkeep` does the same through this function.

## Done when

- `needs TAB3S08b` passes; `told tenant apply …/tenant-guard.test.ts` passes (9 stories), and the groups before it still do
- `tenant-apply.test.ts` has the cases of apply.test.ts, each outcome of a stop and the rounds without a deadlock among them, and: one audit row and one outbox entry per apply, undo and end, none after a refusal or a kill; an apply id and a test id of tenant B with A's database (`not_found`, nothing of B changes); the platform out of reach for the AI and for staff; no content, subject or `before` in an audit row, event, index row or report (planted marks are searched)
- `close-watching.test.ts`: a tenant that lost the feature in `running`, `waits` and `watching`; closing twice; a kill after each write; staff changed the thing meanwhile; a kind that this process does not know
- `pnpm test:split packages/server/test/experiments` passes; `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/isolation/tables.test.ts`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` and `Tenant ids:` (every place where one enters SQL)

## Out of scope

- The hourly watch (TAB3S09b), procedures. No review follows: TAB3S14 reviews it.
