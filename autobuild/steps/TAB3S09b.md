# TAB3S09b · The watch of a tenant's tests

## Outcome

The hourly job of a tenant watches its own tests by the same rules: wanted returns first, then what `nextMove` says, the confirmation for 3 hours last. When the job does not run for 3 hours every unit gets the old version.

## Read

- autobuild/steps/TAB3-common.md
- packages/server/src/experiments/{watch-input,tenant-tick,tenant-apply,tenant-store,moves,policy,touch}.ts and `steps/`; packages/server-admin/src/experiments/watch.ts and steps/{returns,watch}.ts
- packages/server-admin/test/experiments/guard/{home,watch}.ts (frozen), tenant-guard-home.ts; packages/server-admin/test/experiments/watch.test.ts
- packages/server/test/isolation-jobs/experiments.ts; the wrapper `experiment_touch_counts`

## Owns

- packages/server/src/experiments/tenant-watch.ts and steps/{returns,watch}.ts (new); one line each in `TENANT_TICK_STEPS`; index lines; in moves.ts only what both homes gain
- packages/server/test/experiments/tenant-watch.test.ts (new); added events in isolation-jobs/experiments.ts; `watch` in tenant-guard-home.ts, the group `watch` in tenant-guard.test.ts

## Interfaces

```ts
/** What one tick does with one test; the hourly job and a kind may call it. Design 7.3 names `tickTenantTest` for figures and watch together. */
export function watchTenantTest(db: TenantDb, actor: Actor, testId: string, now: Date): Promise<Move['do']>;
```

- Moves, order and conditions are those of TAB3S09a, with the cases no story tells; every move is one `commitChange` with the system actor and `by: 'watch'`, `apply` with `by: 'ai'`, each with the `rev` that was read.
- The steps stand in `TENANT_TICK_STEPS` as TAB3S05 says: `returns` first of all, `watch` after `recheck` and before `resendIndexStep()`, so that a slow or absent platform does not hold up a return. A step gets `(ctx, now)` and answers `{ again }`; `again` runs every step anew a second later, so it is answered only while a full slice was done. The steps run only when `tenantWork` (work.ts) found something; an open test is enough. What is the same moves from `watch.ts` into watch-input.ts or moves.ts, never copied.
- `tickTenantTest` belongs to TAB2 and TAB3 together. When TAB2 is in the tree, call `watchTenantTest` from it after the figures. When it is not, do not make `tickTenantTest`: the job's step calls `watchTenantTest`, and one comment marks the place. The verdict is `tenantVerdictOfTest` of TAB3S08b, null until TAB2 is there.
- Refusals: `experiment_touch_counts(tenant, test, since)`; units from the tenant's own table. When the platform cannot be read (mode, list, switch, counts) nothing is decided on figures and nothing is confirmed, but a wanted return is still done: it needs nothing of the platform.
- **Telling staff.** Staff's alert rules read platform tables only, and a tenant's test shows them state and outcome through its index row. Two things are not in it: a winner of staff that turned worse, and an undo that was blocked. The watch reports them through `experiment_touch` with the reserved codes `engine.worse` and `engine.undo_blocked` (`p_never` false), once per event `worse` and once per blocked undo. They carry no figure and are no refusals.
- The job ends after its one query (`tenantWork`) when the tenant has no open test, nothing moved lately and no old units, and with those two alone the new steps ask one query each at most. It watches `ctx.signal`, uses at most the share of the 20 seconds the other steps leave, and goes on at the next run where it stopped (oldest confirmation first). A run for tenant A touches nothing of B.

## Done when

- `needs TAB3S09b` passes; `told tenant watch …/tenant-guard.test.ts` passes (5 stories), and the groups before it still do
- `tenant-watch.test.ts` has the cases of watch.test.ts that a tenant can have, and: one audit row and outbox entry per move and none for a confirmation or `stay`; the platform out of reach with and without a wanted return; 2 hours 59 and 3 hours 1 without a run; the two reserved codes counted once; a signal that ends in the middle
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with a watched apply in A, B and C (A's run returns A's only); `pnpm test:split packages/server/test/experiments` passes
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Verdicts:`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Figures (TAB2), the platform's tick, alerts. No review follows: TAB3S14 reviews it.
