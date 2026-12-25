# TIMPDWS03 · Who uses a connection

## Outcome

Code of the server can ask which parts of a workspace use a connection and gets kinds and numbers, nothing else. A new module says with one line that it uses connections, and a test over the catalog fails when a table with a `connection_id` was forgotten. Nothing calls it yet; `connections.remove` behaves as before.

## Read

- `autobuild/SPEC.md`: Q40.603, Q40.603b, Q40.604; `docs/design/part-40-changes.md`, D17
- `packages/server/src/connectors/registry.ts` (`defineConnector`: the pattern) and `index.ts`
- `packages/workflow/src/refs.ts` (`workflowRefs`) and `workflowBodySchema` of `@erp/workflow`; `loadConfigInput` of `@erp/config/server`, `effectiveConfig` of `@erp/config`; `draftWithLayers` in `packages/server/src/procedures/builder.ts` (how a draft is loaded)
- `packages/config/src/server/version-doc.ts` and `readHead` in `object-store.ts` (the stored forms); `packages/db/migrations/tenant/0005_config.sql`, `0400_config_objects.sql`, `0820_workflow_runs.sql` (a run works from its own stored definition, `workflows-step.ts` line 100)
- tests: `packages/server/test/schedule/calendly-support.ts`, `packages/server/test/inbox/support.ts`, `packages/server/test/workflows/connector-step.test.ts` (a workflow with `callConnector`), `packages/db/test/tenant-tables.test.ts` (reading the catalog), `packages/config/test/server/convert.test.ts` (a broken stored version)

## Owns

- `packages/server/src/connectors/uses.ts`; one added export line in `packages/server/src/connectors/index.ts`
- `packages/server/test/connectors/uses.test.ts`, `packages/server/test/isolation/connection-uses.test.ts`
- lines `- TIMPDWS03: …` at the end of `docs/DECISIONS.md`

## Do not change

- the two import files and S01's tests
- What the plan's `protect` and `node autobuild/steps/timpdw-checks.mjs untouched` name: every import test of T06C and pull request 103, `procedures/csv.ts`, `procedures/connections.ts` and its tests, the API contract, the record store, `@erp/config`, `@erp/workflow`, migrations, frozen contracts, `autobuild/steps/`. If one of them seems needed, stop: `STATUS: BLOCKED` with the reason.

## Interfaces

- `defineConnectionUse({ kind, count(ctx, connectionId), table? })`, `connectionUses(ctx, connectionId): Promise<{ kind: string; count: number }[]>`, sorted by kind, only counts above 0. `ctx` is `{ db: TenantDb }`: one workspace, never a tenant id from the caller. The same kind twice throws a `TypeError` when the module loads. For tests only, `uses.ts` also exports `removeConnectionUseForTests(kind)`; `index.ts` does not export it.
- `tableUse(kind, table)`: a registration for a tenant table with a `connection_id`; it counts the rows of this workspace through `db.read`, with `tenant_id = $1` in the query. The table name is a constant in code, checked against `^[a-z_]+$`. The registry can list the tables registered, so **the catalog test reads them from the registry and needs no change when a table is registered.** T09F's schedules will be the one line `defineConnectionUse(tableUse('import_schedule', 'import_schedules'));`. Do not add it now.
- Registered in `uses.ts`: `workflow`, `schedule` (`schedule_calendly`) and `inbox` (`inbox_channels`). Every row of the two tables counts whatever its status: a paused, disabled or failed channel can be switched on again; neither table has soft-deleted rows. `tenant.integration_sync_rules` is not in `main`: not registered.
- `configUse(kind, names, more?)`: a registration for a configuration kind, small, and only what `workflow` needs. It walks the published configuration and the open draft, with the fallback below, and counts distinct object ids for which `names(body, { id, key })` says yes; `more(ctx, connection)` adds object ids found elsewhere, so that one object is still counted once. `key` is the connection's key in this workspace, read once, null when it has none. `workflow` is registered through it. **T09F's data sources name a connection by key**, so theirs will be one line like it; do not build it now.
- `workflow` counts **workflows**, each once: distinct object ids over the published configuration and the open draft. Both: one. Only in the draft: one. Removed in the draft and still published: one. Enabled or not. Published: `effectiveConfig(await loadConfigInput(db.tenantId))`; draft: the same with `{ preview: { stack: 'full', readOnly: true } }`. A workspace with no configuration yet (`ConfigConflictError`, `not_provisioned`) has 0.
- **Open runs count too**, a default taken by the chain session beyond the spec's words "published and draft": a run works from its own copy of the workflow and fails when the connection is removed. So `more` for `workflow` gives every `workflow_id` with a run in `running`, `waiting` or `paused` whose `tenant.workflow_definitions` body (joined on `workflow_id` and `def_hash = hash`, `tenant_id = $1` on both) names the connection by the same `names`. Record it as `- TIMPDWS03: …` with the words "open run" in `docs/DECISIONS.md`, and in the report.
- A body uses the connection when `workflowRefs(body)` has `{ kind: 'connection', id }`. For a body `workflowBodySchema` refuses, look for the id in the lower-cased JSON text of the body.
- **The loader refuses a broken body**: it throws `ConfigFormatError` for the whole configuration. Then read the stored entries themselves, through `db.read` of this tenant, and judge every entry of kind `workflow` that is not removed, its `body` or its patch, as above: `tenant.config_state` (`published_version`, `draft`), `tenant.config_versions.doc`, and in storage 2 the newest `tenant.config_object_revs` up to that version and `tenant.config_draft_entries`. Published and draft fall back each on its own. Any other error is thrown: an unread configuration must never be answered as "no use". Errors carry no body text.
- The id is lower-cased as `removeConnection` does; a text that is no UUID answers `[]`.
- Do not import `../workflows/**` (it imports the connectors: a circle, and it pulls in sign-in code). `packages/server` may import `@erp/workflow`, `@erp/config` and `@erp/config/server`; all are in its `package.json`.
- `index.ts`: one export line as the **last line of the file**, after the export of `./types/slack.ts` (lint sorts the exports and refuses it elsewhere). T09F edits other lists of that file. The line makes the module load with the connectors, so a kind defined twice stops the server at start.

Cases (an id starts the title; several cases may carry one; the gate wants every id, none skipped), in `uses.test.ts`: `U-01` a published workflow; `U-02` only in the draft; `U-03` in both: once; `U-04` a disabled workflow; `U-05` removed in the draft, still published; `U-06` one workflow naming it in two steps: once; `U-07` the id only in a text of a valid body: not counted; `U-08` a broken published body holding the id, planted past the store, in both storages: counted; `U-09` the same in the draft; `U-10` the scheduling link; `U-11` two inbox channels, one of them disabled: 2; `U-12` no use: `[]`, and no kind with 0; `U-13` the id in upper case, and no UUID; `U-14` the same kind twice throws and the first registration stays; `U-15` every item has exactly `kind` and `count`, and no planted name, id or text is in the answer; `U-16` the catalog, in each of `tenantDatabases()`: every table of schema `tenant` (no partition) with a column like `%connection_id` is registered or in the exceptions `connector_calls`, `integration_oauth`, and each exception exists; `U-17` the pure function behind it, given an invented list of table names, names the unregistered one (as `tenantTableIssues` is tested; never `create table`: other files read the same catalog); `U-18` `connections.remove` of a connection in use still answers `{ ok: true }` and deletes it; `U-19` removed from the published configuration, with a run `running`, `waiting` or `paused`: 1 each time; `U-20` its run `done`, `failed` or `cancelled`: `[]`; `U-21` published and with two open runs of older definitions: once. In `isolation/connection-uses.test.ts`: `UI-01` B's uses of B's connection, asked in A: `[]`; `UI-02` the same connection id planted in rows, workflows and open runs of A and B: each counts only its own.

A test that defines a kind removes it again with `removeConnectionUseForTests` (files share modules). Every case asserts something itself. Each file makes its own tenants and grants its own features. No `.skip`, `.todo`, `.only`, `.fails`.

## Speed

Typecheck and lint once, at the same time, as an early warning; then one full verify at the end, in the background with nothing heavy beside it. It contains typecheck, lint and check, so do not run those again. About 1,150 to 1,650 s:

```sh
mkdir -p .tmp; (s=$(date +%s); pnpm verify > .tmp/verify-own.log 2>&1; echo "Verify: exit $? in $(( $(date +%s)-s )) s" >> .tmp/verify-own.log) &
timeout 590 bash -c 'until grep -q "^Verify: exit" .tmp/verify-own.log; do sleep 10; done'; tail -1 .tmp/verify-own.log   # its own call; repeat until the line is there
```

Copy the last line into the report. Known flake, not ours, never edit it: `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 10" (it failed the planner's baseline verify on 22 December 2026 and passed alone). A failure only in a test this track does not touch: run it alone, then verify again, at most three runs, name each in the report. Test folders run one after another: they share the database. No test or check is dropped to save time.

## Reviewer

You changed no code or test: do not run the full verify, the builder's line stands. You changed one: run it once, as above, and write `Verify: exit 0 in <s> s` into `autobuild/reports/TIMPDWS03.review.md`; the gate asks for it only then.

## Done when

- `node autobuild/steps/timpdw-checks.mjs uses` says ok
- `pnpm test packages/server/test/connectors packages/server/test/procedures/connections.test.ts` passes, no existing file edited
- `node autobuild/steps/timpdw-checks.mjs untouched` says ok
- the full verify exits 0 and its line is in the report
- the report names the open-run default and what is not counted: T09F's kind `data_source` until its line is added, and scripts, whose `platform.script_versions.connections` names connections by key (no server code writes them yet)
- the report is written as a draft, `node autobuild/steps/timpdw-checks.mjs report TIMPDWS03` says ok, and only then you write it a last time as your last action

## Out of scope

- Refusing `connections.remove` for a connection in use (the owner's choice; name it in the report); any procedure, screen or feature key; the HOWTO (S05).
