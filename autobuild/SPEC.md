# Spec of track T19A: script sandbox, SDK and script tables

Part 19 of `docs/plan/BUILD_ORDER.md`, the foundation of work group F18 of `docs/plan/ROADMAP.md`
(staff scripts). The design is `docs/design/part-19.md`: sections 2.4 to 2.12, 3.1, 4.1, 5, 6
(T19A row), 8 and 10. Decision record 018. Step ids `T19AS01` to `T19AS13`. Migrations
`platform/1900`, `platform/1901`, `tenant/1910` (repairs `1902` to `1909`, `1911` to `1919`); no
online step. Branch `claude/final-build-t19a`.

## Where the track starts

Main holds the MVP and track T00 (the frozen-contract guard, `--gate` on KPI commands,
`pnpm accept:run --only … --strict`). This track needs nothing else and starts today. It builds
what later tracks of part 19 use: T19B (the staff side) and T19C (runs in the tenant).

What is true in the code (read it first):

- No package runs code supplied by anyone (R48). `pnpm check` runs `no-eval` (no `eval`,
  `new Function`, or `import()` whose argument is not a string literal), `imports`
  (dependency-cruiser, `.dependency-cruiser.cjs`), `layout` (`tools/checks/layout.mjs`, the list
  of packages), `licences`, `db-access` (database drivers only in `packages/db` and `tools/`).
- The catalog (`pnpm-workspace.yaml`) pins `@swc/core` 1.16.30 and `typescript` 7.0.2 (TypeScript
  7 has no compiler library to call); `onlyBuiltDependencies` lists `esbuild`. Node is 22.
- Platform migrations are in `packages/db/migrations/platform/`, tenant ones in
  `packages/db/migrations/tenant/` (`docs/HOWTO.md`, "Add a migration"); platform functions follow
  `docs/contracts/tenancy.md` §3 (`SECURITY DEFINER`, fixed `search_path`, `p_` arguments by
  position, `EXECUTE` to `erp_client` and `erp_admin`, `platformApi()` method per function in
  `packages/db/src/platform-api.ts` and `contract.ts`). A new tenant table gets a Drizzle
  description, a row factory in `packages/db/test/tenant-rows.ts` and a line in
  `packages/db/test/client-role.extras.json`; K1's census then covers it.
- Track T08A (running, not merged) adds `@erp/egress` and the check `egress-only` with its
  allow-list `tools/checks/egress-allow.json`. If that file exists when T19AS06 runs, the adapter
  file joins it; otherwise T08A's step lists it when it merges (CHAIN rule 10).
- The preview tenant rule (`APP_ENV`, `VERCEL_ENV`, tenancy §4.2) is the model for "never in
  production".

## Requirements

- **Q19.1 The SDK types.** `packages/script-sdk` (`@erp/script-sdk`), types only in `src/index.ts`
  exactly as design 4.1 (`ScriptContext`, `ScriptMain`, `Json`, `ScriptApiError`, `SDK_VERSION =
  1`); imports no workspace package; in the layout list and the dependency rules (any package may
  import its types; nothing imports its runtime files except `@erp/script-sandbox`). Four examples
  in `packages/script-sdk/examples/` (read and summarise, create a record, call a connector, return
  rows) pass `pnpm typecheck`.
- **Q19.2 The runtime core.** `packages/script-sdk/runtime/core.mjs` (plain JavaScript),
  `runOnce(request)` as design 4.1: `fetch` limited to the origin of `apiBase` (any other URL
  throws `ScriptBlockedError` and is not sent), calls counted up to `limits.calls` (then
  `ScriptLimitError('calls')`), the SDK members sending `POST <apiBase>/<group>/<name>` with the
  bearer token, error answers turned into `ScriptApiError` with code, status and issues, console
  and `ctx.log` captured (2 kB a line, 200 lines, 16 kB, then `[log truncated]`), the script loaded
  with the literal `await import('./script.mjs')`, the output checked as JSON of at most 1 MB
  (`output_invalid`, `output_too_large`), a thrown error answered `status: 'error'` with
  `errorCode: 'script_error'` and its message cut at 500 characters. It reads no environment
  variable. `packages/script-sdk/test/runtime.test.ts` runs it under Node against a fake API server
  for each of these.
- **Q19.3 Two entries, one core.** `runtime/worker.mjs` (a Workers `fetch` handler) and
  `runtime/node.mjs` (standard input to standard output) call `runOnce` and nothing else.
  `runtimeFiles()` of `@erp/script-sdk/runtime` returns the three texts. A test runs `node.mjs` as a
  child process on each example and gets the same answer as `runOnce` in process.
- **Q19.4 The compiler.** `compileScript(source)` of `@erp/script-sandbox` with `@swc/core`
  (design 2.7): refuses with line and column `import_not_allowed` (any import but `import type …
  from '@erp/script-sdk'`), `dynamic_import` (`import(`, `require(`), `export_shape` (anything but
  one `export default` of a function or arrow function), `eval_not_allowed` (`eval`, `Function`
  called or constructed), `syntax` (swc's error), `too_large` (source over 100 kB or compiled over
  200 kB); otherwise ES2022 JavaScript and its sha256. A corpus
  `packages/script-sandbox/test/corpus/{ok,refused}/*.ts` with at least 12 refused and 6 accepted
  scripts; every refused one names its expected code in a first-line comment.
- **Q19.5 Limits, the interface, the choice of sandbox.** `DEFAULT_LIMITS`, `LIMIT_CEILINGS`,
  `FIXED_LIMITS`, `effectiveLimits` (defaults, then stored values, clamped to the ceilings; unknown
  members dropped), `ScriptSandbox`, `RunRequest`, `RunResult`, `SandboxUnavailableError`,
  `deploymentName`, exactly as design 4.1. `sandboxFromEnv()`: `SCRIPT_SANDBOX` unset gives the
  `unavailable` sandbox, whose `run` throws `SandboxUnavailableError` and whose `deploy` and
  `remove` throw it too; an unknown value is `ScriptSandboxConfigError`.
- **Q19.6 The local stand-in.** `local` (design 2.8): `deploy` writes the three runtime files and
  `script.mjs` to `SCRIPT_SANDBOX_DIR/<name>/` (idempotent; a name with other code is rewritten);
  `run` spawns `process.execPath` with the permission flag the running Node accepts (`--permission`
  or `--experimental-permission`, found from `process.allowedNodeEnvironmentFlags`),
  `--allow-fs-read=<that folder>`, `--max-old-space-size=128`, sends the request on standard input,
  kills the process at `wallMs` (`status: 'timeout'`), reads at most 1 MB from standard output
  (more: `status: 'limit'`, `errorCode: 'output_too_large'`), and maps an exit without an answer to
  `status: 'error'`, `errorCode: 'crashed'`. `cpuMs` is `null` (not measured locally). Tests: an
  endless loop ends at the wall clock; a script writing a file fails; an allocation over 128 MB
  ends with `limit` or `error`; each example's answer.
- **Q19.7 Never in production, never by accident.** `sandboxFromEnv()` throws
  `ScriptSandboxConfigError` when `SCRIPT_SANDBOX=local` and `APP_ENV` (trimmed, lower case) is
  `production` or unset, or `VERCEL_ENV` is `production`. `createLocalSandbox` is exported only
  from `@erp/script-sandbox/testing`; `sandboxFromEnv` builds the local one through an internal
  module. A new check `script-sandbox` (`tools/checks/script-sandbox.mjs`, entry in
  `tools/checks/index.json`, fixtures for `pnpm check:selftest`) fails on an import of
  `@erp/script-sandbox/testing` outside `test` folders, and on an import of `node:child_process`
  or `child_process` in `packages/*/src` and `apps/*/server` outside
  `packages/script-sandbox/src/local.ts` and the files that import it today (the step lists them
  with a reason each).
- **Q19.8 The Cloudflare adapter.** `cloudflare` (design 4.1): `deploy` (`PUT` multipart with the
  metadata part and three modules), `remove` (`DELETE`; `404` is success), `run` (`POST
  <SCRIPT_DISPATCH_URL>/run` with `x-erp-dispatch: t=<seconds>,v1=<hex HMAC-SHA256 of
  "<t>.<body>">`, timeout `wallMs + 2000`); a `5xx`, a network error or a timeout of that call
  throws `SandboxUnavailableError`; a `4xx` is `status: 'error'`, `errorCode: 'sandbox_refused'`.
  Missing variables are `ScriptSandboxConfigError` at first use. Tested against
  `packages/script-sandbox/test/fake-dispatch.ts` (records requests, checks the signature). The
  vendor's paths and part names are written from memory: the step checks Cloudflare's
  documentation if it can be reached, else keeps them, marks the file "not verified" and adds the
  line of design section 8 (item 4) to `docs/HUMAN_TODO.md`. The file uses global `fetch`: it joins
  `tools/checks/egress-allow.json` with its reason when that file exists.
- **Q19.9 The Cloudflare Worker sources.** `tools/script-sandbox/cloudflare/`: `dispatch.mjs`
  (exports pure `checkSignature(header, body, secret, now)` and the `fetch` handler of design 4.1),
  `outbound.mjs` (exports pure `allowed(url, apiHost)`: `https` and exactly that host), the two
  `wrangler.*.toml` with placeholders, `README.md` with the deployment steps. Unit tests in
  `tools/script-sandbox/test/` cover the signature (time window 300 s both ways, constant-time
  compare, a changed body) and the outbound rule (another host, `http`, a user-info trick
  `https://api.host@evil.example`, an IP literal, a port).
- **Q19.10 The tables.** `platform/1900_scripts.sql` and `tenant/1910_script_invocations.sql`
  exactly as design 3.1 (columns, checks, keys, indexes, the `script_settings` row `(1, null)`;
  `script_versions` has `member_id uuid` in place of `grant_id`, as owner, 9 December 2026: staff
  need no customer permission, so there are no access grants;
  `tenant_fn.protect('script_invocations')`); Drizzle descriptions; the row factory; the extras
  line. `pnpm db:migrate` passes twice; `pnpm check:migrations` passes; K1's census covers the
  table with no new leak.
- **Q19.11 The two platform functions.** `platform/1901_script_api.sql`: `script_run_target` and
  `scripts_of_tenant` exactly as design 3.1, with `platformApi()` methods `scriptRunTarget` and
  `scriptsOfTenant` (camelCase rows). `packages/db/test/platform-api-scripts.test.ts`: by id and by
  key; another tenant's script gives no row; the active version's members and null without one;
  `deployed_as` only with a live deployment row; `blocked` from the policy; neither returns
  `source` or `compiled` (the test compares the returned column names); `erp_client` gets `42501`
  on every new `platform.script*` table. `docs/contracts/tenancy.md` §3 gains the two rows
  (design section 6) with its `- CONTRACT` line in `docs/DECISIONS.md` and `pnpm contract:record`;
  `client-role.allow.json` changes only if it lists function grants.
- **Q19.12 Documents.** Added lines only: `docs/ARCHITECTURE.md` (sections 1, 2 and 3: the two
  packages, their rules, the tables and functions), `docs/HOWTO.md` ("Write and run a script
  locally": `SCRIPT_SANDBOX=local`, the examples), `.env.example` (the seven variables with
  comments), `docs/HUMAN_TODO.md` (design section 8, items 1 to 4), `docs/THREAT_MODEL.md` (the
  sandbox's trust zone; the stand-in is not a boundary), `THIRD_PARTY.md` only if code was copied.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KS1 compiler corpus | every refused script refused with its code, every accepted one compiled | `pnpm test packages/script-sandbox/test/compile.test.ts` |
| KS2 stand-in limits | wall clock, output size, memory, file write and the production refusal all enforced | `pnpm test packages/script-sandbox/test/local.test.ts packages/script-sandbox/test/config.test.ts` |
| K1 isolation | 0 leaks; the new table covered | `pnpm kpi:k1 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| Frozen guard | every changed frozen file recorded and reviewed | `node tools/checks/frozen.mjs --reviewed` |

## What changes for people using the app

Nothing. New empty tables on the platform and in each tenant database; no procedure, screen or
feature key.

## Frozen clauses changed

`docs/contracts/tenancy.md` §3 (two function rows); `packages/db/test/contract/client-role.allow.json`
only if it lists function grants. Each with its record line and an independent review.

## Out of scope

Staff procedures and screens (T19B); the run token, `runScript`, the workflow step, the data source
kind (T19C); deploying the Workers (the owner, `docs/HUMAN_TODO.md`); a type check at publish
(design 2.7).

## Decisions taken by default

- Cloudflare Workers for Platforms behind an adapter; unset means unavailable (2.4).
- Scripts reach only the platform's API; outside systems through connections (2.5).
- One runtime file for both sandboxes (2.6); swc for compiling (2.7).
- The stand-in is a child process, never in production (2.8).
- Wall clock 10 s by default, 15 s at most (2.9).
- Scripts on the platform, runs in the tenant (2.10, 2.11).

## Step outline

`autobuild/plan.json` and `autobuild/steps/*.md` supersede this outline and the Q texts above
where plan review rounds 1 and 2 changed them (`autobuild/PLAN_REVIEW.md`); for example step
T19AS14 was split from T19AS06.

"Fable" is the independent review of a change to tenant isolation, sign-in or permissions (`fable`
at `high`); "opus" a standard review (`opus` at `high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T19AS01 | SDK types and examples | build | `packages/script-sdk` (`package.json`, `src/index.ts`, `examples/`), layout and dependency rules. Proven by `pnpm check`, `pnpm typecheck` | sonnet, high | opus | Q19.1 |
| T19AS02 | Runtime core | build | `runtime/core.mjs`, `test/runtime.test.ts` with a fake API server. Proven by `pnpm test packages/script-sdk` | opus, high | Fable | Q19.2 |
| T19AS03 | Runtime entries | build | `runtime/worker.mjs`, `runtime/node.mjs`, `runtimeFiles()`, the child-process test. Proven by `pnpm test packages/script-sdk` | sonnet, high | opus | Q19.3 |
| T19AS04 | Compiler | build | `packages/script-sandbox` skeleton, `src/compile.ts`, the corpus and `compile.test.ts`. Proven by `pnpm test packages/script-sandbox/test/compile.test.ts`, `pnpm check:licences` | opus, high | opus | Q19.4 |
| T19AS05 | Limits and the sandbox interface | build | `src/limits.ts`, `src/types.ts`, `src/env.ts` (`sandboxFromEnv`, `unavailable`), `limits.test.ts`, `config.test.ts`. Proven by `pnpm test packages/script-sandbox` | sonnet, high | opus | Q19.5 |
| T19AS06 | Local stand-in and its guard | build | `src/local.ts`, `@erp/script-sandbox/testing`, the production refusal, `local.test.ts`, the check `script-sandbox` with fixtures. Proven by `pnpm test packages/script-sandbox`, `pnpm check`, `pnpm check:selftest` | opus, high | Fable | Q19.6, Q19.7 |
| T19AS07 | Cloudflare adapter | build | `src/cloudflare.ts`, `test/fake-dispatch.ts`, `cloudflare.test.ts`; the vendor check or the "not verified" mark and the `HUMAN_TODO` line; the egress allow-list line when the file exists. Proven by `pnpm test packages/script-sandbox`, `pnpm check` | opus, high | opus | Q19.8 |
| T19AS08 | Cloudflare Worker sources | build | `tools/script-sandbox/cloudflare/*`, `tools/script-sandbox/test/*`. Proven by `pnpm test tools/script-sandbox` | opus, medium | Fable | Q19.9 |
| T19AS09 | Script tables | build | `platform/1900_scripts.sql`, `tenant/1910_script_invocations.sql`, Drizzle, row factory, extras line. Proven by `pnpm db:migrate` (twice), `pnpm check:migrations`, `pnpm kpi:k1 --gate` | sonnet, high | opus | Q19.10 |
| T19AS10 | Platform functions | build | `platform/1901_script_api.sql`, `platformApi` methods, `platform-api-scripts.test.ts`, tenancy §3 rows, record line, `pnpm contract:record`. Proven by `pnpm test packages/db`, `node tools/checks/frozen.mjs` | opus, high | Fable | Q19.11 |
| T19AS11 | Integration | integrate | Every example compiled, deployed to the stand-in and run end to end against a fake API; repairs of what the reviews of S02, S06, S08, S10 left open. Proven by `pnpm verify` | opus, medium | opus | Q19.1 to Q19.11 |
| T19AS12 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k4 --strict`; KS1 and KS2 added to `tools/accept/suites.json` | sonnet, medium | none | all |
| T19AS13 | Documents | docs | The added lines of Q19.12 | sonnet, medium | sonnet | Q19.12 |

Order: S01; S02 after S01; S03 after S02; S04 after S01; S05 after S04; S06 after S03 and S05;
S07 after S05; S08 after S03; S09 at any time; S10 after S09; S11 after all; then S12, S13.

## Note of the plan review (17 December 2026)

The track waits for TVSP: no build step runs until TVSP is in main; then main is merged into this
branch and `pnpm install` run. T19AS01 adapts the vitest projects to the merged code.
