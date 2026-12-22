# TS9BS09 · The plan job: which stored totals a tenant keeps

## Outcome

At every publish and once a day, a tenant with the key gets exactly the rollups its published figures and charts over large record
types need, extended by the fields its roles' read rules use. Nobody has to configure anything, and what is no longer needed goes away after a week.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- `sed -n '/^### 2.3/,/^### 2.4/p;/^### 2.17/,/^## 3/p' docs/design/part-32.md`
- packages/records/src/rollup/plan.ts, packages/server/src/totals/shapes.ts, packages/records/src/store/rollup/maintain.ts, sync.ts
- packages/server/src/usage-sweep.ts (`defaultSchemaOf`: how the published configuration is loaded), packages/config/src/format/refs.ts (`nodesOf`), packages/config/src/format/stack.ts (`rolesOf`)
- packages/permissions/src/vars.ts (`expandRoleVars`, `ROLE_VARIABLES`), packages/permissions/src/org.ts (`UserAttributes`)
- `grep -n "expandRoleVars" docs/DECISIONS.md` (the TS9M lines addressed to this job)
- packages/server/src/jobs/formula-reconcile.ts (a job on `config.published`), totals-sync.ts

## Owns

- packages/server/src/totals/plan-tenant.ts, packages/server/src/jobs/totals-plan.ts, its line in jobs/index.ts
- packages/server/test/background/totals-plan.test.ts, the entry in packages/server/test/isolation-jobs/totals.ts
- one export line each in packages/config/src/index.ts and packages/permissions/src/index.ts, if a function above is not exported

## Do not change

- packages/records/src/rollup, packages/server/src/totals/shapes.ts, contract tests

## Interfaces

`planTenant(ctx: JobContext, options?): Promise<{ created: number; kept: number; unneeded: number; disabled: number }>`:

1. Types: those with `live_count >= TOTALS_PLAN_FROM` in `tenant.record_counts` (it counts `json` types only; a typed type gets rollups from staff). An option lowers the number for tests.
2. Shapes: `totalsShapesOf` over `nodesOf` of every published page, header and footer pages included, whatever role a page is for. `unplannable` ones are dropped.
3. Roles: every role of the published configuration with the rules of `rolesOf`; each `read.when` through `expandRoleVars` with placeholder attributes (one fixed lower-case UUID per list, one for the primary unit), an error of the expansion counts as unmappable. Reuse, do not copy, the shapes TS9M defined.
4. `planRollups` with the rollups of the tenant (`storedRollups`); then **one** `ctx.commit` under `lockTotals(tx, 'wait')`: insert the new ones (`insertRollup`, source `plan`), clear `unneeded_since` of the kept, set it on the unneeded, and disable with reason `unused` those unneeded for
   `TOTALS_UNUSED_DAYS` (`markUnneeded`, `setRollupState`). An active rollup for which `rebuildReasonOf` says `config` goes through `rebuildRollups` at once. Rollups of `source = 'staff'` are only touched by the next line. A rollup switched off with reason `feature_off` whose tenant has the key again: a staff one goes through `rebuildRollups(..., 'feature')`; a planned one is simply planned anew.
5. When something was inserted or disabled, the same change queues `jobEvent('totals.sync', {})`, so work starts at once and not at the next minute. Nothing to change: no change is written (a daily run over an unchanged tenant leaves no audit row).

Audit `totals.plan` with the four counts, no key or field name. Job `totals.plan`: queue `bulk`, feature `totals.rollups`, `onEvent('config.published')` and a schedule of 86,400 seconds. A publish must never fail or wait because of it.

## Tests, names with these tags

- `plan-figure:` a published page with a figure and a chart over a large type gives one merged rollup, and `totals.sync` makes it live
- `plan-own-records:` a role with "own records" adds `ownerId`; `plan-role-variable:` a rule on the unit variables adds the unit field, and one with an unknown variable adds nothing and does not throw
- `plan-again:` a second run changes nothing; `plan-publish:` a publish that removes the figure marks the rollup, one that adds a measured field makes a new one
- `plan-unused:` disabled after 7 days unneeded, not before; a staff rollup never
- `plan-config:` a publish that gives a measured field a formula disables its rollup in this run
- `plan-small-type:` below the number of records nothing is planned; `plan-key-back-on:`

The isolation entry: A's publish naming B's version and ids; A gets rollups of A's own pages only, B and C stay as they are.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s09` passes
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/totals packages/config/test packages/permissions/test` passes
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Report blocks as shapes (TS9C); a screen.
