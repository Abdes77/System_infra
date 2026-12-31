# TAB3S08b · Putting a version into use and taking it back: a tenant's home

## Outcome

The same as TAB3S08a for a tenant's own things, inside the tenant: every apply, undo and end is one `commitChange` with its audit row and outbox entry. A tenant that loses the feature gets back what was in use before, before its tests are closed.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/src/experiments/{apply,close}.ts and steps/upkeep.ts; packages/server/src/experiments/{apply-fns,moves,locks,by,tenant-store,index-row,policy,touch,kinds,index}.ts (`startTenantTest` shows the order read, `lockSubject`, row, `mustBeAbout`); the migration of TAB3S08a
- packages/server-admin/test/experiments/guard/{home,apply}.ts (frozen), tenant-guard-home.ts, apply.test.ts and apply-kinds.ts
- packages/db/migrations/tenant/{4322_tenant_experiment_applies,4324_tenant_experiment_return}.sql

## Owns

- packages/server/src/experiments/{tenant-apply,tenant-verdict}.ts (new) with their index lines; the marked place in packages/server-admin/src/experiments/close.ts (`closeTest`); in tenant-store.ts the stop from `watching`, what stands there as `false` for "an apply of this test stands", and the new names of `Action`
- a new migration of the tenant's home (the next free number) with the two checks of TAB3S08a's on `tenant.experiment_applies` and no index (its readers name a kind and subject or a test); packages/db/src/schema/tenant.ts and packages/db/test/experiment-policy-tables.test.ts, which follow it
- packages/server-admin/test/experiments/tick.test.ts of TAB1: only the origin of the event that closing writes (`kind` → `watch`)
- in packages/server/src/experiments/kinds.ts one refusal, see "A key `automation:…`", with its rows in packages/server/test/experiments/kinds.test.ts; in policy.test.ts beside it one word of the set-up
- packages/server/test/experiments/tenant-apply.test.ts, packages/server-admin/test/experiments/close-watching.test.ts (new); `apply` in tenant-guard-home.ts, the group `apply` in tenant-guard.test.ts (its `record` has not run in a story before; what both homes share stands in `StoredGuardHome`)

## Interfaces

```ts
export function registerTenantApply(kind: string, fns: ApplyFns<TenantWriteTx>): void;
export function applyTenantVersion(db: TenantDb, actor: Actor, input: { kind: string; subject: string; testId: string | null; version: VersionKey | TestVersion; reason: string;
  /** Default: from the actor. The tick acts for the AI. */ by?: 'ai' | 'kind' | 'watch'; rev?: number }, now?: Date): Promise<{ applyId: string }>;
export function undoTenantApply(db: TenantDb, actor: Actor, applyId: string, reason: string, opts?: { by?: 'ai' | 'kind' | 'watch'; now?: Date; rev?: number }): Promise<'done' | 'changed_since'>;
export function endTenantApplied(db: TenantDb, actor: Actor, testId: string, opts?: { by?: 'ai' | 'kind' | 'watch'; now?: Date; rev?: number }): Promise<void>;
export function waitTenantTest(db: TenantDb, actor: Actor, testId: string, winner: VersionKey, opts?: …the same): Promise<void>;
export function declineTenantTest(db: TenantDb, actor: Actor, testId: string, opts?: …the same): Promise<void>;
```

- Order, refusals, moves and marks are those of `apply.ts`: `in_test`, the check of the version, the verdict read by the server (`tenantVerdictOfTest(db, testId)`, from TAB2's report of a tenant's test when it is in the tree, else null, with the same seam for tests), the lock order (points 1 and 2 inside `validate`, so TAB1's `stopTenantTest`, which takes the row alone, now takes `lockSubject` before it; `opts.rev` as there), the check for a dropped version for every origin, and a stop while `watching` by its outcome: `applied` is `endTenantApplied` without an undo, every other undoes first and keeps the outcome asked for; `changed_since` as there. What both files do goes into moves.ts or apply-fns.ts; a rule in one of them only is a fault. The lock on kind and subject is taken with the tenant's id.
- **The mode lives in another database.** It cannot be read in the tenant's transaction, so `policyOf(kind, { fresh: true })` is awaited inside `validate`, after the locks: a mode changed after that moment did not hold when the AI decided. When the platform cannot be read, every origin but staff is refused (`staff_first`); staff may go on, and their check uses the fixed limits and the values read last, at most 10 seconds old, else it refuses.
- `by` is that of TAB3S04 (by.ts): an `actor` with a staff id is staff whatever `by` says; a person of the tenant is refused with `ForbiddenError`, as in tenant-store.ts. Without `by` the system actor is a `kind`.
- The kind's `apply`, `undo`, `finish` and `facts` read over the transaction of the change (TAB3-common.md, "Connections").
- After the commit the index row is written, as every move does.
- `audit` and event: codes, stage, rev and the apply's id, never `before`, `after`, content or subject. Topics `experiments.applied`, `experiments.returned`, `experiments.ended`: `commitMove` makes the audit action and the topic from one name, so `Action` gets `applied`, `returned`, `ended` and one each for a wait and a decline.
- **A key `automation:…` of another family** (open finding of the required review of TAB3S07). `modeKeyOf` takes the family from the key, registered or not, so a kind `automation:x` of the family `text` would be applied by the AI by default once its list is complete. `defineTestKind` refuses it: `{ path: 'family', code: 'format' }`, in a hosted app left out and reported like every other fault. The reverse stays allowed: a key without the prefix may be of the family `automation`. One existing case defines such a kind, "an automation, registered or not, is of the family automation": in its set-up `family: 'text'` becomes `family: 'automation'`; its title and every assertion stay as they are, and nothing else in that file changes.
- **`closeTenantTests`** (design 7.6): for each open test in `watching` with an apply that stands, `stopTenantTest` with the code `feature_off`, which undoes first and ends the test as `stopped` in the same change (design 7.6). **Closing acts as `by: 'watch'`**: today its system actor makes it a `kind`, and for a kind a blocked undo keeps the outcome and is marked as undone, which would hide from staff that the winner is still in use. It passes no `rev`: every open test is ended, whatever moved it. `changed_since` ends it as `stopped`, `undo_blocked`. A kind that is not registered in this process cannot undo: that is reported (`throttledReport`), the test stays, the guard gives `a` because the feature is off, and the next pass tries again; it is not ended with its winner in use. Killed at any point, the next pass goes on. `closeAndLook` goes on with the tenant's other tests and throws the first failure at the end, as it does today. The daily pass `upkeep` does the same through it.

- **An apply never overwrites what somebody else put in use** (left open by TAB3S08a, decided by the track session; the reference home in memory refuses it too). In **both homes**, for every origin: an apply with a test is refused with `changed_since` when what the kind's `current(subject)` answers, read in this transaction after the locks, is not version `a` of the test, compared as the start does (`isInUse` of gates.ts, used, not written again). An apply without a test is not concerned. The same apply again still answers as before (`again`), because the winner is in use then. You own apply.ts of the platform and its test for this. Cases in both homes: staff changed the thing during the test, then the AI, a kind and staff apply (refused, staff's change stays, nothing is written); two sessions at once.

## Done when

- `needs TAB3S08b` passes; `told tenant apply …/tenant-guard.test.ts` passes (9 stories), and the groups before it still do
- the migration ran for the three targets, `pnpm check:migrations` and `pnpm test packages/db` pass
- `tenant-apply.test.ts` has the cases of apply.test.ts, each outcome of a stop and the rounds without a deadlock among them, and: one audit row and one outbox entry per apply, undo and end, none after a refusal or a kill; an apply id and a test id of tenant B with A's database (`not_found`, nothing of B changes); the platform out of reach for the AI and for staff; no content, subject or `before` in an audit row, event, index row or report (planted marks are searched)
- the gate runs the tests of `packages/experiment-rules`, KTB 6 and its planted faults in any case; a rule you need is added there (TAB3-common.md, "Rules"), never written into a file of this step
- `kinds.test.ts` has the new refusal in `NOT_HELD`, and a kind of the family `automation` without the prefix that is taken
- `close-watching.test.ts`: a tenant that lost the feature in `running`, `waits` and `watching`; closing twice; a kill after each write; staff changed the thing meanwhile; a kind that this process does not know
- `pnpm test:split packages/server/test/experiments` passes; `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/isolation/tables.test.ts`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` and `Tenant ids:` (every place where one enters SQL)

## Out of scope

- The hourly watch (TAB3S09b), procedures. No review follows: TAB3S14 reviews it.
