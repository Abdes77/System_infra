# Part 37: modules recycled from the owner's customer-support code

Source: `docs/DECISIONS.md`, line "OWNER (10 December 2026, in the chain session): recycle as much
as possible that is going to be useful for our full ERP and AI solution, just try to have things
in different modules we can combine if we want, the knowledge crawl for example will be useful."
Port source (builder rule 15): `https://github.com/Abdes77/customer-support`, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. Part 36 (the unified
inbox, tracks TINB to TINB4, `docs/design/part-36.md`) ports the channels, the AI reply, handoff
and leads; this part ports every other package that is useful to the ERP and its AI, each as its
own module. Part 37 is new: its migration numbers are `3700` to `3799` (`autobuild/CHAIN.md`,
rule 1) and its requirement ids `Q37.<n>`.

## 1. What this delivers, and what stays out

Twelve tracks, each one module with a narrow interface, usable alone or combined:

| Track | Module | Interface others use | Needs |
| --- | --- | --- | --- |
| TKNW | Knowledge base: website crawl, facts, retrieval | `retrieveKnowledge(tenantId, query)`, `coreFacts(tenantId)` | merged only |
| TKNW2 | Knowledge in AI answers; industry playbooks | the inbox prompt's knowledge block and tool; `playbookFor(tenantId)` | TKNW, TINB3, T13C |
| TSCH | Scheduling: availability engine, bookings, Calendly | `@erp/scheduling` (`freeSlots`), `scheduleSlots`, `book`, `cancel` | merged only |
| TSCH2 | Booking from the inbox AI; Google and Microsoft calendars | AI tools `offer_times`, `book_meeting`, `cancel_meeting` | TSCH, TINB3, TOAU |
| TOAU | OAuth 2 connections for connectors | `ConnectorDef.oauth`, `connections.oauth.start`, the callback, token refresh | merged only |
| TINT | Integrations behind one adapter: HubSpot, GoHighLevel, Housecall Pro | `IntegrationAdapter`, sync rules, the delivery journal | merged only |
| TINT2 | Jobber and ServiceTitan (OAuth) | two more `IntegrationAdapter`s | TINT, TOAU |
| TEVL | AI evaluation toolkit | `@erp/ai-evals` (scenarios, simulated customer, judge, runner, baseline, report) | merged only |
| TEVL2 | Evaluation set of the inbox AI | `pnpm ai:eval:inbox` | TEVL, TINB4 |
| TSET | Typed settings registry | `@erp/settings-registry` (`defineSetting`, fields, layers, presets), `settings.module.*` | merged only |
| TOBX | Observability extras: per-process route limiter, readiness rules | `routeLimiter`, `GET /api/health/ready` | merged only |
| TWEM | Chat widget client (logic only) | `@erp/inbox-widget-client` | TINB2 |

Out (stays in TCH, built last): SMS, Gmail and Microsoft 365 mailboxes (they can use TOAU once
both exist), voice notes, photo analysis, emergency escalation by phone, automatic follow-ups,
the lead-data import of `packages/knowledge/src/import` (the platform has CSV import,
`procedures/csv.ts`, and T09F's data sources), the source's outgoing webhooks (T09E), its Sentry
client and scrubbing (TOBS is merged and does both), its sign-in, people, admin and portal code
(the platform has its own: T01A, T05, T12, T20), every screen.

`apps/web` of the source is not a module: its server code is glue for Next.js. The parts worth
reading are used by the tracks that own the subject (section 9).

## 2. Design decisions

**M1. One module, one package or folder, one feature key family.** Pure code (no database, no
network) goes in a package under `packages/` with no `@erp/server` import, so any other part, a
worker or a test can use it alone: `@erp/knowledge`, `@erp/scheduling`, `@erp/ai-evals`,
`@erp/settings-registry`, `@erp/inbox-widget-client`. Server code (tables, jobs, procedures,
calls out) goes under `packages/server/src/<module>/`. Feature keys start with the module's
subject (`knowledge.*`, `schedule.*`, `integrations.*`, `settings.module`) and start off.
Modules never import each other's server folders; they meet through the interfaces of section 1.

**M2. Calls out through the gate; OAuth added to the gate's connectors, not beside them.** The
crawl fetches pages with `egress()` and a policy naming the site's own host (and its `www.`
twin), redirects only inside it, 2 MiB per page; the source's `safe-fetch.ts` is not ported
(the gate already does what it does). Every vendor API (Calendly, HubSpot, GoHighLevel, Housecall
Pro, ServiceTitan, Jobber, Google and Microsoft calendars) is a connector of T08A's registry. TOAU
adds OAuth 2 (authorization code with PKCE, client credentials, refresh) to the registry as an
optional member `oauth` of `ConnectorDef`, the tokens sealed in the connection's secret box;
`docs/HOWTO.md` "Add a connector" says "OAuth is not supported" today, and TOAU changes that line.
Rejected: the source's three separate OAuth modules (integrations, scheduling, email).

**M3. Data that people work with is records; machinery is tables.** Bookings are records of a
record type bound by key (`schedule_booking` in `templates/crm`, design of TSCH), as the inbox
binds its types (part 36, D2). Knowledge facts are module rows (`tenant.knowledge_items`), not
records: they are text the AI reads, edited by administrators, with ranks and sources the record
store has no use for, and they are never record data copied elsewhere. Integration deliveries,
crawl pages, OAuth states and settings values are module rows.

**M4. AI through the platform adapter.** Fact extraction (TKNW), playbook generation (TKNW2), the
simulated customer and the judge (TEVL) call `askModel` of `packages/server/src/adapters/model.ts`
through a seam of their own, with a scripted stand-in in tests, as part 36 D12 does. Playbook
generation uses the model's web search, which only T13C's adapter (on `@anthropic-ai/sdk`) can
ask for; so TKNW2 needs T13C. `@erp/ai-evals` takes the model as an injected port and never
imports the server.

**M5. Evaluations next to T13C, not instead of it.** T13C (prepared) builds the evaluation world
and runner for the `chat` task under `packages/server/test/ai-eval/` with its own case format
and KPI. `@erp/ai-evals` is the library: scenarios with personas, a simulated customer, rule
checks, a judge with a rubric and calibration, baselines and reports. TEVL changes nothing of
T13C; TEVL2 uses the library for the inbox tasks. Whichever of T13C and TEVL merges second may
offer T13C's runner the library's judge; that is a later choice, not a need.

**M6. Settings registry as a library first.** The source's settings package declares every
setting once (schema plus a form description), resolves it through layers and documents itself.
TSET ports the machinery, not the source's catalogue (persona, qualification and the rest are
home-services settings): layers are platform default → staff preset (by plan or segment, staff
package) → tenant value. The inbox tracks keep their `jsonb` settings columns (designed before
this part); moving them onto the registry is a small later change once both exist, not a need.

**M7. Observability: only what TOBS lacks.** TOBS (merged) sends errors to Sentry and
`adapters/scrub.ts` scrubs them. TOBX ports the in-process fixed-window limiter (a first line
before the database counters on open routes: webhooks, the widget) and the readiness rules (a
pure verdict from facts: database, queue lag, configuration). T11D (prepared: health, alerts)
owns dashboards and alerts; TOBX's `GET /api/health/ready` is the fact source T11D may read.

**M8. The widget client is logic; its look waits.** `@erp/inbox-widget-client` holds the session,
sending, polling with backoff, token storage per origin and the bundle build (esbuild, MIT); the
bubble, the message list and the styles of the source's `main.ts` and `styles.ts` go to
`autobuild/UI_DEFERRED.md`. The source's Supabase Realtime client is not ported: the platform has
no such channel; polling until part 6's live updates.

**M9. Staff code stays in the staff packages.** Industry playbooks are maintained by staff
(`packages/server-admin`, the staff procedures and the staff jobs); presets of the settings
registry likewise. A tenant reads the published result only.

## 3. Data (numbers in the part's block)

| Track | Migrations | Tables |
| --- | --- | --- |
| TKNW | tenant `3700`–`3702` | `tenant.knowledge_sources (tenant_id, id, kind 'website', url, host, status, last_crawl_at, last_error_code, pages_found, version, …)`; `tenant.knowledge_items (tenant_id, id, source_id null, origin ('manual','website','import'), category, title, content, quote, pinned, archived_at, edited_by, position, search tsvector generated from title and content, updated_at, …)` with a GIN index and a cap of 500 active items; `tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth, fetched_at, content_hash, error_code, primary key (tenant_id, source_id, url_hash))` |
| TKNW2 | tenant `3710`; platform `3711` | `tenant.knowledge_playbook_overrides (tenant_id, section, content jsonb, version, …)`; `platform.knowledge_playbooks (segment, version, document jsonb, sources jsonb, status, published_at, …)` written by staff |
| TSCH | tenant `3720`, `3721`; platform `3722`; CRM type `schedule_booking` (id `0190f200-0000-7000-8000-000000037201`, fields `...0372NN`) | `tenant.schedule_settings (tenant_id, bindings jsonb, rules jsonb, …)` (meeting hours, buffers, lead time, max per day, time zone); `tenant.schedule_holds (tenant_id, booking_id, type_id, starts_at, ends_at, state, calendar_event_id, …)` (machinery of a booking record); `platform.schedule_hook_routes (kind, external_id, tenant_id, connection_id)` for Calendly's webhook |
| TSCH2 | tenant `3730` | `tenant.schedule_calendars (tenant_id, connection_id, calendar_id, time_zone, busy_cache jsonb, synced_at, …)` |
| TOAU | tenant `3740`; platform `3741` | `tenant.integration_oauth (tenant_id, connection_id, expires_at, scopes text[], refresh_failed_at, …)` (the tokens are in the connection's secret box); `platform.oauth_states (state_hash, tenant_id, connection_id, code_verifier_box, created_at)` (the callback names no tenant until the state is found; rows live 10 minutes) |
| TINT | tenant `3750`, `3751` | `tenant.integration_sync_rules (tenant_id, id, connection_id, type_id, events text[], mapping jsonb, min_conditions jsonb, active, …)`; `tenant.integration_events (tenant_id, id, rule_id, record_id, type_id, event, idempotency_key, state, attempts, external_id, error_code, next_attempt_at, …)` (the journal; unique `(tenant_id, rule_id, idempotency_key)`) |
| TINT2 | none | |
| TEVL | none | results are files |
| TEVL2 | none | |
| TSET | tenant `3790`; platform `3791` | `tenant.module_settings (tenant_id, module, key, value jsonb, version, updated_by, updated_at, primary key (tenant_id, module, key))`; `platform.module_setting_presets (preset, module, key, value jsonb, …)` written by staff |
| TOBX | none | |
| TWEM | none | |

Every tenant table: primary key starting with `tenant_id`, no foreign key, `tenant_fn.protect`,
Drizzle description, row factory, `client-role.extras.json` line. Platform tables only through
definer functions. No online step: nothing existing changes.

## 4. Server and API (names; the specs hold inputs and outputs)

- TKNW: procedures `knowledge.sources.list`, `.add`, `.remove`, `.crawl`; `knowledge.items.list`,
  `.create`, `.update`, `.archive`, `.pin`; `knowledge.search` (members, for answers); jobs
  `knowledge.crawl` (slices, cursor in `knowledge_crawl_pages`), `knowledge.extract`; features
  `knowledge.core`, `knowledge.crawl`.
- TKNW2: inbox prompt block and tool `look_up_facts` (in `inbox/ai`, read-only, the turn's tenant);
  staff procedures `staff.playbooks.*` and staff job `staff.playbooks.generate`; tenant
  `knowledge.playbook.get`, `.override`, `.reset`; feature `knowledge.playbooks`.
- TSCH: `@erp/scheduling` (`freeSlots`, `busyFrom`, `preferenceOrder`, zone-safe time helpers);
  procedures `schedule.settings.get`, `.set`, `.bind`, `schedule.slots`, `schedule.book`,
  `schedule.cancel`; connector `calendly`; route `POST /api/schedule/hooks/calendly`; jobs
  `schedule.calendly.sync`, `schedule.holds.sweep`; features `schedule.core`, `schedule.calendly`.
- TSCH2: connectors `google_calendar`, `microsoft_calendar` (OAuth through TOAU); job
  `schedule.calendars.sync`; the three AI tools in the inbox engine; feature `schedule.calendars`.
- TOAU: `ConnectorDef.oauth`; procedures `connections.oauth.start` (returns the provider's URL),
  `connections.oauth.status`; route `GET /api/connections/oauth/callback`; job
  `connections.oauth.refresh`; feature `connectors.oauth`.
- TINT: `IntegrationAdapter { key, connector, objects, push(conn, object, payload, key) }`;
  connectors `hubspot`, `gohighlevel`, `housecall_pro`; procedures
  `integrations.rules.list`, `.create`, `.update`, `.remove`, `.test`, `integrations.events.list`,
  `.retry`; jobs `integrations.plan` (on `records.created` and `records.updated` of a rule's type),
  `integrations.deliver`; features `integrations.core` and one per vendor.
- TINT2: connectors `jobber`, `servicetitan` (client credentials); features `integrations.jobber`,
  `integrations.servicetitan`.
- TEVL: `@erp/ai-evals` only; command `pnpm ai-evals` for the library's own self-test.
- TEVL2: `pnpm ai:eval:inbox [--live]`, results under `docs/ai-eval/` in the format T13C writes.
- TSET: `@erp/settings-registry`; procedures `settings.module.get`, `.set`, `.reset`; staff
  `staff.settingPresets.*`; feature `settings.module`.
- TOBX: `routeLimiter({ windowSeconds, max, maxKeys })` middleware; `GET /api/health/ready`
  (no tenant data; answers `200`/`503` with codes only).
- TWEM: `@erp/inbox-widget-client` (`createWidgetClient({ baseUrl, key, storage, fetch })`:
  `start`, `send`, `onMessages`, `stop`); `pnpm build:widget` writes the script.

## 5. Isolation, sign-in and permissions

Independent review (Opus at high, an agent that did not see the work; Fable owed) for: the crawl's
gate policy (TKNW: no host but the site's, no private address); the OAuth callback and state
(TOAU: a state of tenant A cannot finish a flow in tenant B, PKCE, tokens never returned); the
Calendly route (TSCH: signature first, route to one tenant); sync rules (TINT: a rule pushes only
fields of its own type the rule's creator could read, never hidden fields; the journal re-checks
ids); the knowledge tool in replies (TKNW2: only the turn's tenant); settings layers (TSET: a
tenant cannot write a preset); the widget client (TWEM: token kept per origin, nothing in global
scope). Each track's spec lists its attack cases for K1 and its matrix lines for K2.

## 6. Frozen contract clauses changed

None expected. TSCH's booking writes and TINT's planning read records through a system store:
each adds its one file to `system-importers.allow.json` and `docs/contracts/permissions.md` §6.1
with a record line and an independent review, as part 36 does. TOAU changes `docs/HOWTO.md` ("Add
a connector"), not a contract.

## 7. What people notice

Nothing until a tenant gets a module's feature key. No new screen: each spec lists its screens for
`autobuild/UI_DEFERRED.md`.

## 8. Stand-ins and owner work

Every vendor runs against fakes and recorded fixtures (the source's `fake-crms.ts`, `fakes.ts`,
Calendly fixtures, scripted model). `docs/HUMAN_TODO.md` lines, written by the steps that need
them: OAuth apps at Google, Microsoft and Jobber with their client ids and secrets
(`OAUTH_<VENDOR>_CLIENT_ID`, `_SECRET`) and the redirect URL; a HubSpot private app, a
GoHighLevel, Housecall Pro and ServiceTitan sandbox; a Calendly account; each with its
`pnpm test:live` command. `docs/ACCOUNTS.md` is read first; none of these is there today.

## 9. The source's `apps/web` server code, by owner track

| Source | Read or ported by |
| --- | --- |
| `src/server/inbox.ts`, `app/(admin)/_actions/inbox.ts` | TINB (TINBS11: the list and timeline queries' shape) |
| `src/server/email/routes.ts` (IMAP parts), `src/server/pipeline/index.ts` (composition) | TINB (TINBS10, TINBS11) |
| `src/server/widget/{http,routes}.ts`, `src/server/whatsapp/*`, `src/server/meta-pages/*` | TINB2 (TINB2S06, TINB2S09, TINB2S10) |
| `src/server/handoff/routes.ts` | TINB3 (TINB3S08) |
| `src/server/leads.ts` | TINB4 (TINB4S08) |
| `src/server/knowledge/*`, `app/(admin)/_actions/knowledge.ts`, `playbooks.ts` | TKNW, TKNW2 |
| `src/server/scheduling/routes.ts` | TSCH |
| `src/server/integrations/routes.ts`, `app/(admin)/_actions/connections.ts` | TINT, TOAU |
| `src/server/health/readiness.ts` | TOBX |
| `src/server/auth/*`, `people/*`, `admin/*`, `portal.ts`, `_actions/{people,business,settings,alerts}.ts` | not ported (the platform has its own) |
| `src/components/**`, `src/app/**` pages | not ported; listed in `autobuild/UI_DEFERRED.md` as reference for the owner's mockups |

## 10. Interfaces other parts rely on

`retrieveKnowledge(tenantId, query, { limit }) → { id, category, title, content }[]` and
`coreFacts(tenantId)` (TKNW, `packages/server/src/knowledge/retrieve.ts`); `freeSlots(rules, busy,
now)` (`@erp/scheduling`); `ConnectorDef.oauth` (TOAU); `IntegrationAdapter`
(`packages/server/src/integrations/adapter.ts`); `@erp/ai-evals`' `Scenario`, `runSuite`,
`judge`, `compareBaseline`; `defineSetting`, `resolveSetting` (`@erp/settings-registry`);
`routeLimiter` (TOBX). Assumed about T13C: web search is available through its adapter (TKNW2's
playbook generation only).

## 11. Corrections

- New part 37 for `docs/plan/BUILD_ORDER.md` and `autobuild/tracks.json` (twelve tracks, table in
  `autobuild/designs/modules-cs.md`). TCH loses knowledge, scheduling, integrations, evaluations,
  settings and the widget client from its remainder; it keeps what section 1 lists as out.
