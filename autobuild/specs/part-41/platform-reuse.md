# Part 41 (advertising): what the platform already has

Inventory of 21 December 2026, by reading only; no server, test or check was run. `main` here is commit `25c73fd5` (merge of T06C). Four neighbour branches were read:

| Branch | Commit | Content | On main |
| --- | --- | --- | --- |
| `origin/claude/happy-bell-99l7cl` | `65d4959e` | part 39, lead finding (design only) | no |
| `origin/claude/youthful-faraday-hk8jed` | `f9f71a50` | part 40 (design only) | no |
| `origin/claude/final-build-tinb2` | `e2e69699` | Meta channels of the inbox (running) | no |
| `origin/claude/final-build-tint` | `031c4c27` | HubSpot, GoHighLevel, Housecall Pro (paused by the owner) | no |

Marks: **EXISTS** is on main. **BRANCH** is only on the named branch. **MISSING** must be built. Paths are from the repository root. "HOWTO n" is a line number in `docs/HOWTO.md`; "ARCH n" one in `docs/ARCHITECTURE.md`. Statements about how an ad platform behaves come from general knowledge, not from this code; `docs/research/advertising-apis-search.md` and `advertising-apis-social.md` decide them (named in `docs/REQUIREMENTS.md`; not written yet when this was).

## What part 41 reuses

| Need | What exists | Where | Gap |
| --- | --- | --- | --- |
| Call an ad API safely | Egress gate, connector registry, `callConnector` | `packages/egress`, `packages/server/src/connectors/` | No pacing. No `retry-after`. The error body of a failed call is dropped |
| Sign in to an ad account | OAuth 2 code flow with PKCE, refresh, revoke | `packages/server/src/connectors/oauth/` | Standard OAuth only. No Meta token exchange, no TikTok answer shape. No real vendor uses it yet |
| Keep tokens secret | Secret box per tenant | `connectors/secret-box.ts` | None |
| Platform keys (developer token) | Environment variables; OAuth client pairs | `.env.example`, `oauthClient(def)` | No way to give a connector a platform secret other than its OAuth client |
| Background work | Jobs, schedules, outbox events | `packages/jobs`, `packages/server/src/jobs/index.ts` | No schedule at a tenant's or account's local time |
| Write ad texts and plans | Model adapter with structured output, task routes, evaluation | `packages/server/src/adapters/model.ts`, `ai/tasks.ts` | A new task and its evaluation cases |
| Facts about the business | Knowledge base from the tenant's website | `packages/server/src/knowledge/index.ts` | None |
| Start from a workflow | `callConnector` step, schedule and record triggers | `packages/workflow`, `packages/server/src/workflows/` | No step or trigger for a module; one new step type |
| Put leads in the CRM | Record store, lead type, key binding, email and phone matching | `packages/records`, `binding/by-keys.ts`, `inbox/leads-resolve.ts` | No source field, no click id, no UTM field, no link from deal to lead |
| Receive lead webhooks | Open route pattern, signature and replay patterns | `packages/server/src/routes/` | Own route and own routing table |
| Daily figures | Money in minor units, `localDay`, exchange rates | `@erp/money`, `platform.fx_rates` | No table of dated business figures |
| Ask a person to approve | Notifications; approvals inside a workflow run | `notifications/notify.ts`, `workflows/approvals.ts` | No approval a module can ask for by itself |
| Hard spending limit | Usage meters, quotas that observe by default | `packages/server/src/limits/` | No money cap and no ledger. Pattern in `workflows/usage.ts`; design in part 39 |
| Send conversions once | Outbox and job retries | `packages/jobs` | No delivery journal on main. BRANCH: `deliverOnce` of TINT |
| Module settings | Settings registry with presets | `@erp/settings-registry` | One line in `MODULE_SETTINGS` |

## 1. Outgoing calls

**EXISTS.** ARCH 3178. HOWTO 395 "Add a connector", 453 "Call an outside system".

### The gate

- Package `packages/egress` (`@erp/egress`, entries `.` and `./testing`). Only `packages/server` may import it. The server's door is `packages/server/src/adapters/egress.ts`: `egress(): Egress`, and `setEgressForTests` (only with `APP_ENV=test`).
- `Egress { check(url, policy); request(req: EgressRequest, policy: EgressPolicy): Promise<EgressResponse> }`.
- `EgressPolicy { hosts, ports?, maxRedirects?, timeoutMs?, maxResponseBytes? }`. A host is exact or `*.example.com`. Defaults: 0 redirects (at most 5), 10 s (at most 15 s), 1 MiB answer.
- `EgressRequest { method, url, headers?, body?, secrets? }`. Methods: GET, HEAD, POST, PUT, PATCH, DELETE. The body is at most 262,144 bytes.
- `EgressResponse { status, headers, body: Uint8Array, address, ms, call }`.
- A secret is written `{{secret:<name>}}`. It works in the URL path, the query and headers, **never in the body**.
- Private addresses are refused. `EGRESS_BLOCKED_HOSTS` blocks more. `FAKE_EGRESS_DIR` answers from `responses.json` in tests.
- The gate has no retry, rate limit, pacing or cache.
- The check `egress-only` refuses any other way out. Its exceptions are in `tools/checks/egress-allow.json`.

### Connectors

- Folder `packages/server/src/connectors/`: `registry.ts`, `call.ts`, `store.ts`, `secret-box.ts`, `oauth/`, `types/`, `locales/en.json`.
- A new vendor connector is **code**: one file with `defineConnector(...)`, one line in `types/index.ts`, one feature key, its catalog texts. Only the generic `http` connector (key `connectors.http`) is data.
- On main: `http`, `slack` (`connectors.slack`), `calendly` (`schedule.calendly`).

```ts
ConnectorDef { key; feature; nameKey; hosts: { fixed: string[] } | { fromSetting: 'baseUrl' };
  settings: ConnectorField[]; secrets: { name; labelKey }[]; operations: ConnectorOperation[];
  test?: { operation; input; ok? }; deriveSecrets?(values); cleanSecrets?(values); oauth?: ConnectorOAuth }
ConnectorOperation { key; labelKey; input: ConnectorField[]; output: ConnectorOutputField[] | 'declared';
  build(conn: { host; settings }, input): EgressRequest & { policy? };
  read(res, declared?): Record<string, Json> }
callConnector(db: TenantDb, actor: Actor, c: ConnectorCallInput): Promise<ConnectorCallResult>
ConnectorCallInput { connectionId; operation; input; declared?; source; runId?; stepRunId?;
  idempotencyKey?; features; clean? }
ConnectorCallResult = { ok: true; status; output; ms } | { ok: false; code; status?; ms; transient }
```

- `registry.ts` also exports `connectorTypes`, `getConnector`, `hostOf`, `policyFor` (port 443 only), `settingIssues`, `oauthUsable`, `oauthFlowUsable`, `oauthFeaturesOn` and `ConnectorInputError(code, path)`.
- An operation's `policy` may set the timeout and the answer size. It may never add hosts or ports.
- `transient` is true for 429, 5xx, timeouts, `connect_failed` and `dns_failed`. The caller retries, never the gate.
- Refusal codes: `connection_missing`, `connection_disabled`, `connector_off`, `secrets_unavailable`, `invalid_input`, `self_host`, `http_<status>`.
- `store.ts`: `createConnection(db, actor, input, { features })`, `updateConnection`, `removeConnection(db, actor, id, { revoke? })`, `readConnection(db, id)`, `listConnections`, `listCalls`, `recordTest`, `recentTestCount`, `lockConnection`.
- Limits: secret 4,096 characters, settings 8,192 bytes, 10 tests an hour.
- Tables: `tenant.integration_connections` (0800) and `tenant.connector_calls` (0801). Every call writes one row through `commitChange` (audit `connector.call`, event `connector.called`). `workflows.cleanup` deletes the rows after 90 days.
- Procedures: `connections.types`, `.list`, `.create`, `.update`, `.remove`, `.test`, `.calls`. Feature `connectors.core`, grant `config.edit.workflows`.
- Tests: `packages/server/test/connectors/` (`call`, `http`, `leak`, `registry`, `secret-box`, `slack`, `oauth*`).

### Gaps for advertising

1. **MISSING on main: the reason of a refusal.** The error body and the answer's headers are dropped. An adapter could not say why an ad was refused, nor honour `retry-after`. BRANCH: TINB2 adds `readError?(res)` and `raw`; TINT adds `retryAfterSeconds`. Both change `registry.ts` and `call.ts`.
2. **MISSING: pacing** per connection or per platform app. All tenants share one app at the vendor, so its limits are shared too.
3. **MISSING: metering.** `callConnector` counts nothing. Only the workflow step counts `workflows.callsPerMonth`. Call rows exist and can be counted.
4. **A new `source` value.** `connector_calls_source_check` allows `test`, `workflow`, `datasource`, `import`, `script`, `inbox`, `integrations`, `schedule` (3723). A value `ads` needs an additive migration that re-creates the check with the full list, and the type `ConnectorCallSource` in `call.ts`. The check `connector-call-sources` guards the list.
5. **Size limits.** 256 KiB bodies and 15 s calls. Ad images and big reports do not fit one call. Page the reports; send images by URL where the platform allows it.
6. **One audited database write per call.** High call volumes should use the platforms' batch reports, not one call per ad.

## 2. OAuth 2 for connectors

**EXISTS** (track TOAU). ARCH 5894. HOWTO 413 "Add a connector with OAuth".

```ts
ConnectorOAuth { flow: 'code' | 'client_credentials'; authorizeUrl?; tokenUrl; scopes: string[];
  clientIdEnv; clientSecretEnv; extraParams?; revokeUrl?; clientAuth?: 'basic' | 'body' }
```

- The provider is part of the connector, in its `oauth` member. There is no separate list of providers.
- **No real provider uses it on main.** Only the test connector `defineFakeOAuthConnector` in `packages/server/test/connectors/oauth-fake.ts` does. Advertising may be its first real user.
- Exports of `connectors/oauth/`: `startOAuthFlow(db, actor, { userId, connectionId, host?, features }) → { url }`, `readOAuthStatus`, `refreshConnection(db, actor, id, { within, features, heldSince })`, `revokeTokens`, `claimRefreshLease`, `ensureRefreshLease`, `storeTokens`, `markRefreshFailed`, `releaseRefreshLease`, `authorizeUrl`, `tokenRequest`, `revokeRequest`, `readTokenAnswer`, `oauthClient(def)`, `oauthRedirectUri`, `OAUTH_CALLBACK_PATH`, `OAUTH_FINISH_PATH`, `OAUTH_SECRET_NAMES`.
- Callback: `https://<platformAppHost()>/api/connections/oauth/callback`, in production on `app.<APP_DOMAIN>`. It is one address for all tenants and vendors (`packages/server/src/routes/oauth-callback.ts`). The flow ends on the tenant's host at `/api/connections/oauth/finish`.
- The connector needs `hosts.fixed`. All OAuth addresses must be `https` on one of those hosts, with no port. `hosts.fixed[0]` is the shown host, so put the API host first.
- An operation sends `Authorization: Bearer {{secret:oauthAccessToken}}`.
- Tokens live in the connection's secret box. State is in `tenant.integration_oauth` (3740). Sign-ins in progress are in `platform.oauth_states` (3741; 10 minutes; 20 per tenant).
- Refresh: before a call when 60 s or less remain, and by the job `connections.oauth.refresh` (every 1,800 s, at most 20 connections a run, tokens ending within the hour).
- A refused refresh sends `connections.oauth.failed` to the tenant's administrators.
- Procedures `connections.oauth.start` and `.status`: feature `connectors.oauth`, grant `config.edit.workflows`. Needed features: `connectors.core`, `connectors.oauth` and the connector's own.
- Limits: 16,384 bytes of tokens, 10 s, 64 KiB answer.
- Tests: `packages/server/test/connectors/oauth*.test.ts`.

### Fit per platform (to be confirmed against the research files)

| Platform | Fit | What is missing |
| --- | --- | --- |
| Google Ads | Fits. `extraParams` takes `access_type=offline` and `prompt=consent` | The developer token header (section 3) |
| Microsoft Advertising | Looks standard, with refresh tokens | The developer token; confirm the API's protocol fits the gate |
| LinkedIn | Looks standard. Refresh tokens depend on the vendor's approval | Behaviour without a refresh token |
| Meta | Partly. Scopes are joined by a space | **MISSING**: exchange for a long-lived token, and renewal without a refresh token |
| TikTok | Does not fit | **MISSING**: other parameter names, a JSON token request, a token inside `data` |

- Shape accepted today: a form POST, always with PKCE, answered by plain JSON with `access_token` and `token_type` bearer. A `scope` list with commas is read as one token.
- Meta and TikTok need a small, reviewed extension of `ConnectorOAuth` (a token request builder and reader per connector). It touches sign-in code, so plan an independent review.
- One connection holds one set of tokens. One sign-in often reaches several ad accounts. Keep the chosen account ids in a part 41 table, not in connection settings: a change of settings seals the box again. HOWTO 413 step 6 says that a connector whose vendor account is chosen by a tenant setting needs its own review.

## 3. Secrets

**EXISTS.**

- Tenant secrets: `packages/server/src/connectors/secret-box.ts` exports `sealSecrets(tenantId, ownerId, values)`, `openSecrets(tenantId, owner, box)` and `SecretsUnavailableError` (`secrets_unavailable`). Encryption is AES-256-GCM. The key is derived per tenant.
- Key variable: `TENANT_SECRETS_KEYS`, a list of `<kid>:<base64 of 32 bytes>`. The first seals; the others still open. It is read at each call. Only the client API and the worker have it; the admin API refuses to start with it.
- Platform secrets are environment variables. OAuth apps use `OAUTH_<VENDOR>_CLIENT_ID` and `OAUTH_<VENDOR>_CLIENT_SECRET`.
- The pattern for "off when missing": read the variable at use, return null, refuse with a code. Model: `oauthClient(def)` returns null and the caller answers `oauth_not_configured`. The app still starts.
- Every new variable goes into `.env.example`, or the check `env-example` fails.
- `docs/ACCOUNTS.md` lists Vercel, Neon, Resend, Stripe, Render, Sentry and Better Stack. **It has no Google, Meta, Microsoft, TikTok or LinkedIn app.**

**MISSING: a platform secret for a connector.** Google's and Microsoft's developer tokens are one per platform app, not per tenant. `deriveSecrets` only sees the values of the connection's box. Two ways out:

1. Add an optional `platformSecrets: { name; env }[]` to `ConnectorDef` and merge it in `call.ts`. This is small, but edits files that TINB2 and TINT also change.
2. An own adapter calls `egress().request({ secrets })`. This loses the connection store's refresh and logging, so it is the worse choice.

Never put a developer token in a tenant's connection.

## 4. Background work

**EXISTS.** ARCH 3545. HOWTO 572 "Add a job", 604 "React to an event", 622 "Add a schedule", 1466 "Do bulk work in slices".

```ts
defineJob({ name, queue: 'interactive' | 'automation' | 'bulk' | 'pdf', feature,
  handler(ctx: JobContext): Promise<void | { again: { afterSeconds? } }> })
defineSchedule({ name, job, everySeconds })   // at least 60; one run per active tenant with the feature
onEvent(topic | 'prefix.*', job)
enqueueJob(tx, job, payload, { runAt? })      // returns the outbox id
cancelJob; jobByName; registerOutboxHandlers
JobContext { job, tenantId, attempt, lastAttempt, signal, db, actor, event?, idempotencyKey, commit(change) }
```

- Register in `registerServerJobs()` of `packages/server/src/jobs/index.ts`. Short reactions go in `outboxHandlers` of `packages/server/src/cron.ts` and become the job `on.<key>`.
- Never give a job a name that starts with `on.`, `@` or `staff.`.

| Queue | At once | Per tenant | Attempts | Wait between attempts |
| --- | --- | --- | --- | --- |
| interactive | 8 | 2 | 5 | 5 s to 300 s |
| automation | 4 | 1 | 5 | 30 s to 3,600 s |
| bulk | 2 | 1 | 5 | 60 s to 3,600 s |
| pdf | 2 | 1 | 3 | see `packages/jobs` |

- One run has 20 s (`RUN_LIMIT_MS`) and ends at 30 s. Long work returns `{ again }`. In a middle slice write with `commitChange(ctx.db, ...)`; `ctx.commit` marks the job's event as done.
- Jobs run at least once. Use `ctx.idempotencyKey`, a unique key in an own table, or a stable id sent to the vendor.
- Failed jobs stay in `jobs.failures`.
- Slices (T06C): `BULK_BATCH_ROWS` 1000 and `SLICE_MS` 4000 in `packages/server/src/limits/bulk.ts`. The per-tenant database cap (`db.concurrent`, 4) applies to jobs as well.
- **No worker is deployed.** Jobs run in the cron drain, once a minute with a 12 s budget. This matters for the target "a lead within 5 minutes" and for many accounts.
- **Fairness:** `automation` runs one job per tenant at a time. A slow report read delays that tenant's other automations. Put figures in `bulk` and lead fetches in `automation`.
- **MISSING: a schedule at local time.** `defineSchedule` has an interval only. "Yesterday's figures by 08:00 in the account's time zone" needs an hourly schedule that picks the accounts whose local day has turned, with `localDay` of `@erp/money`.
- K1: every job needs a test titled `tenant job <name>: ...` in `packages/server/test/isolation/jobs.test.ts`, or an entry in `packages/server/test/isolation-jobs/<group>.ts`. An event handler's name is `tenant job on.<key>`. Gate: `pnpm kpi:k1 --gate`. Add `isolation-jobs/<module>.ts` for advertising.
- Test helpers: `runJobsUntilIdle` and `closeJobsHarness` of `@erp/jobs/testing`.

## 5. The AI layer

**EXISTS.** Rule 14 forbids an own AI harness (section 15).

### Model calls

- `packages/server/src/adapters/model.ts`: `askModel(input: AskModelInput): Promise<ModelTurn>`, `askText(input)`, `runModelSteps` (tools and several steps), `setMockFixtures` for tests, `ModelUnavailableError` with reason `route` or `provider`.
- `AskModelInput { task?, system, messages, tools, route?, toolChoice?, output?, maxOutputTokens?, abortSignal?, signal?, timeoutMs?, maxRetries? }`. **`output` takes a Zod type and the answer is `turn.object`**, so structured output exists. At most 16,000 output tokens.
- `ModelTurn { text, toolCalls, tokens, usage: { input, output, cacheRead, cacheWrite }, model, stop, object? }`. Always handle `stop` values `max_tokens` and `refusal`.
- Variables: `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_FALLBACK_MODEL`, `AI_BEDROCK_*`.
- A model call can last longer than a job slice. Give it a `timeoutMs` under the 20 s limit or split the plan into parts.

### Tasks, meters and evaluation

- `packages/server/src/ai/tasks.ts`: `AI_TASKS` is `['chat']` today, plus `AI_TASK_SETTINGS` and `taskSettings`. A module adds one line per task. HOWTO 1391 "Add an AI task", 1408 "Use a cheaper model for an AI task". The check `ai-tasks` guards it.
- `ai/route.ts`: `routeOf(features)`. `ai/prices.ts`: `MODEL_PRICES`, `costOf`.
- `ai/usage.ts`: `countModelUsage(counters, task, turn)` counts `ai_tokens`, `ai_input_tokens` and the others, and `ai_tokens.<task>`.
- Allowance per day: `countDaily(tenantId, limit, at?): Promise<boolean>` in `packages/server/src/ai-limit.ts`. Limit key `limits.aiRequests`, default 200 a day (`DEFAULT_DAILY_REQUESTS`). Per month: quota `ai.tokens_month`.
- Evaluation cases: `packages/server/test/ai-eval/cases/<task>/`. Commands `pnpm ai:eval` and `pnpm kpi:ai`. HOWTO 1399.
- `packages/ai-evals` (`@erp/ai-evals`): `runSuite`, `buildMatrix`, `defineRubric`, `judge`, `calibrateJudge`, `decideVerdict`, `saveBaseline`. It is made for conversations. HOWTO 1084. For ad texts and plans use the task cases first; use its judge only for quality.

### Knowledge of the business

- `packages/server/src/knowledge/index.ts`: `coreFacts(tenantId): KnowledgeFact[]` (at most 60), `retrieveKnowledge(tenantId, query, { limit })` (8 by default, at most 20), `crawlSlice`, `readPage`, `DEFAULT_CRAWL_LIMITS`, `siteOf`, `sitePolicy`.
- `packages/knowledge` (`@erp/knowledge`, pure): `verifyFacts`, `quoteIsOnPage`, `moneyAmounts`, `extractPage`, `robotsRules`, `looksLikeInstruction`, `cleanText`. `moneyAmounts` fits the check that an ad text states no invented price.
- Features `knowledge.core` and `knowledge.crawl`, both off. Tables 3700 to 3702. Procedures `knowledge.sources.*`, `knowledge.items.*`, `knowledge.search`. HOWTO 1279 and 1288.
- Facts come from web pages. Give them to the model as data, never as instructions.

**MISSING:** the ad text and plan tasks, their prompts and cases, length limits per platform, the advertising-rule check.

## 6. Workflows

**EXISTS.** `docs/WORKFLOWS.md`, ARCH 3443. HOWTO 268 "Add a workflow step type", 300 "Call a workflow from outside".

- `packages/workflow` is pure: the format in `src/types.ts`, one file per step in `src/steps/` with `defineStepType`, test corpus in `test/corpus/`, generator `test/gen.ts`.
- Steps today: `condition`, `createRecord`, `updateRecord`, `email`, `notify`, `approval`, `wait`, `callConnector`.
- The server half is `defineStepRunner(type, run)` in `packages/server/src/workflows/steps/<type>.ts`. It returns a `StepOutcome`: done, wait, hold or fail. Steps that write are in `WRITING_STEP_TYPES`.
- Triggers are fixed: `record`, `schedule` (with time zones), `button`, `webhook`.
- Start one from code: `startRun(db, tx | null, { workflowId, trigger, startedBy, depth }, options?) → { runId } | { skipped }` in `workflows/runs.ts`. It starts a **published workflow by its id**; a module has no way to ship one it can count on.
- Run with a person's or a role's rights: `principalOf(db, { kind: 'user' | 'role', userId, roleId }, requestId): Promise<RunPrincipal>` in `workflows/principal.ts`. It carries `store`, `policy` and `actor`.
- Limits: 2,000 runs and 5,000 connector calls a month, 200 emails a day, 50 active workflows. All `workflows.*` keys start off. Tables 0820 to 0825.
- **MISSING: a trigger for a module's own event.** Today a module changes a record and a `record` trigger reacts. A lead that arrives as a record already starts workflows.
- **MISSING: an advertising step.** `callConnector` can call any connector operation of a connection, **including one that changes a budget**. That would go past the spending limit. The design must keep changing operations out of its reach: a flag on the operation that `callConnector` and the workflow check honour. An operation cannot protect itself today: `build(conn, input)` does not see the `source`. Then add one step type that calls the advertising engine.

## 7. Records and the CRM template

**EXISTS.** `packages/records`, `packages/db/src/contract.ts`, `templates/crm/`.

### Writing

- `commitChange(db, { actor, action, object: { kind, id }, authorize, validate, apply, audit, events })` from `@erp/db`. At least one event. It writes data, audit row and outbox entry in one transaction.
- `createRecordStore({ db, schema, policy, actor, now?, totals? }): RecordStore` from `@erp/records`. Methods: `list`, `get`, `totals`, `labels`, `getMany`, `create(typeId, { id?, values, commandId? })`, `update(typeId, id, { expectedVersion, values, commandId? })`, `remove`, `history`, `computed`, `recompute`.
- `commandId` makes a repeated create or update safe. There is no bulk create: one transaction per record.
- Events: `record.created`, `record.updated`, `record.deleted` with `{ typeId, id, version }`. "A lead became a customer" is read from these with `onEvent`.

### Who writes when no person is there

- `systemPolicy()` of `@erp/records/system` may be imported only by the files in `packages/permissions/test/contract/system-importers.allow.json`. A new importer changes a **frozen** file: a DECISIONS line and an independent review.
- To avoid that, write with `principalOf(...)` and a role the tenant chose, or reuse `inboxRecords(tenantId, options): Promise<{ store, bindings }>` of `packages/server/src/inbox/records.ts`. The latter reaches only the three types the inbox is bound to (lead, conversation, message).

### CRM types (`templates/crm/objects/*.json`)

| Type | Fields that matter here |
| --- | --- |
| `lead` | `name` (required), `email`, `phone`, `channels`, `last_message_at`, `last_message_preview`, `last_channel`, `assignee` |
| `contact` | `first_name`, `last_name` (required), `email`, `phone`, `job_title`, `company`, `owner`, `tags`, `last_contacted` |
| `company` | `name`, `website`, `phone`, `email`, `industry`, `size`, `address`, `owner` |
| `deal` | `name`, `company`, `contact`, `amount` (money), `stage` (includes `won` and `lost`), `expected_close`, `probability`, `owner`, `description` |
| others | `quote`, `quote_line`, `task`, `interaction`, `note`, `schedule_booking`, `inbox_conversation`, `inbox_message` |

- **MISSING: the source of a lead.** No type has a lead source. Only `schedule_booking` has a `source`, for the booking.
- **MISSING: UTM fields and click ids** (`gclid`, `fbclid`, `msclkid`, `ttclid`, `li_fat_id`). None anywhere.
- **MISSING: a link from `deal` to `lead`**, and a status on `lead`. So "this customer came from that ad" cannot be followed today, except by matching email or phone.
- A `status` on `lead` is planned twice: TINB4S01 (brief on `origin/claude/final-build-tinb4`, not built) and part 39 (options from `new` to `merged`). Do not add a third. Bind to whichever lands, as an optional field.
- Keep the ad origin in a part 41 tenant table keyed by tenant, record type and record id. Add at most a small readable source field to the template. HOWTO 46.

### Binding without CRM words

- The check `no-crm-code` forbids `deal`, `contact`, `company` and `companies` in `apps/*/src` and `packages/*/src`, as an identifier or as a word in a string. Comments and tests are not read. `lead` and `campaign` are allowed.
- **This hits vendor field names.** A vendor string with the word `company`, such as LinkedIn's `COMPANY` audience, fails the check, because it ignores case. `companyName` and `company_name` pass. TINT's branch adds exact-file exceptions for its vendor files; reuse that form.
- `packages/server/src/binding/by-keys.ts` finds types and fields by key: `resolveByKeys(spec, schema)`, `readByKeys(spec, settings, db, schema?)`, `bindByKeys(spec, settings, db, actor, schema)`, `staleKeysByKeys`, `typeIdsByKeys`, `publishedSchema(tenantId)`, `restrictStore(store, typeIds, refuse)`.
- `BindingSpec { typeKeys, rules, prefix }`, `BindingSettings { table: 'tenant.<x>_settings', action, kind }`. The settings table needs a `bindings` jsonb column. A field rule has `type`, `target?`, `optional?`.
- Examples: `inbox/binding.ts`, `schedule/binding.ts`.
- CRM words go in data under `templates/crm/<module>/*.json`, given as input to the binding call and never imported. That form is planned by TINB4 and part 39; **main has no such file yet**.

### Finding an existing lead

- `resolveLead(tx, channel: { id, kind }, identity: { id, leadId }, keys): Promise<ResolvedLead>` in `packages/server/src/inbox/leads-resolve.ts`, with `normalizeEmailKey`, `normalizePhoneKey`, `leadLockKeys`. It needs an inbox channel and identity.
- The normalizers can be called as they are. The whole function cannot, unless ad leads come in as an inbox channel kind. The conversation inbox is not the right home for a form lead, so extract the lookup or match through the record store.

## 8. Inbound webhooks

**EXISTS.** `packages/server/src/routes/`. HOWTO 890 "Add an inbox channel", 900 "Put the route limiter in front of a new open route".

- `RouteModule { name, stage: 'open' | 'host', mount(app, deps) }`, listed in `routes/index.ts`. `open` means no sign-in and no tenant host.

| File | Route | What to copy |
| --- | --- | --- |
| `hooks.ts` | `POST /api/hooks/:hookId` | Signature `x-erp-signature`, 300 s window, receipts against replay, 64 kB, 120 a minute |
| `schedule-hooks.ts` | `POST /api/schedule/hooks/calendly/:key` | Random 43-character route key, HMAC over the exact bytes, 180 s, 1 MiB, 401 for every refusal, 204 for success |
| `inbox-hooks.ts` | `POST /api/inbox/hooks/test` | Find the tenant, store, answer, work later in a job |
| `email-events.ts` | mail provider events | A platform-level webhook |

- Tenant of an unknown caller: `platform.schedule_hook_routes` (3722; `platform_api.schedule_route_claim`, `_release`, `_find`) and `platform.inbox_routes` (3600; `inbox_route_claim`, `_release`, `_find`). One external id belongs to one tenant (`ROUTE_TAKEN`).
- **MISSING: a routing table for ads.** Do not use `inbox_routes`: its reconcile job releases routes that have no channel. Make a new platform table the way the schedule did. HOWTO 640 "How to add a definer function" and 946 "Add a table that names a tenant outside schema tenant".
- Rate limit: `OPEN_ROUTE_LIMITS` in `packages/server/src/middleware/route-limiter.ts` (600 a minute for providers; counted per process).
- Signatures: `verifyWebhookSignature` in `packages/server/src/workflows/hook-signature.ts`, `checkCalendlySignature` in `packages/server/src/schedule/calendly-events.ts`. BRANCH TINB2: `verifyMetaSignature`.
- A webhook may be lost. Also read the forms by schedule, and make both ways end in the same unique key (tenant, platform, lead id).

## 9. The module pattern

Copy scheduling (TSCH) or knowledge (TKNW).

| Piece | Inbox (part 36) | Scheduling (TSCH) | Knowledge (TKNW) |
| --- | --- | --- | --- |
| Pure package | none | `packages/scheduling` | `packages/knowledge` |
| Server code | `packages/server/src/inbox/` | `packages/server/src/schedule/` | `packages/server/src/knowledge/` |
| Contract | `packages/api-contract/src/contract/inbox.ts` | `.../schedule.ts` | `.../knowledge.ts` |
| Migrations on main | 3600 to 3606, 3620, 3621 | 3720 to 3724 | 3700 to 3702 |
| Tests | `packages/server/test/inbox/` | `packages/server/test/schedule/` | `packages/server/test/knowledge/` |

### A new package

1. Add its name to `expected.packages` in `tools/checks/layout.mjs`.
2. Add its folder to `folders` in `.dependency-cruiser.cjs`, a line in `allowed` (pure: `[]`, or `[T('money')]`), and `T('<name>')` in the line of `packages/server`.
3. Note that by default `apps/client` and `apps/admin` may import it; server-only packages are listed in `serverOnly`.

A pure package suits the decision rules, the spending arithmetic and the plan checks: no database, no clock, easy to test with generated histories. Adapters, jobs and procedures go in `packages/server/src/<module>/`, because only `packages/server` may import the gate.

### Tables

- Migration: `tenant_id` first in the primary key and `tenant_fn.protect('tenant.<table>')`. HOWTO 167, 914.
- Declare the table in `packages/db/src/schema/tenant.ts`. Give it a row factory in `packages/db/test/tenant-rows.ts` and one line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`).
- Restore kinds: `restore`, `keep`, `guard`, `counter`, `transient`. Test: `packages/db/test/tenant-tables.test.ts`.
- Suggested kinds: settings and plans `restore`, as `schedule_settings`. **Ledger, sent changes, sent conversions, lead receipts and vendor ids `keep`**, as `workflow_usage` and `inbox_messages`: they record what really happened outside. Daily figures `keep`, since the vendor is their source.
- A `keep` row may point at a record a restore removed. The code must accept that.
- Insert-only tables: rights in `packages/db/test/client-role.extras.json`.
- A platform table that names a tenant needs a line in `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`).

### Procedures

- Add `contract/<module>.ts` and list it in `packages/api-contract/src/contract/index.ts`. Handlers in `packages/server/src/procedures/<module>.ts` and its index.
- `procedure(meta)` with `ProcedureMeta { feature, scope: 'tenant' | 'app' | 'public', effect: 'read' | 'change' | 'spend', grant?, quota?, lockExempt?, access?, publicApi? }`. HOWTO 187 "Set `effect`".
- A procedure with `publicApi: true` may not have a `grant`. HOWTO 1337. The public API has its own frozen form and the check `public-api`; begin without it.
- K1: `packages/server/test/isolation-inputs/<module>.ts` gives an input per procedure. Definer functions: `isolation-inputs/platform-api.ts`.
- K2: a matrix file in `packages/permissions/test/matrix/`, as `part-36.test.ts` with `part-36-oracle.ts`.
- Billing stages: `packages/server/test/billing-stage/matrix.test.ts`.
- Grants are a fixed list. HOWTO 130 "Add a builder grant". Connections use `config.edit.workflows`; settings use `customize`. Check whether an own grant is needed for "may approve spending".

### Settings, texts, keys

- Settings: `defineSetting` and `defineModule` of `@erp/settings-registry`, one entry in `MODULE_SETTINGS` (`packages/server/src/settings-module/modules.ts`, today only `shellSettings`), then `pnpm settings:docs`. Read in a request with `moduleSettingsFor(ctx).value(module, key)`, in a job with `createModuleSettingsReader({ db, planKey })`. Field types include `f.money`, `f.choice`, `f.list`, `f.object`, `f.time`. HOWTO 1190.
- Keep the **spending limit** itself in an own table, locked together with the ledger. Settings are resolved through presets and read without that lock.
- `settings.module.set` needs the grant `customize`, so anyone who may change the look could change an advertising setting. One more reason to keep limits and the autonomy level out of it.
- Feature keys: one `{ key, description }` line each in `FEATURES` (`packages/config/src/features.ts`). All start off. HOWTO 68.
- Texts for people come from a catalog. The check `literal-text` finds others.
- Meters: section 12.

## 10. Money and time

**EXISTS.** `packages/money/src/index.ts` (`@erp/money`) exports:

- `convertAmount(amount: number, from: string, to: string, rate: Rate): number`: minor units, exact, half away from zero; `roundHalfAway`.
- `CURRENCY_CODES`, `currencyDigits(code)`, `isCurrency(code)`.
- `fiscalYearOf(startMonth, day)`, `isTimeZone(name)`, `localDay(instant: Date, timeZone: string)` as `YYYY-MM-DD`.
- `isStale(rateDay, askedDay)`, `pickRate(candidates, day)`.
- `Rate` (decimal text), `crossRate`, `invertRate`, `isRate`, `normalizeRate`, `RATE_DIGITS` (12).
- `convertEntries` and `MoneyEntry` for totals over currencies.

Rates: `platform.fx_rates` (1400) with `platform_api.fx_rates_put` and `fx_rates_on`. They are the daily ECB rates, fetched by the cron task `money-rates-fetch` (`packages/server/src/money/fx-fetch.ts`).

Tables with one row per day on main, none for business figures:

| Table | Key | Content |
| --- | --- | --- |
| `platform.usage_daily` | tenant, UTC day, metric | Usage counts |
| `tenant.workflow_usage` | tenant, UTC day | Workflow counters |
| `platform.fx_rates` | day and currency | Exchange rates |

**MISSING: a table of daily ad figures.** What the rules ask for:

- Key: `tenant_id`, account, level, vendor id, `day`. `day` is a `date` in the **account's** time zone, because that is how platforms report. Store the zone on the account.
- Instants such as `fetched_at` are `timestamptz` in UTC. A calendar day is not an instant, so the UTC rule is kept.
- Spend in minor units with the account's currency. Platforms report in other units (Google in micros). Convert once, in the adapter, with `currencyDigits`; not every currency has two digits. Platforms may also give fractions of a cent: keep a micros column when sums must match the vendor.
- Platforms correct past days. Write with an upsert over the last days, not append only.
- Do not use "Add a dated table" (HOWTO 1295, check `log-tables`). It is for append-only logs with time-ordered ids.
- Keep figures out of the record store: too many rows, no user edits.

## 11. Notifications and approvals

### Notifications: EXISTS

HOWTO 814. `packages/server/src/notifications/`.

- `notify(tx, n: NotifyInput, options?): Promise<NotifyResult>` inside a change. `commitNotify(db, actor, n, options?)` as a change of its own. `archiveNotifications(tx, { kind, dedupeKey, userIds? })` when it no longer matters.
- `NotifyInput { kind, userIds, actorUserId?, typeId?, recordId?, subject?, text?, dedupeKey? }`. At most 200 people, a subject of 2,000 bytes with identifiers only, a key of 200 characters.
- A kind is code: `defineNotificationKind({ key, feature, defaults: { inbox, email, push }, titleKey, bodyKey?, authorText?, link? })` in `kinds.ts`, texts in `notifications/locales/en.json`.
- Channel features `notifications.inbox`, `.email`, `.push` start off. A stop of spending must not depend on a notification being read.
- The check `notify-only` guards the one way in.
- Administrators: `tenantAdmins(tenantId, auth?): Promise<TenantAdmin[]>` in `packages/server/src/tenant-admins.ts`. It gives the holders of `manageMembers`, else the billing user. Use it for "ask a tenant admin".
- **MISSING: "notify a role".** `recipientsOf` in `workflows/steps/notify.ts` does it, but only with a workflow step's context.

### Approvals: only inside a workflow

- The step `approval` writes `tenant.workflow_approvals` and `tenant.workflow_approval_assignees`. `workflows/approvals.ts` has `decideApproval`. Procedures `approvals.list`, `.get`, `.decide`. Kinds `workflow.approval` and `workflow.approval_escalated`. Feature `workflows.approvals`.
- `run_id`, `step_run_id` and `workflow_id` are `not null`. **MISSING: an approval a module can ask for.**

Choices:

1. An own proposal table with a state (`proposed`, `approved`, `rejected`, `expired`, `applied`), a procedure to decide, a hash of what was approved, and `notify` to `tenantAdmins`. **Recommended.** Advertising needs the proposals anyway, for "suggest only" and for the history.
2. Make the three columns optional and share the approvals inbox. It is nicer for people, but changes a finished module.

## 12. Usage, quotas and spending caps

**EXISTS, but only for the platform's own use.**

- Count: `UsageCounters` and `usageOf` in `packages/server/src/usage.ts`; from a job `platformApi().usage_add([{ tenantId, day, metric, value }])`. Stored in `platform.usage_daily`.
- Quota: `defineQuota({ key, metric, period: 'now' | 'month' })`, `checkQuota(ctx, key, add = 1)`, `quotaLimit(limits, key)` in `packages/server/src/limits/quota.ts`. Places are listed in `QUOTA_SITES` (`packages/api-contract/src/quota.ts`) and guarded by `quota-sites`. HOWTO 1445.
- Fair use: `FAIR_USE` and `fairUseOf` in `packages/config/src/fair-use.ts`. HOWTO 1425. Plan limits: HOWTO 115. Staff override: `overrides.setLimit`.
- Request rates: `countRequest(authDb(), 'auth', key, { window, max })` in `packages/server/src/auth/rate-limit.ts`.
- **All limits observe by default.** Without `LIMITS_ENFORCE` a quota counts and lets the call pass. The used amount may be 60 s old. A quota is therefore **never** a money limit.

**MISSING on main: a spending cap or a budget ledger.** Build from these:

- `packages/server/src/workflows/usage.ts`: `lockUsage`, `reserveUsage`, `settleUsage`. It locks one row, reserves before the act and settles after. This is on main and tested.
- BRANCH part 39 (design only): the same idea for money, with a cap per month and per run. See section 14.

Why neither fits unchanged:

- They count what **we** pay per call. Ad spend is made by the vendor, later, from a budget that we set.
- So the thing to reserve is the **committed budget** (daily budget times remaining days, or a lifetime budget), and the thing to settle is the vendor's reported spend.
- Vendors may spend more than a day's budget on one day, and report late. The research files must give the rule per platform. Where a hard limit exists at the vendor, set it as well.
- Months are the tenant's or the account's, not UTC. Accounts may have different currencies, so a total limit needs one rate that is fixed and stored.
- Lock one row per tenant and month `for update` before any change that raises spending. Pausing and lowering must never wait for a budget.

## 13. Numbers and names in use

### Migrations from 3600

| Where | Tenant | Platform |
| --- | --- | --- |
| main | 3600 to 3606, 3620, 3621, 3700 to 3702, 3720, 3721, 3723, 3724, 3740, 3790, 3810, 3830 | 3600, 3722, 3741, 3791, 3800 |
| part 39 branch | none new; plans 3900 to 3999 (tenant 3901, 3920 and on) | plans 3900 |
| part 40 branch | none new; plans 4000 to 4099 | same block |
| TINB2 branch | 3610 to 3614 | 3610 |
| TINT branch | 3750 to 3752 | none |
| TINB4 branch | none new; its brief plans 3630 and 3631 | none |

- **4100 to 4199 is free.** All `origin/claude/*` branches were searched: the highest migration file is 3830, and no text reserves a number from 4100 on.
- A number is used once across tenant and platform folders in practice (3720, 3721 tenant; 3722 platform). Keep that.
- The board of parts is `state.json` on `origin/claude/coord`. It gives out parts 39 and 40. **Part 41 was not registered** when it was read. Register part 41 and the block 4100 to 4199 there with the board's tool before the first track starts.

### Names

- **No collision found.** No feature key, procedure namespace, package, table or job on main or the four branches starts with `ad` (as a word), `ads`, `advert`, `campaign` or `marketing`.
- `ads` is free as feature prefix, procedure namespace, table prefix (`tenant.ads_*`), job prefix and server folder.
- Words to be careful with:

| Word | Used for |
| --- | --- |
| `admin` | Packages, apps and roles. A search for names starting `ad` finds them |
| `campaign` | A scope of trial offers (`platform.trial_offers`, `trialOfferScopeSchema`) |
| `marketing` | A reserved subdomain; part 39 also plans an email marketing module |
| `ads` | BRANCH TINB2: message `referral` data with `ad_id`, `ad_title`, `source: 'ADS'` |
| `budget` | BRANCH part 39: `tenant.leadfinder_budget_months` |
| Meta ad library | BRANCH part 39 plans it as a source for finding leads |

- Some ad blockers block requests whose path contains `/ads/`. A browser screen that calls `/api/.../ads/...` could fail for some users. **`advertising` is the safer word for procedure names**; decide this before the first contract file. Table and folder names do not matter for it.

## 14. Unmerged neighbours

None of this is on main.

### (a) Part 39, lead finding: `docs/design/part-39.md`

- **Ledger (4.7).** Tables `tenant.leadfinder_budget_months (tenant_id, month, reserved_minor, spent_minor, currency, updated_at)` and `tenant.leadfinder_reservations`. Functions `reserve(db, { runId, step, purpose, purposeKey, estimateMinor, runCeilingMinor, stepCeilingMinor }, opts)`, `markStarted`, `settle(db, id, actualMinor, meters?)`, `release`, `monthUsage`, `runUsage`, `capsOf`.
- Reasons for "no": `no_cap`, `month_cap`, `run_cap`, `step_cap`. **No cap means no spending**, the same rule as part 41. A started reservation cannot be released, only settled.
- It is in US dollars, by UTC month, with the module's name in its tables. Take the design, not the tables.
- **Results (4.9).** `recordOutcome(db, OutcomeEvent) → { id, duplicate }` and the procedure `leadfinder.outcomes.record`. `OutcomeEvent { channel, sourceKey, lead, kind, valueMinor?, currency?, reason?, occurredAt, testGroup?, history?, signerRole? }`. Kinds: `attempted`, `reached`, `replied`, `meeting`, `proposal`, `won`, `lost`, `opt_out`, `bounced`, `unreachable`. `channel` with `sourceKey` is unique.
- The `lead` is `{ planId, businessId }` or `{ recordTypeId, recordId }`. The second form suits ad leads. Its deal events count only as history, since a deal has no link to a lead.
- **Learning (4.10).** `NumbersVersion` compares test groups: `insufficient_data`, `a_better`, `b_better`, `no_difference`, `inconclusive`. Reuse the method for ad texts if it merges first.
- Rule for part 41: keep an own small interface for outcomes, with the same words for kinds, so one side can feed the other later. Do not wait for part 39.

### (b) Part 40: `docs/design/part-40.md` section 13.3

It avoids collisions like this. Part 41 should do the same:

- Its own number block and names, registered on the board. Documents change only on the design branch. Each track is claimed by one chain. A track starts only when what it needs is merged.
- Shared files:

| File | Whose | Rule |
| --- | --- | --- |
| `connectors/registry.ts`, `connectors/call.ts` | TINB2, TINT | **Not edited until both are merged** |
| `adapters/model.ts` | T13D, T13E, T13F | Call, do not edit |
| `ai/tasks.ts` | T13E, T13F | One line per task |
| `workflows-trigger.ts` | TINT | Do not edit |
| `builder.ts`, `members.ts` | T12D, T13E | Do not edit |
| `csv.ts` | T06C, T12D, TS9A | Call, do not edit |
| `features.ts`, `tenant-tables.ts`, index files, `docs/DECISIONS.md` | everyone | One added line each |

- Merge only when green, not while another chain holds the merge lock, and not between pull requests another chain has lined up.
- It notes `googleapis` (Apache-2.0) as good for reading types only: calls must go through the gate. The same holds for any vendor SDK that opens its own connections.
- **TINT is paused until the owner says otherwise.** Waiting for "both merged" may take long. Plan advertising so that its first tracks need no change of `registry.ts` or `call.ts`.

### (c) TINB2: Meta

- Variables `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`. Use the same Meta app for ads or say why not. The OAuth layer expects `OAUTH_META_CLIENT_ID` and `_SECRET`, so the same values may appear twice.
- `packages/server/src/inbox/meta/signature.ts`: `META_SIGNATURE_HEADER`, `metaWebhookSecretsFromEnv`, `metaSignature`, `verifyMetaSignature(appSecret, rawBody, header)`, `verifyMetaWebhook(request, secrets)`, `safeEqual`.
- `inbox/meta/graph.ts`: `DEFAULT_GRAPH_API_VERSION` (`v27.0`), `GRAPH_HOST`, `graphUrl(path, query, version)`, `graphRequest({ method, path, query, json, secret, version })`, `isGraphId`, `secretPlaceholder`. `inbox/meta/errors.ts`: `graphFailure`.
- Connectors `meta_messaging` (feature `inbox.meta`) and `whatsapp_cloud` (`inbox.whatsapp`).
- **It has no Facebook sign-in.** A person pastes the page token. A sign-in for ads would be new.
- Webhook `GET|POST /api/inbox/hooks/meta` serves all tenants and reads message events only. Meta sends lead-form events (`leadgen`) for the object `page` to the same address, one per app. So part 41 adds a branch to this route after TINB2 merges, or uses a second Meta app, or reads leads by schedule first. **Reading by schedule needs no waiting.**
- It keeps `referral` data (`ad_id`, `ad_title`) of messages that began at an ad. That gives the ad origin of chat leads for free.

### (d) TINT: vendor connectors

- Connector files `connectors/types/hubspot.ts`, `gohighlevel.ts`, `housecall-pro.ts`: fixed host, pasted token or API key, no OAuth.
- One adapter per vendor in `integrations/adapters/*.ts` with `defineAdapter`. `IntegrationAdapter { key, connector, objects, push(conn, object, payload, idempotencyKey, known?, options?) }`. `IntegrationError(code, { lasting, retryAfterSeconds })`. This is the pattern for one advertising adapter per platform.
- `deliverOnce` with the journal `tenant.integration_events`: claim for 120 s, then send, then mark. Retries after 1 min, 5 min, 15 min, 1 h and 4 h, inside 24 h. **The best pattern for offline conversions and for campaign changes.**
- Tests: fake vendors in `packages/server/test/integrations/fake-vendors.ts`; live tests in `packages/server/test/live/*.live.test.ts`, run only with keys (`pnpm test:live`).
- A crash between "sent" and "marked" cannot be closed by a journal alone. For creating campaigns, also look for our own marker at the vendor before sending again.

## 15. Rules a new package must satisfy

### `pnpm verify`

`tools/verify.mjs` runs `tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint`, `pnpm check` and `pnpm test`. It must exit 0. HOWTO 979 explains how it is kept under its time limit. The acceptance run `tools/accept/run.mjs` also has a total time and was nearly full on 16 December: keep new tests short.

### `pnpm check`

`tools/checks/run.mjs` runs the list of `tools/checks/index.json`:

| Group | Checks |
| --- | --- |
| Structure | `layout`, `imports`, `auth-imports`, `staff-jobs`, `markers`, `pins`, `no-eval`, `script-sandbox` |
| Data | `db-access`, `migrations`, `record-tables`, `log-tables`, `connector-call-sources` |
| Product rules | `no-crm-code`, `feature-keys`, `quota-sites`, `notify-only`, `egress-only`, `ai-tasks`, `public-api` |
| Text and look | `literal-text`, `logical-css`, `design-colors` |
| Contracts and tests | `contract`, `frozen`, `pending --none`, `findings --report`, `e2e-gate`, `selftest` |
| Documents and hosting | `claude-md`, `ci-workflow`, `deploy-config`, `deploy-build`, `runbook`, `env-example`, `settings-docs`, `licences` |

### Layout and imports

- `layout` knows 4 apps (`client`, `admin`, `portal`, `worker`) and 33 packages: `ui`, `i18n`, `db`, `jobs`, `records`, `permissions`, `purchasing`, `config`, `workflow`, `blocks`, `blocks-staff`, `runtime`, `builder`, `print`, `api-contract`, `api-contract-admin`, `server`, `server-admin`, `settings-registry`, `egress`, `formula`, `money`, `stock`, `tax`, `country-packs`, `einvoice`, `script-sdk`, `script-sandbox`, `ai-evals`, `regions`, `scheduling`, `knowledge`, `ledger`. Any other folder fails.
- `imports` applies `.dependency-cruiser.cjs`: an import that is not in `allowed` fails.
- The module's rows for tenants go through `getTenantDb(tenantId)` and `commitChange`. No SQL joins platform and tenant schemas.

### Licences

- `tools/checks/licences.mjs` allows MIT, MIT-0, Apache-2.0, ISC, Unlicense, PostgreSQL, BSD (2, 3 and 0 clause). MPL-2.0 and a few more only for development tools.
- A package with no licence or its own terms fails. Vendor SDKs often have own terms: check first.
- Vendor SDKs also fail in practice when they open connections themselves (`egress-only`).

### Every procedure names a feature key

From `CLAUDE.md`: "Every block and API procedure names a feature key; new feature keys start off." `feature-keys` checks the names. Changes to tenant isolation, sign-in or permissions need an independent review that did not see the work.

### Builder rules of `autobuild/RULES.md`

- **Rule 14, "Use existing code".** Quote: "Before writing a piece that is not specific to this product (a parser, a protocol client, a file format, a date or money routine, a connector to a public API, a UI widget), look for existing code that already does it: first an installed npm package, then a maintained package on the npm registry, then files on GitHub."
  - Only licences of the list above. A copied file gets a row in `THIRD_PARTY.md`. Never copy from n8n, from the projects of `docs/SPEC.md` section 4, or from AGPL, GPL, LGPL, SSPL, fair-code or business-source projects. n8n's nodes may be read to learn which calls are needed.
  - One short search per step that qualifies. "A well-known integration API or its SDK" qualifies, so **each platform adapter step must search and write the result in its report**.
  - AI: "never write an own AI harness". Loop, tools, retries, streaming and structured output come from the AI SDK through the model adapter. Own code only for tenant isolation, permissions, limits, audit and the feature's prompts, tools and rules.
- **Rule 15, "The owner's own channels and connectors".** Messaging channels, "social media connectors", calendar and CRM connectors are ported from `github.com/Abdes77/customer-support`, branch `claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, "not written anew". "New code only where the source has nothing or its code cannot be adapted; the step report says why."
  - Before a port, look at main first: "never port a second copy".
  - **To do for the designer:** check that repository for Meta, Google or lead-form code before writing an adapter. This inventory did not read it.
- **Rule 16, "No new UI until the owner's mockups".** Quote: "Build no new screen, page, visual part of a block or layout. New features are built as data, logic, API procedures and background work, proven by API-level and unit tests (no new browser test for a new screen)." Every screen left out becomes a line for `autobuild/UI_DEFERRED.md`: track, step, what the screen must do, which procedures it calls.
  - The first connection to an ad platform needs a browser for the vendor's own sign-in page. `connections.oauth.start` returns the address and the finish route exists, so no new screen is needed.
- Also: builders never edit `autobuild/specs/**`, `docs/design/**`, `docs/REQUIREMENTS.md` or `docs/plan/**` (section "Environment").

## What must be built (summary)

1. Connectors and adapters per platform, with refusal reasons, `retry-after` and pacing.
2. Meta's and TikTok's own token steps, and platform secrets for connectors.
3. Tables: ad accounts, campaigns copy, daily figures, plans, proposals, change journal, conversion journal, lead receipts, spending limits and ledger.
4. The spending guard over committed budgets, and the stop switch.
5. The approval of a plan (proposal table and decide procedure).
6. The lead route or the scheduled lead read, and a platform routing table.
7. The origin of a lead (platform, campaign, ad, click id) and the link from a sale back to it.
8. AI tasks for plans and ad texts, with length and rule checks and evaluation cases.
9. One workflow step, and a guard that keeps `callConnector` away from operations that spend.
