# Spec of track T11E: rollouts in waves and change sets

Work group S8 of `docs/plan/ROADMAP.md` (template upgrades in waves, a preview report across
many tenants, one change applied across several templates), part 11 of
`docs/plan/BUILD_ORDER.md`. The design is `docs/design/part-11.md`: sections 2.9, 2.21, 2.23,
2.24, 3.5, 4.5, 5 (T11E), 9, 10. Decision 009 (`docs/plan/decisions/009-configuration-engine-versions-layers-rollout.md`,
"Bulk rollout") decides that tenant number one goes first, each tenant keeps its previous
release, and nothing is applied before a preview. Requirement ids `Q11.55` to `Q11.69`; step ids
`T11ES01` and so on; platform migration `1115`. Branch `claude/final-build-t11e`.

Words: a **rollout** moves the tenants pinned to a template to a newer published version. A
**target** is one tenant of a rollout. A **wave** is a group of targets applied together and then
watched. The **gate** decides after the watch whether the next wave may start. A **change set**
is a named list of draft operations applied to several templates.

## Where the track starts

Track T11D is merged, and with it T02A, T11B and T11C.

- Upgrades today (`packages/server-admin/src/procedures/upgrades.ts`, `config/upgrade.ts`):
  `upgrades.candidates` reads every active tenant's published configuration on each call;
  `upgrades.plan` and `upgrades.apply` take at most 100 tenants and run synchronously;
  `applyUpgrade(tenantIds, target, actor)` is configuration §10.7 (frozen, unchanged here);
  `upgrades.rollback` undoes only a tenant's newest version, when it is an upgrade. Pages
  `apps/admin/src/routes/upgrades`.
- Templates: `platform.templates`, `platform.template_versions` (a published row never changes);
  the template store in `packages/server-admin/src/config/template-store.ts` with draft, ops and
  publish (`templates.draftApply`, `templates.publish`); the tenant builder's draft operations
  are `schemas.draftOpSchema` of `@erp/api-contract`.
- From T02A: the admin cron route and the staff worker; `jobs.failures` per database.
- From T11D: `runFleetTick`, `platform.tenant_health` with `pins` and `config_version`,
  `defineAlertRule` and `raiseAlert`, the meter `api_errors` (from T11B).
- Tenant number one carries the feature `staff` (`tenant_runtime(id).features`).

## Requirements

- **Q11.55 Tables.** `1115_rollouts.sql` creates `platform.rollouts`,
  `platform.rollout_targets`, `platform.change_sets` and `platform.change_set_runs` as design
  3.5.
- **Q11.56 Creating a rollout.** `rollouts.create` checks the template version is published, no
  other rollout of that template is open (`CONFLICT` `rollout_open`), and the inputs' ranges;
  the rollout starts in `planning`.
- **Q11.57 Planning.** `runRolloutTick` plans a `planning` rollout in slices: candidates are the
  active tenants matching the selector whose `tenant_health.pins` names the template at a lower
  version (tenants without a snapshot are read directly); each is confirmed and planned from its
  published configuration with `planUpgrade` (nothing written to the tenant); state `planned`
  (with `from_version` and `summary` counts), `blocked` (with `issues`) or `skipped`. Then waves
  are assigned (design 2.23) and the rollout becomes `ready`, or `empty` when nothing is planned.
- **Q11.58 Applying in waves.** A `running` rollout applies the `planned` targets of the current
  wave with `applyUpgrade([tenantId], …)`, up to four at a time within the tick's budget,
  recording `applied` (with `config_version`, `applied_at`, the day's `api_errors` at apply) or
  `failed` (code and message). A target is applied at most once, also when two processes run
  ticks and when a tick is cut off (state `applying` with a lease; an `applying` target found
  after the lease ended is checked against the tenant's newest version before anything else).
- **Q11.59 The gate.** After a wave's last target, wait `observe_minutes`; then go on only when
  failures ≤ `max_failures`, no applied target has an open job failure newer than its
  `applied_at`, and no applied target's day `api_errors` rose by `error_threshold` or more since
  apply; otherwise `paused` with `pause_reason` (`wave_failures`, `job_failures`, `errors`) and
  alert `rollout_paused` (warning). After the last wave: `done`.
- **Q11.60 Staff control.** `rollouts.start`, `pause`, `resume`, `cancel` change the state as
  design 4.5; `rollouts.rollback` rolls back applied targets whose newest configuration version
  is still the upgrade (others are refused with `not_upgraded`), with the tenant store's
  `rollback`, state `rolled_back`.
- **Q11.61 Reading.** `rollouts.list`, `rollouts.get` (counts, waves and gate results),
  `rollouts.targets` (filters, keyset paging) as design 4.5.
- **Q11.62 Change sets.** `changeSets.create` stores ops valid under `draftOpSchema` (1 to 200);
  `changeSets.preview` applies them to a copy of each template's published document and reports
  issues and counts, writing nothing; `changeSets.apply` applies them to each template's draft and
  publishes a new version, skipping a template with an open draft (`draft_open`) and recording a
  run per template; a template that fails keeps no partial draft.
- **Q11.63 Permissions.** Rollouts need `upgrades.run`; change sets need `templates.read` to read
  and preview, `templates.write` to create and apply. Writes leave staff audit rows. K2 rows for
  the fourteen procedures.
- **Q11.64 Pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `apps/admin/src/routes/rollouts` (list, create from a template version, the
  preview report with state and wave filters, start, pause, resume, cancel, rollback) and
  `apps/admin/src/routes/change-sets` (create from pasted or built ops, preview, apply, then
  "start a rollout" for each new version); `upgrades` links to rollouts. Text from the catalog;
  logical directions; browser tests.
- **Q11.65 Isolation.** The T11E cases of design section 5.
- **Q11.66 Measurement.** `pnpm kpi:rollout` (`tools/kpi/rollout.mjs`, suite `kpi:rollout`)
  seeds 1,000 tenants on one template in `erp_perf`, runs a rollout through ticks with
  `observe_minutes` 0 and a planted failure in wave 2, and checks KF3.
- **Q11.67 Documents.** `docs/ARCHITECTURE.md` (sections 8 and 13), `docs/RUNBOOK.md` (a rollout
  step by step; a paused rollout; rollback), `docs/BUILD_REPORT.md`; added lines only.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KF3 rollout | 1,000 tenants: 0 targets lost, 0 applied twice; the planted failure in wave 2 pauses before wave 3; duration recorded | `pnpm kpi:rollout --gate` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 | `pnpm kpi:k4 --gate` |
| K7 configuration fixtures | 100 % open | `pnpm kpi:k7 --gate` |
| K3, K5, K6 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6` |
| Browser suite | 100 % pass | `pnpm test:e2e` |

## What changes for people using the app

Tenants get template changes as before, now in waves, tenant number one first; a tenant whose
upgrade had issues is not upgraded. Staff get the pages Rollouts and Change sets.

## Frozen clauses changed

None. `applyUpgrade` (configuration §10.7) is called with one tenant at a time and does not
change. If a frozen test fails, it is changed under its own record line and reviewed.

## Out of scope

- Change sets applied to tenants' own layers (design 2.24).
- The three-way review of an upgrade per item (F9, part 4).
- Rollouts of anything other than a template version.

## Decisions taken by default

- Waves in tenant id order after wave 0; default sizes 10, 50, 250, then the rest.
- Default watch 30 minutes, 0 failures allowed, 5 new server errors as the error threshold.
- A rollout cannot be edited after creation; cancel and create another.
- `upgrades.*` stay for one-off upgrades of up to 100 tenants.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T11ES05 | Admin: route `rollouts` (list, create from a template version, preview report with state and wave filters, start, pause, resume, cancel, rollback) and route `change-sets` (create from pasted or built ops, preview, apply, then "start a rollout" per new version); `upgrades` links to rollouts; `e2e/admin/rollouts.spec.ts`, `e2e/admin/change-sets.spec.ts` | `rollouts.list`, `rollouts.get`, `rollouts.create`, `rollouts.targets`, `rollouts.start`, pause, resume, cancel, `rollouts.rollback`; `changeSets.create`, `changeSets.preview`, `changeSets.apply` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T11ES06 → T11ES05, T11ES07 → T11ES06, T11ES08 → T11ES07, T11ES09 → T11ES08; removed: T11ES05.

## Step outline

Planned in `autobuild/plan.json` (which wins over this table; the briefs are in `autobuild/steps/`,
the shared contract in `autobuild/steps/T11E-contract.md`). Changed from the prepared outline by the
plan and its review (each change has a "T11E plan:" line in `docs/DECISIONS.md`): T11ES01 split
into T11ES01 and T11ES01b, T11ES02 into T11ES02a, T11ES02 and T11ES02b, T11ES05 into T11ES05 and
T11ES05b; no step or review on Fable; scenario tests in `*.slow.test.ts`.

| Step | Title | Kind | Produces | Build | Review | Needs | Covers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T11ES01 | Tables, creation, planning functions | build | `1115`; `RESTORE_OUTSIDE` line; `plan.ts` (`createRollout`, `planRolloutPage`); `planTenantUpgrade`; `schema.test.ts`, `plan.test.ts`; K4 | opus, high | opus, high | – | Q11.55 to Q11.57 |
| T11ES01b | The rollout tick: frame, lease, planning, cron route and staff worker | build | `tick.ts`; the cron route's `rolloutTick`; the worker's second loop; the cron-route tests pass `rolloutTick: false`; `tick.test.ts`, `tick.slow.test.ts` | opus, high | opus, high | T11ES01 | Q11.57 |
| T11ES02a | The gate and the alert `rollout_paused` | build | `gate.ts`, `ROLLOUT_PAUSED_RULE`, `openCountsSince`, `rolloutIds` scope of the alert engine; `gate.test.ts`, `alert.test.ts` | opus, medium | opus, high | T11ES01 | Q11.59 |
| T11ES02 | Applying waves and control | build | `waves.ts`, `control.ts` (start, pause, resume, cancel), the recheck; `waves.test.ts`, `control.test.ts`, `waves.slow.test.ts` | opus, high | opus, high | T11ES01b, T11ES02a | Q11.58 to Q11.60 |
| T11ES02b | Rollback of a rollout | build | `rollbackUpgrade` shared with `upgrades.rollback`; `rollbackRollout` under the lease; `rollback.test.ts`, `rollback.slow.test.ts` | opus, medium | opus, high | T11ES02 | Q11.60 |
| T11ES03 | Change sets | build | `config/change-sets.ts`; `change-sets.test.ts` | opus, medium | opus, medium | T11ES01 (tables) | Q11.62 |
| T11ES04 | Staff procedures and permissions | build | The fourteen procedures, the staff permission rows, audit targets. Proven by `pnpm kpi:k2 --gate`, the server-admin tests | opus, medium | opus, high, independent (owed to Fable) | T11ES02, T11ES02b, T11ES03 | Q11.61, Q11.63, Q11.64 |
| T11ES05 | Isolation cases of rollouts and change sets (K1) | harden | `packages/server/test/isolation/rollouts.test.ts`. Proven by `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (owed to Fable) | T11ES04 | Q11.65 |
| T11ES05b | KF3 (`pnpm kpi:rollout`) | build | `tools/kpi/rollout.mjs`, `tools/perf/rollout-run.ts`, suite `kpi:rollout` with room made per CHAIN "Room in the acceptance time budget" | opus, medium | opus, high | T11ES02b | Q11.66 |
| T11ES06 | Integration | integrate | `packages/server-admin/test/rollouts/stack.slow.test.ts` (`ERP_SLOW_TESTS=1`): a change set on two templates, a rollout of each new version with tenant number one and twelve tenants, ticks from the admin cron route, a planted failure pauses, resume and finish | opus, high | opus, high | every build step | Q11.56 to Q11.62 |
| T11ES07 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k7,kpi:rollout --strict`; `node tools/accept/run.mjs --floor`; `pnpm kpi:k3` with `node tools/kpi/k3-compare.mjs --base <plan commit>`; `pnpm accept:run --only kpi:k5,kpi:k6 --strict`; `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/findings.mjs --schema` | sonnet, medium | none | T11ES06 | all |
| T11ES08 | Documents | docs | Q11.67 | sonnet, high | none | T11ES07 | Q11.64, Q11.67 |
