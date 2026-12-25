# Review H: the outer doors that are not sign-in

25 December 2026. Code as on main `3ba862cac` (the working tree's `packages/` and `apps/` do not differ from it). The reviewer did not see the work being made and judged the code, not the reports. Nothing of the product, its tests or the git state was changed.

Read first: `CLAUDE.md`, `docs/REQUIREMENTS.md` section 12, `docs/THREAT_MODEL.md` (API keys, outgoing webhooks, network allow-lists, "What is accepted"), the finding headings of `autobuild/FINDINGS.md`, `docs/security/findings.json` and of reports A to F in this folder. Nothing listed there is reported again; the client address behind a proxy (C-1) is left out everywhere it would apply (per-address limits, the network allow-list on `/api/v1`, the addresses in a key's hourly use).

Result in one line: no door was found that shows a field or record to the wrong caller, takes an unsigned or repeated event, or credits an event to another tenant. Three limits are passed by a second path; each was shown with a run.

## 1. How the findings were proven

Each finding was shown with a throw-away vitest file placed in `packages/server/test/zz-review-h/` for one run and deleted afterwards. The copies and the output are kept in `/tmp/claude-0/s/418002599696/scratchpad/review-h/`. Every run went through `flock /tmp/claude-0/s/418002599696/scratchpad/db.lock timeout 300 pnpm exec vitest run <one file>`. A passing probe means the defect was reproduced: the probes assert the wrong behaviour. Each probe made its own tenant; nothing was dropped.

| Probe | Output | Result |
| --- | --- | --- |
| `h1-workflow-quota.test.ts` | `out-h1.log` | 1 passed (H1) |
| `h2-widget-storage.test.ts` | `out-h2.log` | 1 passed (H2) |
| `h3-schedule-calls.test.ts` | `out-h3.log` | 1 passed (H3) |

## 2. Proven findings

### H2 (medium): a website visitor stores files past the workspace's storage limit

- **Where:** `packages/server/src/inbox/widget/service.ts:554-626` (`startUpload`). It writes the file row and signs the upload link without asking the quota `storage.bytes`. The member's way in, `files.uploadStart`, is refused by `meta.quota` (`packages/api-contract/src/contract/files.ts:33`, asked in `packages/server/src/middleware/rpc.ts:323-328`). These are the only two callers of `signUpload`. `storageLeft` (`packages/server/src/kept-files/storage.ts:45`), which asks the limit against the bytes stored now, has no caller in `src`.
- **Scenario:** a workspace has the website chat on and a storage limit. Anyone who opens the workspace's public site has the widget key. They start a session, start an upload, put the bytes, and send the message; the file is kept with the conversation. No sign-in is needed. The route's own limits are 10 new sessions an hour per address and key, 30 messages a minute per session (a start and its message count one each), 25 MiB a file (`adapters/object-store.ts:49`), 3 unsent files at a time. That is about 15 files, 375 MiB, a minute for one session. The stored bytes then count against the workspace (`usage-sweep.ts:73-80` sums every finished file), so once the next measure has run its own members get `402` on every upload while the visitor's uploads go on.
- **Proof (`h2-widget-storage.test.ts`, passed):** a tenant with `storage.bytes` 1, 1,000 bytes measured, limits enforced. A member's `files.uploadStart` answers `402`. A visitor's session with the widget key: upload start `200`, the bytes `200`, the message `200`; the file row is `scanning`, a status the storage measure counts.
- **Smallest repair:** in `startUpload`, before the commit, ask `storageLeft({ tenantId, limits }, auth.db, upload.size)` with the limits of the `tenant_runtime` row the service already reads (`service.ts:223`), and answer the one refusal. Ask the same where the inbox stores a provider's attachment (`inbox/media.ts`), or record in `docs/DECISIONS.md` that inbound files are outside the quota.

### H1 (low): a workflow creates records at a used-up record limit

- **Where:** `packages/server/src/workflows/steps/createRecord.ts:96`. The step calls `store.create` without asking the quota `records.count`. Every other way a person or a program creates a record asks it: `records.create` and `records.importStart` by `meta.quota` (`middleware/rpc.ts:323-328`, and through an API key `api-keys/stage.ts:268-271`), a CSV import (`procedures/csv.ts:544-550`), a scheduled import (`import-schedules/fire.ts:198-200`), the assistant's confirmed create (`ai/actions.ts:502`), the portal (`portal/data.ts:85`). Neither `docs/design/part-06.md` nor `part-08.md` names workflows as outside the quota.
- **Scenario:** a workspace at its record limit gets `402 QUOTA_EXCEEDED` on every create. A member who may publish workflows (or an outside system with the secret of an incoming-call endpoint, `POST /api/hooks/:hookId`, 120 calls a minute) starts a workflow with a `createRecord` step; each run adds a record, up to the month's run limit.
- **Proof (`h1-workflow-quota.test.ts`, passed):** `records.count` 1, 5 measured, enforced. `records.create` of the administrator answers `402`. A button workflow with one `createRecord` step, run as a service role, then runs to its end and the type has one record more ("Copy of First").
- **Smallest repair:** in the `createRecord` runner ask `quotaRefusal({ tenantId, limits }, 'records.count')` with the limits the step job already holds (`jobs/workflows-step.ts:271`), and fail the step with a code of its own (`quota_exceeded`, with its catalog text).
- **Same root, read and not run:** the creates that an outsider causes also ask no quota: a first message on a channel makes the lead's records (`inbox/ingest.ts:896`, `inbox/outbound.ts:386`), a booking (`schedule/book.ts:208`) and a Calendly delivery (`schedule/calendly-events.ts:207`). Refusing a customer's message for a full quota may be unwanted; decide it and write the decision down.

### H3 (low): scheduled imports call the outside system past the month's call limit and are not counted

- **Where:** `packages/server/src/import-schedules/fire.ts:162` (`connectorRows`). The firing neither asks the quota `datasources.calls_month` nor adds to its metric `datasource_calls`. The two request paths do both: `dataSources.rows` (`procedures/data-sources.ts:117-130`, `meta.quota` at `api-contract/src/contract/data-sources.ts:46`) and `importSchedules.preview` (`procedures/import-schedules.ts:64-75`, `meta.quota` at `import-schedules.ts:252`). `datasources/limits.ts:1-3` says every call that left the platform counts.
- **Scenario:** a workspace may have 10 schedules (`imports.schedules`), each firing on its schedule and up to 6 more times an hour by `importSchedules.runNow` (`import-schedules/store.ts:44, 365`). That is up to 43,200 manual firings a month beside the scheduled ones, each one call or more (a failed call is tried again), against a default limit of 20,000, and the usage shows none of them. A workspace whose limit is used up by its screens keeps calling through its schedules.
- **Proof (`h3-schedule-calls.test.ts`, passed):** `datasources.calls_month` 1, 5 measured, enforced; the check the request path makes (`quotaRefusal`) refuses. An armed firing ends `done` with one request at the outside server and one import; after the import a manual firing makes a second request; `platform.usage_daily` holds no more `datasource_calls` of the tenant than before.
- **Smallest repair:** in `fire.ts` before `connectorRows`, ask `quotaRefusal` for `datasources.calls_month` and end the firing with a code (`quota_exceeded`, as for `records.count`); after a call that left (`callLeft`), write one `datasource_calls` item and `noteLocalUsage`, as `jobs/webhooks-deliver.ts:124-134` (`countCall`) does for its metric.

## 3. What was read, with a verdict per door

"Stands" means the code was read as it is on main and no defect of this review's kind was found in it.

| Door | Read | Verdict |
| --- | --- | --- |
| `/api/v1`: the request path | `app.ts` whole; `api-keys/stage.ts`, `access.ts`, `credentials.ts`, `kind.ts`, `format.ts`, `usage.ts`, `schema.ts` whole; `role-access.ts`; `middleware/rpc.ts` whole, for what the member path asks and the key path must too | stands. Host, credential naming the tenant, state, verify, state again, network, both rates, stage, feature, month quota, role, procedure quota: in that order, each refusal ends the request. The meta is found by the exact path and only by `POST`. Nothing of a person's access reaches the handler |
| `/api/v1`: keys | `procedures/api-keys.ts` 1-120, the limit and locks of `api-keys/store.ts` (140-146, 262-270); contract `api-keys.ts` | stands. Expiry and revocation are read on every request (`kind.ts:21-33`); the count against `api.keys_max` is under an advisory lock, so parallel creates do not pass it; a key acts with one role, there are no scopes besides it |
| `/api/v1`: what it serves | `api-contract/src/public.ts`, the eight public record procedures and `publicApi.self/schema` (`procedures/records.ts`, `search.ts`, `public-api.ts`) | stands. All eight go through the record store of the key's role; `publicApi.schema` expands tag rules (`rolesOf` default). Fields, filters, sorts and errors under a role were not judged again (report B, and `test/api-keys/attacks.test.ts` case 7) |
| Paging cursors | `packages/records/src/store/cursor.ts` whole, `list.ts` 115-140, 279-290, 414 | stands. A cursor is not signed, and need not be: it holds the fingerprint of the query and the last row's sort values and id, the sort is checked against the caller's access before the cursor is read, and a forged position is only another filter on fields the caller may already sort by. It names no tenant and no role and gives neither |
| Idempotency keys | `packages/db/src/command-log.ts` 60-135, `packages/records/src/store/commands.ts` 50-110 | stands. The row is keyed by tenant and command id and compared with user, staff id, key (`apikey:<id>`), action and object; another caller's id is `key_reused` with nothing of the first command. See suspicion S5 |
| Rate limits, front door | `limits/rate.ts` 1-120, `middleware/route-limiter.ts` whole, `OPEN_ROUTE_LIMITS` | stands as designed: in memory per process, a sliding log per tenant and subject; a refused key charges nothing. See S2 |
| Quotas and plan limits | `limits/quota.ts` whole, `limits/mode.ts`, `webhooks/limits.ts`, `datasources/limits.ts`, `config/src/fair-use.ts`, every caller of `quotaRefusal`, every caller of `store.create` and `signUpload` | **findings H1, H2, H3.** The count limits (`api.keys_max`, `webhooks.endpoints`, `imports.schedules`) are each counted under an advisory lock in the inserting transaction: parallel calls do not pass them. The measured quotas (60 s memory, measure job) are soft by design and were not reported for that |
| Feature keys outside the request path | `packages/jobs/src/run.ts:349-350` (a job's feature), `jobs/workflows-step.ts:249-253`, `workflows/runs.ts:395-407`, `import-schedules/fire.ts:120-126`, `jobs/webhooks-fanout.ts`, `jobs/webhooks-deliver.ts:112-121`, the hooks' own checks | stands. Every job has a feature; the jobs whose feature is `core` and whose work is a paid feature (workflow steps, scheduled imports) ask the keys themselves, with the non-payment stage |
| Outgoing webhooks | `webhooks/sign.ts`, `payload.ts`, `events.ts`, `limits.ts` whole; `deliver.ts` 1-330 and 435-507; `jobs/webhooks-fanout.ts`, `jobs/webhooks-deliver.ts` whole; locks and limit of `webhooks/store.ts` | stands. Signed over id, time and body; the payload is made at each attempt with the record store of the endpoint's role as published then, so a narrowed role narrows the next call; a deleted record is named only to a role that read every record of the type or to an address that had it; an attempt is claimed before the call; the month quota and the workspace's state are asked before each call. See S1 |
| Incoming: workflow hooks `POST /api/hooks/:hookId` | `routes/hooks.ts`, `workflows/hooks.ts`, `workflows/hook-signature.ts` whole; `jobs/workflows-cleanup.ts:169-177` | stands. 64 kB cap before anything; tenant by host, so another tenant's hook id is unknown; signature over the exact bytes, 5 minutes; the digest is the receipt, kept a day, so a repeat inside the window starts nothing; 120 a minute under the endpoint's lock; one `404` for every refusal. Refused calls not being limited is known (findings.json) |
| Incoming: email provider `POST /api/email/events` | `routes/email-events.ts` whole, `webhooks/sign.ts` | stands. Signature before parse; the tenant is the one the provider's message id was sent for; a status only moves forward, so a repeat changes nothing |
| Incoming: Meta and the test channel `/api/inbox/hooks/*` | `routes/inbox-hooks.ts` whole, `inbox/meta/signature.ts` | stands. Meta: app-secret signature over the bytes before any parse or lookup; each part lands in the tenant of its own account, and items naming another account are dropped. Test channel: the account of the unproven body is used for the route lookup only, then the channel's own secret proves the body. 1 MiB cap. What a staged message does afterwards is report D's |
| Incoming: Calendly `POST /api/schedule/hooks/calendly/:key` | `routes/schedule-hooks.ts` whole, `checkCalendlySignature` | stands. A 256-bit route key names the tenant, the link's own signing key proves the body (180 s), features and state after the proof. `applyCalendlyDelivery` was not read |
| Incoming: Stripe | not read (report E) | not judged |
| Website chat `/api/inbox/widget/*` | `routes/inbox-widget.ts` whole; `inbox/widget/service.ts` 92-100, 220-230, 400-475, 510-660; `limits.ts` | **finding H2.** Otherwise stands: key, features, channel state and allowed origin before a session; token, origin and session row before a message; one refusal after a floor |
| Open reads: health, readiness, manifest, branding colours, design default, public files, OpenAPI document | `routes/health.ts`, `manifest.ts`, `files.ts`, `openapi.ts`, `apps/client/server/index.ts` | stands. Health tells a reason word only; readiness tells its codes only to the holder of the cron secret; files serves the kinds `logo` and `app_icon` of the host's tenant only |
| Cron `GET/POST /api/internal/cron` | `routes/cron.ts`, `cron-secret.ts` whole | stands. Constant-time compare, an unset secret refuses everyone, the work is bounded by a time budget |
| Worker routes | `apps/worker/src/main.ts`, `apps/admin/server/worker.ts` | stands: the workers open no port |
| Local file stand-in `/api/files/local/*` | `routes/files-local.ts` 55-119 | stands: not mounted in production or with a bucket; the token fixes tenant, file, size, type and hash |
| SCIM `/api/scim/v2/*` | `routes/scim.ts` whole; seat and state checks of `scim/provision.ts` by grep | stands for the gate (feature, token of this tenant, own budget, failed-token limit, 1 MB body). The resources are report C's |
| OAuth return, sign-in options, SSO routes, hand-off | `routes/oauth-callback.ts` 60-133, `routes/signin.ts` 60-123 | read for open writes only; none found. Otherwise report C's |
| Portal open routes | `portal/routes/index.ts` whole | stands: name, title, colours, logo, a "shut" flag; nothing of a record |
| Forms, share links, unsubscribe links, a site script | searched in `packages/server/src/routes`, `portal/routes`, the apps' servers and the contract (`scope: 'public'` is `branding.get` alone) | main has no such route. `packages/site` is a renderer with no server route |

## 4. Suspicions, not proven

- **S1. One call with the old role's view.** `jobs/webhooks-deliver.ts:182-187` makes the body, then `claimAttempt` (`webhooks/deliver.ts:461-470`) checks again that the endpoint is active and its address unchanged (`url_since`), not that its role is still the one the body was made for. An endpoint edited to a narrower role in those milliseconds gets one more call with the wider fields, at the same address. Not run; the window is one database read wide.
- **S2. The per-address limits that count per hostname** (`middleware/route-limiter.ts:208-212`: `/api/v1/*`, `/api/hooks/*`, `/api/sso/*`) take the hostname as sent. A workspace reachable under several hostnames (its subdomain, a custom domain) gives one address one count per hostname. Not run.
- **S3. The storage and record limits on inbound data** (same root as H2 and H1): a provider's attachment (`inbox/media.ts`) and system files (print outputs, exports) are stored without `storage.bytes`; a first inbound message creates records without `records.count`. Read, not run.
- **S4. The website chat and a workspace read-only or shut for payment.** `inbox/widget/service.ts:223-225` asks for `status === 'active'` and the two features, not for the non-payment stage; whether the billing policy takes the features away in that stage was not followed. Not run.
- **S5. `key_reused` before the right to write.** `packages/records/src/store/commands.ts:72-81` claims the command id before the write's own `authorize`, so a caller who may not write the record learns that a command id was used by somebody else. Command ids are random UUIDs, so nothing practical follows. Not run.
- **S6. The record count in a refusal.** `402 QUOTA_EXCEEDED` on `/api/v1` carries `{ key, used, limit }` (`api-keys/stage.ts:270`, asserted by `test/api-keys/stage.test.ts`): a key of a role that reads few records learns how many records the workspace holds. The portal hides the same numbers (DECISIONS, T20BS05c). It is the workspace's own key, so this is a note, not a finding.

## 5. Not looked at

- The record store under a role: fields, filters, sorts, totals, labels, search order and timing, error texts (report B; `test/api-keys/attacks.test.ts` and `matrix.test.ts` were read by their case names only).
- The Stripe webhook and everything it applies (report E); `applyCalendlyDelivery`; what a staged inbox message does (report D); the adapters' parsers of provider bodies.
- `webhooks/deliver.ts` 330-435 and 507-625, `webhooks/store.ts` outside its locks and limit, `jobs/webhooks-cleanup.ts`, `webhooks/pause-alert.ts`.
- The egress gate that outgoing webhooks call through (report F).
- `limits/front-door.ts`, `limits/hourly-slots.ts`, `usage.ts`, `middleware/client-ip.ts` (being repaired), `middleware/host.ts` beyond `hostnameOf`.
- The SCIM resources, the SSO and SAML routes, the hand-off, `routes/audit-export.ts`, the portal's sign-in routes and procedures (report C).
- The staff API's open routes (`packages/server-admin/src/app.ts`: health, design default, its cron route, `ops-local-route.ts`).
- The AI month quota outside the request path (inbox replies, knowledge extraction, the workflow `ai` step): known as order 443 and the FINDINGS note of 22 December; not looked at again.
- No existing suite was rerun.

## 6. Counts

Proven findings: 3 (1 medium, 2 low), all of the kind "a limit passed by another path". Suspicions not proven: 6. Doors read: 21 rows above; 1 not judged (Stripe); 3 with a finding in them. Probes run: 3, each one file, 3 passed. Left in the shared test database: the three probe tenants.
