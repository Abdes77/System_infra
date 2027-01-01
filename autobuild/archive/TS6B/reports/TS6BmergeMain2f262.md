# TS6B: merge of main 2f26226093 (bundle 15: TUP5, TSHO18, repairs 21 and 22)

One merge commit, parents bccc1776b8 and 2f26226093, "TS6B: merge main 2f26226093". Not pushed. `ab.mjs` was not run. No full `pnpm verify`, no K1, no browser suite. No independent review yet.

## What main brought

- **TUP5**, the base of the personal layer: platform migration 4701 (`platform.personal_switch`, `platform_api.personal_switch()`), tenant migration 4700 (`tenant.personal_users`), the job `personal.sweep`, the staff procedures `personalSwitch.get` and `.set` with a page, `personal` in `config.resolved`, a quieter log and archive, the check `personal-tables`, the measures `tools/kpi/personal`.
- **TSHO18**: `packages/market`, pure rules without a database, server or process.
- **Repairs 21 and 22**: tests, the job test harness (`packages/jobs/src/testing.ts`) and the test tool `tools/test/work.ts`.

## Conflicts

- **autobuild/FINDINGS.md**: both sides' lines at the end, ours (`TS6B-F26`, `TS6B-F27`) first, then main's `TUP5-F1` to `F13`. No id is used by both. An id that stands twice in main is main's own second line on the same finding.
- **docs/DECISIONS.md**: main's TSHO18 lines stay in the list they belong to; our two sections (merge of e7da8fba17, TS6BS14d) follow after that list. So the line "All but one CPU" (order 1031) stands again in its list, as in main, no longer under our TS6BS14d heading. No line is lost, compared line by line. No new record line for a frozen contract was needed.
- **packages/api-contract-admin/test/contract.test.ts**: only the title of the first case. It names both sides' groups (`databases`, `personalSwitch`); the compared list, joined by git, holds both.

Joined by git and read against both sides: `lifecycle/export.ts`, `restore/engine.ts`, `packages/jobs/src/testing.ts`, `packages/server-admin/src/audit.ts`. plan.json, state.json, SPEC.md, steps and our reports are unchanged; autobuild/archive is exactly main's. autobuild/kpi.json is main's but for the detail of K1, which is this track's own reading. The specs of TSHO18 and TUP5 moved into main's archive.

## Repaired

Nothing. The join broke no code and no test, and main's new code needs no region repair.

## Looked for, nothing to repair

- **Lists of databases, connections, the queue's login, queue figures:** the search of item 2 of the closing notes hits only tests, a scratch database's addresses and `openQueue` in `tools/kpi/personal/sweep-child.ts`, a local measure on a database of its own.
- **`personal.sweep`** goes through `defineSchedule`, whose sweep is claimed per database by the region that serves it, and works by the job's own `ctx.db`. No cron part of its own. Its isolation case is `packages/server/test/isolation-jobs/personal.ts`.
- **`forgetPersonal`** (`packages/server/src/personal/forget.ts`) opens by `getTenantDb`; nothing calls it yet (T12I).
- **`personalSwitch.*`** and `platform_api.personal_switch()` touch one platform row, no tenant. A regional process reads it from the same platform; what cannot be read stops the layer.
- **Export and restore:** main changes which rows and counts are left out, not which database is opened. Our `other_region` refusals stand in both.
- No new webhook. So no event is newly lost, no finding is new and `OPENING_WAITS_FOR` is unchanged.

Not read line by line: `packages/market`, the client and staff pages, the check `personal-tables`, the measures but for their connections.

## Checks

On the merged tree:

- `pnpm install --frozen-lockfile`: passed. `pnpm db:migrate`: 4700 and 4701 applied.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.
- `node tools/checks/frozen.mjs --reviewed`: **exit 1 before the commit**, for the two merge lines of TUP5 (configuration.md, permissions.md). It looks for their merges in the history of `HEAD`, which holds main's only once this merge is committed. It was run again on the commit; the result is in the message to the track session.
- One test run: 166 files, 5,104 tests; 165 files and 5,101 tests passed, none failed, 1 file and 3 tests skipped by conditions of their own in `packages/jobs/test/split.test.ts` and `schedules.test.ts`, which main did not change (485 s). It held every test file main changed or added, those both sides changed, packages/server-admin (contract, coverage, export-delete, gate, restore), packages/server (isolation: client-functions, registry-worker, regions, jobs, tables, platform-api; advertising/funds/events), packages/db (regions, queue-figures), packages/jobs/test, tools/regions/test and the tests of `ci-workflow`.

Not run: slow files, split mode, `*.live` tests, KUP4 to KUP13, K1 to K7, the browser suites.

## For the reviewer

1. docs/DECISIONS.md: the place of our two sections after the TSHO18 lines.
2. `packages/server-admin/src/restore/engine.ts` and `lifecycle/export.ts`, joined without a conflict: main's `forTenant` and `ROWS_KEPT_OUT` beside our region refusals.
3. `packages/server/src/personal/sweep.ts`: whether the claim that only the serving region runs it holds in every place that starts schedules.
