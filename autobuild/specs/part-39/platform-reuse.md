# Part 39, lead finding: what the platform already has (reuse map)

Written on 16 December 2026 for the designer of part 39. Read from the code of `main` at
`e8f6a76b` and from the chain's branch `origin/claude/final-build` (prepared, unmerged specs).
For each decision D1 to D14 of `NOTES.md` and each open fork: (a) on `main`, (b) prepared but not
merged, (c) missing, (d) constraints and traps, (e) the way with the least new code (evidence, not
a decision). Paths are from the repository root.

## Assumptions of NOTES.md that the code contradicts

1. **D8, "the record store's existing bulk path".** None exists. The store writes one record per
   transaction; `records.importCsv` (`procedures/csv.ts`) loops `store.create` in the request.
2. **D14, "the gate's rate limits".** `@erp/egress` has no rate limit, pacing, robots rules or
   cache. It checks hosts, addresses, size and time only.
3. **D7, "limit values come with the plan or the template".** Limits come from the plan and the
   tenant override only; a template cannot carry one. Existing readers turn 0 into the default.
4. **D13, "the template some companies use".** One template exists (`crm`); provisioning always
   pins it; a tenant has at most one pin (`PINS_MAX` 1); upgrades cannot switch template.
5. **D9, "TKNW's crawler pointed at that site".** TKNW's spec has no such entry point: its crawl
   is tied to the tenant's own website source. It promises `retrieveKnowledge`, `coreFacts` only.
6. **D5, HOWTO "Add a table that names a tenant outside schema tenant".** That section is about
   restore treatment. The shared-data model is the fx pattern (see D5).
7. **D10, "structured output through the model adapter".** The adapter has no structured output,
   no forced tool, 1,024 output tokens, one model. Prepared T13C would drop the AI SDK (rule 14).
8. **D9, PageSpeed Insights as a tool.** It often needs 10 to 40 s; the gate allows 15 s per call
   (`MAX_TIMEOUT_MS`) and a job slice 20 s.

Not wrong, but a collision: on `main` the CRM type `lead` is the inbox's person; TINB4
(prepared) adds `score`, `reasons` and `status` to the same type (D8).

---

## D1. Independent parts and a pure package

(a) On main.
- Pure packages to copy the shape of: `@erp/formula`, `@erp/money`, `@erp/egress`.
- `tools/checks/layout.mjs` has a fixed list of 22 packages; another folder fails.
- `.dependency-cruiser.cjs` has the folder list and allowed imports (`packages/records`: `db`,
  `formula`, `money`); `pnpm check:imports` fails for an unlisted folder. `packages/server` must
  be allowed to import the new package.

(b) Prepared. Part 37 M1 makes the same cut (`@erp/knowledge`, `@erp/ai-evals`,
`@erp/settings-registry`); TEVL Q37.100 says "layout and dependency checks updated".
(c) Missing: the package and its two check entries.
(d) Traps.
- `no-crm-code` fails on `deal`, `contact`, `company`, `companies` as names or in strings in
  `apps/*/src` and `packages/*/src`. Ported leadrank words must be renamed, as part 36 D16 renamed
  `contact` to `customer`. Tests and template data are not scanned.
- "The four folders never import each other's internals" is enforced by nothing: dependency
  rules are per package. It needs a new rule or a test.
- The pure package would import `@erp/formula`, `@erp/records` (`expr`, `model`), `@erp/money`.

(e) Least code: one folder `packages/leadfinder`, one line in `layout.mjs`, one folder entry and
one allowed list in `.dependency-cruiser.cjs`, plus `packages/server/src/leadfinder/<part>/`.

## D2. The plan document, immutable

(a) On main.
- Insert-only rows: `tenant.config_versions` and `record_versions` are `SELECT, INSERT` only for
  `erp_client` (tenancy.md §1.4). New tables can do the same through the non-frozen
  `packages/db/test/client-role.extras.json` (precedents: `SELECT, INSERT on tenant.staff_access`,
  `SELECT, INSERT on tenant.config_object_revs`).
- By hash: `tenant.workflow_definitions`, `definitionHash(body)`
  (`packages/server/src/workflows/runs.ts`); a run reads the body it started from.
- Validation: zod plus issue lists (`workflowBodySchema`, `treeIssues` of `@erp/workflow`); size
  checks on `jsonb` columns (`3600_inbox_settings.sql`: 8,192 bytes).

(b) Prepared: none.
(c) Missing: the plan schema, its version member and its validator.
(d) Traps: an insert-only table still needs its restore kind (`TENANT_TABLES`) and a row factory
(`packages/db/test/tenant-rows.ts`). Store the formula text in the plan, never a checked plan
(`docs/HOWTO.md`, "How to use a formula in a new place", step 4).
(e) Least code: one insert-only tenant table of plan versions (id, plan id, version, schema
version, hash, document), validated by the pure package.

## D3. Filters and scores in the platform's languages

(a) On main, formulas (`@erp/formula`, `docs/FORMULAS.md`).
- `parseFormula(src)` (`/parse`), `checkFormula(ast, env, opts?)` (`/check`, gives a JSON
  `Plan`), `evaluatePlan(plan, ctx)` (`/eval`); synchronous, pure. Compile once, run per lead.
- `TypeEnv` is an interface (`field`, `reverse`, `variable`; `packages/formula/src/types.ts`), so
  it can be built over a fact catalog with no record type; values of variables come from
  `ctx.vars`. `planFormula` of `@erp/records/formula/server` binds to a record schema; not needed.
- Numbers are big.js decimals. Functions include IF, IFS, SWITCH, AND, OR, NOT, ISBLANK, IN,
  text functions, ROUND, ABS, MIN, MAX, FLOOR, CEILING, MOD, POWER (whole exponent 0 to 100),
  money and date functions, NOW, TODAY.
- Limits: 4,000 characters, 500 nodes, depth 32, 10,000 steps, lists of 200, 50 ms on the server.

(a) On main, condition JSON (`@erp/records/expr`, records.md §4): `evaluate(expr, record, scope)`
and `parseExpr`; operators `and`, `or`, `not`, `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `contains`,
`startsWith`, `in`, `hasAny`, `hasAll`, `empty`; operands `{ field }`, `{ value }`,
`{ var: 'vars.<name>' }`; depth 10, 200 nodes; the record must be an `ExprRecord` (needs a
`RecordTypeDef`). A boolean formula used as a condition already exists: workflow step `condition`.
(b) Prepared: none.
(c) Missing for the default model (leadrank's code read for this): `exp` (the acceptance curve
`1 / (1 + exp(...))` in `s09_deal_value.py`), a fractional power or `ln` (decay
`0.5 ^ (age / half_life)`, `(1 - p1) ** (1 / n)` in `s11_scoring.py`), a product over a
variable number of drivers, and the best price over 101 candidates (a loop). Fork 5. For
condition JSON, "compile once" has no handle: `checkExpr` is not exported and `evaluate`
re-checks the expression on every call.
(d) Traps.
- big.js has no `exp` or `ln`; a new function must fix its precision, and parity with Python
  floats becomes a tolerance.
- A new function is visible in every formula place of every tenant and runs in the browser too.
  HOWTO "How to add a formula function": `defineFunction`, a line in `functions/all.ts`, catalog
  text `formula:fn.<NAME>`, `pnpm i18n:test-language`, corpus examples, `FUNCTION_NAMES` in
  `packages/formula/test/corpus-format.ts`. FORMULAS.md changes only via `corpus-corrections.json`.
- A name with a dot is a relation path: fact keys must be plain identifiers.
- Condition JSON values are JS numbers, formula numbers decimals; mixing them needs a rule.

(e) Least code: the pure package implements `TypeEnv` over the fact catalog and calls
`checkFormula` / `evaluatePlan`; filters as boolean formulas (or condition JSON over a synthetic
`RecordTypeDef`); a handful of formula functions.

## D4. One menu of lead sources

(a) On main.
- The gate: `egress().request(req, policy)` (`packages/server/src/adapters/egress.ts`). Secrets
  travel as `{{secret:<name>}}` and their values in `EgressRequest.secrets`, filled in only inside
  the gate; any server code may pass a value read from the environment.
- `EgressPolicy`: exact hosts, `timeoutMs` up to 15,000, `maxResponseBytes` (default 1 MiB),
  `maxRedirects` up to 5; request body up to 256 KiB. Fakes: `FAKE_EGRESS_DIR` (`responses.json`
  keyed `<host><path>`), `setEgressForTests`.
- Connectors: `defineConnector`; `callConnector(db, actor, { connectionId, operation, input })`
  needs a tenant connection row and its secret box. Polling: a job returns `{ again }`.

(b) Prepared: T09F (data sources and scheduled imports; not in the 15 December scope).
(c) Missing: the menu, the Apify adapter, every mapping, the fixture harness.
(d) Traps.
- Apify is not in `docs/ACCOUNTS.md`: its token is owner work (`docs/HUMAN_TODO.md` line,
  `.env.example` line; check `env-example` fails on an undeclared variable).
- Apify's synchronous endpoints run up to minutes; only start, poll and page fit the 15 s call
  and the 20 s slice.
- A platform token does not fit `callConnector` (fork 4).

(e) Least code: one vendor adapter file (`packages/server/src/adapters/apify.ts` style) over
`egress()`, entries as data, a code adapter only where data is not enough.

## D5. Public data fetched once and shared

(a) On main, the exchange-rate model (`packages/db/migrations/platform/1400_money_fx_rates.sql`):
`platform.fx_rates` with every privilege revoked from app roles; `platform_api.fx_rates_put` and
`fx_rates_on`, SECURITY DEFINER, granted to `erp_client` by lines in `client-role.extras.json`;
typed in `packages/db/src/contract.ts` and `platform-api.ts`; written once for the installation
by the cron entry `money-rates-fetch` (`packages/server/src/money/fx-fetch.ts`). The fx functions
are not listed in tenancy.md §3: a new `platform_api` function needs no frozen change.
(b) Prepared: none (TKNW keeps pages in a tenant table).
(c) Missing: the shared tables, their functions, expiry, a purge.
(d) Traps.
- `packages/server/test/isolation/platform-api.test.ts` fails with "no isolation input for
  platform_api.<name>" until each new function is in `isolation-inputs/platform-api.ts`.
- Tenancy §3 rules: definer owned by `erp_migrator`, `search_path = pg_catalog, platform,
  pg_temp`, schema-named types, never overloaded, errors `P0001` with a code.
- The one platform database (`main`) also serves sign-in; heavy page writes share it.
- The object store has no shared key space (every key `t/<tenantId>/<fileId>`).
- "A tenant cannot tell": the read must not show the fetch time, and the ledger must charge a
  reused entry like a fresh one (a cost of 0 would tell).
- Erasure: nothing on main; T12I is prepared and out of scope.
- A platform table with `tenant_id` needs a `RESTORE_OUTSIDE` entry
  (`packages/server-admin/src/restore/outside.ts`); one without does not.

(e) Least code: the fx pattern (platform table, put and get definer functions, extras lines,
isolation inputs), with expiry checked in the get function.

## D6. A run that stops and resumes

(a) On main (`packages/jobs`, `docs/ARCHITECTURE.md` section 20).
- `defineJob({ name, queue, feature, handler })`, `JobContext` (`db`, `commit`, `idempotencyKey`,
  `signal`, `event`), `enqueueJob`, `defineSchedule` (every 60 s or more), `registerServerJobs()`.
- Slice 20 s (`RUN_LIMIT_MS`); expiry 30 s; worker transactions 30 s; statements 10 s.
  `{ again }` re-sends the job as `<job>:<ref>#<n+1>`, exclusive.
- Queues (per worker / per tenant): `interactive` 8/2, `automation` 4/1, `bulk` 2/1, `pdf` 2/1;
  "per tenant" is pg-boss `groupConcurrency`, a fairness control.
- Exactly-once writes: ids and `commandId` made first with `newId()` and stored in a row, then
  `store.create` with them (a replayed command is answered, records.md §6.14). Model:
  `packages/server/src/inbox/ingest.ts`.
- State machine precedent: the workflow engine (`workflow_runs`, `workflow_step_runs`).
  Kill-and-resume measuring precedent: KJ1 to KJ3 (`tools/kpi/jobs.mjs`, SIGKILL of a worker).

(b) Prepared: T06C (not in scope) writes import rows exactly once through a pre-commit check
(`registerPreCommitCheck`, no server caller today) and `tenant.import_done`, and caps a tenant's database
transactions per process (`db.concurrent`).
(c) Missing: the run table, its states, cursors and the slice code.
(d) Traps.
- `ctx.commit` marks the event done; a continuation that finds it done is skipped. Middle slices
  write with `commitChange(ctx.db, …)`, only the last with `ctx.commit` (header of
  `packages/server/src/inbox/email/poll.ts`).
- `ctx.idempotencyKey` is `<job>:<event id>` in every continuation; per-slice keys come from the
  run's cursor. Every `commitChange` needs at least one event (tenancy.md §5.1).
- Without job workers (not deployed, `docs/HUMAN_TODO.md` 2.10) jobs run in the cron route once
  a minute for about 12 s; the speed measure needs workers.
- Each lead record raises `record.created`, which starts one `workflows.trigger` job per record.
- No per-tenant cap on database connections on main.

(e) Least code: one `bulk` job per run, its cursor in the run row, intermediate commits with
`commitChange`, one `ctx.commit` at the end; a unique index for "one active run per plan".

## D7. Budget ledger with reservations

(a) On main.
- Meters: `platform.usage_daily` through `platformApi().usage_add(batch)`; additive, no lock, no
  reservation. A request writes its counters when it ends (`packages/server/src/usage.ts`); a job
  calls `usage_add` itself (`adapters/email.ts`, `emails_sent`). Staff read them (`usage.daily`).
- AI: metrics `ai_requests`, `ai_tokens`; `countDaily(tenantId, limit)` in
  `packages/server/src/procedures/ai.ts`, `limits.aiRequests` default 200.
- Reservations: `lockUsage`, `reserveUsage`, `settleUsage` (`packages/server/src/workflows/usage.ts`,
  `tenant.workflow_usage`): lock the row, check, count ahead, give back the rest at the end.
- Limits: `tenant_runtime.limits` = plan map with the tenant override over it; `overrides.setLimit`
  takes whole numbers 0 or more, dotted camelCase keys (`leadfinder.monthCapMinor` would pass).

(b) Prepared: T13C prices (`MODEL_PRICES`, `costOf`) and per-task token metrics; T06C quotas.
Neither in scope.
(c) Missing: a money ledger, prices of searches and model calls on main.
(d) Traps.
- `workflowLimitsOf` and `configLimitsOf` take a key only when it is a positive integer, else
  the default. A default of 0 needs its own reader.
- Templates carry no limits (assumption 3). Caps per plan apply to every tenant of that plan.
- Money in minor units with a currency; limits are integers.

(e) Least code: a tenant ledger table plus the workflow lock-reserve-settle pattern, and
`usage_add` for counts.

## D8. Leads are CRM records; machinery is tables

(a) On main.
- `store.create(typeId, { id?, values, commandId? })`, one transaction per record.
- Binding by key: `packages/server/src/inbox/binding.ts` (`INBOX_TYPE_KEYS`, `INBOX_FIELD_KEYS`,
  `resolveBinding`, `publishedSchema`, `readBinding`, `bindInbox`); ids kept in
  `tenant.inbox_settings.bindings` (at most 8,192 bytes); stale ids stop writes.
- A store without `systemPolicy`: `principalOf(db, { kind: 'role' | 'user', userId, roleId },
  requestId)` (`packages/server/src/workflows/principal.ts`).
- `templates/crm/objects/lead.json`: `name`, `email`, `phone`, `channels`, `last_message_at`,
  `last_message_preview`, `last_channel`, `assignee`.

(b) Prepared: TINB4 adds `address`, `service`, `urgency`, `budget`, `score`, `qualified`,
`status`, `reasons`, `missing`, `assessed_at`, `merged_into` to `lead`, and a data map
`templates/crm/inbox/lead-map.json`. T06C's exactly-once import job.
(c) Missing: no bulk create, no retention purge job of any generic kind.
(d) Traps.
- `@erp/records/system` may be imported only by the files of permissions.md §6.1, pinned by the
  frozen `packages/permissions/test/contract/system-importers.allow.json`. A system store means a
  frozen change and an independent review.
- Field keys `score` and `reasons` collide with TINB4 on the same type.
- Type keys `deal` and `company` cannot appear in server code (`no-crm-code`): they come from a
  template data file, as TINB4's `lead-map.json`.
- Each new tenant table needs its restore kind in `TENANT_TABLES` (HOWTO "Add a tenant table").

(e) Least code: the inbox binding pattern, a principal store, ids and command ids stored in the
raw-lead row before each `create`.

## D9. Enrichment

(a) On main: `egress()`; `checkUrl` of `@erp/egress` (no IP literal, no private name, no
platform host); `htmlparser2` in the catalog, used by `packages/server`. Nothing reads robots.txt. The gate
sends `user-agent: ERP-Connector/1` unless one is given.
(b) Prepared, TKNW (`git show origin/claude/final-build:autobuild/specs/TKNW/SPEC.md`).
- Pure `@erp/knowledge`: `robots.ts`, `frontier.ts` (same site, depth 3, at most 60 pages),
  `html.ts` (visible text, headings, structured data), the extract checks (quote on the page, no
  instruction-like fact, money figures on the page), `text.ts`.
- Job `knowledge.crawl` (bulk, 8 pages or 15 s per slice) bound to `tenant.knowledge_sources`
  and `knowledge_crawl_pages`; policy `{ hosts: [host, www twin], maxRedirects: 3,
  maxResponseBytes: 2097152 }`; one source per tenant, 3 crawls a day.
- Interfaces promised (part 37 §10): `retrieveKnowledge`, `coreFacts`. Nothing to crawl another
  site. TKNW starts only after TVSP merges.

(c) Missing: a crawl entry point for any site. What TKNW's spec would have to offer: an exported
function that crawls one given site into caller-owned state (frontier, page hashes) within a
budget, using the gate policy above and the robots rules, with no tenant table of its own.
(d) Traps: PageSpeed Insights latency against the 15 s gate limit and 20 s slice (assumption 8);
no Google key in `docs/ACCOUNTS.md`.
(e) Least code: reuse `@erp/knowledge`'s pure modules and TKNW's gate policy; keep page state
in part 39's own (or shared) tables.

## D10. The planner

(a) On main.
- `askModel({ system, messages, tools }) → { text, toolCalls, tokens }`
  (`packages/server/src/adapters/model.ts`): one turn, `generateText` of `ai` 7.1.1 with
  `@ai-sdk/anthropic` 4.0.115, `AI_MODEL` and `ANTHROPIC_API_KEY`, `MAX_OUTPUT_TOKENS` 1024.
- Stand-in: `setMockFixtures([{ match, steps }])`. The SDK's calls do not pass `egress()`.
- Stored AI outcomes without text: `tenant.inbox_ai_turns` (part 36).

(b) Prepared: T13C (tasks, per-task model and effort, prices; would swap to
`@anthropic-ai/sdk`); TEVL `@erp/ai-evals` (pure; `ModelPort`, runner, baseline with tolerance,
reports; its scenarios are conversations with personas). Neither in the 15 December scope.
(c) Missing: structured output in the adapter, a larger output limit, a forced tool.
(d) Traps: no Anthropic key in `docs/ACCOUNTS.md`, so live planner runs are owner work; rule 14
forbids an own harness; `model.ts` is shared with `procedures/ai.ts` and the inbox.
(e) Least code: one added export in `model.ts` using the SDK's structured output (`Output.object`
with `generateText`, or `generateObject`; the builder checks the exact name in `ai` 7.1.1), with
a mock answer from fixtures, and the AI metering as `ai.ts` does.

## D11. Learning

(a) On main: record events `record.created`, `record.updated`, `record.deleted` with payload
`{ typeId, id, version }` (`packages/records/src/store/write.ts`, `links.ts`); a job takes them
with `onEvent('record.*', job)` (as `workflows.trigger`); `store.history(typeId, id)` gives the
field changes (T03).
(b) Prepared: TINB4 gives `lead` a `status` with `won` and `lost`: a possible outcome source.
(c) Missing: everything else. No experiment code and no statistics library in the catalog.
(d) Traps: a `record.*` subscriber runs for every record write of every tenant that has its key
(the runner skips tenants without it); it needs its K1 case. Words `deal`, `won` mapping must come
from template data (`no-crm-code`).
(e) Least code: one `record.*` job that returns at once unless the type id is bound, writing
outcome events into a tenant table; the rest is pure code.

## D12. API procedures and workflow step types, no screen

(a) On main.
- Step types: `Step` in `packages/workflow/src/types.ts`, `defineStepType` in `src/steps/<type>.ts`,
  `src/steps/index.ts`; runners in `packages/server/src/workflows/steps/`; `WRITING_STEP_TYPES`.
- `StepOutcome`: `done`, `wait` (until a date), `hold` (approval), `fail`. No outcome waits for an
  outside event; a step that starts a run ends `done` with the run id, or polls with `wait`.
- Triggers: `record`, `schedule`, `button`, `webhook` (`POST /api/hooks/<hookId>`).
- Procedures: `packages/api-contract/src/contract/<name>.ts`, meta `feature`, `scope`, `effect`
  (`spend` for paid work, refused in the read-only stage).
- The `workflows.*` keys are off for every tenant today (`docs/HUMAN_TODO.md`, the T08ES17 line).

(b) Prepared: T08D (editor), T13F (AI step in workflows), not in scope.
(d) Traps: a valid and a refused corpus file and a `docs/WORKFLOWS.md` example per step type;
`packages/workflow` imports nothing; existing type names have no dot (`leadfinder.plan` is
untried); each run counts against `workflows.runsPerMonth` (2,000). Screens: `UI_DEFERRED.md`.
(e) Least code: two step types whose runners call the same functions as the procedures.

## D13. Who has it

(a) On main.
- `FEATURES` (`packages/config/src/features.ts`); on through the plan (`standard`, seeded in
  `tools/seed/platform.mjs`) or an override (`tenant_runtime.features`).
- Templates: `templates/<key>/template.json` and `objects/*.json`, published by
  `pnpm seed:templates`. Provisioning pins the newest `crm` (`packages/server/src/provision.ts`).
- Layers: configuration.md §3.1 allows a list of pins, but `PINS_MAX` is 1 and the stores refuse
  more. A field added to a lower layer's type is an "own object" (§3.3), so a module layer above
  CRM would work in the pure overlay.
- Upgrades: §10.1, `from` is the pin of `target.templateId`; without one `planUpgrade` throws.
- Templates can carry workflows (`OBJECT_KINDS` includes `workflow`, §2.10).
- Presence check precedent: the inbox refuses work until bound (`inbox_not_bound`).

(b) Prepared: TSET presets by plan (not in scope).
(d) Traps: assumption 4. A key "on for everyone" makes the procedures callable by every tenant;
only a binding check or a cap stops a tenant without the pieces.
(e) See fork 3.

## D14. Not ported: the platform thing to reuse instead

| leadrank | Reuse on main |
| --- | --- |
| CLI and admin API | API procedures; staff procedures in `packages/server-admin` |
| YAML campaign files | the plan document (JSON, zod) |
| CSV importers | `records.importCsv`; later T06C's import job and T09F |
| Own database layer, migrations | `getTenantDb`, `commitChange`, `pnpm db:migrate`, numbers 3900 to 3999 |
| Run lock | exclusive job keys, a unique index on the run table |
| Fetch layer and its rate limits | `egress()`; it has no rate limits (assumption 2), so pacing is part 39's |
| Parallel lanes | queues and workers of `@erp/jobs` |
| Chromium, Lighthouse | paid sources; PageSpeed Insights through the gate (D9 trap) |

---

## Fork 1. Briefs and plan versions: records or module tables

- Records give history, permissions and later screens, but need a record type in a template
  (fork 3), cannot be made immutable (a role may update), and a plan document is not a field
  set (largest text value of a formula is 10,000 characters; no `json` field type).
- Module tables: insert-only grant through `client-role.extras.json` (D2), restore kind
  `restore`, no template change.
- Evidence: part 37 M3, "Data that people work with is records; machinery is tables."

## Fork 2. The shared store inside the isolation contract

- The fx pattern fits tenancy.md as is (D5 a): platform table, definer put and get, extras lines,
  isolation inputs. No frozen file changes (fx precedent).
- A shared schema inside each tenant database would need a new schema grant, which tenancy.md
  §1.4 lists by name (frozen), and would share only within one database.
- Fallback per tenant: tenant tables, keyed by content hash; object store keys are per tenant.
- Review: a change to tenant isolation, so an independent review (CLAUDE.md).

## Fork 3. A module that only some templates include

- Option A, module layer: a template `templates/leadfinder/` (own objects: fields on CRM's
  `lead` by its type id, workflows) pinned above `crm`. Needs `PINS_MAX` 2, the stores, the
  provisioning and upgrade paths per pin, and a change of configuration.md §3.1 (frozen, review).
- Option B, a second full template: a copy of CRM plus the pieces; but no path moves an existing
  tenant to another template (§10.1) and provisioning always takes `crm`.
- Option C, binding as the presence check: the pieces live as template data the template staff
  choose to include (staff add them to that template's draft in the admin app); the module
  refuses work until bound, like the inbox. No frozen change. With one template today, this
  gives the pieces to every CRM tenant; "some companies" then needs a second template (B).
- Caps cannot come from a template in any option (assumption 3).

## Fork 4. A platform-owned secret through the gate

- `EgressRequest.secrets` takes values from the caller; an adapter reading `APIFY_TOKEN` from the
  environment and passing it there needs no new gate code. Platform vendor adapters already
  exist: `hosting.ts` (Vercel), `email-provider.ts` (Resend), `fx.ts` (ECB), `restore/neon.ts`.
- Those use `fetch` directly and are listed in `tools/checks/egress-allow.json` with a reason. An
  adapter that uses `egress()` needs no entry and keeps the address checks.
- `callConnector` and the connector secret box are per tenant connection; using them would need
  a fake "platform connection" in every tenant.

## Fork 5. Formula functions the default model lacks

- From leadrank's code: `exp` (acceptance curve), `ln` or a fractional `POWER` (decay
  `0.5 ^ (age / half_life)`, `(1 - p1) ** (1 / n)`), a product over a list of driver multipliers,
  the best price over 101 candidates, clamping (exists: `MIN`, `MAX`).
- No iteration and no `LET` in the language; a list of at most 200 elements; only `&` and `IN`
  read lists. The 101-price search does not fit a formula; a dedicated function or the pure
  package's code is the choice.
- Weighted medians and blends with priors (`(k × prior + n × median) / (k + n)`) are learning-side
  aggregates (numbers versions), not per-lead formulas.

## Fork 6. The smallest A/B test

Nothing exists (no experiment tables, assignment or statistics library). Usable: a hash for
groups, record events for outcomes (D11), `usage_daily` for counts. leadrank's pieces:
`leadrank/sampling.py`, `leadrank/feedback/arms.py`, `leadrank/feedback/stats.py`.

## Fork 7. leadrank's trained stage models

No machine-learning code or library on main. Leaving them out changes no platform interface; a
model could later be a numbers-version member read through a formula variable.

## Fork 8. The cut into tracks

- Chain rules: migrations 3900 to 3999 per part (rule 1); names start with `leadfinder`; tracks
  start only once their needs are merged and the owner adds part 39 to the scope (the 15 December
  list names which tracks may start; part 37 waits for TVSP).
- TLFE needs TKNW, which is not started; its spec needs the crawl entry point of D9 (c).
- A stage-1 track that adds a frozen change (fork 3 option A, a system store) carries an
  independent review step and a `docs/DECISIONS.md` record line.
- Acceptance suites: `tools/accept/run.mjs` caps the core at 12,600 s and core plus extras at
  16,200 s. Today core is 11,560 s and all 16,180 s: 20 s are free. A new suite (5,000 leads,
  100 tenants, kill and resume) must free time elsewhere by measurement, as TPERF did.

---

## Checks and suites a part-39 track must satisfy at closing

From `autobuild/CHAIN.md` ("A track is finished when"), `CLAUDE.md`, `docs/HOWTO.md`:
1. `pnpm verify` exits 0; its checks most likely to fail first: `layout`, `imports`,
   `no-crm-code`, `egress-only`, `env-example`, `feature-keys`, `literal-text`, `migrations`
   (squawk), `db-access`, `record-tables`, `frozen`, `pending --none`, `findings --report`.
2. `pnpm test:e2e` exits 0, with no new browser test (`git diff --stat origin/main -- e2e`).
3. `pnpm kpi:k1 --gate`: each new tenant table (row factory, `packages/db/test/tenant-rows.ts`),
   procedure (`packages/server/test/isolation-inputs/`), job (`isolation-jobs/` or a
   `tenant job <name>: …` case) and `platform_api` function (`isolation-inputs/platform-api.ts`).
4. `pnpm kpi:k2 --gate` with a matrix file (as `packages/permissions/test/matrix/part-36.test.ts`);
   `pnpm kpi:k4 --gate` for migrations 39xx; K3, K5, K6, K7 not worse than main.
5. `packages/db/test/tenant-tables.test.ts`, `packages/db/test/contract/client-role.test.ts`
   (extras lines), `packages/server/test/billing-stage/matrix.test.ts` (`effect`), and
   `packages/server-admin/test/restore/outside.test.ts` for a platform table naming a tenant.
6. Workflow corpus tests per step type; formula corpus and `pnpm i18n:test-language` per function.
7. `pnpm kpi:jobs --gate` if job machinery changes; own suites by
   `pnpm accept:run --only <ids> --strict`, inside the time caps (fork 8).
8. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`,
   `node tools/checks/findings.mjs --closed <review step>`; no open high finding.
9. Readings in `autobuild/kpi.json` and `docs/KPI_LOG.md`; lines in `THIRD_PARTY.md` (ported
   files), `autobuild/UI_DEFERRED.md`, `autobuild/FABLE_OWED.md`, and `docs/HUMAN_TODO.md` (Apify
   token, Anthropic key, Google key).

## Frozen contract files part 39 is likely to touch

- `docs/contracts/permissions.md` §6.1 and
  `packages/permissions/test/contract/system-importers.allow.json`: only if a part-39 file uses
  `systemPolicy()` (avoidable with `principalOf`).
- `docs/contracts/configuration.md` §3.1 and §10.1, likely with
  `packages/config/test/contract/lifecycle.test.ts`, `upgrade.test.ts` and
  `packages/server-admin/test/contract/apply-upgrade.test.ts`: only with fork 3 option A.
- `docs/contracts/tenancy.md` §1.4: only if a new schema is granted to `erp_client` (fork 2,
  shared schema). §3 is not needed for new functions (fx precedent).
- `docs/contracts/records.md` §4: only if the condition format itself changes; exporting
  `checkExpr` from `@erp/records/expr` is a package change, not a clause.
- Not needed: `packages/db/test/contract/client-role.allow.json` (use the extras file).
