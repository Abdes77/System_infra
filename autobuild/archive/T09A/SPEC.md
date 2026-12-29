# Spec of track T09A: API keys and the public API

Part 9 of `docs/plan/BUILD_ORDER.md`, the keys and request half of work group F6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-09.md` (decisions 2.3 to 2.15, data 3.1,
server and client 4.2, isolation section 5, frozen clause section 6, interfaces 10.2 and 10.3); it
holds the exact names and this spec points at its sections. Step ids `T09AS01` to `T09AS12`.
Requirement ids `Q9.10` to `Q9.29`. Migrations: tenant `0900`, platform `0901` (repairs `0902` to
`0909`); no online step. Branch `claude/final-build-t09a`.

Words: an *API key* is a secret a tenant administrator creates so that another program can call
the platform; it acts as one role of the tenant, as a *service* (it owns no records). A *public
procedure* carries the mark `publicApi` (T09D). A *credential kind* is a kind of bearer secret the
`/api/v1` stage accepts; API keys are the first, staff scripts (T19) add the second.

## Where the track starts

Needs T02A (jobs, `defineSchedule`), T05 (`assertFreshSignIn`), T06C (`chargeRate` with the `key`
subject, `defineQuota`, `checkQuota`, `fair-use.ts`, `RATE_LIMITED`, `QUOTA_EXCEEDED`), T08C
(`buildServicePolicy`, `coverIssues` in `@erp/permissions`) and T09D (the `publicApi` mark,
`publicContract`, `pnpm api:openapi`, the feature key `api.keys`, the reference page and the menu
item "API"). Read their merged code before planning; where a name differs from the design, the code
is right and the planner maps it. The request path is `packages/server/src/app.ts` and
`middleware/rpc.ts` (T01A added `effect`, T06C the rate and quota calls); access for a member is
`withAccess` in `packages/server/src/context.ts`. From T00: `pnpm contract:record` and the record
line for the frozen clause, `node tools/checks/frozen.mjs --reviewed`, KPI commands with `--gate`,
`pnpm accept:run`.

## Requirements

- **Q9.10 Tables.** Migration `0900_api_keys.sql` (`tenant.api_keys`, design 3.1) and
  `0901_api_key_hours.sql` (`platform.api_key_hours` and the three functions of design 3.1, typed,
  extras lines). Factories, Drizzle descriptions, `deleteTenant` line. `pnpm db:migrate` passes
  twice.
- **Q9.11 The key.** `mintApiKey`, `parseApiKey`, `secretMatches` (design 4.2): format of design
  2.8, SHA-256 hex stored, constant-time compare, only the hash and `last4` kept.
- **Q9.12 The credential registry.** `defineApiCredentialKind`, `apiCredentialKinds`,
  `ApiPrincipal` (design 4.2, 10.2); `erpk1_` registered; two kinds may not share a prefix or have
  one prefix start another (start-up error).
- **Q9.13 The stage.** `publicApiStage` mounted for `/api/v1/*` (design 4.2, steps 1 to 10): no
  tenant `404`; key's tenant different from the host's `401` before any read; feature `api.keys`
  and the procedure's feature on, else `404`; locked `402`; only public procedures (a router built
  from `publicContract`), else `404`; one identical `401` body for every credential failure;
  `cache-control: private, no-store`; errors as the oRPC JSON without envelope (`errorBody`).
  The session cookie is never read; a key on `/api/rpc` gets `401`.
- **Q9.14 Acting as the role.** `withKeyAccess` (design 4.2): published configuration,
  `buildServicePolicy([role])`, the record store with actor request id `apikey:<key id>:<id>`;
  role gone `403`. `RequestContext.apiKey`. Records a key creates have no owner.
- **Q9.15 What a key may learn.** `publicApi.self` and `publicApi.schema` (design 2.13, 4.2),
  marked public, `NOT_FOUND` without a key; `serviceRecordTypes` tested against configuration.md
  §5.8's shape. `pnpm api:openapi` regenerated.
- **Q9.16 Limits and metering.** Each key request: `chargeRate` (key subject), `checkQuota`
  (`api.calls_month`, metric `api_key_calls`, `defineQuota` in this track's file, default in
  `fair-use.ts`), usage `api_key_calls`, and one `api_key_usage_add` with the caller's address
  (design 2.12, 4.2 step 10). Session requests are unchanged.
- **Q9.17 Managing keys.** `apiKeys.list`, `create`, `rename`, `revoke`, `usage` (design 4.2):
  grant `manageMembers`; fresh sign-in for `create` and `rename`; `coverIssues` empty for
  `create` (`run_as_exceeds`), `role_not_found`, `too_many_keys` (`api.keys_max`, default 10),
  `key_taken`; the key returned only by `create`; audit actions and events of design 4.2.
- **Q9.18 The hourly summary.** Job `apiKeys.audit` (design 4.2): one audit row per key and finished
  hour with calls, errors and addresses, `audited_until` moved, platform rows older than 100 days
  pruned; repeat-safe; `again` when more remains. Its K1 case `tenant job apiKeys.audit`.
- **Q9.19 Frozen clause.** tenancy.md new §6.4 (design section 6) with its record line, the
  manifest updated, independent review.
- **Q9.20 Isolation and permissions.** K1 counts `api_keys` and every new procedure; the T09A cases
  1 to 10 of design section 5 pass (KC1); `packages/server/test/api-keys/matrix.test.ts` is in
  `tools/kpi/k2.mjs` and passes (KC3 for keys); KC2 holds.
- **Q9.21 The API page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `/settings/api` (design 4.2): list, create with the fresh sign-in prompt,
  the key shown once with copy and warning, revoke with confirmation, usage drawer, link to the
  reference; T09D's settings menu item "API" now opens this page. Catalog namespace `api`;
  `start`/`end`; lazy; accessible.
- **Q9.22 Staff usage.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The staff tenant usage view shows `api_key_calls` (design 4.2).
- **Q9.23 Speed.** KC9: a key request adds at most 15 ms at p95 over the same session request.
- **Q9.24 Documents.** Added lines only: `docs/ARCHITECTURE.md` sections 4 and 10 (`/api/v1`, the
  stage, keys, the registry), `docs/HOWTO.md` ("Add a credential kind"), `docs/API.md`
  (authentication, the key format, `publicApi.*`), `docs/RUNBOOK.md` (a leaked key: revoke, read
  the hourly summary), `docs/THREAT_MODEL.md` (a leaked API key), `docs/DECISIONS.md` (the record
  line).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table, every new procedure, the job; cases 1 to 10 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the key matrix file included | `pnpm kpi:k2 --gate` |
| K4 failed requests during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KC1 key attack cases refused | 100 % | `pnpm test packages/server/test/api-keys/attacks.test.ts` |
| KC2 planted key found outside its one answer | 0 | `pnpm test packages/server/test/api-keys/leak.test.ts` |
| KC3 (keys) hidden field in a key's answer | 0 over the matrix fixture | `pnpm test packages/server/test/api-keys/matrix.test.ts` |
| KC9 extra time of a key request | p95 at most 15 ms over 500 calls | `pnpm test packages/server/test/api-keys/latency.test.ts` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical | `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch on `api.keys` for a plan or tenant. Then administrators create keys
under Settings, API (asked to sign in again when their sign-in is older than 15 minutes), give
each a role, see its use per hour, and revoke it. Programs call
`https://<workspace address>/api/v1/records/list` and the other public procedures with the key.
Keys appear in the audit log once an hour with their call counts.

## Frozen clauses changed

`docs/contracts/tenancy.md`: new §6.4 (design section 6). No frozen test file changes: the
session tests cover `/api/rpc`, which is unchanged. If a step finds a frozen test failing, it
stops and reports.

## Out of scope

- Outgoing webhooks (T09E); the script credential (T19); an `api.` host (S7).
- Making `workflows.start` public (design 2.15).
- Bulk import and export endpoints.

## Decisions taken by default

Each is decided in the design with its reason.

- `/api/v1` takes only a bearer credential, `/api/rpc` only a session (2.7).
- The key names its tenant; the host must agree; SHA-256 of a random secret (2.8).
- A key acts as its role through the service policy; no grant (2.9).
- Creating a key needs `manageMembers`, a fresh sign-in and covering the role (2.10).
- The key is read on every request, no cache (2.11).
- Per-hour use in the platform database; one audit row per key and hour (2.12).
- `publicApi.schema` in place of a public `config.resolved` (2.13).
- A registry of credential kinds for T19 (2.14).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T09AS10 | Client `/settings/api` (design 4.2): list keys, create with the fresh sign-in prompt, key shown once with copy and warning, revoke with confirmation, usage drawer, link to the reference; the settings menu item "API" opens it; staff tenant usage view shows `api_key_calls`; browser and accessibility tests | `apiKeys.list`, `apiKeys.create`, `apiKeys.rename`, `apiKeys.revoke`, `apiKeys.usage`; admin `usage.daily` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T09AS11 → T09AS10, T09AS12 → T09AS11, T09AS13 → T09AS12; removed: T09AS10.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09AS01 | Tables | build | `0900_api_keys.sql`, `0901_api_key_hours.sql`; wrappers, types, extras, factories, Drizzle, `deleteTenant` line; `packages/db/test/api-keys-tables.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q9.10 |
| T09AS02 | The key and the registry | build | `packages/server/src/api-keys/format.ts`, `credentials.ts`; `test/api-keys/format.test.ts` (round trip, every malformed form, constant-time compare). Proven by that test | opus, high | fable, high (sign-in: a new credential) | Q9.11, Q9.12 |
| T09AS03 | Acting as the role | build | `api-keys/access.ts` (`withKeyAccess`), `store.ts`, `schema.ts`; `RequestContext.apiKey`; `test/api-keys/{access,schema}.test.ts`. Proven by those tests | opus, high | fable, high (permissions) | Q9.14 |
| T09AS04 | The `/api/v1` stage | build | `api-keys/stage.ts`, its mount in `app.ts`, `errorBody` in `middleware/errors.ts`, the `@orpc/openapi` handler over `publicContract`; `test/api-keys/stage.test.ts` (every refusal of Q9.13, cookie never read, no-store); tenancy.md §6.4 with the record line and `pnpm contract:record`. Proven by that test, `node tools/checks/frozen.mjs` | opus, high | fable, high (sign-in, isolation) | Q9.13, Q9.19 |
| T09AS05 | What a key may learn | build | Contract `public-api.ts`, handlers; `pnpm api:openapi` regenerated; `test/procedures/public-api.test.ts`. Proven by that test, `pnpm check` | sonnet, high | opus, medium | Q9.15 |
| T09AS06 | Limits and metering | build | Rate, quota (`defineQuota` in `api-keys/usage.ts`, default in `fair-use.ts`), usage metric, `api_key_usage_add` in the stage; `test/api-keys/usage.test.ts`, `latency.test.ts`. Proven by those tests (KC9) | opus, high | opus, high | Q9.16, Q9.23 |
| T09AS07 | Managing keys | build | Contract `api-keys.ts`, handlers, isolation inputs; fresh sign-in and cover check; `test/procedures/api-keys.test.ts`. Proven by that test | opus, high | fable, high (permissions: delegation) | Q9.17 |
| T09AS08 | The hourly summary | build | `packages/server/src/jobs/api-keys-audit.ts`, its registration; `test/api-keys/audit.test.ts` with `runJobsUntilIdle()`. Proven by that test | sonnet, high | opus, medium | Q9.18 |
| T09AS09 | Attacks, leak and matrix | test | `test/api-keys/attacks.test.ts` (cases 1 to 10), `leak.test.ts`, `matrix.test.ts` and its line in `tools/kpi/k2.mjs`; K1 registry entries, `tenant job apiKeys.audit`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KC1, KC2, KC3 | opus, high | opus, high | Q9.20 |
| T09AS10 | Harden | harden | Every case of design section 5 for this track present and passing; `effect` set; repairs left by reviews. The review reads the stage, the key, the access and the procedures end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KC1, KC2 | opus, high | fable, high | Q9.11 to Q9.20 |
| T09AS11 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict` with KC1, KC2, KC3, KC9 added to `tools/accept/suites.json`; K3, K5, K7 read once | sonnet, medium | none | all |
| T09AS12 | Documents | docs | The added lines of Q9.24 | sonnet, medium | sonnet, medium | Q9.24 |

Order: S01, S02 (either order); S03 after S01; S04 after S02 and S03; S05 after S04; S06 after S04;
S07 after S03; S08 after S01 and S06; S09 after S05, S06, S07, S08; S10 after S09; then S11, S12.
