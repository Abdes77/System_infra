# Spec of track T09F: data sources and scheduled imports

Part 9 of `docs/plan/BUILD_ORDER.md`, the data sources and scheduled imports of work group F8 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-09.md` (decisions 2.39 to 2.46, data 3.4
and 3.5, server and client 4.6, isolation section 5, frozen clauses section 6, interfaces 10.2 and
10.3); it holds the exact names and this spec points at its sections. Step ids `T09FS01` to
`T09FS12`. Requirement ids `Q9.90` to `Q9.109`. Migrations: tenant `0950`, `0951`, `0952` (repairs
`0953` to `0969`); no online step. Branch `claude/final-build-t09f`.

Words: a *data source* is a configuration object that says how to read rows from an outside system
through a connection (part 8's connectors). A *scheduled import* fetches rows from an outside system
on a schedule and writes them as records, as the person who set it up (its *owner*). A *match
field* is an indexed field used to find the record an outside row updates.

## Where the track starts

Needs T02A (`defineJob`, `enqueueJob` with `runAt`, `cancelJob`, `ctx.commit`), T04 (format 2, the
kind table and feature rules of `builder.draftApply`, `config.edit.workflows`, the builder and its
preview), T06C (`tenant.imports`, `import_chunks`, `import_done`, the job `records.import`, the
function behind `records.importStart`, `withImportRow`, limit `import.rows`, `defineQuota`,
`checkQuota`, `QUOTA_SITES`, `fair-use.ts`), T08A (`callConnector`, `readConnection`,
`tenant.integration_connections` with `key`, `tenant.connector_calls.source`, `@erp/egress/testing`,
the fake egress) and T08B (`nextRunAt` and the schedule trigger of `@erp/workflow`). Read their
merged code before planning; where a name differs from the design, the code is right. If T08C or
T09B is on `main`, they added kinds to the same configuration files: add `data_source` beside them
and take the next free clause numbers. From T00: `pnpm contract:record` and record lines,
`node tools/checks/frozen.mjs --reviewed`, KPI commands, `pnpm accept:run`.

## Requirements

- **Q9.90 The kind.** `data_source` in `OBJECT_KINDS`; `DataSourceBody` (design 2.39, 4.6) with a
  strict schema, `connectionKey`, params, rows, columns, `cacheSeconds`, `roles`; issues
  `invalid_data_source` (`param_unknown`, `pointer_invalid`, `duplicate_column`); the fixture
  `packages/config/fixtures/v2/tenant-data-sources.json` opens.
- **Q9.91 Editing.** `builder.draftApply` needs `config.edit.workflows` for an operation on a data
  source and refuses it with `feature_off` without `datasources.core` (new key, off).
- **Q9.92 In the result.** `ResolvedConfig.dataSources?` (design 2.39): `{ id, key, name, params,
  columns }` only, when the feature is on and the roles allow; never a connection, operation or
  input. `resolve-cases.json` still passes unchanged.
- **Q9.93 Frozen clauses.** configuration.md §1.2, the new body clause, §4.2, §4.3, the new §5
  clause (design section 6), with record lines, the manifest updated, independent review.
- **Q9.94 The body of a connector call.** `callConnector` takes `body: { maxBytes }` (at most
  5,242,880) and then returns `body` and `contentType`; its `source` type gains `datasource`,
  `import`, `script`; `readConnectionByKey`. Migration `0951_connector_call_sources.sql` widens the
  check (design 3.4). Existing callers and tests are unchanged.
- **Q9.95 Rows.** `connectorRows` and `substituteParams` (design 4.6): JSON pointer to an array or a
  CSV header row, columns converted to their types (`null` when a cell does not convert), at most
  `maxRows` rows (`truncated`), the codes `upstream_status`, `upstream_invalid`, `too_large` and
  those of `callConnector`. The kind registry `defineDataSourceKind` with the kind `connector`.
- **Q9.96 The procedure.** `dataSources.rows` (design 4.6): feature, roles, params, the body read
  from the configuration version the request resolved (the draft only under the builder's
  preview), the per-process cache by tenant, source, version and params for `cacheSeconds`,
  quota `datasources.calls_month` (metric `datasource_calls`, not counted on a cache hit) with its
  `QUOTA_SITES` line; at most 500 rows.
- **Q9.97 The block.** Hook `useDataSourceRows` (design 4.6) and its runtime call, with refresh.
  The block `datasource.table` (settings, typed formatting, page size, registration, accessible
  table markup) is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q9.98 The editor.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `packages/builder/src/datasource-editor/` (design 4.6): connection by
  key, operation, input with params, rows and columns, "Try it" under the preview. Catalog
  namespace `datasources`.
- **Q9.99 Schedule tables.** Migrations `0950_import_schedules.sql` (`tenant.import_schedules`; the
  two columns of `tenant.imports`) and `0952_imports_schedule_idx.sql` (concurrent index), design
  3.4; protected, Drizzle, factories, extras; `pnpm db:migrate` passes twice.
- **Q9.100 Matching.** T06C's `records.import` gains the match branch of design 2.44 (none
  creates, one updates, two is `ambiguous_match`), through the importer's store; exactly once per
  row is kept (KC8).
- **Q9.101 Schedules.** `importSchedules.list`, `create`, `update`, `pause`, `resume`, `remove`,
  `runNow`, `preview` (design 4.6) with their checks (connection, connector key, type and fields,
  the owner's right to create, `match_not_indexed`, `invalid_schedule`, `imports.schedules` default
  10, `runNow` 6 an hour) and audit actions; feature key `imports.scheduled`; grant
  `config.edit.workflows`.
- **Q9.102 Firing.** Job `importSchedules.fire` (design 4.6): fires only for the row's current
  `next_at`; reads rows as the owner; starts T06C's import with `schedule_id` and `match_field_id`;
  arms the next firing in the same commit; an owner who is no member pauses the schedule
  (`owner_gone`); a failed fetch records `last_code` and arms the next firing.
- **Q9.103 The Imports page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `/settings/imports` (design 4.6): schedules, last runs linking to the
  import status, the editor with the preview. Catalog namespace `imports`; `start`/`end`; lazy;
  accessible; a settings menu item.
- **Q9.104 Isolation.** K1 counts `import_schedules`, `dataSources.rows`, every `importSchedules.*`
  procedure and the job (`tenant job importSchedules.fire`); the T09F cases 1 to 5 of design
  section 5 pass; a planted connection secret is in no answer (leak test).
- **Q9.105 Staff usage.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The staff tenant usage view shows `datasource_calls`.
- **Q9.106 Documents.** Added lines only: `docs/ARCHITECTURE.md` (data sources, the kind registry,
  scheduled imports), `docs/HOWTO.md` ("Add a data source kind"), `docs/BLOCKS.md`
  (`datasource.table`), `docs/RUNBOOK.md` (a paused schedule), `docs/THREAT_MODEL.md` (outside
  data shown to the wrong people; an import as a way to write records), `docs/DECISIONS.md` (record
  lines).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table, every new procedure, the job; cases 1 to 5 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 failed requests during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K7 configuration fixtures | all open, the new one included | `pnpm kpi:k7` |
| K3, K5, K6 | not worse | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6` |
| KC8 rows written twice by a scheduled import with crashes injected | 0 | `pnpm test packages/server/test/import-schedules/once.test.ts` |
| Planted connection secret in a data source answer | 0 | `pnpm test packages/server/test/datasources/leak.test.ts` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical | `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch on the keys. With `datasources.core`, page builders define data sources
(for example "orders of this customer" from the shop's API) and show them with the "Table of
outside data" block. With `imports.scheduled`, administrators schedule imports under Settings,
Imports: every night the shop's products are created or updated as records, and each run shows
in the import status with its errors.

## Frozen clauses changed

`docs/contracts/configuration.md`: §1.2, a new body clause, §4.2, §4.3, a new §5 clause (design
section 6). No frozen test file changes.

## Out of scope

- Script data sources (T19 adds the kind `script` with `defineDataSourceKind`).
- Connector rows in records blocks (lists, charts): outside rows have their own block (design
  2.42).
- Imports of more than `import.rows` rows a run; deleting records that disappeared outside.
- OAuth connectors.

## Decisions taken by default

Each is decided in the design with its reason.

- A data source is a configuration object naming its connection by key; the browser gets only its
  name, params and columns (2.39).
- Rows come from the server with a per-process cache (2.40).
- Params substituted into JSON, no formula (2.41).
- One new block for outside rows (2.42).
- A scheduled import is tenant data, runs as its owner and reuses T06C's import (2.43).
- Matching by an indexed field (2.44).
- One helper for connector rows; the body option added to `callConnector` (2.45).
- The call source check widened once with `script` included (2.46).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T09FS04 (part) | Block `datasource.table` (design 4.6): settings, refresh, typed formatting, page size, registered in the standard blocks, accessible table markup | `useDataSourceRows` → `dataSources.rows` |
| old T09FS05 | Builder `datasource-editor` (design 4.6): connection by key, operation, input with params, rows and columns, "Try it" under the preview; namespace `datasources` | `builder.draftApply` (data source operations), `dataSources.rows` (preview) |
| old T09FS11 | Client `/settings/imports` (design 4.6): schedules, last runs linking to the import status, the editor with the preview, settings menu item, namespace `imports`; staff usage view shows `datasource_calls`; `e2e/data-sources.spec.ts`, `e2e/import-schedules.spec.ts` and their accessibility files | `importSchedules.list`, `create`, `update`, `pause`, `resume`, `remove`, `runNow`, `preview`; `records.importStatus`; admin `usage.daily` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T09FS06 → T09FS05, T09FS07 → T09FS06, T09FS08 → T09FS07, T09FS09 → T09FS08, T09FS10 → T09FS09, T09FS12 → T09FS10, T09FS13 → T09FS11, T09FS14 → T09FS12; removed: T09FS05, T09FS11.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09FS01 | The kind and the result | build | `data_source` in `packages/config` (contract, schema, references, issues, result member), the fixture; kind row and feature rule in `builder.ts`; feature key `datasources.core`; `packages/config/test/data-source-kind.test.ts`; the frozen clauses with record lines. Proven by `pnpm test packages/config`, `pnpm test:contract`, `pnpm kpi:k7`, `node tools/checks/frozen.mjs` | opus, high | fable, high (permissions: what a user is given) | Q9.90, Q9.91, Q9.92, Q9.93 |
| T09FS02 | The body of a call and connector rows | build | `connectors/call.ts` body option and `source` values, `store.ts` `readConnectionByKey`; `0951_connector_call_sources.sql`; `packages/server/src/datasources/{kinds,rows}.ts`; `test/datasources/{rows,substitute}.test.ts` against `startTestServer`. Proven by those tests, `pnpm db:migrate` twice, `pnpm check:migrations` | opus, high | opus, high | Q9.94, Q9.95 |
| T09FS03 | The procedure | build | Contract `data-sources.ts`, handler, isolation inputs, quota and `QUOTA_SITES` line, cache; `test/datasources/{procedure,cache,leak}.test.ts`. Proven by those tests | opus, high | fable, high (permissions: roles; isolation: cache) | Q9.96 |
| T09FS04 | The hook | build | `useDataSourceRows` in `hooks.ts`, the runtime call; tests. Proven by `pnpm test packages/blocks packages/runtime` | sonnet, high | opus, medium | Q9.97 |
| T09FS05 | Schedule tables | build | `0950_import_schedules.sql`, `0952_imports_schedule_idx.sql`; Drizzle, factories, extras; `packages/db/test/import-schedules-tables.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | sonnet, high | opus, medium | Q9.99 |
| T09FS06 | Matching | build | The match branch in T06C's `records.import`; the import start callable from `packages/server/src/imports/start.ts` if it is not; `test/import-schedules/match.test.ts`. Proven by that test and T06C's import tests unchanged | opus, high | fable, high (permissions: a job writes for a user) | Q9.100 |
| T09FS07 | Schedules | build | `packages/server/src/import-schedules/{store,arm}.ts`; contract `import-schedules.ts`, handlers, isolation inputs; feature key `imports.scheduled`; `test/procedures/import-schedules.test.ts`, `test/import-schedules/arm.test.ts`. Proven by those tests | opus, high | opus, high | Q9.101 |
| T09FS08 | Firing | build | `import-schedules/fire.ts`, `jobs/import-schedules-fire.ts`, registration; `test/import-schedules/{fire,owner,once}.test.ts` with `runJobsUntilIdle()`. Proven by those tests (KC8) | opus, high | fable, high (permissions: runs as the owner) | Q9.102 |
| T09FS09 | Isolation | test | The T09F cases of design section 5 in `test/datasources/isolation.test.ts` and `test/import-schedules/isolation.test.ts`; K1 registry entries; `tenant job importSchedules.fire`. Proven by `pnpm kpi:k1 --gate` | opus, high | opus, high | Q9.104 |
| T09FS10 | Harden | harden | Every case present and passing; `effect` set; repairs left by reviews. The review reads the procedure, the cache, the firing and the match branch end to end. Proven by `pnpm kpi:k1 --gate`, KC8, the leak test | opus, high | fable, high | Q9.90 to Q9.104 |
| T09FS11 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6,kpi:k7 --strict` with KC8 and the leak test added to `tools/accept/suites.json`; K3, K5 read once | sonnet, medium | none | all |
| T09FS12 | Documents | docs | The added lines of Q9.106 | sonnet, medium | sonnet, medium | Q9.106 |

Order: S01 and S02 first (either order); S03 after both; S04 after S03; S05 any time; S06 after S05; S07 after S02 and S05; S08 after S06 and S07; S09 after S03 and S08; S10 after S04 and S09; then S11, S12.
