# Spec of track TIP8: module layers

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.1, 3.1, 4.2, 5, 6, 10.3 and 10.5 of it.** It answers how a module's record types reach a workspace.

Step ids are `TIP8S01` and so on. Migrations: platform `4800` to `4809`, tenant `4801` to `4809`. Branch `claude/final-build-tip8-d`.
Needs: TIP1; may start with `--early` after TIP1S02 (steps 1 to 9); step 10 needs TIP1S03, step 14 TIP1S05 to S07. **Every module of parts 49 to 57 with record types waits for this track, and may start when TIP8S09 is pushed**: push S01 to S09 one by one and say so on the board.

## Where the track starts

- `docs/contracts/configuration.md` 3.1: pins are a list, the pure functions take any number, the stores refuse more than one (`PINS_MAX = 1` in `packages/config/src/contract.ts`; checks in `object-store.ts` and `tenant-store.ts`).
- `layersOf` in `packages/config/src/server/tenant-store.ts` turns pins into documents; copies of it are in `packages/server-admin/src/config/upgrade.ts`, `tools/records/index-fill.ts`, `tools/records/backfill-links.ts`, `tools/search/backfill.ts`; `tools/documents/typed-check.mjs`, `packages/server/src/packs/schema.ts` and `procedures/publishing.ts` read pins too.
- `planUpgrade` in `packages/config/src/diff.ts` replaces one layer; `applyUpgrade`, the rollouts of T11E (`packages/server-admin/src/fleet/rollouts`) and `apps/admin/src/routes/upgrades` stand on it.
- `tools/seed/templates.mjs` publishes every folder of `templates/`. `templates/modules/` would be read as a template today: the reader is changed in the same step that makes the folder.
- T15D's rule (`invalid_storage` for a record type of the tenant document on a `mapAll` table) is in `main` (`packages/records/src/model/typed-tables.ts`, `onTemplateTable` in `packages/config/src/format/stack.ts`); this track changes nothing of it and has a case that shows a module layer passes.
- `main` also has TIP9 (`@erp/units`), TIP14 (panels, which are code and not part of a layer) and T20B (the portal). No step needs to change them.

## What TIP1 owns

This branch holds the reviewed part of TIP1 (25de35e6e: TIP1S01 to S07, S15, S16). Chain C finishes TIP1 on `claude/final-build-tip1-c`. **No step of this track changes a file of TIP1**: everything under `packages/industry-packs/`; `tools/kpi/industry.mjs`; `tools/kpi/test/industry.test.ts`, `industry-files.test.ts` and `industry-fixtures/`; and, when they come, `tools/checks/neutral-words*` and `tools/kpi/industry/KIP1.mjs`, `KIP2.mjs`. New figures of this track (`tools/kpi/industry/KIP3.mjs`, `KIP4.mjs`) are its own files beside them. In shared files (`.dependency-cruiser.cjs`, `tools/checks/layout.mjs`, `pnpm-lock.yaml`, `docs/DECISIONS.md`) TIP1's lines stay.

A newer reviewed head of TIP1 is taken by the orchestrator only, between two steps. No step waits for one: the folder of packs, `shippedPacks()` and `neutral-words` are used when they are there. The track closes only on a `main` that holds TIP1.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts`, a line in `packages/server-admin/src/lifecycle/export-columns.ts` (each new column too) and a case in K1; every job has its K1 case and names its `account` (`packages/jobs/src/account.ts`).
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys stand in `packages/config/src/feature-keys.ts` and `features.ts` in one order, start off and are in no plan. Every procedure and block names one, has its row in K2 and, when it is in `packages/api-contract`, its rule row in `packages/server/src/assistant/rules/`. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and, side by side after `node tools/db/ensure.mjs`, `pnpm typecheck`, `pnpm lint` and `pnpm check` (the commands `verify.mjs --only` starts, without emptying `.tmp/verify`); no vitest or KPI run stands beside them or beside another; one full `pnpm verify` with exit 0, started detached and waited for with one background command, ends every step, and the report says `Verify: exit 0`; a reviewer never runs a whole verify; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.
- Tests: a file that changes process-wide things has its undo block (`vitest.config.ts`, `FRESH_MODULE_REASONS`); one that counts work uses `tools/test/work.ts`, never the clock; one that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`). `tools/test/count-baseline.json` is written anew at closing. A changed frozen file: `pnpm contract:record`, never by hand.
- A stored limit of 0 means none. Browser code has no `URL.canParse`. Screens load late: the first load stands near its 350 kB. A staff screen is made of blocks where they exist, else the report has the line `NOT FROM BLOCKS`.
- **The roles of a module never give anybody more than the acting person may give** (design D5: `covers`, `withDelegation`, `roleDelegationIssues`). To give a role in somebody's name needs `manageMembers`. The system gives only a `for: "admins"` role whose published, effective body still meets the manifest's rule, through one function (`systemAdminRoles`) on every road. An old assignment of a role that is not live never wakes up by an install, an upgrade or a rollout. Who holds a role is asked in one place (`assignedRolesOf`): members, API keys, webhooks, portal users, the directory's map, sign-on, workflows and waiting runs. An install gives only admins' roles it brings itself, and what a person's publish turns into a manager gets no more than that person covers.
- **Screens**: from design section 12 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard and screen reader (WCAG 2.2 AA), with `start` and `end`, texts from the catalog in English and `ar-XB`, one browser test per screen and a scan in both directions. Rights come from the server's `can`; the screen works out none. The shell, the menu's code and the tokens are not changed here (design 12.3). Everyday screens are blocks, settings and staff pages are routes. A picture of each finished screen goes on the owner's page (`docs/REQUIREMENTS.md` section 23).

## Requirements

- **Q48.801 Kinds of layer.** Migration `4800_template_layers.sql`: `kind`, `archived_at`, `manifest`, `pack`, the trigger, `layer_versions`, `latest_layer`; existing rows are `base`.
- **Q48.802 The manifest.** A strict schema for `module.json` (design 10.3); refused: a role with `grants`, a `when`, `types` or `options` that names nothing of the layer, an unknown feature key, word or list of the pack, `requires` in a circle, a `rank` used twice, a role `for: "portal"` without `audience: "portal"` or the other way round, one with a rule for a foreign type or an allowing rule that is not tied to `user.portalRecord` as design 10.3 says (`portal_rule_open`, an `or` around it included), a rule of a role `for: "admins"` for a type that is not in `types` or for a tag of no own field (`foreign_type`), `$t(words:` outside a language map or the settings of a page (`word_out_of_place`).
- **Q48.803 Composing.** `composeLayers` as design D3 and 4.2: pure, total, in the three steps; a composed document always opens with `parseConfigDoc` (texts counted with 40 characters per word at publishing, design 4.2); a field with `options` has a neutral option when there is no pack; a base without words, `when` and `options` is handed on as the same object; the text of the tenant document is never touched; a pack's field on a type that is not there, a role's rules for it and nodes of missing modules are left out. A layer of kind `base` may carry `when` for a workflow or a rule of a role, as a module may (part 52, A48-52-6; one case: a base whose workflow names a type of a module, with and without that module). `MODULE_KEYS` has `agreements` (rank 48) and `campaigns` (rank 85), A48-52-1; when TIP1 is in `main` without them, this track adds the two lines.
- **Q48.804 One door.** `layersOf` loads in one call, composes, keeps 500 (the key holds the versions of the packs); all readers of raw text named in design 4.2 go through it, the rollout planner and `procedures/upgrades.ts` included; the check `one-layer-door` refuses a new one. `composeStack(modules, pack?)` in `@erp/config/testing` works from files, **pushed as early as it stands** since other parts test with it.
- **Q48.805 Several pins.** `PINS_MAX` 40; the order of design D1; `commitVersion` refuses `invalid_order`, two bases, `older_version`, `pin_removed`; **`rollback` refuses `layer_has_data`** (design D2) in both stores, so the builder, staff, rollouts and undo all meet it, with the reason in words. Asked three times: **before the change is opened** in reads of their own with a limit of 4 s each, a timeout caught and read as "has data" (the app ends a tenant transaction after 5 s, `packages/db/src/tenant-db.ts:82`); under the lock only the indexed questions; and **60 s later** by the job `industry.look`, which the event `config.published` with `source: "rollback"` starts when a pin has left, whoever rolled back: it puts the layer back through `installLayers` when a record slipped in, once, and tells the admins; **a module or pack that is only lowered is asked about too**, for what the lower version lacks, and the base behaves as today; draft, preview, publish, rollback, conversion between storages and a tenant restore work with 12 layers in both storages.
- **Q48.806 One plan.** `pinsAfter` with the targets `add`, `upgrade`, `activate`; `planLayers` over two whole stacks **composed by `layersOf` for this company's own pins**, with `widened` and `kept`, by the rows of 10.2; `planUpgrade` is the case of one layer, its callers hand it a composed target, and all its frozen tests pass unchanged; `requires` answered with both names; an adopted type on a `mapAll` table is an issue in words, never a crash.
- **Q48.807 Installing.** `installLayers` in `packages/server/src/industry/install.ts`: one version, then roles, repeatable: `4801_industry_changes.sql` (design 3.3) says how far it got, `commandId` makes a second call the same one, and the job `industry.finish` ends what a crash left (with its isolation case). **Who may give what (design D5), only here and by every path**: `for: "admins"` roles by the system to everybody whose published role has `manageMembers`; all others in the name of the acting person, judged by `covers` after that, under `withDelegation`; a version that widens held roles judged by `roleDelegationIssues` for whoever is no staff; `withAdminRoles` for people who become admins later, and the job `industry.admins` for those who become it without a role written, or for whom an upgrade brings a new admins' role. Overrides only in the staff file `packages/server-admin/src/config/layers.ts`, which calls this one. An override for a key beginning with `market.` is refused.
- **Q48.808 Upgrades of several layers.** `upgrades.plan`, `.apply`, rollouts and their page take 1 to 10 targets, each composed per company; a company is a candidate when one target is newer than its pin and done when all are; health and tenant pages show all layers with kind and version. Rollouts of several layers are off until the admin app has `LAYER_ROLLOUTS=on`, set when the new build serves everywhere.
- **Q48.809 Publishing modules and packs.** The seed reads `templates/modules/<key>` and packs; checks on the stacks of design 10.3; `templates.copy`; staff cannot edit a module's layer (`module_is_code`). The check `module-layers` does it for files: ids unique over all folders, keys unique per kind over all modules and `crm`, every pair of modules sound; against the version before, types, fields, roles and option ids are only retired, `key`, `rank`, `types` never change (`removed_*`, `rank_changed`). An untouched pack takes a new starter by itself (design D7).
- **Q48.813 Sections of a pack.** `activePack`, `packSection(ctx, key, { classKey })`, `packSections` in `packages/server/src/industry/sections.ts` (design D13), read from the pins alone: the pack the class comes from, at its pinned version, also when no longer offered; without a section there the neutral value; a class of the company's own as the active pack's `*`. Tested with a dealer of cars and boats. Needs TIP1S03.
- **Q48.812 A sample module.** `packages/config/fixtures/modules/{alpha,beta}`: two small modules, one with an optional part about the other and one with a typed table (`rt_sample`), used by all tests of this track.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP3: 12 layers and a pack beside the base alone, p95; first request in a process; added for a company without modules | at most 1.25 times; at most 200 ms; 0 bytes and 0 queries | `node tools/kpi/industry.mjs --only KIP3 --gate` |
| KIP4: own changes lost; half states after a kill; records or values hidden 90 s after a rollback (by the builder, staff, a rollout, undo; a record saved between the count and the lock and just after it; a count that runs into its limit), over 1,000 histories | 0; 0; 0 | `node tools/kpi/industry.mjs --only KIP4 --gate` |
| K1, K2 | 0 leaks; all right | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: every company keeps its one layer. Staff see the kind of a template and several layers per company.

## Frozen clauses changed

`docs/contracts/configuration.md` 3.1, 3.3, 3.4, new 3.7, 7.5, 7.15, 7.16, 9.1, 9.3, 9.4, 10.1, 10.2, 10.4, 10.7 (10.8, tags kept, is new in `main` and holds for several layers as it is); `docs/contracts/permissions.md` 1.1 (one sentence); the case of two pins in `packages/config/test/contract/lifecycle.test.ts`. Wording in design section 6; record lines in `docs/DECISIONS.md`.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/admin/layers.spec.ts` | 30 s |
| Together | 30 s |

## Owns, and shared files

`packages/config/src/{compose,diff}.ts`, `packages/server/src/industry/install.ts`, `packages/config/src/server/*`, `packages/server-admin/src/config/layers.ts`, `templates/modules/` as a folder (each module its own subfolder).

## Out of scope

Choosing an industry (TIP4), the pack editor (TIP13), words in catalogs (TIP11), panels and locks (TIP14), any real module but the sample.

## Decisions taken by default

- A module is never taken out but by rollback (design D2).
- Role sets are given, not followed (design D5).
- At a crash between the version and the roles, the admin has the module without its role for at most five minutes (the job).

## Step outline

Models follow the chain's rule of 29 December 2026, which is newer than the table of `autobuild/COORDINATION.md` section 13: **Opus builds and reviews**; Sonnet at medium only for TIP8S03 and TIP8S19, with an Opus review. Every review is done by an agent that did not see the work. This track runs on Opus and Sonnet only: the review of rights and isolation (TIP8S17) is done on Opus at high and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP8S01 | The contract first | design | the clauses of design 6 written, frozen suites that fail against a wrong implementation | Opus, high | Opus, high | 805 806 |
| TIP8S03 | Manifest and sample modules | build | schema, `adminsRoleFaults`, fixtures | Sonnet, medium | Opus, high | 802 812 |
| TIP8S04 | Composing | build | `compose.ts`, `composeStack`; property test: order of input, no input changed | Opus, high | Opus, high | 803 804 |
| TIP8S02 | Migration and functions | build | `4800`; `pnpm db:migrate`, migration check | Opus, high | Opus, high | 801 |
| TIP8S05 | One door | build | `layersOf`, memory, copies removed, check with fixtures | Opus, high | Opus, high | 804 |
| TIP8S06b | Several pins in the stores | build | both storages, order, refusals of `commitVersion` | Opus, high | Opus, high | 805 |
| TIP8S08b | One plan for all changes | build | `planLayers`; frozen tests of `planUpgrade` unchanged | Opus, high | Opus, high | 806 |
| TIP8S09 | Installing with roles | build | `4801`, `installLayers`, delegation rules, the same command again after a stop at every step; refuses where a changed role is held. **The parts that wait may start** | Opus, high | Opus, high | 807 |
| TIP8S09c | Installing among roles that are held, and the repair | build | `installRoleIssues`, `retireDeadAssignments`, the repair that can be tried again | Opus, high | Opus, high | 807 805 |
| TIP8S07 | The rollback that refuses | build | `leavingLayersWithData` in both stores, for layers that leave and that are lowered; the sentence | Opus, high | Opus, high | 805 |
| TIP8S09b | The job that finishes an install, and the staff door | build | `industry.finish` with its isolation case, `staffInstallLayers` | Opus, high | Opus, high | 807 |
| TIP8S10 | Sections of packs, and admins of later | build | `activePack`, `packSection`, `packSections`, `withAdminRoles`, job `industry.admins` | Opus, high | Opus, high | 813 807 |
| TIP8S11 | The later look, and every way back with 12 layers | build | job `industry.look`, notice; the matrix of 805; every way of rolling back; its isolation case | Opus, high | Opus, high | 805 |
| TIP8S12 | Plan and apply with several targets | build | `upgrades.plan`, `.apply`; targets composed per company; pins of `tenants.get` | Opus, high | Opus, high | 808 |
| TIP8S13 | Rollouts of several layers | build | `plan.ts`, `waves.ts`, tick, health, the switch | Opus, high | Opus, high | 808 |
| TIP8S14 | Publishing: seed, checks, copy | build | `pnpm seed:templates` twice gives nothing new; `module-layers` | Opus, high | Opus, high | 809 |
| TIP8S15 | Staff pages for kinds and several targets | build | `apps/admin/src/routes/{templates,upgrades}`, tenant overview; `e2e/admin/layers.spec.ts` | Opus, high | Opus, high | 808 809 |
| TIP8S15b | Rollout pages | build | `apps/admin/src/routes/rollouts/` | Opus, high | Opus, high | 808 |
| TIP8S18 | Measuring | test | KIP3, KIP4 | Opus, high | Opus, high | 804 805 |
| TIP8S17 | Attacks, and the independent review of rights and isolation | harden | K1 cases 1, 2 and 12, the matrix; findings repaired | Opus, high | Opus, high | 803 805 807 |
| TIP8S19 | Acceptance and documents | accept | `pnpm verify`, the admin's browser tests, all KPIs (`main` is merged by the orchestrator at closing, with the whole `pnpm test:e2e`), documents | Sonnet, medium | Opus, high | all |

There is no step TIP8S16: its attacks are in TIP8S17. TIP8S18 comes before TIP8S17, so that the review reads the repaired code.
