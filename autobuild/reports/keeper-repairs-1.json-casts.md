# JSON parameters stored as a JSON string: what session 1b needs

Board order 344. Read at commit f5b4d1c06, 24 December 2026. This file changes no product code: it is the
input for session 1b, which repairs the cause and has a sign-in review. All line numbers are of that commit.

**RUN** means the statement was executed (or its parameter was seen at the driver while tests ran).
**READ** means it was only read in the code. Scratch scripts were not kept; what they did is described here.

## In short

- The cause is two connections without the json types the tenant pool has: `poolOf` (packages/db/src/platform-api.ts:137) and `connect` (packages/db/src/migrate.ts:121).
- Two product places store a wrong value today: `plans.save` (`description`) and `trials.save` (`limits`). The search found no third.
- `billing.plans` should fail for every workspace's billing user once staff save one public, active plan.
- After the change of the two connections: no reader breaks, no online step stores another value, and no place passes a text that is meant to be a JSON string through an affected cast.
- Rows that are already wrong stay wrong. They need a data migration, and the two tolerant staff readers must stay until it ran (section 7).

## 1. The cause

postgres.js 4.2.0 asks the server for each parameter's type and serialises the value by that type
(`serialize` in its src/connection.js; null is sent as SQL NULL before any serialiser). For types 114 (json)
and 3802 (jsonb) the default serialiser is `JSON.stringify` (`json` in its src/types.js). A text that already
is JSON is therefore encoded a second time and arrives as a JSON string.

- `$n::jsonb`, `$n::json` and a bare `$n` at a json column all have type 114 or 3802: encoded twice.
- `$n::text::jsonb` has type 25 (text): a text is sent as it is, a plain object is made JSON once, but an array becomes a PostgreSQL array literal and the cast fails.
- packages/db/src/tenant-db.ts:205-214 replaces both types with `asJsonText` (line 69), which sends a string as it is. The same is done in snapshot.ts:169, testing.ts:70 and 551 (packages/db/src) and tools/seed/connect.mjs:11.
- `prepare`, `fetch_types`, `unsafe` and `{ simple: false }` are not the cause: both groups of connections use `unsafe`.
- packages/server-admin/src/config/store-conn.ts:15 works round it: it rewrites `$n::jsonb` to `$n::text::jsonb`. It does not touch `$n::json` or a bare `$n`.
- Tests did not show the fault because their fixtures are written through `withConn`, which has the replaced types.

## 2. What each connection stores

Passed values: **S** = `JSON.stringify` of an object or array (a text); **O** = a plain object; **A** = a JavaScript array;
**null**; **S(null)** = the text `null`; **T** = a text that is no JSON, `abc`.
"error" is `invalid input syntax for type json`.

| Connection | Form | S | O | A | null | S(null) | T | Proof |
|---|---|---|---|---|---|---|---|---|
| Platform pool: `authDb` as client, admin, migrator, and its `transaction` | bare `$n` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::json` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::jsonb` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::text::jsonb` | right | object | error | SQL NULL | JSON null | error | RUN |
| Platform pool: `platformApi()` | all four | as `authDb` | as `authDb` | as `authDb` | as `authDb` | as `authDb` | as `authDb` | READ: same `poolOf`; it has no call for free SQL |
| Migration connection: `connect` | bare `$n` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::json` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::jsonb` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::text::jsonb` | right | object | error | SQL NULL | JSON null | error | RUN |
| | any form, value given as `sql.json(v)` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| Tenant pool: `openTenantPool` as client, admin, migrator | bare `$n` | right | object | array | SQL NULL | JSON null | error | RUN |
| | `$n::json` | right | object | array | SQL NULL | JSON null | error | RUN |
| | `$n::jsonb` | right | object | array | SQL NULL | JSON null | error | RUN |
| | `$n::text::jsonb` | right | object | error | SQL NULL | JSON null | error | RUN |
| `getTenantDb().read` and `commitChange` | all four | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | RUN, all cells (`commitChange` rolled back) |
| `withConn` (testing.ts) and `connectSeed` (tools/seed) | all four | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | RUN |
| Reporting copy, snapshot.ts:169, testing.ts:551 | all four | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | as the tenant pool | READ: same types in the code |
| `storeConn(tx)` on `authDb('admin')` | bare `$n` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::json` | **string** | object | array | SQL NULL | string "null" | string "abc" | RUN |
| | `$n::jsonb` | right | object | error | SQL NULL | JSON null | error | RUN |
| | `$n::text::jsonb` | right | object | error | SQL NULL | JSON null | error | RUN |
| pg-boss (driver `pg`) | all four | right | object | error | SQL NULL | JSON null | error | RUN |

On the first group a text is also wrong as an argument (RUN): `jsonb_array_elements($1::jsonb)` fails with
"cannot extract elements from a scalar"; `$1::jsonb ->> 'a'` gives null and `'{}' || $1::jsonb` gives an array, both without an error.

After the types are added to the two connections (RUN, with a hook on the driver instead of an edit), `authDb`, its
`transaction` and `connect` behave as the tenant pool in every cell. `sql.json(v)` then stores S right and T is an error.
`storeConn` and pg-boss store the same as before in the cells that were right.

## 3. The two faulty places

**Plans.** packages/server-admin/src/procedures/plans.ts:204, `description`, `$3::jsonb` with `JSON.stringify(description)` on
`authDb('admin').transaction`. RUN: the parameter was seen as a string while the plans tests ran, and the tests were green.

What follows from it:
1. `platform_api.plans_public()` returns the column as it is; packages/server/src/procedures/billing.ts:139 passes it on.
2. The output schema wants a language map, `z.record(z.string(), z.string())` (packages/api-contract/src/contract/billing.ts:68).
3. RUN, in one transaction that was rolled back: the product's own insert text, then `plans_public()`, then the answer through that schema. With the string: "expected record, received string" at `plans[0].description`. With an object: valid.
4. So one saved plan that is public and active should make `billing.plans` answer 500 for every workspace's billing user, not only show no description. The endpoint itself was not called with such a row on purpose.

**Trials.** packages/server-admin/src/procedures/trials.ts, `limits`: the insert (219 and 223, the cast is built from a list;
RUN: seen as a string) and the update (232; READ, the tests sent only null there).

What follows from it (READ): `platform_api.billing_state` returns the string as `trial_limits`; packages/server/src/middleware/allowance.ts:53
spreads it over the plan's limits, which adds only the keys "0", "1" and so on. The limits staff set for a trial therefore do not
hold: the workspace keeps the plan's own limits.

Staff see neither fault, because the staff readers accept a string (plans.ts:54-57 and 85; trials.ts:66).

Places that were suspected and are right: template-store.ts:87, 243, 250 and change-sets.ts:405 (through `storeConn`; RUN with the
real functions, read back as object and array) and restore/swap.ts:138 (on the tenant transaction; RUN, seen as an array).

## 4. The experiment with the types added

A module hook gave the replaced json types to every connection that sets none; no source file was edited. Then
`vitest run` on packages/server-admin/test (plans, trials, change-sets, templates) and packages/server/test (billing, auth):
61 files, 737 tests, **735 passed, 2 failed**. With the unchanged code, plans and trials then sent objects.

The two failures are both in packages/server/test/billing/self-service.test.ts, "a read-only or shut workspace (lock-exempt)":
- "answers plans, preview and change in restricted and shut"
- "keeps billing.self_service under a policy whose readonly_features leave it out"

Each got 500 instead of 200 from `billing.plans`. That file alone then passed 17 of 17: once without the hook, four times with it.

INFERENCE, not shown: another test run without the hook shared the database `erp_test` and had a public plan with a string
description in it at that moment. This would be the fault of section 3, met by chance. Session 1b should run these files
on a database of its own; if the two fail there, the inference is wrong.

The experiment covered only those folders. The full `pnpm verify` with the change has not been run.

## 5. List 1: readers on the platform pool that take JSON as text

**Does the read side change?** No. The replaced types parse 114 and 3802 with `JSON.parse`; the default parser is
`x => JSON.parse(x)`. RUN on all four kinds (`connect`, `authDb`, `connectSeed`, tenant pool): object, array, string, a doubly encoded object,
number, JSON null, SQL NULL, json, `jsonb[]` and `::text` came back the same.

**Would break after the change: none found** (READ). Every tolerant reader has the form "a string is parsed, anything else is taken as it is", and an object takes the second way.

**Must stay until the stored rows are repaired.** They would break, or show nothing, if they were tidied away together with the change:

| Reader | Column | Why |
|---|---|---|
| server-admin/src/procedures/plans.ts:54-57, used at 85 | `platform.plans.description` | rows saved by staff hold a string |
| server-admin/src/procedures/trials.ts:66 | `platform.trial_offers.limits` | offers saved with limits hold a string |

**Unnecessary, already today.** All their writers store objects or arrays, so the string branch is not taken. Removing it is tidying, not part of the repair:

| Reader | What it reads |
|---|---|
| server-admin/src/procedures/plans.ts:93 | `plans.limits` (written with `jsonb_build_object`; the table checks it is an object) |
| server-admin/src/procedures/overrides.ts:61-64, used at 133, 152, 153 | `tenant_overrides.features` and `limits`, `plans.limits` |
| server-admin/src/procedures/rollouts.ts:207, 240 (used at 289, 290) | `rollouts.cursor`; `rollout_targets.summary`, `issues` |
| server-admin/src/procedures/tenants.ts:62 | `tenant_health.reasons` |
| server-admin/src/procedures/fleet.ts:199 | `isolation_checks.databases` |
| server-admin/src/fleet/health.ts:324, used at 342, 353 | `tenant_health.reasons`, `pins` |
| server-admin/src/fleet/alerts.ts:322 | `alerts.params` |
| server-admin/src/fleet/alert-rules.ts:117, 219 | `tenant_health.reasons`; one entry of `isolation_checks.databases` |
| server-admin/src/fleet/rollouts/plan.ts:143, used at 154, 155, 585, 589 | `rollouts.selector`, `cursor`; `wave_sizes` is `int[]` |
| server-admin/src/fleet/rollouts/waves.ts:73, used at 96 | `rollouts.cursor` |
| server-admin/src/config/template-store.ts:52, used at 122, 125 | `template_versions.doc` |
| server-admin/src/config/change-sets.ts:102, used at 137, 185, 356 | `change_sets.ops`, `change_set_runs.issues`, `template_versions.doc` |
| server-admin/src/restore/engine.ts:166-171, used at 183 to 190 | `tenant_restore_runs.options`, `phase_cursor`, `source_ref`, `report` |
| server-admin/src/restore/count.ts:661 | a member of `tenant_restore_runs.report` |
| server-admin/src/credits/store.ts:82 | a `json_agg` made in the query |
| server/src/auth/adapter-functions.ts:269 | the row a `platform_api.auth_*` function returns |
| server/src/auth/signup-code.ts:84 | the same, for the sign-up code |
| server/src/billing/store.ts:41, used at 54, 66 | the row of `auth_subscription_by_stripe_id` and of the tenant's customer |
| server/src/provision.ts:79 | the template document of `platformApi().latest_template` |
| tools/seed/index.mjs:271; tools/seed/templates.mjs:19; tools/perf/rollout-run.ts:97 | template documents |
| tools/perf/seed.ts:430; tools/perf/model.ts:152, 220 | `perf_seed.marker.state`; the answer of `explain (format json)` |

(Paths in this table and below are under packages/ unless they start with tools/.)

**Reads text on purpose; must stay, not affected:**
- server-admin/src/procedures/setting-presets.ts:76 and 94: `value::text`, then `JSON.parse`. The column holds legitimate JSON strings. Do not drop the `::text`: the driver would then return the bare text and `JSON.parse` would fail on it.
- server/src/auth/members.ts:525 and tools/domains/backfill.ts:45: `auth.organization.metadata` is a `text` column (RUN: catalogue).
- server-admin/src/fleet/cursors.ts:35: `platform.job_cursors.cursor` is a `text` column.
- tools that read through `psql` (tools/rehearse/online.mjs, tools/rehearse/upgrade.mjs, tools/kpi/k3-ready.mjs) and tools/standby/seeds.mjs:328 (the query returns `::text`).

**No tolerance, and so hit by the fault today; put right by the change plus the repair of the rows:**
packages/db/src/platform-api.ts:457 (`plans_public`, description) and 444 (`billing_state`, trial limits), with their users billing.ts:139 and allowance.ts:53.
Note for the review: when trial limits arrive as objects they start to hold for workspaces in trial, which they do not do today.

**How this was searched.** (1) Every `JSON.parse(` in packages/*/src, packages/db/online and tools, without tests: 289 lines, all looked
through. Set aside: cursors, request bodies, files, provider answers, command output, and the readers of tenant connections
(packages/config/src/server, records/src/store/entities.ts, and in server the folders ai and comments with jobs/comments-notify.ts), which do not change. (2) Every small helper of the kind `json`, `jsonOf`, `asJson`, `asObject`, and its
uses. (3) `<json column>::text` and `#>> '{}'`. (4) `=== 'string'` near a row in server-admin, db, and the auth, billing, sso, scim, experiments and middleware folders of server.

**What this search cannot see.** A value handed on and parsed in another file under a neutral name; a `::text` on a json column whose name was not in the pattern;
SQL functions that treat a json string specially (looked for only by `jsonb_typeof(...) = 'string'` and `#>> '{}'` in the migrations: the hits check members inside an object, not a whole argument);
test files; anything outside this repository that reads the platform database.

## 6. List 2: JSON parameters through the migration connection

| Place | What it writes | A hosted database holds today | A fresh one would hold after the change |
|---|---|---|---|
| Migrations (packages/db/migrations/**/*.sql) | JSON only as literals in SQL; the runner sends no JSON parameter (migrate.ts records kind, name, checksum) | as written | the same |
| Online steps, state: packages/db/src/online.ts:122, `sql.json(state)` into `meta.online_steps.state` | objects from logs-switch.ts:431, 670; records-split.ts:529, 886; tools/money/default-entities.ts:80; tools/records/backfill-versions.ts:113; tools/records/index-fill.ts:126; tools/config/online.ts:59, 114; tools/domains/backfill.ts:94 | an object | the same |
| packages/db/src/generated/apply.ts:793 | an error, `{ code, fieldId }` | an object | the same |
| packages/db/src/generated/apply.ts:1017 | `record_type_moves.last_error`: the new error, or the one read before | an object or null | the same |
| tools/db/databases.mjs:342 | `databases.provider_ref`; only an object is accepted (171-177) | an object or null | the same |
| tools/perf/seed.ts:543, tools/perf/fleet-seed.ts:327 | measurement data, `::text::jsonb` | not used on hosted databases | the same |

So **the change makes no difference between an old and a fresh database here.** The online steps' data writes do not use this
connection: they go through `ctx.platform` (`platformApi`) and `ctx.forEachTenant` (tenant pool). The one step that opens `connect` itself,
tools/domains/backfill.ts, writes `JSON.stringify` into `auth.organization.metadata`, a `text` column: type 25, not affected.
Seeds: tools/seed uses `connectSeed` (replaced types) for JSON; tools/seed/platform.mjs uses `connect` and passes no JSON.

The difference between databases comes from the staff API, not from the migration connection:

| Column | Old database | Fresh database after the change |
|---|---|---|
| `platform.plans.description` | a string in every plan saved through `plans.save`; `{}` in plans only seeded | always an object |
| `platform.trial_offers.limits` | a string in every offer saved with limits; the default object otherwise | always an object |

**How this was searched.** Every import of `connect` from migrate.ts and every call of it; in those files every `JSON.stringify`, `sql.json`, tagged statement and json cast;
every `saveState` caller; every `ctx.` use of packages/db/online and the tools files it calls. The parameters of `apply.ts` (both), `online.ts` and `databases.mjs` were also seen in a run (RUN); the rest is READ.

**What this search cannot see.** No hosted database was looked at: "holds today" is what the code writes at this commit, not what older releases or a hand-typed statement wrote.
A check for 1b on a hosted copy: `select key from platform.plans where jsonb_typeof(description) <> 'object'`, and the same for `trial_offers.limits`.
On the local test database all 278 json and jsonb columns were walked (RUN): the only strings were legitimate ones (`k1` of the totals tables of the tenant schema).

## 7. List 3: texts that are meant to be stored as a JSON string

After the change a bare text is taken as JSON text: `abc` becomes an error, `12` or `true` becomes a number or a boolean, `"abc"` stays a string.

**On the affected connections: no such place found.** The nearest ones:

| Place | Today | After the change |
|---|---|---|
| server-admin/src/procedures/setting-presets.ts:129, a preset value that may be a string | `$4::text::jsonb` with `JSON.stringify(value)`: right | the same (type 25 is not touched) |
| packages/db/src/online.ts:122, `saveState(state)`: its type allows a plain string | no step passes one | a step that passes one would get an error, or another value |
| packages/db/src/generated/apply.ts:1017, `last_error` read and written back | always an object or null | a string in that column would become an error |
| server/src/auth/adapter-functions.ts:267, 279 | always whole rows as objects; a string inside an object is not touched | the same |

Session 1b could make `saveState` refuse a bare string; nothing needs it today.

Places that do store a JSON string and are not affected, because they are on the tenant pool or `withConn` and already pass `JSON.stringify(value)`:
settings-module/store.ts:173, 183; records/src/store/write.ts:357, 554 and links.ts:320 (choice values and the like); write-path.ts:62 (an event payload).

**How this was searched.** From the list in section 9: every cast on a default-types connection whose passed expression is not `JSON.stringify` or `jsonText`,
followed to where the value is made. Then the 27 functions of the platform schemas that take a json argument (from the catalogue, RUN) were compared with the calls. Then the tests' run with the hook on the driver:
on default-types connections 32 different pairs of statement and parameter, and the only strings were the plans and trials texts.

**What this search cannot see.** A value typed `unknown` or `Json` that is a string only with certain data; a statement that no scanned file holds as a literal; test files
(those with a json cast at the platform database that were looked at go through `withConn`, which does not change).
The traced run was stopped early: it covered server-admin, db, sign-in, billing and some others, not everything.

## 8. What 1b should do, and in which order

1. One shared constant of the two json types (as in tenant-db.ts:210-213), used by `poolOf` and `connect` (and by the five places that repeat it today: tenant-db.ts, snapshot.ts, testing.ts twice, tools/seed/connect.mjs).
   No statement has to change: every cast in section 9 stores the same or the right value (READ, plus the experiment in section 4).
2. `$n::text::jsonb` with `JSON.stringify` stays right. The rewrite in store-conn.ts becomes unnecessary; it may stay.
3. **Order with the stored rows.** The repair of the rows (planned as migration 5984 in track TUI08; it is not in this commit) must run, or run again, after no old
   server writes any more: an old server that is still up after the migration stores a string again. Keep the tolerant readers of plans.ts and trials.ts until then.
   For the rows: `(description #>> '{}')::jsonb` where `jsonb_typeof(description) = 'string'`; the same for `limits`.
4. A check constraint `jsonb_typeof(...) = 'object'` on the two columns would have caught this; `plans.limits` has one; 39 json columns of the platform schema, these two among them, have none (RUN: catalogue). It can only be added after the rows are repaired.
5. A static check that each `postgres(` call takes the shared types or is on a short list, and one table test like section 2 for the kinds of connection.
6. The sign-in review looks at adapter-functions.ts:267, 279 and signup-code.ts:95, 100: they pass objects, which both serialisers encode in the same way. Their comments (adapter-functions.ts:240-242, platform-api.ts:391) explain the old behaviour and need new words.
7. Look at a trial with limits after the change: the limits start to hold.

The `postgres(` calls without the types, all in packages/db/src or tools:
- the two to repair: platform-api.ts:137, migrate.ts:121;
- role-safety.ts:70, snapshot-fake.ts:193, testing.ts:659;
- tools: standby/pg-local.mjs:485, standby/roles.mjs:76, kpi/experiments.mjs:786 and 981, kpi/experiments-statements.mjs:19, rehearse/hosted-restore.mjs:74, perf/lifecycle-postgres.mjs:22, perf/csv.ts:111, db/global-setup.mjs:295, db/rebuild-grown.mjs:194, backup/restore.mjs:82, backup/run.mjs:133.

Of the last two groups only the standby tools send JSON, always as `::text::json`.

## 9. All casts of a parameter to json or jsonb

How the list was made: a parser went through packages/*/src, packages/db/online, apps and tools, without tests and fixtures, and took every string or
template literal with a parameter cast to json or jsonb. Casts that are built from a list or a variable cannot be found that way; the ones known were found by hand and are marked "list" or "built".
235 rows: 225 from the parser, 10 found by hand. Right: 232. Wrong: 3, in two procedures.
A second search for a bare `$n` at a json column, operator or function found no further write.

- Paths are under packages/ unless they start with tools/. Two lines may be the same place with two parameters.
- **Proof** is for "stored as". RUN names the shape seen at the driver. A parameter through `::text::jsonb` has the type text, so the hook could not see it: those are READ for what is passed, and RUN only for what the form does (section 2).
- What this list cannot see: a cast built in a way nobody thought of, and SQL outside these folders.

#### Platform pool, `authDb('admin')` or `platformApi()` (default types): 45

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| db/src/platform-api.ts:395 | `$${n}::text::jsonb` | (`textArray(n)`) jsonText(list), at 695, 719, 721, 736 | right | READ |
| db/src/platform-api.ts:766 | `$2::text::jsonb` | `jsonText(branding)` | right | READ |
| db/src/platform-api.ts:772 | `$1::text::jsonb` | `jsonText(batch)` | right | READ |
| db/src/platform-api.ts:878 | `$3::text::jsonb` | `jsonText(emailDomainPatch(patch))` | right | READ |
| db/src/platform-api.ts:949 | `$2::text::jsonb` | `jsonText(items.map(moveReportJson))` | right | READ |
| db/src/platform-api.ts:1023 | `$4::text::jsonb` | `jsonText(box)` | right | READ |
| db/src/platform-api.ts:1230 | `$2::text::jsonb` | `jsonText(batch)` | right | READ |
| server-admin/src/audit.ts:130 | `$5::text::jsonb` | `storableJson( JSON.stringify({ input: entry.input, requestId: entry.requestId, ...ent…` | right | READ |
| server-admin/src/config/change-sets.ts:173 | `$3::text::jsonb` | `JSON.stringify(parsed)` | right | RUN, read back |
| server-admin/src/experiments/store.ts:97 | `$4::text::jsonb` | `JSON.stringify(event.detail)` | right | READ |
| server-admin/src/fleet/alerts.ts:354 | `$8::text::jsonb` | `JSON.stringify(c.params)` | right | READ |
| server-admin/src/fleet/health.ts:115 | `$1::text::jsonb` | `JSON.stringify(out)` | right | READ |
| server-admin/src/fleet/isolation.ts:131 | `$5::text::jsonb` | `JSON.stringify(databases)` | right | READ |
| server-admin/src/fleet/rollouts/plan.ts:307 | `$4::text::jsonb` | `JSON.stringify(selector)` | right | READ |
| server-admin/src/fleet/rollouts/plan.ts:510 | `$4::text::jsonb` | `JSON.stringify(rows)` | right | READ |
| server-admin/src/fleet/rollouts/waves.ts:361 | `$5::text::jsonb` | `JSON.stringify(patch)` | right | READ |
| server-admin/src/fleet/rollouts/waves.ts:373 | `$5::text::jsonb` | `JSON.stringify(patch)` | right | READ |
| server-admin/src/lifecycle/archive.ts:340 | `$4::text::jsonb` | `JSON.stringify(c)` | right | READ |
| server-admin/src/lifecycle/archive.ts:340 | `$5::text::jsonb` | `JSON.stringify(counted)` | right | READ |
| server-admin/src/lifecycle/archive.ts:466 | `$5::text::jsonb` | `JSON.stringify(counted)` | right | READ |
| server-admin/src/lifecycle/archive.ts:487 | `$4::text::jsonb` | `JSON.stringify(c)` | right | READ |
| server-admin/src/lifecycle/archive.ts:488 | `$5::text::jsonb` | `JSON.stringify(counted)` | right | READ |
| server-admin/src/lifecycle/delete.ts:730 | `$6::text::jsonb` | `JSON.stringify(c.rows)` | right | READ |
| server-admin/src/lifecycle/delete.ts:731 | `$8::text::jsonb` | `JSON.stringify( c.retained.map((f) => ({ key: f.key, rows: f.rows, bytes: f.bytes, sh…` | right | READ |
| server-admin/src/lifecycle/delete.ts:731 | `$9::text::jsonb` | `JSON.stringify(stripe)` | right | READ |
| server-admin/src/lifecycle/delete.ts:770 | `$2::text::jsonb` | `JSON.stringify(result)` | right | READ |
| server-admin/src/lifecycle/delete.ts:770 | `$3::text::jsonb` | `JSON.stringify({ ...progressOf(c), phase: 'done' })` | right | READ |
| server-admin/src/lifecycle/tick.ts:326 | `$3::text::jsonb` | `JSON.stringify(cursor)` | right | READ |
| server-admin/src/lifecycle/tick.ts:326 | `$4::text::jsonb` | `JSON.stringify(progress)` | right | READ |
| server-admin/src/lifecycle/tick.ts:376 | `$3::text::jsonb` | `JSON.stringify(answer.done)` | right | READ |
| server-admin/src/playbooks/store.ts:147 | `$2::text::jsonb` | `JSON.stringify(input.brief)` | right | READ |
| server-admin/src/playbooks/store.ts:175 | `$2::text::jsonb` | `JSON.stringify(document)` | right | READ |
| server-admin/src/playbooks/store.ts:175 | `$3::text::jsonb` | `JSON.stringify(sources)` | right | READ |
| server-admin/src/playbooks/store.ts:338 | `$6::text::jsonb` | `JSON.stringify(result.document)` | right | READ |
| server-admin/src/playbooks/store.ts:338 | `$7::text::jsonb` | `JSON.stringify(result.sources)` | right | READ |
| server-admin/src/procedures/plans.ts:204 | `$3::jsonb` | `JSON.stringify(description)` | **a STRING: wrong** | RUN (STRING) |
| server-admin/src/procedures/setting-presets.ts:129 | `$4::text::jsonb` | `JSON.stringify(checked.value)` | right | READ |
| server-admin/src/procedures/trials.ts:223 | list `$n::jsonb` | `JSON.stringify(input.limits)`, made at 219 | **a STRING: wrong** | RUN (STRING) |
| server-admin/src/procedures/trials.ts:232 | `$8::jsonb` | `input.limits === undefined ? null : JSON.stringify(input.limits)` | **a STRING: wrong** | READ (the run sent only null) |
| server-admin/src/restore/engine.ts:454 | `$7::text::jsonb` | `JSON.stringify(options)` | right | READ |
| server-admin/src/restore/engine.ts:710 | `$4::text::jsonb` | `JSON.stringify(r.phaseCursor)` | right | READ |
| server-admin/src/restore/engine.ts:710 | `$5::text::jsonb` | `JSON.stringify(r.report)` | right | READ |
| server-admin/src/restore/engine.ts:711 | `$7::text::jsonb` | `JSON.stringify(r.sourceRef)` | right | READ |
| server-admin/src/restore/engine.ts:1068 | `$3::text::jsonb` | `JSON.stringify(cursor)` | right | READ |
| tools/staff/owner.mjs:212 | `$3::text::jsonb` | `JSON.stringify({ another: args.another })` | right | READ |

#### Platform pool, `authDb()` as the client role: sign-in and billing (default types): 6

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| server/src/auth/adapter-functions.ts:267 | list `$n::jsonb` | `jsonOf(row)`, `jsonOf(patch)`, `jsonOf(set)` from 472, 482, 605, 623: objects | right | RUN (object) |
| server/src/auth/adapter-functions.ts:279 | list `$n::jsonb` | the same objects (one-value functions) | right | READ |
| server/src/auth/signup-code.ts:95 | `$1::jsonb` | `row` | right | READ |
| server/src/auth/signup-code.ts:100 | `$2::jsonb` | `{ ...patch, updated_at: new Date().toISOString() }` | right | READ |
| server/src/billing/store.ts:116 | `$1::jsonb` | `subscriptionRow(tenantId, planKey, fields)` | right | RUN (object) |
| server/src/billing/store.ts:137 | `$1::jsonb` | `subscriptionRow(tenantId, planKey, fields)` | right | RUN (object) |

#### Platform pool through `storeConn` (cast rewritten to `$n::text::jsonb`): 4

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| server-admin/src/config/change-sets.ts:405 | `$6::jsonb` | `run.issues == null ? null : JSON.stringify(run.issues)` | right | RUN, read back |
| server-admin/src/config/template-store.ts:87 | `$5::jsonb` | `JSON.stringify(detail)` | right | RUN, read back |
| server-admin/src/config/template-store.ts:243 | `$3::jsonb` | `text = JSON.stringify(doc)` | right | RUN, read back |
| server-admin/src/config/template-store.ts:250 | `$3::jsonb` | `text = JSON.stringify(doc)` | right | RUN, read back |

#### Migration connection, `connect` of migrate.ts (default types): 6

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| db/src/generated/apply.ts:793 | `$2::jsonb` | `{ code: 'index_failed', fieldId }` | right | RUN (object) |
| db/src/generated/apply.ts:1017 | `$5::jsonb` | `(error ?? now.lastError) as postgres.JSONValue` | right | RUN (null, object) |
| db/src/online.ts:122 | `$2::jsonb` | `sql.json(state)` | right | RUN (object) |
| tools/db/databases.mjs:342 | built `$n::jsonb` | `args.providerRef`, an object, parsed at 171 | right | RUN (object) |
| tools/perf/fleet-seed.ts:327 | `$2::text::jsonb` | `JSON.stringify(pin ? [pin] : [])` | right | READ |
| tools/perf/seed.ts:543 | `$2::text::jsonb` | `JSON.stringify(state)` | right | READ |

#### Tenant pool: `getTenantDb`, `commitChange`, `openTenantPool` (types replaced): 158

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| config/src/server/convert.ts:146 | `$2::jsonb` | `JSON.stringify(rows.slice(i, i + CHUNK))` | right | READ |
| config/src/server/convert.ts:185 | `$2::jsonb` | `MARKER = JSON.stringify(ROWS_MARKER)` | right | READ |
| config/src/server/convert.ts:293 | `$3::jsonb` | `JSON.stringify(rows.slice(i, i + CHUNK))` | right | RUN (array) |
| config/src/server/convert.ts:330 | `$2::jsonb` | `MARKER = JSON.stringify(ROWS_MARKER)` | right | READ |
| config/src/server/convert.ts:427 | `$3::jsonb` | `JSON.stringify(publishedDoc)` | right | READ |
| config/src/server/convert.ts:447 | `$3::jsonb` | `draft === null ? null : JSON.stringify(draft)` | right | READ |
| config/src/server/convert.ts:759 | `$3::jsonb` | `MARKER = JSON.stringify(ROWS_MARKER)` | right | READ |
| config/src/server/convert.ts:796 | `$3::jsonb` | `JSON.stringify(rows.slice(i, i + CHUNK))` | right | RUN (array) |
| config/src/server/object-store.ts:307 | `$3::jsonb` | `MARKER` | right | RUN (object) |
| config/src/server/object-store.ts:307 | `$4::jsonb` | `JSON.stringify(pins)` | right | RUN (array) |
| config/src/server/object-store.ts:338 | `$4::jsonb` | `JSON.stringify(rows)` | right | RUN (array) |
| config/src/server/object-store.ts:370 | `$2::jsonb` | `JSON.stringify(deletes)` | right | READ |
| config/src/server/object-store.ts:378 | `$3::jsonb` | `JSON.stringify(upserts)` | right | RUN (array) |
| config/src/server/object-store.ts:414 | `$3::jsonb` | `MARKER` | right | RUN (object) |
| config/src/server/object-store.ts:415 | `$4::jsonb` | `JSON.stringify(to.pins)` | right | RUN (array) |
| config/src/server/object-store.ts:475 | `$2::jsonb` | `MARKER` | right | RUN (object) |
| config/src/server/object-store.ts:475 | `$3::jsonb` | `JSON.stringify(next.pins)` | right | RUN (array) |
| config/src/server/tenant-store.ts:364 | `$3::jsonb` | `JSON.stringify(doc)` | right | RUN (object) |
| config/src/server/tenant-store.ts:364 | `$4::jsonb` | `JSON.stringify(pins)` | right | RUN (array) |
| config/src/server/tenant-store.ts:388 | `$2::jsonb` | `JSON.stringify(rebased)` | right | RUN (object) |
| config/src/server/tenant-store.ts:389 | `$3::jsonb` | `JSON.stringify(to.pins)` | right | RUN (array) |
| config/src/server/tenant-store.ts:445 | `$1::jsonb` | `JSON.stringify(next.doc)` | right | RUN (object) |
| config/src/server/tenant-store.ts:445 | `$2::jsonb` | `JSON.stringify(next.pins)` | right | RUN (array) |
| config/src/server/version-doc.ts:138 | `$3::jsonb` | `JSON.stringify(ROWS_MARKER)` | right | RUN (object) |
| db/src/command-log.ts:103 | `$3::jsonb` | `JSON.stringify(ids)` | right | RUN (object) |
| db/src/isolation-probe.ts:92 | `$1::json` | `JSON.stringify(schemas)` | right | RUN (array) |
| db/src/isolation-probe.ts:118 | `$1::json` | `JSON.stringify(roleNames)` | right | RUN (array) |
| db/src/logs.ts:324 | `$2::jsonb` | `JSON.stringify(ids)` | right | RUN (array) |
| db/src/records-split.ts:215 | `$${n}::jsonb` | `param = JSON.stringify(ids)` | right | READ |
| db/src/records-split.ts:267 | `$2::jsonb` | `JSON.stringify(remove)` | right | RUN (array) |
| db/src/records-split.ts:272 | `$2::jsonb` | `JSON.stringify(fill)` | right | RUN (array) |
| db/src/restore.ts:46 | `$6::text::jsonb` | `rowsJson`, JSON text, checked at 42 | right | READ |
| db/src/restore.ts:74 | `$4::text::jsonb` | `the merged tables as JSON text (documented at 66-72)` | right | READ |
| db/src/write-path.ts:53 | `$8::jsonb` | `jsonText(audit detail)` | right | RUN (object) |
| db/src/write-path.ts:62 | `$4::jsonb` | `jsonText(event.payload)` | right | RUN (object, JSON null, true or a number, array) |
| db/src/write-path.ts:267 | `$2::jsonb` | `JSON.stringify(rows)` | right | RUN (array) |
| db/src/write-path.ts:333 | `$3::jsonb` | `subscriberList(...)`: JSON text or null | right | RUN (array) |
| permissions/src/server/org.ts:387 | `$6::jsonb` | `JSON.stringify(input.name)` | right | RUN (object) |
| permissions/src/server/org.ts:405 | `$6::jsonb` | `JSON.stringify(input.name)` | right | RUN (object) |
| permissions/src/server/org.ts:889 | `$4::jsonb` | `JSON.stringify(input.name)` | right | READ |
| permissions/src/server/org.ts:898 | `$4::jsonb` | `JSON.stringify(input.name)` | right | RUN (object) |
| records/src/store/computed.ts:870 | `$1::jsonb` | `JSON.stringify(elements)` | right | RUN (array) |
| records/src/store/get.ts:337 | `$2::jsonb` | `JSON.stringify(wanted)` | right | RUN (array) |
| records/src/store/history.ts:68 | `$6::jsonb` | `JSON.stringify(row.changes)` | right | RUN (object) |
| records/src/store/history.ts:68 | `$8::jsonb` | `row.cause ? JSON.stringify(row.cause) : null` | right | RUN (null) |
| records/src/store/history.ts:206 | `$2::jsonb` | `JSON.stringify(asked)` | right | READ |
| records/src/store/index-plan.ts:562 | built `$n::jsonb` | `JSON.stringify(step.values ?? [])`, from 630 | right | READ |
| records/src/store/labels.ts:37 | `$2::jsonb` | `JSON.stringify(wanted)` | right | RUN (array) |
| records/src/store/links.ts:63 | `$4::jsonb` | `ids = JSON.stringify(…)` | right | READ |
| records/src/store/links.ts:70 | `$5::jsonb` | `ids = JSON.stringify(…)` | right | READ |
| records/src/store/links.ts:120 | `$3::jsonb` | `JSON.stringify(fields)` | right | READ |
| records/src/store/links.ts:267 | `$5::jsonb` | `fieldList(…) = JSON.stringify(ids)` | right | READ |
| records/src/store/links.ts:320 | built `$n::jsonb` | `JSON.stringify(value)` or null | right | READ |
| records/src/store/links.ts:327 | `$${params.length}::jsonb` | `JSON.stringify(json)` | right | READ |
| records/src/store/links.ts:436 | `$5::jsonb` | `fieldList(…) = JSON.stringify(ids)` | right | READ |
| records/src/store/links.ts:503 | `$5::jsonb` | `fieldList(…) = JSON.stringify(ids)` | right | READ |
| records/src/store/links.ts:599 | `$4::jsonb` | `fieldList(…) = JSON.stringify(ids)` | right | RUN (array) |
| records/src/store/list.ts:164 | `$${params.length}::jsonb` | `JSON.stringify(position)` | right | READ |
| records/src/store/numbering.ts:426 | `$${params.length}::jsonb` | `JSON.stringify(json)` | right | READ |
| records/src/store/search.ts:122 | `$3::jsonb` | `JSON.stringify(put)` | right | RUN (array) |
| records/src/store/totals-sql.ts:59 | `$${param}::jsonb` | `positions = JSON.stringify(position)` | right | READ |
| records/src/store/unique.ts:189 | `$3::jsonb` | `JSON.stringify(changed.map((f) => f.id))` | right | READ |
| records/src/store/unique.ts:340 | `$2::jsonb` | `JSON.stringify(plan.stopped)` | right | READ |
| records/src/store/unique.ts:474 | `$5::jsonb` | `JSON.stringify(sample)` | right | READ |
| records/src/store/write.ts:351 | `$5::jsonb` | `JSON.stringify(json)` | right | READ |
| records/src/store/write.ts:357 | built `$n::<cast>` | `JSON.stringify(value)` or null, from 136 | right | READ |
| records/src/store/write.ts:362 | `$${params.length}::jsonb` | `JSON.stringify(long)` | right | READ |
| records/src/store/write.ts:554 | built `$n::<cast>` | `JSON.stringify(value)` or null, from 136 | right | READ |
| records/src/store/write.ts:562 | `$${params.length}::jsonb` | `JSON.stringify(moved)` | right | READ |
| records/src/store/write.ts:565 | $${params.length + 1}::jsonb | `JSON.stringify(cleared)` | right | READ |
| records/src/store/write.ts:569 | `$${params.length}::jsonb` | `JSON.stringify(long)` | right | READ |
| records/src/store/write.ts:573 | `$${params.length}::jsonb` | `JSON.stringify(json)` | right | READ |
| server-admin/src/experiments/steps/mend-index.ts:37 | `$2::text::jsonb` | `JSON.stringify(rows)` | right | READ |
| server-admin/src/restore/swap.ts:138 | `$2::jsonb` | `JSON.stringify([RESTORED_ERROR])` | right | RUN (array) |
| server/src/activity/log.ts:119 | `$1::jsonb` | `JSON.stringify(data)` | right | RUN (object) |
| server/src/activity/log.ts:127 | `$7::jsonb` | `JSON.stringify(data)` | right | READ |
| server/src/ai/conversations.ts:764 | `$5::jsonb` | `JSON.stringify([{ kind: 'text', text: exchange.text }])` | right | READ |
| server/src/ai/conversations.ts:777 | `$5::jsonb` | `JSON.stringify(answer.parts)` | right | READ |
| server/src/ai/conversations.ts:777 | `$7::jsonb` | `JSON.stringify(answer.grounds)` | right | READ |
| server/src/ai/proposals.ts:84 | `$10::jsonb` | `JSON.stringify(action.values)` or null | right | READ |
| server/src/ai/proposals.ts:169 | `$3::jsonb` | `JSON.stringify([...new Set(ids)])` | right | READ |
| server/src/ai/proposals.ts:274 | `$2::jsonb` | `JSON.stringify(starts)` | right | READ |
| server/src/ai/proposals.ts:364 | `$3::jsonb` | `result ? JSON.stringify(result) : null` | right | READ |
| server/src/assistant/files/store.ts:279 | `$7::jsonb` | `reading.lines && JSON.stringify(reading.lines)` | right | READ |
| server/src/assistant/files/store.ts:279 | `$8::jsonb` | `JSON.stringify(reading.notices)` | right | READ |
| server/src/binding/by-keys.ts:317 | `$2::jsonb` | `JSON.stringify(bindings)` | right | RUN (object) |
| server/src/comments/store.ts:325 | `$4::jsonb` | `JSON.stringify([...kinds.keys()])` | right | READ |
| server/src/comments/store.ts:540 | `$8::jsonb` | `JSON.stringify(checked.mentions)` | right | READ |
| server/src/comments/store.ts:615 | `$4::jsonb` | `JSON.stringify(checked.mentions)` | right | READ |
| server/src/connectors/oauth/store.ts:231 | `$2::jsonb` | `JSON.stringify(box)` | right | RUN (object) |
| server/src/connectors/store.ts:428 | `$7::jsonb` | `JSON.stringify(input.settings)` | right | RUN (object) |
| server/src/connectors/store.ts:428 | `$8::jsonb` | `box === null ? null : JSON.stringify(box)` | right | RUN (null, object) |
| server/src/connectors/store.ts:598 | `$3::jsonb` | `JSON.stringify(settings)` | right | RUN (object) |
| server/src/connectors/store.ts:598 | `$5::jsonb` | `box === null ? null : JSON.stringify(box)` | right | RUN (object, null) |
| server/src/experiments/tenant-store.ts:101 | `$5::text::jsonb` | `JSON.stringify(event.detail)` | right | READ |
| server/src/experiments/tenant-units.ts:89 | `$3::text::jsonb` | `JSON.stringify(writing)` | right | READ |
| server/src/import-schedules/store.ts:208 | `$7::jsonb` | `JSON.stringify(d.input)` | right | READ |
| server/src/import-schedules/store.ts:208 | `$8::jsonb` | `JSON.stringify(d.rows)` | right | READ |
| server/src/import-schedules/store.ts:208 | `$9::jsonb` | `JSON.stringify(d.mapping)` | right | READ |
| server/src/import-schedules/store.ts:209 | `$12::jsonb` | `JSON.stringify(d.schedule)` | right | READ |
| server/src/imports/start.ts:113 | `$5::jsonb` | `JSON.stringify(p.header)` | right | RUN (array) |
| server/src/imports/start.ts:131 | `$5::jsonb` | `JSON.stringify(lines.slice(first, first + IMPORT_CHUNK_ROWS))` | right | RUN (array) |
| server/src/inbox/channels/store.ts:856 | `$5::jsonb` | `JSON.stringify(settings)` | right | READ |
| server/src/inbox/channels/store.ts:856 | `$6::jsonb` | `box === null ? null : JSON.stringify(box)` | right | READ |
| server/src/inbox/channels/store.ts:926 | `$7::jsonb` | `JSON.stringify(settings)` | right | READ |
| server/src/inbox/channels/store.ts:926 | `$8::jsonb` | `box === null ? null : JSON.stringify(box)` | right | READ |
| server/src/inbox/channels/store.ts:1403 | `$5::jsonb` | `JSON.stringify(settings)` | right | READ |
| server/src/inbox/channels/store.ts:1403 | `$6::jsonb` | `box === null ? null : JSON.stringify(box)` | right | READ |
| server/src/inbox/email/poll.ts:951 | `$6::jsonb` | `JSON.stringify((channel.settings as { imap?: unknown }).imap ?? null)` | right | READ |
| server/src/inbox/outbound.ts:307 | `$1::jsonb` | `JSON.stringify(draft)` | right | READ |
| server/src/inbox/outbound.ts:348 | `$8::jsonb` | `draft === undefined ? null : JSON.stringify(draft)` | right | READ |
| server/src/inbox/stage.ts:124 | `$8::jsonb` | `JSON.stringify(inbound)` | right | READ |
| server/src/inbox/whatsapp/templates.ts:489 | `$7::jsonb` | `JSON.stringify(t.components)` | right | READ |
| server/src/inbox/widget/connection.ts:196 | `$3::jsonb` | `JSON.stringify(box)` | right | READ |
| server/src/inbox/widget/service.ts:458 | `$7::jsonb` | `JSON.stringify(profile)` | right | READ |
| server/src/jobs/records-import.ts:323 | `$4::jsonb` | `JSON.stringify(kept)` | right | RUN (array) |
| server/src/jobs/records-import.ts:543 | `$7::jsonb` | `JSON.stringify(errors)` | right | RUN (array) |
| server/src/jobs/records-import.ts:566 | `$5::jsonb` | `JSON.stringify(errors)` | right | RUN (array) |
| server/src/knowledge/playbooks.ts:162 | `$3::text::jsonb` | `JSON.stringify(parsed.content)` | right | READ |
| server/src/money/entities.ts:398 | built `$n::jsonb` | `JSON.stringify(value)` | right | READ |
| server/src/money/entities.ts:474 | `$9::jsonb` | `JSON.stringify(v.address)` | right | READ |
| server/src/notifications/notify.ts:118 | `$1::jsonb` | `JSON.stringify(subject)` | right | RUN (object) |
| server/src/notifications/notify.ts:169 | `$6::jsonb` | `JSON.stringify(n.subject ?? {})` | right | RUN (object) |
| server/src/notifications/notify.ts:169 | `$7::jsonb` | `n.text === undefined ? null : JSON.stringify(n.text)` | right | RUN (null) |
| server/src/offline/settings.ts:378 | `$3::jsonb` | `after.filter === null ? null : JSON.stringify(after.filter)` | right | READ |
| server/src/packs/apply.ts:225 | `$5::jsonb` | `JSON.stringify(Object.fromEntries(parts))` | right | READ |
| server/src/print/outputs.ts:157 | `$11::text::jsonb` | `JSON.stringify(input.vars ?? {})` | right | READ |
| server/src/print/outputs.ts:157 | `$13::text::jsonb` | `JSON.stringify(input.notices ?? [])` | right | READ |
| server/src/print/outputs.ts:268 | `$7::text::jsonb` | `input.notices === undefined ? null : JSON.stringify(input.notices)` | right | READ |
| server/src/procedures/inbox.ts:241 | `$2::jsonb` | `JSON.stringify(settings)` | right | READ |
| server/src/procedures/portal-settings.ts:89 | `$3::jsonb` | `JSON.stringify(input.title)` or null | right | READ |
| server/src/procedures/portal-settings.ts:96 | `$3::jsonb` | `JSON.stringify(input.title)` or null | right | READ |
| server/src/procedures/reports.ts:151 | `$1::jsonb` | `JSON.stringify(vars)` | right | RUN (object) |
| server/src/procedures/search.ts:57 | `$3::jsonb` | `input.typeIds === undefined ? null : JSON.stringify(wanted)` | right | RUN (null) |
| server/src/procedures/search.ts:58 | `$3::jsonb` | `input.typeIds === undefined ? null : JSON.stringify(wanted)` | right | RUN (null) |
| server/src/schedule/calendars/sync.ts:225 | `$4::jsonb` | `JSON.stringify(spans…)` | right | READ |
| server/src/schedule/calendly.ts:349 | `$5::jsonb` | `JSON.stringify(signingBox)` | right | READ |
| server/src/schedule/settings.ts:109 | `$2::jsonb` | `JSON.stringify(next)` | right | READ |
| server/src/settings-module/store.ts:173 | `$4::jsonb` | `text = JSON.stringify(value)` | right | READ |
| server/src/settings-module/store.ts:183 | `$4::jsonb` | `text = JSON.stringify(value)` | right | READ |
| server/src/sso/connections.ts:495 | `$7::jsonb` | `JSON.stringify(box)` or null | right | RUN (null, object) |
| server/src/sso/connections.ts:496 | `$11::jsonb` | `JSON.stringify(wanted.claimMap)` | right | RUN (object) |
| server/src/sso/connections.ts:507 | `$7::jsonb` | `JSON.stringify(box)` or null | right | RUN (object, null) |
| server/src/sso/connections.ts:508 | `$11::jsonb` | `JSON.stringify(wanted.claimMap)` | right | RUN (object) |
| server/src/webhooks/store.ts:257 | `$9::jsonb` | `JSON.stringify(box)` | right | READ |
| server/src/webhooks/store.ts:399 | `$3::jsonb` | `JSON.stringify(box)` | right | READ |
| server/src/workflows/advance.ts:235 | `$3::jsonb` | `JSON.stringify(added)` | right | READ |
| server/src/workflows/advance.ts:258 | `$3::jsonb` | `JSON.stringify(output)` | right | READ |
| server/src/workflows/advance.ts:271 | `$3::jsonb` | `JSON.stringify(vars)` | right | READ |
| server/src/workflows/advance.ts:280 | `$3::jsonb` | `JSON.stringify(vars)` | right | READ |
| server/src/workflows/hooks.ts:102 | `$4::jsonb` | `JSON.stringify(box)` | right | READ |
| server/src/workflows/hooks.ts:137 | `$3::jsonb` | `JSON.stringify(box)` | right | READ |
| server/src/workflows/runs.ts:288 | `$17::jsonb` | `JSON.stringify(trigger.input)` or null | right | READ |
| server/src/workflows/runs.ts:292 | `$4::jsonb` | `canonicalJson(body)` | right | READ |
| server/src/workflows/schedules.ts:139 | `$4::jsonb` | `spec = canonicalJson(w.trigger)` | right | READ |
| server/src/workflows/steps/approval.ts:63 | `$8::jsonb` | `JSON.stringify(step.title)` | right | READ |
| tools/records/backfill-links.ts:106 | `$2::jsonb` | `JSON.stringify(ids)` | right | READ |
| tools/records/backfill-links.ts:121 | `$2::jsonb` | `JSON.stringify(wanted)` | right | READ |

#### `withConn` of testing.ts, tools and test helpers only (types replaced): 7

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| db/src/testing.ts:106 | `$2::jsonb` | `JSON.stringify({ [feature]: true })` | right | RUN (object) |
| db/src/testing.ts:108 | `$2::jsonb` | `JSON.stringify({ [feature]: true })` | right | RUN (object) |
| records/src/testing.ts:140 | built `$n::jsonb` | `json(value), JSON text` | right | READ |
| tools/kpi/experiments-child.ts:488 | `$1::text::jsonb` | `JSON.stringify(rows)` | right | READ |
| tools/kpi/experiments-child.ts:502 | `$1::text::jsonb` | `JSON.stringify(rows.map((row) => ({ ...row, tenant_id: tenantId })))` | right | READ |
| tools/kpi/limits-child.ts:78 | `$2::jsonb` | `JSON.stringify(limits)` | right | RUN (object) |
| tools/kpi/limits-child.ts:79 | `$2::jsonb` | `JSON.stringify(limits)` | right | RUN (object) |

#### The standby tools' own client, tools/standby/roles.mjs:76 (default types): 9

| Place | Cast | Passed | Stored as | Proof |
|---|---|---|---|---|
| tools/standby/seeds.mjs:259 | `${JSON.stringify(names)}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/seeds.mjs:291 | `${parameter}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/seeds.mjs:324 | `$1::text::json` | JSON text of the page | right | READ |
| tools/standby/setup.mjs:271 | `${JSON.stringify(tables)}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/setup.mjs:284 | `${JSON.stringify(STANDBY_EMPTIED)}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/sync.mjs:69 | `${JSON.stringify(tables)}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/sync.mjs:168 | `${JSON.stringify(parents)}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/tables.mjs:108 | `${textArray(tables)}::text::json` | the expression in the cast, JSON text | right | READ |
| tools/standby/tables.mjs:166 | `${textArray(wanted)}::text::json` | the expression in the cast, JSON text | right | READ |

## Corrections from the independent review (24 December 2026)

These replace what the sections above say. No verdict changed: the wrong places are still the three of `plans.ts` and `trials.ts`.

1. Section 9 misses two builders of casts, both right: `packages/server/src/experiments/row.ts:126` (`$n::text::jsonb`; platform pool through `packages/server-admin/src/experiments/store.ts:63, 137`, tenant pool through `packages/server/src/experiments/tenant-store.ts:63, 75`) and `packages/records/src/store/rollup/answer.ts:62` (`$n::text[]::jsonb[]`, tenant pool). So the counts 235 and 232 are not complete.
2. Sections 1 and 2: an EMPTY array that is not stringified gives no error through `$n::text::jsonb`, `storeConn` or pg-boss's driver; it becomes the object `{}` without a word. No product place passes a raw array there.
3. `billing.plans` fails for workspaces that have the feature `billing.self_service` (given by override), not for every workspace. A plan saved with an empty description breaks it too. The review saw this at the real endpoint, in a scratch database: 500 with the string row, 200 after the repair statement of this document. The same statement for the `limits` of a trial was not run.
4. Section 3: with a string in `limits`, a trial also loses the offer's default caps (mail to outside addresses 0, AI tokens, storage, `rate.key`), not only the limits staff set.
5. Section 7: a string in `last_error` (`apply.ts:1017`) cannot exist; the table checks that it is an object.
6. Section 8.6: two more comments need new words with the change: `packages/server/src/experiments/row.ts:125` and `packages/server-admin/src/config/store-conn.ts:8-10`.

What the review ran on the changed connections (types added to `poolOf` and `connect`): 97 files, 2,013 tests, green. A wider run (fleet, rollouts, lifecycle, export and delete) was cut off by its time limit and is no proof. Not run: `pnpm verify`, slow tests, online steps.
