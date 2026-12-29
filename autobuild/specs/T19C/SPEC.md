# Spec of track T19C: scripts run in the tenant — workflow steps and data sources

Part 19 of `docs/plan/BUILD_ORDER.md`, the run side of work group F18 of `docs/plan/ROADMAP.md`
("scripts used as workflow steps and data sources"; a sandbox in a separate trust zone whose
outgoing calls pass the gate built with F8). The design is `docs/design/part-19.md`: sections 2.5,
2.9, 2.11, 2.12, 2.22 to 2.28, 3.1, 4.3, 5, 6 (T19C rows), 7 and 10. Decision records 018, 012,
025. Step ids `T19CS01` to `T19CS14`. No migration (repair numbers `1930` to `1939`); no online
step. Branch `claude/final-build-t19c`.

## Where the track starts

Needs **T19B** (published versions, `platform.script_operations`, `defineScriptOperation`, the
staff screens with "Test run"; through it T19A, T12H, T08A, T08C), **T08E** (the workflow engine:
`defineStepRunner`, `StepContext`, `workflowPublishIssues`; through it T08B `defineStepType`, T08D
the editor's step forms, T07A, T03, T02A), **T09A** (the `/api/v1` stage, `defineApiCredentialKind`,
`ApiPrincipal`, `withKeyAccess`, `RequestContext.apiKey`; through it T05, T06C, T09D) and **T09F**
(`defineDataSourceKind`, `DataSourceBody`, the data source editor, `connector_calls.source` allowing
`script`).

What is true in the code when this track starts (read it first; where a name differs, the code is
right and the planner maps it):

- `platformApi().scriptRunTarget` and `scriptsOfTenant` (T19A), `tenant.script_invocations`
  (T19A), `@erp/script-sandbox` (`sandboxFromEnv`, `effectiveLimits`, `RunResult`,
  `SandboxUnavailableError`), `@erp/script-sdk` examples.
- The `/api/v1` stage of T09A: host, credential kind by prefix, tenant runtime, public procedure,
  `verify`, `chargeRate`, `checkQuota('api.calls_month')`, `withKeyAccess` (service policy),
  `OpenAPIHandler`; it may check feature `api.keys` for every kind.
- `callConnector(db, actor, { …, source, runId })` of T08A; the gate redacts echoed secrets.
- `coverIssues(holder, role)`, `buildServicePolicy`, `readOnlyPolicy`; `canonicalJson`.
- T02A: `defineJob`, `defineSchedule`, `ctx.commit`, `again`; the K1 rule that every job has its
  isolation case `tenant job <name>`.
- T06C: `defineQuota`, `checkQuota`, `QUOTA_SITES`, `fair-use.ts`; `platform_api.usage_add`.

## Requirements

- **Q19.40 Keys and the target.** Feature key `scripts.core` (off) in
  `packages/config/src/features.ts`; limit `scripts.runsPerMinute` (60) and quota
  `scripts.runs_month` (50,000, metric `script_runs`) in `fair-use.ts` with its `QUOTA_SITES` line;
  `packages/server/src/scripts/target.ts` (`scriptTarget`, 15-second cache,
  `clearScriptTargetCache`).
- **Q19.41 The run token.** `token.ts`: `erps1_<tenant 32 hex>_<invocation 32 hex>_<secret 43
  base64url of 32 random bytes>`; `mintRunToken` returns the token and `tokenHash` (hex sha256 of
  the secret); `parseRunToken` accepts exactly that pattern and rebuilds the UUIDs. Tests for every
  malformed shape.
- **Q19.42 The credential kind.** `credential.ts` registers `erps1_` with T09A's registry (design
  2.25): `verify` refuses (`null`, so `401`) a tenant part other than the host's, an unknown run, a
  run not `running`, an expired token, a hash mismatch (constant-time compare), a killed script, a
  blocked tenant. The principal: `kind 'script'`, `id` the script id, `roleId` the declared role,
  `rate` by script id, `meter: 'script_api_calls'`, request ids `script:<invocation id>:<new id>`,
  `readOnly` from the run, `feature: 'scripts.core'`, `quota: null`. If T09A's kind or principal
  lacks `feature`, `quota` or `readOnly`, this track adds them as optional members with T09A's
  behaviour as the default (one line each in the stage), and a read-only principal gets
  `readOnlyPolicy` and `FORBIDDEN` (`script_read_only`) on every procedure whose effect is
  `change`. `docs/contracts/tenancy.md` gains §6.5 (design section 6) with its record line.
- **Q19.43 `runScript`.** `run.ts` exactly in the order of design 4.3, with the refusals
  `feature_off`, `script_missing`, `script_killed`, `scripts_blocked`, `role_gone`, `role_changed`,
  `script_exceeds_principal`, `rate_limited` (transient), `limit_runs`, `input_too_large`, and the
  run results `timeout`, `limit`, `script_error`, `output_invalid`, `sandbox_unavailable`
  (transient). It opens no transaction while the sandbox runs. `apiBase` is
  `https://<tenant's primary host>/api/v1` (locally the stack's tenant address). A `versionId`
  (test runs only) runs that version, deployed under its own name.
- **Q19.44 Records of a run.** One `commitChange` inserting the invocation (audit `script.run`,
  event `script.run` with ids only) and one finishing it (audit `script.run.end`; status, times,
  `api_calls` from the run's count, `connector_calls` and `hosts` from this run's
  `connector_calls` rows, logs, the output for workflow runs only, `token_hash` null). Meters
  `script_runs`, `script_errors` and `script_role_changed` through `usage_add`. `error_detail`
  holds only the script's own message.
- **Q19.45 Results reach only those who cover the role.** `cover.ts` (`coversScriptRole`,
  `roleHash`). Every way out applies design 2.23: the workflow step (the run's principal), the data
  source (the caller), `scripts.runGet`'s logs (the reader), the test run (the member the
  tester names, Q19.52). `docs/contracts/permissions.md` §5.2 gains the sentence of design section 6 with
  its record line.
- **Q19.46 Connector calls from scripts.** Public procedure `scriptApi.connector`
  (`packages/api-contract/src/contract/script-api.ts`, `publicApi: true`, feature `scripts.core`,
  effect `change`) as design 4.3: `NOT_FOUND` for any principal but a script; `connection_not_allowed`
  (not on the version's list), `connection_changed` (its host differs from the one recorded at
  activation), `test_no_calls`, `limit_calls` (API and connector calls of the run together over
  `limits.calls`); otherwise `callConnector` with `source: 'script'` and `runId` = the invocation.
  `pnpm api:openapi` regenerates the document; the `public-api` check passes.
- **Q19.47 The workflow step.** `packages/workflow/src/steps/script.ts` (shape, limits, scope,
  feature) and `packages/server/src/workflows/steps/script.ts` (design 4.3 and 2.27: reuse of a
  finished run by `trigger_ref`, `again` after 15 s while one runs, `lost` after 60 s; outputs by
  JSON pointer and type into `vars[saveAs]`); transient and permanent codes as design 2.28. Tests
  with the local stand-in and `runJobsUntilIdle`: a step runs once when its job runs twice; a
  principal not covering the role fails the step and stores no output.
- **Q19.48 The editor and the publish check.** `workflowPublishIssues` reports `script_missing`
  at `steps.<id>.script` for a key without an active version. The step's editor form
  `packages/builder/src/workflow-editor/steps/script.tsx` (script picker from
  `scripts.installed`, formula inputs, outputs, catalog keys in the `workflowEditor` namespace)
  is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q19.49 The data source kind.** `DataSourceBody` gains kind `script` (design 4.3) with issues
  `script_no_cache` and `script_missing`; `defineDataSourceKind({ kind: 'script', … })` with the
  caller's cover check (`NOT_FOUND` otherwise), params substituted into the input, rows from the
  array at `rows.pointer`, columns by pointer, at most 500 rows; no cache. (The data source editor offering the kind when `scripts.core` is on is deferred to UI_DEFERRED.md, owner 9 December 2026.) `docs/contracts/configuration.md` gains the step type
  and the kind (design section 6) with their record line.
- **Q19.50 Tenant procedures.** `scripts.installed`, `scripts.runs`, `scripts.runGet`
  (`packages/api-contract/src/contract/scripts.ts`) as design 4.3, with isolation inputs and K2
  lines. `runGet` gives `logs` only to a caller who covers the role (`logsHidden: 'role'`) and
  says `expired` after 30 days.
- **Q19.51 Cleanup.** Job `scripts.cleanup` (queue `bulk`, feature `scripts.core`, schedule every
  86,400 s): output null after a day, logs null after 30 days, rows deleted after 90 days, `running`
  rows older than 10 minutes `lost`; 1,000 rows per `ctx.commit`, `again` until done. Its K1 case
  `tenant job scripts.cleanup`.
- **Q19.52 Test runs.** `packages/server-admin/src/scripts/test-run.ts` registers the `test`
  operation of T19B's tick (design 2.26): the tester names a member of the tenant
  (`memberId` in the test call; an active member, else `not_member`) who covers the role
  (`test_exceeds_member`), in place of design 2.26's grant (owner, 9 December 2026: staff need
  no customer permission, so there are no access grants); the version is deployed under its own
  name; `runScript` with the tenant database opened as `'ops'`, `readOnly: true`; the
  operation's `result` is `{ status, output (at most 64 kB, else cut with a note), logs, ms,
  errorCode }`. T19B's "Test run" then works without a change to its screen.
- **Q19.53 The tenant's Scripts page.** Alert rule `script_failures` (more than 20 errors in a
  day for one tenant) in `packages/server-admin/src/fleet/rules.ts`. The tenant's Scripts page
  `apps/client/src/views/settings/scripts.tsx` (route `/settings/scripts`, feature
  `scripts.core`, grant `manageMembers`, settings menu line; installed scripts, runs with
  filters, run drawer; namespace `scripts`; accessibility scan) and the four meters in the staff
  usage view are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q19.54 The attack suite.** The K1 cases 1 to 10 and 12 of design section 5 in
  `packages/server/test/isolation/` and `packages/server/test/scripts/attacks.test.ts`, run with
  the local stand-in and the examples of `@erp/script-sdk`.
- **Q19.55 End to end.** An API-level end-to-end test
  (`packages/server/test/scripts/end-to-end.test.ts`) on the local stack with
  `SCRIPT_SANDBOX=local` and the fake egress: staff create, publish (step-up) and activate a
  script for `acme` that creates a record and calls the `http` connection; `acme`'s admin
  publishes a button workflow with the script step through the draft procedures (running as a
  service role that covers the script's role); `workflows.start` creates the record;
  `scripts.runs` and `scripts.runGet` give the run and its logs; staff run a test of a new draft
  and read its output; staff kill the script; the next start fails with `script_killed`. The
  browser version (`e2e/scripts.spec.ts`) is deferred to UI_DEFERRED.md (owner, 9 December
  2026).
- **Q19.56 Documents.** Added lines only: `docs/ARCHITECTURE.md` (sections 4, 7, 10: the run
  token, the cover rule, the procedures, the job), `docs/HOWTO.md` ("Use a script in a workflow";
  "Use a script as a data source"), `docs/RUNBOOK.md` (a script that fails; reading a run's logs
  through a support sign-in as a member who covers the role), `docs/WORKFLOWS.md` (the step), `docs/THREAT_MODEL.md` (the run token; results
  and the cover rule), `docs/HUMAN_TODO.md` (the live check of design section 8, item 2, if not
  there).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation | 0 leaks; every new procedure, the job and the token covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KS3 script attack suite | 0 escapes | `pnpm test packages/server/test/scripts/attacks.test.ts` |
| KS4 cost of a token check | one indexed read of the tenant database per API call (counted queries) | `pnpm test packages/server/test/scripts/credential.test.ts` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| Frozen guard | every changed frozen file recorded and reviewed | `node tools/checks/frozen.mjs --reviewed` |

## What changes for people using the app

Nothing until staff switch `scripts.core` on for a tenant and publish a script. Then that tenant's
admins see a Scripts page, a "Run script" step in the workflow editor and a script kind of data
source, and audit rows of every run. A tenant who edits a role a script uses pauses the script
(`role_changed`) until staff publish it again.

## Frozen clauses changed

`docs/contracts/tenancy.md` new §6.5; `docs/contracts/permissions.md` §5.2 (one sentence);
`docs/contracts/configuration.md`, the workflow body clause and the data source body clause. Each
with its `- CONTRACT` line, `pnpm contract:record` and an independent review. No frozen test file
is edited.

## Out of scope

Authoring, approval and activation (T19B); the console (T19S); a script as a button action, an
incoming webhook or a schedule of its own (through workflows, design 2.22); caching script rows;
masking values in logs (design 2.24).

Noted by chain F (review R6, L2), to be decided when this track is planned: module state and
`globalThis` of an isolate persist between runs of one script version, so a script can break its own
later runs (for example by replacing a built-in it needs itself, or `globalThis.console`). A frozen
console or `fetch` no longer does. It stays within one script version, so one tenant. A clean start for
every run needs a fresh isolate per run.

## Decisions taken by default

- Five hooks through two plus workflows (2.22).
- One cover rule at every way out; no cache of script rows (2.23).
- Logs shown by the cover rule, not masked (2.24).
- The run token is a credential kind of T09A with its own feature and quota (2.25).
- Test runs are read-only and call nothing outside (2.26).
- A repeated step reuses a finished run (2.27).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T19CS06 | Workflow editor form `steps/script.tsx`: script picker, formula inputs, outputs; catalog keys in `workflowEditor` | `scripts.installed`, `workflows.check` |
| old T19CS07 (part) | The data source editor offers the kind `script` when `scripts.core` is on | `scripts.installed`, `dataSources.rows` (preview) |
| old T19CS11 (part) | Client `/settings/scripts` (feature `scripts.core`, grant `manageMembers`, settings menu line): installed scripts with purpose, role, outside hosts, version, how approved, published, stopped; runs with filters by script and status; run drawer with times, counts, hosts, error and logs; staff usage view lists the four script meters | `scripts.installed`, `scripts.runs`, `scripts.runGet`; admin `usage.daily` |
| old T19CS13 (part) | `e2e/scripts.spec.ts`: the end-to-end flow of Q19.55 in the browser (staff screens, workflow editor with the script step, a button click, the Scripts page with the run and logs, kill and the catalog text of `script_killed`) | as above, with T19B's admin procedures |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T19CS07 → T19CS06, T19CS08 → T19CS07, T19CS09 → T19CS08, T19CS10 → T19CS09, T19CS11 → T19CS10, T19CS12 → T19CS11, T19CS13 → T19CS12, T19CS14 → T19CS13, T19CS15 → T19CS14; removed: T19CS06.

## Step outline

"Fable" is the independent review of a change to tenant isolation, sign-in or permissions (`fable`
at `high`); "opus" a standard review (`opus` at `high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T19CS01 | Keys, limits, target, token | build | the feature key, limit and quota lines, `scripts/target.ts`, `scripts/token.ts`, tests. Proven by `pnpm test packages/server/test/scripts`, `pnpm check` | sonnet, high | opus | Q19.40, Q19.41 |
| T19CS02 | Credential kind | build | `scripts/credential.ts`, the optional members in T09A's stage if missing, `credential.test.ts` (KS4), tenancy §6.5 with its record line. Proven by `pnpm test packages/server/test/scripts packages/server/test/api-keys`, `node tools/checks/frozen.mjs` | opus, high | Fable | Q19.42 |
| T19CS03 | `runScript` and its records | build | `scripts/run.ts`, `scripts/cover.ts`, invocation store, meters, `run.test.ts` and `cover.test.ts` with the local stand-in; permissions §5.2 with its record line. Proven by the tests, `node tools/checks/frozen.mjs` | opus, high | Fable | Q19.43, Q19.44, Q19.45 |
| T19CS04 | Connector calls from scripts | build | `contract/script-api.ts`, its handler, isolation inputs, `connector.test.ts`, the OpenAPI document. Proven by `pnpm test packages/server/test/scripts`, `pnpm check` | opus, high | Fable | Q19.46 |
| T19CS05 | The workflow step | build | the step type, the runner, the publish issue, `step.test.ts`; configuration.md's workflow clause with its record line. Proven by `pnpm test packages/workflow packages/server/test/scripts` | opus, high | Fable | Q19.47, Q19.48 |
| T19CS06 | The data source kind | build | the body, issues, `defineDataSourceKind`, `datasource.test.ts`; configuration.md's data source clause with its record line. Proven by `pnpm test packages/config packages/server/test/scripts` | opus, high | Fable | Q19.49 |
| T19CS07 | Tenant procedures | build | `contract/scripts.ts`, handlers, isolation inputs, K2 lines, `procedures.test.ts`. Proven by `pnpm test packages/server/test/scripts`, `pnpm kpi:k2 --gate` | opus, medium | opus | Q19.50 |
| T19CS08 | Cleanup job | build | `jobs/scripts-cleanup.ts`, its registration, its K1 case, `cleanup.test.ts`. Proven by `pnpm test packages/server/test/scripts`, `pnpm kpi:k1 --gate` | sonnet, high | opus | Q19.51 |
| T19CS09 | Test runs | build | `packages/server-admin/src/scripts/test-run.ts`, `test-run.test.ts`. Proven by `pnpm test packages/server-admin/test/scripts` | opus, high | opus | Q19.52 |
| T19CS10 | Alert rule | build | `script_failures` rule; its test. Proven by `pnpm test packages/server-admin/test` | sonnet, high | opus | Q19.53 |
| T19CS11 | Attack suite | test | the K1 cases and `attacks.test.ts` (KS3). Proven by `pnpm kpi:k1 --gate`, the KS3 command | opus, high | opus | Q19.54 |
| T19CS12 | Integration | integrate | `packages/server/test/scripts/end-to-end.test.ts`; repairs left by the reviews of S02, S03, S04, S05, S06. Proven by `pnpm verify`, `pnpm test:e2e` (existing suites) | opus, medium | Fable | Q19.40 to Q19.55 |
| T19CS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; KS3 and KS4 added to `tools/accept/suites.json`; `node tools/accept/run.mjs --floor --raise` | sonnet, medium | none | all |
| T19CS14 | Documents | docs | the added lines of Q19.56 | sonnet, medium | sonnet | Q19.56 |

Order: S01; S02 after S01; S03 after S02; S04 after S03; S05 after S03; S06 after S03; S07 after S03; S08 after S03; S09 after S03; S10 after S07; S11 after S04, S05, S06, S07, S08; S12 after all; then S13, S14. Fable reviews: S02, S03, S04, S05, S06, S12 (six).
