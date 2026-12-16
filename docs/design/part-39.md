# Part 39: lead finding (the leadrank automation, in the platform)

Source: `docs/REQUIREMENTS.md` section 15 (it wins over every other document), the two `OWNER (16
December 2026 …)` lines at the end of `docs/DECISIONS.md`, and the planning notes
`autobuild/specs/part-39/NOTES.md` (decisions D1 to D14 and their corrections). Port source: the
owner's own Python project leadrank (`github.com/Abdes77/leadrank`, branch `main`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, read only); what it does is
`autobuild/specs/part-39/leadrank-inventory.md` ("the inventory" below), and what the platform
already has is `autobuild/specs/part-39/platform-reuse.md` ("the reuse map"). Part 39 is new: its
migration and online-step numbers are `3900` to `3999` (`autobuild/CHAIN.md`, rule 1), its
requirement ids `Q39.<n>`, its track ids start with `TLF`, and every feature key, procedure, job,
step type, limit key, table and catalog namespace starts with `leadfinder`.

Words used below. A **lead** is a business that a plan is looking for. A **source** is anything
that returns leads (a Google Maps search through Apify, a public register, the tenant's own
records). A **tool** is anything that reads one fact about one business (a page pattern, a DNS
check, a paid lookup, the AI page reader). A **fact** is one value about a business, with where it
came from and until when it holds. A **plan** is the saved, immutable document that says where to
search, how to filter, what to collect and how to score. A **run** carries out one plan version.
A **slice** is one execution of a background job, at most 20 seconds, that ends by asking to run
again (`{ again }`) or by finishing. A **reservation** is money set aside from a spending cap
before a paid call. A **numbers version** is the immutable set of measured rates that learning
publishes and a run reads.

## 1. What this part delivers, and what stays out

It rebuilds leadrank inside the platform, for every tenant whose app includes the module, as
independent parts that meet only through written contracts (sections 4.1 to 4.9). The **planner** turns a
business description into a plan version. The **runner** carries out exactly one plan version and
one numbers version: it searches every source the plan names until the budget is reached, merges
duplicates, applies do-not-contact lists and filters, collects facts, signals and contacts,
scores, and writes the leads that pass as CRM records of the type bound by key `lead`. **Learning**
turns outcomes from any channel into measured rates, test-group reports and suggestions, and
never edits a plan. Sources and tools are entries of one menu, mostly data. A budget ledger with
reservations makes "a cap is never exceeded" a property of the code. Public data (search results,
company websites) is fetched once and shared between tenants for a set time; who asked stays
private. It is built in four stages, each merged on its own (section 15 "Scope"): (1) plan,
search, filters, do-not-contact lists, scoring, leads in the CRM; (2) reading company websites,
buying signals, contacts; (3) the rest of leadrank's lead sources; (4) learning from results.

Out: every screen (section "Screens for later"; builder rule 16); the email marketing module
(it writes outcome events and test-group labels into learning's interface, built separately);
everything in "What is not ported"; a template other than `crm` and the move of a tenant onto it
(section 11 asks the multi-template work for it).

The owner's words pull apart in four places. "Every possible source" against "no more code than
necessary": a source is a data entry first and code only when data cannot describe it (D4).
"Reliable and scale" against "no more code": the design adds two small mechanisms the platform
lacks (deferred model calls, a shared object prefix) because without them a long AI answer cannot
run in a 20 second slice and shared web pages would fill the sign-in database (decisions R6, R9).
"Everything leadrank does" against "no more code": leadrank's trained stage models are ported, as
the last track, which can be dropped without changing anything else (fork 7). "Every part does its
own job independently" against "no more code": the persistence of the two immutable documents
gets its own small folder rather than living inside the planner or learning, so that no part reads
another part's tables (R2).

## 2. Design decisions

D1 to D14 of `NOTES.md` hold as corrected there, except where a refinement (R) or reversal below
says otherwise. Then come the eight forks (F1 to F8).

### Refinements of D1 to D14

**R1 (D1). Six server folders, not four, and a rule that enforces the boundary.** Under
`packages/server/src/leadfinder/`: `store` (the plan and numbers documents and the module's
presence), `budget` (caps and the ledger), `sources` (the source and tool menus, the search
ledger, the shared store), `planner`, `runner`, `learning`. A folder may import another folder
only through that folder's `index.ts`. The rule is a path rule `leadfinder-folders` in
`.dependency-cruiser.cjs` (the existing mechanism; `pnpm check:imports` fails on a breach).
Reason: the budget is used by three parts and belongs to none of them; the documents are written
by one part and read by another, so the table must not belong to either. Rejected: four folders
with the budget inside `sources` (the planner would import `sources` for an AI reservation).

**R2 (D2, D11). The two immutable documents live in `store`.** Plan versions and numbers versions
are insert-only rows of `store`'s tables. The planner and a person write plan versions through
`store`; learning writes numbers versions through `store`; the runner reads both through `store`.
Reason: D2 says the runner reads one plan version and one numbers version and nothing else that
could change a decision, and D1 says each part owns its tables; a shared store of the contracts
satisfies both. Rejected: plan versions in the planner's folder (the runner would read the
planner's tables, and a person-written plan would need the planner).

**R3 (D2). The safety check on filters is a run state, not a planner step.** leadrank holds a plan
whose filters reject more than 90 % of the last 30 days of raw leads. That needs raw leads, which
are the runner's. A run whose plan version was never checked computes the share on its own first
slice and stops in state `held` (reason `filters_reject_share`) when it is above 0.9; a person
continues it with `leadfinder.runs.accept`. Reason: the planner never sees a lead (D2), and the
check needs leads. Rejected: the planner calling the runner (the planner would need the runner
merged, and it would read leads through a back door).

**R4 (D3). The default score model is a built-in model kind; formulas sit on top.** leadrank's
method (Beta levels that shrink toward the broader level, one signal per group with decay, caps
per stage, a 101-point price grid with half-up rounding, a seeded Monte Carlo, hours and routing)
is model kind `leadrank` of the pure package, with every parameter as data in the plan. A plan
may add formula outputs over facts and the model's outputs and rank by any of them, or use model
kind `formula` alone. Reason: written as formulas the method would need loops and products over
lists the formula language does not have (reuse map, fork 5); NOTES D3 allows exactly this.

**R5 (D4). Five kinds of source entry, one interface.** `apify`, `http` (a public JSON or HTML
API), `records` (the tenant's own records of a bound type: its imports and the leads of other
modules), `connector` (the tenant's own account through the connector registry) and `adapter` (a
code file registered in one line). The first four are data. Reason: "a tenant's own imports and
leads coming from other modules are sources too" (D4) are records in the platform, and leadrank's
"own accounts" are tenant connections here.

**R6 (D5). Shared store: small index rows in schema `platform`, content in the object store.**
The fx pattern (a platform table with every privilege revoked, `platform_api` definer functions,
lines in `client-role.extras.json`, isolation inputs) holds one row per shared entry: its kind,
the hash of its key, its state, its claim, its expiry. The content (the lead-shaped items of a
search, the page digests of a site, a lookup's answer) is compressed JSON in the object store
under a platform-owned prefix `s/leadfinder/<kind>/<64 hex>/<chunk>.json.gz`, built by the
adapter from a fixed kind and a 64-hex hash only. Reason: at 1,000 tenants the items alone are
about 25 GB a month and site pages ten times that; the platform database also serves sign-in
(reuse map D5 trap). Rejected: content in `platform` tables (size), per-tenant stores (the
owner's accepted default says fetch once and share), a shared schema in tenant databases (a frozen
grant of tenancy.md §1.4, and it shares only within one database).

**R7 (D5). "A tenant cannot tell a reused entry" is about data, not timing.** A reused entry
returns the same items, with no fetch time, no claimant and no source of its own, and it is
charged to the tenant's cap at the cost the entry was first bought for, exactly as a fresh one.
A reused entry can finish sooner than a fresh one; that tells the tenant only that somebody ran
the same public query recently, never who. Accepted and written down for the independent
reviewer; equalising time would add waiting to every run.

**R8 (D7). Caps come from the plan's limits map, presence from the template.** The month cap
`leadfinder.monthCapMinor` and the run ceiling `leadfinder.runCapMinor` are limit keys of the
platform plan (staff set plans) and of the per-tenant override (staff only), read by their own
reader `leadfinderCapsOf(limits)` in which an absent, zero or invalid value means 0, and 0 means
no reservation fits. The module's presence is decided by the configuration (F3). So a tenant
cannot give itself the module, cannot raise its cap, and a tenant without the module spends
nothing. The plan document's own `budget.runCapMinor` can only lower the run ceiling. Money is
counted in US cents (`USD`, minor units), the currency Apify and the AI provider bill in.

**R9 (D10). Two additions to the model adapter: a deferred call for long answers, an object call
for short ones.** A planner stage answers with several thousand tokens and takes one to three
minutes; a job ends within 20 seconds and a killed worker would pay a call again. The planner
therefore uses `startModelBatch` and `readModelBatch` (Anthropic's Message Batches through the
official SDK `@anthropic-ai/sdk`, MIT, with structured output): a slice starts the batch, later
slices poll it and read its results, and a lost start is found again by its `custom_id`. The AI
page reader (stage 2) answers in a few hundred tokens and uses `askModelObject` (the AI SDK's
`generateText` with an object output, a caller-set output limit, a 15 s timeout) inside a slice.
Both live in `packages/server/src/adapters/model.ts` with scripted stand-ins. Reason: rule 14 (no
own harness, everything through the model adapter); one call path per answer length is the least
that works. Rejected: raising the job limit for one job (changes the job contract for everyone,
and a kill would pay twice); running the planner inside a request (workflow steps run in jobs).

**R10 (D12). Step types are `leadfinderPlan` and `leadfinderRun`.** The existing step types are
camelCase words (`createRecord`, `callConnector`); a dot is untried in the editor and the corpus.
The names still start with the module's subject.

**R11 (D13 corrections, invariant 1). Presence is the bound lead fields, which only a template
can carry.** configuration.md §1.4 already gives every object a tenant writes a key that starts
with `x_` and refuses any other key in a tenant document. The module's fields on the `lead` type
have keys that start with `leadfinder_` (no `x_`), so they can only come from a template layer,
which only staff publish. The step types need not be staff-only: a tenant that adds one without
the fields is refused (`leadfinder_not_included`) and spends nothing. Reason: invariant 1 with no
new code and no frozen change. Rejected: marking the step types staff-only (a new rule in the
builder and the tenant store).

**R12 (D8). Ids are made with `newId()`; uniqueness comes from natural keys.** leadrank's uuid5
ids (cells, raw leads) become `newId()` ids plus unique indexes on the natural key (the search
key hash and item number, the plan and business), as CLAUDE.md requires.

**R13 (D8). One matcher, owned by the pure package.** `@erp/leadfinder/identity` owns the
normalisation of names, domains, phones and emails and the matching of businesses. The inbox's
`normalizeEmailKey` and `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`, merged)
become one-line calls to it, with their tests unchanged (TLFA). TINB4 matches persons across
channels with it and also against the bound lead type's `email` and `phone` (section 11). The
runner excludes a business whose key equals that of an existing `lead`, customer or open deal
record (`EXISTING_LEAD`, `CUSTOMER`, `OPEN_DEAL`).

**R14 (D9). Page checks come from the public PageSpeed Insights service, reached through an
Apify actor that waits for it.** PageSpeed Insights often answers after the gate's 15 s, and a
slice cannot wait longer; an Apify actor entry on the tool menu that calls the public service
(data; the builder picks a maintained actor and checks its documentation) is started and polled
like any search. Rejected: calling PageSpeed Insights in a slice (time-outs), a browser of the
platform's own (the owner's default). Websites that show content only through JavaScript are read through another Apify tool
entry (a paid source, as the owner accepted).

**R15 (D11). Numbers versions carry counts, the model applies priors.** A numbers version holds
age-weighted successes and trials per level and stage, measured as of its own date. The model
kind blends them with the plan's priors when it scores. Reason: the same counts serve any plan
version, and the blend stays deterministic for a given numbers version (the age weights use the
version's date, never "now").

**R16 (D12). Who starts what inside a tenant.** "From any member's app that has the module"
means every tenant (member company) whose template carries the bundle. Inside a tenant, the
procedures that change or spend need the existing grant `customize` (tenant administrators), and
so do the read procedures, which show module data that is not records; the step types can be put
in any workflow by whoever may edit workflows, and a workflow's schedule trigger is how a plan is
planned or run on a schedule (the existing mechanism; no schedule of the module's own starts a
run). The planner and the runner are each usable alone: a person-written plan is published with
`leadfinder.plans.publish` and run with no planner; a planned version can be read and never run.
Rejected: a new grant key (a frozen change of the permissions contract for one module).

**R17 (D10, limits the owner accepted). The AI writes rules and reads pages; it never judges a
lead.** The planner writes plans. The page reader (stage 2) answers one fact question with a value
and an exact quote from one page, as a tool of the tool menu; its answer is a fact candidate that
the validation rules accept or reject like any other tool's. No AI output decides a filter, a
score, a route or a record. A test asserts that the scoring and filter functions take no model
adapter.

**R18 (limits the owner accepted). Written down so that no builder adds them back.** Leads are not
exclusive: the same business may become a lead record of many tenants, and no tenant's lead keeps
it from another (each tenant's own CRM and suppressions are its only exclusions). Scores start as
estimates: with no numbers version the model kind scores from the plan's priors, and the record's
`leadfinder_reasons` says "estimate" until the plan's numbers version has at least `min_n` closed
attempts. The law of each country stays with each tenant: the country packs are person members of
the plan (4.1), which the planner never sets, and the module only enforces what they say.
Tenants are not billed: the usage meters count searches, results, money and AI calls per tenant
for the owner's caps and reports; nothing of them reaches a tenant's invoice.

### The eight forks

**F1. Plans and plan versions are module tables, not records.** `tenant.leadfinder_plans` (one
row per plan, its name, status and the person's mutable inputs with an optimistic version) and
`tenant.leadfinder_plan_versions` (insert-only: `SELECT, INSERT` for `erp_client` through
`client-role.extras.json`, as `config_versions`). Reason: a version must be immutable, which a
record cannot be (a role may update it); a plan is a document, not a field set (no `json` field
type; a text value holds at most 10,000 characters); no template change is needed; part 37 M3
("machinery is tables"). Rejected: records of a `leadfinder_plan` type (mutable, size-limited,
needs a template type). Leads, by contrast, are records (D8).

**F2. The shared store is the fx pattern for the index plus a platform object prefix for the
content (R6).** Definer functions `platform_api.leadfinder_shared_claim`, `_started`, `_finish`,
`_get`, `_purge` and `_erase`, `_erased_any`, each with an isolation input; no function lists
entries or returns a tenant id; no frozen clause changes (the fx functions are not in tenancy.md
§3). The object prefix is one new export of `adapters/object-store.ts`, `sharedObjects(kind)`,
whose keys are built only from a kind of `LEADFINDER_SHARED_KINDS` and a 64-hex hash. It changes
tenant isolation: independent review (section 5). Rejected: per-tenant stores (fallback of D5,
not needed: the contract takes it cleanly).

**F3. The module is a bundle of template objects; staff merge it into a template.** The bundle is
`templates/crm/leadfinder/bundle.json` (the shape of a template objects file: the fields of
section 3.4 on the type `lead`) and is not under `templates/crm/objects/`, so `pnpm
seed:templates` does not give it to every CRM tenant. Staff include it in a chosen template with
`pnpm leadfinder:bundle --template <key> [--publish]` (`tools/leadfinder/bundle.mjs`, through the
template store functions `getTemplateDraft`, `saveTemplateDraft`, `publishTemplateVersion` that
`pnpm seed:templates` already uses), and tenants get it by the normal template upgrade. The
runner binds the fields by key at run start (R11). What the multi-template work must offer for
"the template some companies use" to be one action is in section 11. Until it exists only `crm`
exists: staff either apply the bundle to `crm` (every CRM company gets it) or leave the module
dormant; the acceptance suites use a test template made of `crm` plus the bundle. Rejected: a
second full template (a copy of CRM, and no path moves a tenant to it); a module layer with
`PINS_MAX` 2 (a frozen change of configuration.md §3.1 and §10.1 for one module).

**F4. The Apify token is a platform secret passed into the gate.** `packages/server/src/adapters/apify.ts`
reads `APIFY_TOKEN` from the environment and passes it in `EgressRequest.secrets` as
`{{secret:apify}}`; every call goes through `egress()` with the policy `{ hosts:
['api.apify.com'], timeoutMs: 15000, maxResponseBytes: 8 MiB }`. No entry in
`tools/checks/egress-allow.json` is needed (it uses `egress()`), the address checks stay, and no
tenant connection is involved. Without the token the adapter is `null` and every Apify entry is
refused `source_not_configured` before any call (leadrank's "no token: stop before any Apify
call"). Rejected: a "platform connection" in every tenant for `callConnector`.

**F5. Formula functions added: `EXP` and `LN`.** The default model needs none (R4). A plan's own
formula scores need a decay (`0.5 ^ (age / half_life)`) or a logistic curve, which the language
cannot write without them (`POWER` takes whole exponents only). Each is added by `docs/HOWTO.md`
"How to add a formula function": computed in IEEE double and rounded to 15 significant digits;
`LN` of a value at most 0 and `EXP` of a value above 700 are the error `#NUM`. Nothing else is
added: products over lists, medians and the price grid stay inside the model kind. Rejected: a
fractional `POWER` (it changes the behaviour of an existing function in every tenant's formulas).

**F6. The smallest A/B test: hashed groups, labelled outcomes, a verdict per pair.** The runner
assigns each lead to a group from a salted hash (`queue`, `random`, `audit`, as leadrank's random
group and filter audit; plus `pilot`), writes the group on the record (`leadfinder_queue`) and in
the snapshot. Any writer may label an outcome event with its own `testGroup` (the email marketing
module will label its variants). Learning reports every pair of groups that has outcomes:
counts, rates, revenue per hour, and a seeded bootstrap verdict (`insufficient_data`,
`a_better`, `b_better`, `no_difference`, `inconclusive`, `weeksToAnswer`), as leadrank's
`feedback/arms.py` and `stats.py`. Experiment management (creating variants, splitting sends) is
left to the email marketing module. Rejected: experiment tables and assignment in part 39.

**F7. leadrank's trained stage models are ported, as the last track (TLFT), droppable.** They are
an optional member `stageModels` of the numbers version: trained by learning when a stage has
`min_n` closed attempts, promoted only when better on a time-split holdout (Brier and log loss
both 2 % better, ECE at most 0.05), read by model kind `leadrank` in place of the multipliers. If
TLFT is never built, `stageModels` is absent and the Beta method runs; nothing else changes.
Reason: the requirement says everything leadrank does; the cut keeps the cost of dropping it at
zero. Rejected: leaving them out (it breaks "everything leadrank does" for no saving of interface).

**F8. The cut into tracks** is in section "Tracks": thirteen tracks, two of which (TLFA, TLFB)
need nothing unmerged and start at once.

## 3. Data

Every tenant table: primary key starting with `tenant_id`, no foreign key, `tenant_fn.protect`,
a Drizzle description, a row factory in `packages/db/test/tenant-rows.ts`, a line in
`client-role.extras.json`, and an entry in `TENANT_TABLES` with the restore kind named below
(CHAIN.md, "Tenant tables and the restore manifest"). Money is `bigint` minor units with a
`currency` column. Times are `timestamptz` in UTC. No online step: nothing existing changes, and
existing tenants' data and configuration are untouched until staff publish a template with the
bundle and the tenant upgrades.

### 3.1 Platform (TLFB, `packages/db/migrations/platform/3900_leadfinder_shared.sql`)

- `platform.leadfinder_shared (kind text check (kind in ('search','site','lookup')), key_hash
  bytea check (length(key_hash) = 32), state text check (state in ('running','ready','failed')),
  claim_id uuid, claim_until timestamptz, vendor_ref text, chunks int not null default 0, items int
  not null default 0, cost_minor bigint not null default 0, currency text not null default 'USD',
  error_code text, blocked_until timestamptz, fetched_at timestamptz, expires_at timestamptz,
  primary key (kind, key_hash))`; index `(expires_at)`. No `tenant_id` column, so no
  `RESTORE_OUTSIDE` entry. Every privilege revoked from app roles.
- `platform.leadfinder_erased (kind text check (kind in ('domain','phone','email')), value_hash
  bytea, erased_at timestamptz not null default now(), primary key (kind, value_hash))`.
- Functions (SECURITY DEFINER, owner `erp_migrator`, `search_path = pg_catalog, platform,
  pg_temp`, schema-named types, never overloaded, errors `P0001` with a code; HOWTO "How to add a
  definer function"), each granted to `erp_client`:
  - `leadfinder_shared_claim(p_kind text, p_key bytea, p_ttl_seconds int, p_lease_seconds int)
    returns table (outcome text, claim_id uuid, vendor_ref text, chunks int, items int, cost_minor
    bigint)`: `fresh` (ready and not expired), `claimed` (the caller now runs it; an expired or
    failed row is taken over, keeping `vendor_ref` so a started vendor run is adopted, never
    started twice), `busy` (another claim is running inside its lease).
  - `leadfinder_shared_started(p_kind, p_key, p_claim uuid, p_vendor_ref text)`,
    `leadfinder_shared_finish(p_kind, p_key, p_claim uuid, p_state text, p_chunks int, p_items int,
    p_cost_minor bigint, p_error text, p_ttl_seconds int)`; both refuse a stale claim
    (`STALE_CLAIM`).
  - `leadfinder_shared_get(p_kind, p_key)` returns `(state, chunks, items, cost_minor)`: never the
    fetch time, the claim or the vendor reference.
  - `leadfinder_shared_block(p_key, p_until timestamptz)` (kind `site`: a host that answered with a
    block page or CAPTCHA goes on cooldown, 7 days as leadrank).
  - `leadfinder_shared_purge(p_limit int)` returns the deleted `(kind, key_hash)` so the caller
    deletes their objects; `leadfinder_erase(p_kind, p_value_hash)`; `leadfinder_erased_any(p_kind
    text[], p_hashes bytea[]) returns bytea[]`.
- Object prefix: `s/leadfinder/<kind>/<key hex>/<chunk>.json.gz`, at most 500 items or 2 MiB per
  chunk; the local stand-in writes under `FILES_DIR` like every object. A bucket lifecycle rule on
  the prefix (60 days) is the backstop of the purge (a `docs/HUMAN_TODO.md` line).

### 3.2 Tenant tables by track

| Track | Migration | Table (restore kind) |
| --- | --- | --- |
| TLFB | `tenant/3901_leadfinder_budget.sql` | `tenant.leadfinder_budget_months (tenant_id, month date, reserved_minor bigint, spent_minor bigint, currency text, updated_at, primary key (tenant_id, month))` (keep); `tenant.leadfinder_reservations (tenant_id, id uuid, run_id uuid null, purpose text, purpose_key text, estimate_minor bigint, settled_minor bigint null, currency text, state text check in ('reserved','settled','released'), overrun boolean not null default false, created_at, settled_at, primary key (tenant_id, id), unique (tenant_id, purpose_key))`, index `(tenant_id, run_id)` (keep) |
| TLFD | `tenant/3910_leadfinder_store.sql` | `tenant.leadfinder_plans (tenant_id, id, name text, status text check in ('active','paused','retired'), inputs jsonb (at most 262,144 bytes), inputs_version int, active_version_id uuid null, created_by uuid, created_at, updated_at, primary key (tenant_id, id))` (restore); `tenant.leadfinder_plan_versions (tenant_id, id, plan_id, version int, schema_version int, doc jsonb (at most 524,288 bytes), doc_hash text, validation text check in ('ok'), written_by text check in ('person','planner'), attempt_id uuid null, created_by uuid, created_at, primary key (tenant_id, id), unique (tenant_id, plan_id, version))`, insert-only (restore); `tenant.leadfinder_numbers_versions (tenant_id, id, plan_id, version int, schema_version int, doc jsonb (at most 1,048,576 bytes), created_at, primary key (tenant_id, id), unique (tenant_id, plan_id, version))`, insert-only (restore) |
| TLFS | `tenant/3920_leadfinder_searches.sql` | `tenant.leadfinder_searches (tenant_id, plan_id, key_hash bytea, source_id text, params jsonb, first_run_id uuid, state text check in ('pending','running','complete','failed','invalid'), attempts int, results int, new_results int, charged_minor bigint, reservation_id uuid null, claim_id uuid null, created_at, updated_at, primary key (tenant_id, plan_id, key_hash))` (keep: a paid search is never paid twice, also after a restore) |
| TLFP | `tenant/3930_leadfinder_planner.sql` | `tenant.leadfinder_plan_attempts (tenant_id, id, plan_id, inputs_version int, input_hash text, state text check in ('running','done','failed','unchanged'), stage text, version_id uuid null, report jsonb, created_by uuid, created_at, updated_at, primary key (tenant_id, id))` (restore); `tenant.leadfinder_model_calls (tenant_id, id, attempt_id uuid null, run_id uuid null, purpose text, stage text, input_hash text, model text, prompt_version text, batch_ref text null, custom_id text, state text check in ('started','done','failed'), answer jsonb null, tokens_in int, tokens_out int, cost_minor bigint, reservation_id uuid, created_at, updated_at, primary key (tenant_id, id), unique (tenant_id, custom_id))`, index `(tenant_id, input_hash)` (keep) |
| TLFR | `tenant/3940_leadfinder_runner.sql` | `tenant.leadfinder_runs (tenant_id, id, plan_id, plan_version_id, numbers_version_id null, state text, phase text, cursor jsonb, binding jsonb, cap_minor bigint, reserved_minor bigint, spent_minor bigint, started_by uuid null, principal jsonb, trigger text check in ('procedure','workflow'), workflow_run_id uuid null, counts jsonb, error_code text, resume_at timestamptz, created_at, updated_at, finished_at, primary key (tenant_id, id))`, unique partial index `(tenant_id, plan_id) where state in ('queued','running','waiting_budget','held','stopping')` (restore); `tenant.leadfinder_raw (tenant_id, id, run_id, plan_id, source_id, key_hash bytea, seq int, business_id uuid null, status text check in ('new','ok','invalid','unclaimed'), created_at, primary key (tenant_id, id), unique (tenant_id, plan_id, key_hash, seq))` (restore); `tenant.leadfinder_businesses (tenant_id, id, name text, country text, city text, domain text, phone text, registry jsonb, place_id text, listing jsonb (at most 8,192 bytes), merged_into uuid null, first_seen_at, last_seen_at, primary key (tenant_id, id))` (restore); `tenant.leadfinder_business_keys (tenant_id, kind text check in ('place','registry','domain','phone','name_city'), value text, business_id uuid, primary key (tenant_id, kind, value, business_id))`, index `(tenant_id, business_id)` (restore); `tenant.leadfinder_leads (tenant_id, plan_id, business_id, state text check in ('excluded','passed','recorded'), decision jsonb, queue text, score jsonb, rank_value numeric, plan_version_id, numbers_version_id, record_type_id uuid null, record_id uuid null, command_id uuid null, last_run_id uuid, updated_at, primary key (tenant_id, plan_id, business_id))`, index `(tenant_id, record_id)` (restore); `tenant.leadfinder_snapshots (tenant_id, run_id, plan_id, business_id, features jsonb, score jsonb, queue text, created_at, primary key (tenant_id, run_id, business_id))`, insert-only (restore); `tenant.leadfinder_exclusion_keys (tenant_id, run_id, kind text, value text, list text, type_id uuid, record_id uuid, primary key (tenant_id, run_id, kind, value, type_id, record_id))` (transient working rows of one run, deleted at its end; restore kind `restore`, empty in practice); `tenant.leadfinder_suppressions (tenant_id, kind text, value text, list text check in ('dnc','customer','open_deal','competitor','opt_out'), plan_id uuid null, expires_at timestamptz null, note text, created_by uuid null, created_at, primary key (tenant_id, kind, value, list))` (keep: an opt-out survives a restore); `tenant.leadfinder_reviews (tenant_id, id, kind text, dedupe_key text, business_id uuid, detail jsonb, state text check in ('open','resolved'), created_at, resolved_at, resolved_by, primary key (tenant_id, id), unique (tenant_id, dedupe_key))` (restore) |
| TLFE | `tenant/3950_leadfinder_facts.sql` | `tenant.leadfinder_crawls (tenant_id, business_id, host text, key_hash bytea, state text, pages int, run_id uuid, updated_at, primary key (tenant_id, business_id))` (restore); `tenant.leadfinder_fact_candidates (tenant_id, business_id, fact_key text, origin text, origin_id text, value jsonb, confidence numeric, quote text, url text, observed_at, expires_at, cost_minor bigint, run_id uuid, primary key (tenant_id, business_id, fact_key, origin_id))` (restore); `tenant.leadfinder_facts (tenant_id, business_id, fact_key text, value jsonb null, status text check in ('confirmed','conflicting','expired'), trust numeric, origins text[], record_hash text, updated_at, primary key (tenant_id, business_id, fact_key))` (restore); `tenant.leadfinder_gate_decisions (tenant_id, run_id, business_id, tool_id text, decision text, reason text, optimistic_minor bigint, cost_minor bigint, primary key (tenant_id, run_id, business_id, tool_id))` (restore) |
| TLFG | `tenant/3960_leadfinder_signals.sql` | `tenant.leadfinder_signals (tenant_id, business_id, offer_id text, signal_id text, status text check in ('found','not_found','not_checked'), quote text, url text, evidence_date date, expires_at, run_id uuid, primary key (tenant_id, business_id, offer_id, signal_id))` (restore); `tenant.leadfinder_people (tenant_id, id, business_id, person_key text, full_name text null, role_id text, email text, email_status text, phone text, mobile_restricted boolean, proof_url text, proof_at, left_at, primary key (tenant_id, id), unique (tenant_id, business_id, person_key))` (keep: personal data an erasure removes; HOWTO "Add a tenant table" step 1); `tenant.leadfinder_reachability (tenant_id, business_id, offer_id, level text check in ('verified_direct','verified_switchboard','none'), proof_url, proof_at, primary key (tenant_id, business_id, offer_id))` (restore) |
| TLFM | none | sources are data entries and adapters |
| TLFL | `tenant/3980_leadfinder_learning.sql` | `tenant.leadfinder_outcomes (tenant_id, id, channel text, source_key text, plan_id uuid null, business_id uuid null, record_type_id uuid null, record_id uuid null, kind text, value_minor bigint null, currency text null, reason text null, test_group text null, history boolean not null default false, occurred_at, created_at, primary key (tenant_id, id), unique (tenant_id, channel, source_key))`, index `(tenant_id, plan_id, occurred_at)` (restore) |
| TLFK, TLFA, TLFT, TLFV | none | |

Purge (TLFR, extended by TLFE and TLFG): the schedule `leadfinder.purge` (daily, every tenant with
`leadfinder.core`) deletes in batches of 5,000 rows per slice: `leadfinder_raw` older than the
plan's `retention.rawDays` (default 90); businesses with no lead in state `passed` or `recorded`,
unseen for `retention.rawDays`; snapshots older than 400 days; fact candidates past expiry plus
30 days; people older than the shortest `retentionDaysPersonal` of the countries that claimed the
business (default 365), and names blanked where `storeNamedContacts` is false; exclusion keys of
finished runs. Lead records are CRM data and are never purged by the module.

### 3.3 Indexes and keys that matter for speed

Every read of a slice goes by primary key or by the indexes named above: raw rows by `(plan,
key_hash, seq)`, identity by `leadfinder_business_keys (tenant, kind, value)`, leads by `(plan,
business)`, records back to leads by `(tenant, record_id)`. No query scans a whole tenant table
outside the purge, which deletes by an indexed time column in bounded batches.

### 3.4 The bundle (TLFD, `templates/crm/leadfinder/bundle.json`)

Fields added to the type `lead` (`0190f200-0000-7000-8000-000000036003`), ids
`0190f200-0000-7000-8000-0000000393NN`, keys and types are the module's binding contract
(`LEADFINDER_FIELD_KEYS` in `packages/server/src/leadfinder/store/binding.ts`):

| Key | Type | Use |
| --- | --- | --- |
| `leadfinder_score` | number, indexed | the plan's ranking value (default: expected revenue per sales hour, minor units) |
| `leadfinder_reasons` | longText | the score's reasons and the decisive facts, in the catalog's words |
| `leadfinder_website` | url | the business's site |
| `leadfinder_city` | text | |
| `leadfinder_country` | text | ISO 3166-1 alpha-2 |
| `leadfinder_source` | text | the source entry id |
| `leadfinder_plan` | text | plan name and version number |
| `leadfinder_queue` | choice `queue`, `random`, `audit`, `pilot`, `none` | the test group and whether it is in the queue |
| `leadfinder_stage` | choice `new`, `attempted`, `reached`, `meeting`, `proposal`, `won`, `lost`, `opt_out` | people (or workflows) move it; learning reads its changes |
| `leadfinder_found_at` | dateTime, indexed | |

The lead's own `name` (required), `phone`, `email` and `assignee` are used as they are. TINB4's
`score`, `reasons` and `status` (inbox qualification) sit beside these with their own keys: two
scores of two different things, neither overwrites the other. The CRM map
`templates/crm/leadfinder/crm-map.json` (data, TLFR) names which records are customers, open
deals and existing leads, and which key fields they carry (`company.website`, `company.phone`,
`deal.stage` options, the `deal.company` reference); the outcome map
`templates/crm/leadfinder/outcome-map.json` (data, TLFL) names which field changes are outcomes
(`lead.leadfinder_stage`, `deal.stage`) and which role key reads them (`admin`). CRM words stay in
`templates/crm` (`no-crm-code`).

## 4. Server and API, with the contracts the parts meet through

Sections 4.1 to 4.9 are the written contracts; 4.10 is the procedures, feature keys, jobs, step
types and client.

All of them are zod schemas with TypeScript types in `@erp/leadfinder` (`packages/leadfinder/src/contracts/`),
each with `schemaVersion: 1`. A document of a higher `schemaVersion` than the code knows is refused
(`schema_too_new`); a lower one is migrated when read (none exists yet). Identifiers: `Id` is a
lower-case UUID; `Key` matches `^[a-z][a-z0-9_]{0,39}$`; `Cc` is ISO 3166-1 alpha-2; `Lang` is
ISO 639-1; `Minor` is a whole number of minor units at most 9,007,199,254,740,991.

### 4.1 The plan document

Who may write each member: **person** (only the person's inputs; the planner never sets it),
**planner** (the planner proposes; the person may also write it, and then the person's value
wins), **system** (set when the version is saved). leadrank's "never decided by the planner" list
(inventory section 3) is the set of **person** members.

| Member | Type and limits | Written by |
| --- | --- | --- |
| `schemaVersion` | `1` | system |
| `planId`, `version` | `Id`, int ≥ 1 | system |
| `basedOn` | `{ inputsVersion: int, menus: Record<menu, version>, numbersVersionId?: Id, evidenceHash?: string, attemptId?: Id, promptVersion?: string, model?: string }` | system |
| `name` | text ≤ 200 | person |
| `brief` | `{ business: text ≤ 4000, idealCustomer?: ≤ 4000, avoid?: ≤ 4000, notes?: ≤ 4000 }`; `business` required to plan | person |
| `capacity` | `{ period: 'day'|'week', hours?: number > 0, reps?: [{ userId: Id, languages: Lang[], hours: number > 0 }] ≤ 50 }` (one of `hours`, `reps`) | person |
| `countries` | `Record<Cc, CountryPack>` ≤ 60; `CountryPack = { allowed: boolean, languages: Lang[], callHoursLocal?: { from: 'HH:MM', to: 'HH:MM' }, mobileColdCallAllowed: boolean, storeNamedContacts: boolean, retentionDaysPersonal: int 30..3650 (365), retentionDaysRaw: int 7..365 (90), registrySourceId?: Key, lawfulBasisNote?: text ≤ 500 }` | person |
| `suppression` | `{ entries: [{ list: 'dnc'|'customer'|'open_deal'|'competitor', match: 'domain'|'registry'|'phone'|'name', value: text ≤ 200, expiresAt?: date }] ≤ 1000, useCrm: boolean (true), excludeCustomersOf: 'self'|'none' }` | person |
| `budget` | `{ runCapMinor: Minor (≤ the limit `leadfinder.runCapMinor`), currency: 'USD', paidSources: Key[], paidTools: Key[], sharesByStep?: Record<stepId, number 0..1> }` | person |
| `testing` | `{ randomShare: 0.05..0.5 (0.10), salt: text ≤ 64, auditShare: 0..0.5 (0.2), pilotMinShare: 0..0.25 (0.15), pilotMinReached: int 5..200 (20) }` | person |
| `retention` | `{ rawDays: int 7..365 (90) }` | person |
| `costs` | `{ telephonyCostMinorPerMin: Minor (0) }` | person |
| `history` | `{ halfLifeDays: int 30..3650 (365) }` | person |
| `offers` | `[Offer]` 1..5; `Offer = { id: Key, category: Key, pricing: { billing: 'one_off'|'monthly'|'yearly', expectedPeriods: int 1..120, mode: 'quote'|'fixed', marginShare: (0,1], currency: ISO 4217, floorMinor?, listMinor?, ceilingMinor? (all or none) }, drivers: [{ fact: Key, buckets: [{ when: Condition, multiplier: number }] }] ≤ 10, priceCurve: { slopeK: 1.5..6.0 }, targetRoles: Key[] ≤ 10, requiredFacts: Key[] ≤ 20, fitRules: [{ fact: Key, when: Condition, multipliers: { pReached?, pMeeting?, pClose? } }] ≤ 30, signals: { useLibrary: boolean, disable: Key[], weights: Record<Key, number>, custom: [SignalDef] ≤ 30 }, priors: Record<quantity, { value: number, strength: number }> }`; prices only when the person gave none | planner (prices: person first) |
| `sourcing` | `{ searches: [{ sourceId: Key, params: Record<Key, string|number>, value: 0..1 (0.5), passShare: 0..1 (0.5), why: text ≤ 300 }] ≤ 200, areas: [{ country: Cc, city?: text, postalCode?: text, region?: text, languages: Lang[], value: 0..2 (1.0) }] ≤ 500, exploreShare: 0..0.5 (0.2), maxSearchesPerRun: int 1..200 (10), maxFreeSearchesPerRun: int 0..500 (20), maxResultsPerSearch: int 1..5000 (1000), maxResultsPerRun: int 1..20000 (5000), maxUnworkedLeads?: int }` | planner (the `maxResults…` and `max…PerRun` members: person) |
| `pipeline` | `{ steps: [{ id: Key, kind: 'filter'|'crawl'|'facts'|'contacts'|'signals', use: 'free'|'paid'|'all', offers?: Key[], tools?: Key[] }] ≤ 30, sources: Key[] ≤ 10 }`; the spine (intake, guard, validation, gate, scoring, routing, purge) is fixed and never in the list | planner |
| `filters` | `[{ id: Key, pass: 'pre'|'post'|stepId, when: Condition, onUnknown: 'continue'|'reject', why: text ≤ 300 }] ≤ 20` | planner |
| `facts` | custom facts `[{ key: 'cf_' + 12 hex, question: text ≤ 300, type: FactType, values?: text[], range?: { min, max }, ttlDays: int, stable: boolean, targetConfidence: 0.5..1 (0.7), collect: [{ toolId: Key, params: Record, valueIfFound?, valueIfNotFound? }] 1..10, why }] ≤ 30` | planner |
| `segments` | `[{ id: Key, when: Condition (1..5 comparisons) }] ≤ 4`; `other` is reserved | planner |
| `scraping` | `{ maxPagesPerBusiness: int 1..60 (15) }` | planner |
| `lostCooldownDays` | `Record<reason, int ≥ 30>` (leadrank's defaults) | planner |
| `score` | `{ model: { kind: 'leadrank', params: LeadrankParams } | { kind: 'formula' }, formulas?: [{ name: Key, formula: text ≤ 4000 }] ≤ 10, rankBy: 'revenuePerHour' | <a formula name> }` | planner |
| `routing` | `{ maxQueuedPerParentGroup: int 1..10 (1), assignReps: boolean }` | planner |
| `plannedBy` | `Record<jsonPointer, 'person'|'planner'>` | system |
| `notes` | `{ openQuestions: text[] ≤ 10, changes: text[] ≤ 20 }` | planner |

`Condition` is the platform's condition JSON (records.md §4) over a synthetic record type whose
fields are the fact catalog's keys (TLFA builds the `RecordTypeDef` from the catalog); a filter
after scoring may also read the model's outputs through `{ var: 'vars.<output>' }`. `FactType` is
`boolean|integer|number|money|enum|text|date|code|band`. `LeadrankParams` is the parameter
schema of the model kind (TLFK; deal value, probability, hours and routing settings of
inventory section 5, each with its range). A plan version is saved only when
`validatePlan(doc, menus)` returns no issue: the zod shape, the planner rules 1 to 12 and the
pipeline guardrails G1 to G10 of the inventory section 2, "a rule can only use facts that some
source or tool can collect", formulas that check against the fact environment, every named
source, tool, signal, role and fact present in the menus, and `budget.runCapMinor` at most the
tenant's run ceiling.

### 4.2 The common lead shape (what every source entry maps its items to)

```ts
type Lead = {
  schemaVersion: 1;
  source: { id: Key; version: number; keyHash: string /* 64 hex */; seq: number };
  name: string;                      // 1..200, required; an item without a name is invalid
  website?: string;                  // http(s) URL ≤ 500
  phone?: string;                    // as given ≤ 40; normalised by identity, not by the source
  email?: string;                    // ≤ 254
  address?: { line?: string; city?: string; postalCode?: string; region?: string; country?: Cc };
  location?: { lat: number; lng: number };
  registryId?: { scheme: Key; value: string };     // e.g. { scheme: 'fr_siren', value }
  placeId?: string;                  // a maps place id
  categories?: string[];             // ≤ 20
  languages?: Lang[];
  facts: Record<Key, FactValue>;     // listing facts the entry maps (gmaps_rating, frreg_naf, …)
};
type FactValue = boolean | number | string | { amountMinor: number; currency: string } | null;
```

Numbers are JSON numbers with at most 15 significant digits; dates are `YYYY-MM-DD` strings. An
item is at most 4 KiB once mapped. The lead shape carries no fetch time and no tenant data.

### 4.3 The fact shape and the fact catalog entry

```ts
type Fact = {
  key: Key; value: FactValue;
  status: 'found' | 'not_found' | 'not_checked';
  confidence: number;                                // 0..1
  origin: { kind: 'listing' | 'tool' | 'reader' | 'record'; id: Key };
  quote?: string; url?: string;                      // quote ≤ 500, an exact substring of the page
  observedAt: string; expiresAt: string;             // ISO UTC
};
type FactDef = {                                     // packages/leadfinder/data/facts.json
  key: Key; type: FactType; values?: string[]; range?: { min: number; max: number };
  ttlDays: number; stable: boolean; targetConfidence: number;
  listing: boolean;                                  // known from a source's items alone
  label: string;                                     // catalog key leadfinder:fact.<key>
};
```

### 4.4 The source entry, the tool entry, and the code adapter

Entries are JSON files, one per entry, under `packages/server/src/leadfinder/sources/entries/`
(sources) and `…/tools/` (tools), loaded once, validated by `SourceEntry` / `ToolEntry` and
versioned by their `version`. The menus' versions (`basedOn.menus`) are the hash of their files.

```ts
type SourceEntry = {
  id: Key; version: number; label: string /* catalog key */;
  kind: 'apify' | 'http' | 'records' | 'connector' | 'adapter';
  paid: boolean;
  countries: Cc[] | 'any';
  params: [{ name: Key; type: 'term'|'language'|'country'|'city'|'postalCode'|'region'|'code'|'url'|'keywords'; required: boolean; max?: number }];
  apify?: { actorId: string; inputTemplate: Json /* {{param}} placeholders */; reservedKeys: string[];
            limitParam: string /* the actor's own result limit */; chargeLimitParam?: string;
            price: { perResultMicros: number; perRunMinor: number } };
  http?: { method: 'GET'|'POST'; urlTemplate: string; hosts: string[]; format: 'json'|'jsonld-html';
           itemsPath: string; page: { param: string; size: number; maxPages: number }; perMinute: number };
  records?: { typeKey: Key; where?: Condition; fieldKeys: Record<'name'|'website'|'phone'|'email'|'city'|'country', Key> };
  connector?: { connector: Key; operation: Key; itemsPath: string };
  adapter?: { name: Key };
  mapping: Record<string, MapRule>;   // lead member or 'facts.<key>' -> rule
  ttlDays: number;                    // how long a shared result is reused (default 30)
  fixture: string;                    // path of the recorded sample the harness maps
  robots: 'respect';                  // always; the field exists so an entry states it
};
type MapRule = { path: string } | { first: string[] } | { const: Json }
             | { join: string[]; sep: string } | { lookup: string; table: Record<string, Json> }
             | { path: string; as: 'number'|'integer'|'boolean'|'date'|'lower'|'url' };
type ToolEntry = {
  id: Key; version: number; label: string;
  kind: 'page' | 'http' | 'apify' | 'reader' | 'adapter';
  cost: 'none' | 'request' | 'paid';
  returns: FactType[]; params: Record<Key, 'text'|'regex'|'number'|'url'|'key'>;
  apify?: SourceEntry['apify']; http?: SourceEntry['http']; adapter?: { name: Key };
  ttlDays: number; accuracyPrior: number; fixture: string;
};
type ToolResult = { status: 'found'|'not_found'|'not_checked'; value?: FactValue; quote?: string;
                    url?: string; observedAt: string; confidence: number; costMinor: number };
```

`path` is a dotted path with `[n]` indexes, nothing more (no expression language; filters stay
JSON). The code adapter interface, one file per adapter registered with one line in
`sources/adapters/index.ts`:

```ts
interface SourceAdapter {
  id: Key;
  start(ctx: SourceCtx, query: SearchQuery, limit: number): Promise<{ ref: string }>;
  poll(ctx: SourceCtx, ref: string): Promise<{ state: 'running'|'ready'|'failed'; total?: number; error?: string }>;
  read(ctx: SourceCtx, ref: string, cursor: string | null): Promise<{ items: unknown[]; next: string | null }>;
  cost(ctx: SourceCtx, ref: string): Promise<{ minor: number; currency: 'USD' }>;
}
interface ToolAdapter {
  id: Key;
  run(ctx: ToolCtx, input: { business: BusinessView; params: Json; site?: SiteDigest }): Promise<ToolResult | { pending: string }>;
  poll?(ctx: ToolCtx, ref: string): Promise<ToolResult | { pending: string }>;
}
```

`SourceCtx` and `ToolCtx` give `egress` (with the entry's fixed hosts), the deadline of the slice,
and nothing of the tenant but its id. Every call returns within the deadline; nothing waits for a
vendor inside a slice. The `apify`, `http`, `records` and `connector` kinds are four generic
adapters of this same interface.

### 4.5 The budget reservation

```ts
type Reservation = {
  id: Id; runId: Id | null;
  purpose: 'search' | 'tool' | 'ai_plan' | 'ai_reader';
  purposeKey: string;            // unique per tenant: 'search:<plan>:<keyHash>', 'tool:<run>:<business>:<tool>', 'ai:<customId>'
  estimateMinor: Minor; currency: 'USD';
  state: 'reserved' | 'settled' | 'released';
  settledMinor: Minor | null; overrun: boolean;
};
reserve(db, { runId, purpose, purposeKey, estimateMinor }):
  { ok: true; reservation } | { ok: false; reason: 'no_cap' | 'month_cap' | 'run_cap' }
settle(db, id, actualMinor)   // actual > estimate: settled at actual, overrun = true (must stay 0)
release(db, id)
```

`reserve` runs in one `commitChange`: it locks the month row (insert on conflict, then `for
update`) and the run row, checks `month.reserved + month.spent + estimate ≤ monthCap` and
`run.reserved + run.spent + estimate ≤ min(runCap limit, plan runCapMinor)`, then inserts. A
second call with the same `purposeKey` returns the existing reservation (a repeated slice never
reserves or pays twice). The estimate is an upper bound by construction: a search is started with
the actor's own result limit set to `floor(reserved results)` and, where the actor offers it, its
own charge limit set to the estimate; an AI call's estimate is the input characters divided by 3
times the input price plus the output limit times the output price; a priced tool is its price.
Prices are data (`packages/server/src/leadfinder/budget/prices.json`; the builder checks each
vendor's current prices). Every settlement also adds the platform meters (`usage_add`:
`leadfinder_searches`, `leadfinder_results`, `leadfinder_spend_minor`, `ai_requests`,
`ai_tokens`).

### 4.6 The states of a run

| State | Meaning | Next |
| --- | --- | --- |
| `queued` | made by `leadfinder.runs.start` or the step; job enqueued | `running` |
| `running` | a slice works on `phase` | any |
| `waiting_budget` | a reservation did not fit the month cap and all free work is done; `resume_at` = the first instant of the next UTC month | `running` at `resume_at` |
| `held` | the filter safety check (R3) or a stale binding (`binding_stale`) | `running` after `leadfinder.runs.accept` or a re-bind; `stopped` |
| `stopping` | `leadfinder.runs.stop` asked; the next slice releases open reservations | `stopped` |
| `stopped`, `done`, `failed` | final; `failed` carries `error_code` | none |

Phases in order: `check` (bind fields, load caps, re-validate the plan version, R3 check),
`exclusions` (load the CRM keys and suppressions into `leadfinder_exclusion_keys`), `sourcing`
(plan, start, poll and read searches), `intake` (identity), `guard` (built-in exclusions and
pre-filters), `steps` (the plan's middle steps in order, cursor `{ step, after }`; stage 2),
`scoring`, `recording` (records created or updated), `report` (counts, lead profile), `cleanup`.
The cursor of every phase is the last business id done, so a repeated slice starts after it. The
run row is updated in the same `commitChange` as the work of the slice. Only the last slice uses
`ctx.commit` (reuse map D6 trap). A run that reaches its run ceiling finishes its free work and
ends `done` with `counts.budgetReached = true`; the next run continues from the search ledger,
which never searches twice. One active run per plan: the unique partial index; a second start
answers `CONFLICT run_active`.

### 4.7 The outcome event

```ts
type OutcomeEvent = {
  channel: string;               // ^[a-z][a-z0-9_.]{0,39}$: 'crm', 'email', 'inbox', 'phone', …
  sourceKey: string;             // ≤ 200, the writer's own id; (channel, sourceKey) is unique
  lead: { planId: Id; businessId: Id } | { recordTypeId: Id; recordId: Id };
  kind: 'attempted' | 'reached' | 'replied' | 'meeting' | 'proposal' | 'won' | 'lost'
      | 'opt_out' | 'bounced' | 'unreachable';
  valueMinor?: Minor; currency?: string;          // 'won' and 'proposal'
  reason?: 'no_budget' | 'chose_competitor' | 'not_interested' | 'bad_timing' | 'bad_fit' | 'unreachable' | 'other';
  occurredAt: string;            // ISO UTC
  testGroup?: string;            // ≤ 40, any label of the writer (A/B)
  history?: boolean;             // backfilled from older records
};
recordOutcome(db, event): { id, duplicate: boolean }    // learning/index.ts; idempotent
```

The ladder is `attempted < reached < replied < meeting < proposal < won`; `lost`, `opt_out`,
`bounced` and `unreachable` close an attempt. An `opt_out` also adds a permanent suppression of
the business's keys (`runner/index.ts` `suppress`). Writers: the CRM (TLFL's subscriber, through
the outcome map), the API (`leadfinder.outcomes.record`), and later the email marketing module and
the inbox, which call `recordOutcome`; learning imports none of them.

### 4.8 The numbers version

```ts
type NumbersVersion = {
  schemaVersion: 1; id: Id; planId: Id; version: number;
  asOf: string;                                   // the date age weights are measured at
  basedOn: { outcomesThrough: string; events: number; planVersionId: Id };
  levels: Record<levelKey, {                      // 'all', 'offer:<id>', 'offer:<id>|size:<b>', 'offer:<id>|segment:<s>', 'offer:<id>|sector:<c>|size:<b>'
    reached: { s: number; n: number }; meeting: { s: number; n: number }; close: { s: number; n: number } }>;
  hours?: { minPerDial: { mean, n }, minPerConversation: { mean, n }, meeting: { mean, n }, proposal: { mean, n }, close: { mean, n } };
  dealValue?: Record<offerId, { medianRatio: number; nWon: number }>;
  priceCurve?: Record<offerId, { slopeK: number; mRatio: number; nQuotes: number }>;
  sourceAccuracy: Record<Key, { accuracy: number; n: number }>;
  stageModels?: Record<stage, { features: string[]; beta: number[]; promotedAt: string; holdout: { brier, logLoss, ece } }>;  // TLFT
  arms: [{ a: string; b: string; window: { from, to }; counts: …; verdict: 'insufficient_data'|'a_better'|'b_better'|'no_difference'|'inconclusive'; weeksToAnswer: number | null }];
  calibration?: { deciles: …; brier: number; logLoss: number; ece: number };
  suggestions: { replan: boolean; reasons: string[] };
};
```

### 4.9 Other interfaces

- Score model kind (pure, `packages/leadfinder/src/model/kinds.ts`, one registration line per
  kind): `{ kind, paramsSchema, needs(params) → { facts, signals }, prepare(params, plan, numbers |
  null, { asOf, seed }) → Prepared, score(prepared, input: ScoringInput) → ScoreResult,
  route(prepared, scored[], capacity) → Routing, optimistic?(prepared, input) → Minor }`.
  `ScoringInput = { businessId, facts: Record<Key, FactValue|null>, signals: SignalHit[],
  reachability: Record<offerId, level>, segment: Key, group: 'queue'|'random'|'audit' }`;
  `ScoreResult = { perOffer: [{ offerId, outputs: Record<Key, number> }], bestOffer, rankValue,
  reasons: [{ code, fact?, signal?, effect }] }`. Outputs of `leadrank`: `pReached`, `pMeeting`,
  `pClose`, `closeMultiplier`, `pWon`, `priceMinor`, `bandLowMinor`, `bandHighMinor`,
  `valueIfWonMinor`, `expectedHours`, `futureCashMinor`, `revenuePerHour`, `rphP10`, `rphP90`,
  `fitScore`, `timingScore`.
- Store (`store/index.ts`): `savePlanVersion(db, planId, doc, writtenBy, attemptId?)`,
  `planVersion(db, id)`, `activePlanVersion(db, planId)`, `saveNumbersVersion(db, doc)`,
  `latestNumbers(db, planId)`, `resolveBinding(db) → Binding | { missing: Key[] }`.
- Budget (`budget/index.ts`): `reserve`, `settle`, `release`, `capsOf(limits)`, `monthUsage(db)`.
- Sources (`sources/index.ts`): `menus()`, `advanceSearch(db, ctx, search) → { wait?: seconds,
  items?: AsyncIterable<Lead> }`, `runTool(db, ctx, …)`, `siteDigest(…)` (stage 2),
  `eraseShared(keys)`.
- Runner (`runner/index.ts`): `suppress(db, keys, list)`, `snapshotsSince(db, planId, since,
  cursor)`, `profileOf(db, planId, days)` (aggregates only, cells of at least 5 businesses),
  `leadOf(db, recordId)`.
- Learning (`learning/index.ts`): `recordOutcome(db, event)`, `evidencePack(db, planId)`.
- The pure package's public names: `validatePlan`, `mergePlanned`, `normalizeName`,
  `normalizeDomain`, `normalizePhone`, `normalizeEmail`, `matchBusiness`, `evaluateFilters`,
  `exclusionDecision`, `shareBucket`, `factEnv`, `modelKinds`, `mapItem`.

### 4.10 Procedures, feature keys, jobs, events and client

Feature keys (start off; one `docs/HUMAN_TODO.md` line switches them on for every tenant at
go-live): `leadfinder.core` (TLFB), `leadfinder.planner` (TLFP), `leadfinder.runner` (TLFR),
`leadfinder.learning` (TLFL). Every procedure has `scope: 'tenant'`, `grant: 'customize'` (tenant
administrators), and refuses with `CONFLICT leadfinder_not_included` when the binding of R11 is
missing. Lead records are read and changed through the record store's own procedures and
permissions; the module returns machinery rows only for ids the record store just returned, or
for businesses that are not records (excluded or not yet recorded), which are module data.

| Procedure | Track | Effect | Input → output |
| --- | --- | --- | --- |
| `leadfinder.plans.list` | TLFD | read | `{ cursor?, limit? ≤ 50 }` → `{ plans: [{ id, name, status, activeVersion, inputsVersion, updatedAt }], next }` |
| `leadfinder.plans.get` | TLFD | read | `{ planId }` → `{ plan, inputs, inputsVersion }` |
| `leadfinder.plans.create` | TLFD | change | `{ name, inputs?, commandId }` → `{ planId }` |
| `leadfinder.plans.saveInputs` | TLFD | change | `{ planId, inputs, inputsVersion }` → `{ inputsVersion }` or `CONFLICT stale_version` |
| `leadfinder.plans.publish` | TLFD | change | `{ planId, inputsVersion }` → `{ versionId }` or `VALIDATION { issues }` (a person-written plan, no AI) |
| `leadfinder.plans.versions` / `.version` | TLFD | read | `{ planId, cursor? }` / `{ versionId }` → summaries / the document |
| `leadfinder.plans.setStatus` | TLFD | change | `{ planId, status }` |
| `leadfinder.menus.get` | TLFS | read | `{ menu: 'sources'|'tools'|'facts'|'signals'|'roles' }` → entries the tenant may use, with versions |
| `leadfinder.budget.get` | TLFB | read | `{}` → `{ monthCapMinor, runCapMinor, reservedMinor, spentMinor, month }` |
| `leadfinder.plans.plan` | TLFP | spend | `{ planId, inputsVersion, ifChanged?: boolean, commandId }` → `{ attemptId }` |
| `leadfinder.plans.attempt` | TLFP | read | `{ attemptId }` → `{ state, stage, versionId?, issues, openQuestions }` |
| `leadfinder.runs.start` | TLFR | spend | `{ planId, versionId?, commandId }` → `{ runId }` or `CONFLICT run_active` |
| `leadfinder.runs.get` / `.list` | TLFR | read | `{ runId }` / `{ planId?, cursor? }` → state, phase, counts, reserved and spent |
| `leadfinder.runs.stop` / `.accept` | TLFR | change | `{ runId }` |
| `leadfinder.leads.list` | TLFR | read | `{ planId, state?, cursor?, limit ≤ 100 }` → `[{ businessId, name, state, decision, rankValue, recordId? }]` |
| `leadfinder.suppressions.list` / `.add` / `.remove` | TLFR | read/change | entries of `tenant.leadfinder_suppressions` (opt-outs cannot be removed) |
| `leadfinder.reviews.list` / `.resolve` | TLFR | read/change | review items |
| `leadfinder.outcomes.record` | TLFL | change | `OutcomeEvent` → `{ id, duplicate }` |
| `leadfinder.numbers.list` / `.get` | TLFL | read | numbers versions |
| `leadfinder.learning.report` | TLFL | read | `{ planId }` → arms, verdicts, calibration, source accuracy, suggestions |

Jobs (each with a K1 case): `leadfinder.run` (queue `bulk`, feature `leadfinder.runner`, one job
per run, cursor in the run row, `{ again: { afterSeconds } }` while waiting: 30 s for a vendor, up
to 6 h toward `resume_at`); `leadfinder.plan` (queue `automation`, one per attempt, polls the
batch every 30 s); `leadfinder.purge` (schedule, daily, `automation`); `leadfinder.outcomes.intake`
(`onEvent('record.*')`, `automation`, returns at once unless the type id is one the outcome map
binds); `leadfinder.numbers.publish` (schedule, daily, and after 50 new closed attempts);
`leadfinder.backfill` (one per tenant on first publish of the outcome map: history from existing
deal records). Cron entry `leadfinder-shared-purge` (installation-wide, as `money-rates-fetch`).

Step types (`packages/workflow/src/steps/`, runners in `packages/server/src/workflows/steps/`, a
valid and a refused corpus file each, a `docs/WORKFLOWS.md` part, both in `WRITING_STEP_TYPES`):
`{ type: 'leadfinderPlan', plan: Formula /* plan id */, wait?: boolean }` (feature
`leadfinder.planner`, output `{ attemptId, state, versionId? }`) and `{ type: 'leadfinderRun',
plan: Formula, wait?: boolean }` (feature `leadfinder.runner`, output `{ runId, state, counts }`).
With `wait`, the step answers `wait` for five minutes at a time until the attempt or run ends.
Both call the same functions as the procedures, with the workflow run's principal.

Principals. A run started by a procedure acts as the starting user; one started by a workflow
acts as the workflow run's principal (`principalOf`, `packages/server/src/workflows/principal.ts`).
The principal reads the CRM for exclusions and creates and updates lead records; it is stored on
the run row so every slice uses the same one. No system store, so `system-importers.allow.json`
is untouched. Learning's subscriber reads changed records as the role whose key the outcome map
names (`admin`), resolved from the published configuration.

Client: no block, hook or page (builder rule 16). The limit keys `leadfinder.monthCapMinor` and
`leadfinder.runCapMinor` get one line each in the existing list of
`apps/admin/src/views/tenants/plan.tsx` (HOWTO "Add a limit key" step 3; no new screen).

## 5. Isolation, sign-in and permissions

Sign-in is unchanged. Permissions: every procedure needs `customize`; lead records follow the
record store's rules and hidden fields; the run's principal limits what a run reads and writes.

K1 cases (each track adds its own): every new tenant table (row factory), procedure
(`packages/server/test/isolation-inputs/leadfinder.ts`), job (`isolation-jobs/leadfinder.ts`),
`platform_api` function (`isolation-inputs/platform-api.ts`). Attack cases:
1. Tenant A's procedures, given B's plan, version, run, attempt, business, reservation or numbers
   ids, answer `NOT_FOUND` and change nothing.
2. A run of A never reads B's CRM keys, suppressions, search ledger or reservations.
3. The shared functions return no tenant id, fetch time, claim or vendor reference; nothing lists
   entries; a stale claim of A cannot finish B's claimed entry.
4. `sharedObjects(kind)` refuses a key that is not 64 hex and a kind outside the list; no key it
   builds starts with `t/`; a tenant file key cannot be reached through it.
5. A reused search costs B exactly what A's fresh one cost (ledger rows compared); B's run sees
   no field that differs between a fresh and a reused entry.
6. Nothing derived from a tenant enters the shared store: a test plants a unique brief, filter,
   score formula and suppression value in A and searches the shared rows and objects for them.
7. `leadfinder.outcomes.intake` of A reads only A's records, and only of bound types.
8. The planner's request contains no lead, business, person or record data (a privacy scan of
   every stored request, as leadrank P1 check 10).
9. A tenant without the bundle gets `leadfinder_not_included` from every procedure and step, and
   no reservation fits a tenant without a cap.

K2 matrix (`packages/permissions/test/matrix/part-39.test.ts`): a member without `customize` gets
`FORBIDDEN` from every procedure; a principal without create on `lead` makes the run fail
`forbidden_create`; a field hidden from the principal is never written.

The independent review (Opus at high, an agent that did not see the work; a `FABLE_OWED` line
each) examines: the shared store functions and the object prefix (TLFB); the presence binding and
the bundle command (TLFD); the run's principal, the CRM key copies and their purge (TLFR); the
crawl through TKNW's entry point and the site digests (TLFE); the people table and the erasure
hook (TLFG); the outcome subscriber's role principal (TLFL).

## 6. Frozen contract clauses changed

None. New `platform_api` functions follow the fx precedent (not listed in tenancy.md §3); the
insert-only grants use `client-role.extras.json`; no system store is used; no new grant key; no
change to the condition format (records.md §4). A track that finds it must change a frozen file
records it as `CLAUDE.md` says and gets the review.

## 7. What people using the app notice

Nothing, until staff publish a template with the bundle and a tenant upgrades. Then the `lead`
type shows ten more fields in the existing record screens, filled for found leads. Lead records
created by a run fire `record.created` like any record, so the tenant's own workflows react to
them; a run creates at most the leads that pass the filters (typically a few hundred to 1,500), one
record per transaction inside its slices. No screen changes. The app's normal pages stay as fast
as today (section "Scale").

## 8. Stand-ins and `docs/HUMAN_TODO.md`

Stand-ins: Apify through `FAKE_EGRESS_DIR` fixtures and a scripted fake (the port of leadrank's
`tests/fake_apify.py`: start, poll, page, lost start, 429, 5xx, 401/402/403/404, TIMED-OUT,
FAILED, ABORTED); the model through `setMockFixtures` and a deferred-batch stand-in that answers
on the first poll; websites through the fake site world of the measure tools; the object store
through `FILES_DIR`. Lines (each written by the step that needs it, after reading
`docs/ACCOUNTS.md`):
- `APIFY_TOKEN` for the client project and the job workers (the owner's Apify account), with
  `pnpm test:live leadfinder-apify`, and the bucket lifecycle rule on `s/leadfinder/` (60 days).
- `ANTHROPIC_API_KEY` and `AI_MODEL` for the job workers too, if not already there; the live
  planner evaluation `pnpm ai:eval:leadfinder --live`.
- Stage 2 and 3 keys, each optional (the entry is refused `source_not_configured` without it):
  `META_AD_LIBRARY_TOKEN`, `BOLAGSVERKET_CLIENT_ID` and `_SECRET`.
- Switch on `leadfinder.core`, `.planner`, `.runner`, `.learning` for every tenant at go-live,
  and set `leadfinder.monthCapMinor` and `leadfinder.runCapMinor` on the plan.
- Include the bundle in the template some companies use: `pnpm leadfinder:bundle --template <key>
  --publish`, once such a template exists (section 11).

## 9. Tests and measurements

Each track's own tests run in `pnpm test` and therefore in `pnpm verify`, which is at its limit
(TVSP repairs it): a track adds at most 15 s of test time (vitest's per-file durations, printed in
the track's acceptance report), part 39 at most 60 s in all. Pure tests (contracts, validation,
identity, filters, the model, mapping, parity on leadrank's samples) are fast and run there. The
long suites are measure commands beside `pnpm verify`, run by the owning track's acceptance step
with a time limit; they are not entries of `tools/accept/suites.json`, whose caps leave 20 s free
(reuse map fork 8). Readings go to `autobuild/kpi.json` and `docs/KPI_LOG.md`. The section
"Measures" gives each.

Also every track: `pnpm verify`; `pnpm test:e2e` with no new browser test; `pnpm kpi:k1 --gate`;
`pnpm kpi:k2 --gate` where procedures are added; `pnpm kpi:k4 --gate` for each migration;
`node tools/checks/frozen.mjs --reviewed`; `node tools/checks/findings.mjs --closed <review
step>`; `pnpm kpi:jobs --gate` (TLFR only, job machinery is used heavily).

## 10. Interfaces other parts rely on, and assumptions

Stable names and shapes: sections 4.1 to 4.9 in full, and the procedure names of 4.10. The email marketing module (later) calls
`recordOutcome` with its own `channel` and `testGroup`, and may read `leadfinder.learning.report`.
The inbox (TINB4 or later) may call `recordOutcome` with `channel: 'inbox'`.

Assumed about parts not built yet: TKNW offers `crawlSite` (section 11 ask); TEVL's runner takes a
one-shot check (ask); T13C keeps the adapter's new exports (ask); T12I calls the erasure hook
(ask). Where TKNW is late, stage 2 waits; nothing in stages 1, 3 and 4 needs it.

## Tracks

Steps estimates are honest (the designs so far came out at twice their first estimate). Every
track ends with its own integration, acceptance and documents steps, and an independent review
step where it touches isolation or permissions (Opus at high; Fable is not used by any step;
`FABLE_OWED` lines). Model tiers: builds on `opus` at `high`, small documents steps on `sonnet`.

### Stage 1

**TLFA, "Lead finding: pure package (contracts, plan rules, identity, filters)".** Stage 1. Needs:
none (starts at once). Requirements `Q39.1` to `Q39.30`. Holds: `packages/leadfinder` (one line in
`tools/checks/layout.mjs`, its folder and allowed imports in `.dependency-cruiser.cjs`: `formula`,
`records` (`expr`, `model`), `money`); every contract of 4.1 to 4.9 as zod schemas; the fact
catalog, roles, priors, page kinds and the signal library ported as JSON under
`packages/leadfinder/data/` (leadrank `library/*.yaml`; signals and page kinds are only data now,
used in stage 2); `validatePlan` (rules 1 to 12, G1 to G10, size limits); the synthetic
`RecordTypeDef` over the catalog and `evaluateFilters` with `onUnknown`; `exclusionDecision` (the
built-in order DNC … PERMANENTLY_CLOSED, lost cooldowns, filter audit by `shareBucket`);
`identity` (normalisation, the match order placeId, registry, domain, phone, fuzzy name in the same
city with 0.92/0.80 thresholds and the token-set cap, blocked and generic domain lists from
`identity.yaml`; a fuzzy-ratio package found by rule 14, e.g. `fastest-levenshtein` (MIT)); the
inbox's two normalisers delegate to it; `mapItem` (the `MapRule` evaluator); `factEnv` (a
`TypeEnv` over the catalog) and the formula functions `EXP` and `LN` (F5); parity tests on
intake, exclusions and filters (KLF1 part). Offers: the package's public names (4.9). Migrations:
none. Acceptance: `pnpm test packages/leadfinder`, `pnpm kpi:lf1` (intake, claims, exclusions,
filters part), `pnpm i18n:test-language`, `pnpm verify`. Shared files with other tracks:
`packages/leadfinder/src/index.ts` and `package.json` exports (TLFK, TLFS, TLFE, TLFP add lines).
Spec writer must not forget: `no-crm-code` (leadrank's `company`/`contact`/`deal` become
`business`/`person`/`opportunity`), fact keys are plain identifiers (no dot), condition values are
JSON numbers and formula values decimals (the conversion rule), the `THIRD_PARTY.md` rows for the
copied fixtures and data, the corpus and catalog lines of the two formula functions. Steps: 18.

**TLFB, "Lead finding: budget ledger, shared store, Apify adapter".** Stage 1. Needs: none.
Requirements `Q39.31` to `Q39.50`. Holds: feature key `leadfinder.core`; the folders `budget` and
`sources/shared` and the `leadfinder-folders` dependency rule; `adapters/apify.ts` (F4: start an
actor run, poll it, read dataset pages of 1,000 with `clean`, run cost, find a run by input since
a time for a lost start, abort; every leadrank Apify answer handled as inventory 4.1 lists); the
shared store (3.1) with `sharedObjects`; the ledger (4.5) and `capsOf`; the two limit keys; usage
meters; `leadfinder.budget.get`; cron `leadfinder-shared-purge`; the erasure functions;
`APIFY_TOKEN` in `.env.example`. Offers: `reserve`, `settle`, `release`, `capsOf`, the shared
claim API, `apify()`. Uses: `egress()`, `objectStore()`, `platformApi()`. Migrations `3900`,
`3901`. Acceptance: `pnpm kpi:lf6`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm test
packages/server/test/leadfinder/budget packages/server/test/leadfinder/shared`, `pnpm verify`.
Includes an independent review step (shared store, object prefix). Must not forget: the
fx-pattern traps (isolation inputs, extras lines, definer rules), `keep` restore kind for the
ledger, the reused-entry charge, the `STALE_CLAIM` race test. Steps: 14.

**TLFK, "Lead finding: default score model and routing".** Stage 1. Needs: TLFA. Requirements
`Q39.51` to `Q39.65`. Holds, in `packages/leadfinder/src/model/`: model kind `leadrank` (deal
value with the 101-point grid and half-up rounding, the price curve, close multiplier; probability
with levels, shrinkage toward the broader posterior, reachability, one signal per group with
decay, stage caps, timing and fit scores, the seeded Monte Carlo of 2,000 draws with a seeded
generator found by rule 14; hours and future cash; revenue per hour); model kind `formula`; the
registry; routing (random group, filter audit hours, pilot per segment, capacity by hours or
count, parent-group limit, cutoff, reps by language); parity tests on `scoring_100`, `leads_5`,
`pilot_60` and leadrank's #10 test expectations (ported as JSON cases). Migrations: none.
Acceptance: `pnpm test packages/leadfinder/test/model`, `pnpm kpi:lf1` (scoring part), `pnpm
verify`. Shared files: `packages/leadfinder/src/index.ts`. Must not forget: determinism (ties by
id, seeded draws, no `Date.now()`; age weights at `numbers.asOf`), the written list of differences
with leadrank (`packages/leadfinder/test/parity/differences.json`), the optimistic value hook left
for TLFE. Steps: 14.

**TLFD, "Lead finding: plan store and module presence".** Stage 1. Needs: TLFA. Requirements
`Q39.66` to `Q39.80`. Holds: folder `store` (3.2 row TLFD), `savePlanVersion` with
`validatePlan`, `latestNumbers`; `resolveBinding` by the keys of 3.4 with field-type checks;
`templates/crm/leadfinder/bundle.json` (ids in the `0393NN` block) and `pnpm leadfinder:bundle`;
the test template helper (CRM plus the bundle) the other tracks' tests use; the procedures
`leadfinder.plans.*` except `.plan`; `leadfinder_not_included`. Migration `3910`. Acceptance:
`pnpm test packages/server/test/leadfinder/store`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`,
`pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent review step (presence and bundle).
Must not forget: insert-only grants, `jsonb` size checks, the bundle never under
`templates/crm/objects/`, a tenant document cannot add a `leadfinder_` key (test through the
tenant store), the `menus` argument of `validatePlan` is passed by the caller. Steps: 10.

**TLFS, "Lead finding: source menu, Google Maps, search ledger".** Stage 1. Needs: TLFA, TLFB.
Requirements `Q39.81` to `Q39.95`. Holds: the source menu loader and `leadfinder.menus.get`; the
generic `apify` and `http` adapters (4.4); the entry `apify_google_maps` with its recorded
fixture (leadrank `samples/apify_google_maps_sample.json`); the harness that maps every entry's
fixture to valid leads (one test for all entries; KLF part of leadrank L3 check 15); search
planning (priority `value × passShare × newShare × area.value` with the Beta-style blends, explore
picks, `maxUnworkedLeads`); `advanceSearch` (reserve, claim, start with the result limit, poll,
read chunks, settle; adopt a lost start; never twice through `leadfinder_searches` and the shared
claim); `tools` folder skeleton for stage 2. Migration `3920`. Acceptance: `pnpm test
packages/server/test/leadfinder/sources`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm
verify`. Shared files: `sources/entries/` (TLFM adds files), `packages/leadfinder/src/index.ts`.
Must not forget: reserved keys of an input template cannot be overridden by plan params; an
`http` entry's hosts are the only hosts of its gate policy; a short read stores nothing (all or
nothing per chunk). Steps: 14.

**TLFP, "Lead finding: planner".** Stage 1. Needs: TLFD, TLFB. Requirements `Q39.96` to
`Q39.120`. Holds: feature `leadfinder.planner`; `startModelBatch`/`readModelBatch` in
`adapters/model.ts` (R9; first check main for TINB3's and T13C's changes to the adapter and extend
what is there) with a deferred stand-in; prompts ported from `leadrank/planner/prompts/` into
`packages/server/src/leadfinder/planner/prompts/` with the menus as data; the three stages, each
with an output schema; `mergePlanned` ("your keys win", in the pure package); validation and one
repair per stage; attempts, `leadfinder_model_calls` with stored answers reused by `input_hash`;
the AI reservation per call; `ifChanged`; `leadfinder.plans.plan`, `.attempt`; step type
`leadfinderPlan`; hypothesis mode only (the evidence member is optional and empty until TLFL).
Migration `3930`. Acceptance: `pnpm test packages/server/test/leadfinder/planner` (leadrank's P1,
P2, P3 checks with leadrank's recorded replies `tests/fixtures/planner/clinic_*.json`), `pnpm
test packages/workflow`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm
verify`. Shared files: `adapters/model.ts` (TLFE adds `askModelObject`), `packages/workflow/src/steps/index.ts`
and `packages/server/src/workflows/steps/index.ts` (TLFR adds its line). Must not forget: no model
call inside a transaction; the request privacy scan; a failed attempt saves no version; Opus 5.5
rejects forced tool choice (use structured output; the builder checks the vendor documentation).
Steps: 18.

**TLFR, "Lead finding: runner".** Stage 1. Needs: TLFD, TLFK, TLFS. Requirements `Q39.121` to
`Q39.150`. Holds: feature `leadfinder.runner`; the run state machine (4.6) and job
`leadfinder.run`; exclusions from the CRM map and suppressions; intake and identity persistence
(businesses, keys, merges never delete, review items); guard and pre/post filters; scoring with
the plan's model and the numbers version (none yet: priors); routing; lead records created and
updated one at a time with ids and command ids stored first; snapshots; the R3 check; the purge;
`leadfinder.runs.*`, `leadfinder.leads.list`, `.suppressions.*`, `.reviews.*`; step type
`leadfinderRun`; `crm-map.json`; the measure tools `pnpm kpi:lf3` and `pnpm kpi:lf4`. Migration
`3940`. Acceptance: `pnpm test packages/server/test/leadfinder/runner`, `pnpm kpi:lf1` (with the
database), `pnpm kpi:lf3`, `pnpm kpi:lf4 --leads 5000`, `pnpm kpi:lf4 --tenants 100`, `pnpm
kpi:lf6`, `pnpm kpi:jobs --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3`
(not worse), `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent review step (principal,
CRM key copies, purge). Shared files: `runner/steps/index.ts` (TLFE, TLFG add lines). Must not
forget: middle slices use `commitChange`, the last `ctx.commit`; every `commitChange` has an event;
re-validate the plan version at `check`; the run ceiling from the limit and the plan; stop
releases reservations; the K3 reading without a ready index is "not measured". Steps: 22.

### Stage 2

**TLFE, "Lead finding: website reading, facts, tools, spending gate".** Stage 2. Needs: TLFR,
TKNW. Requirements `Q39.151` to `Q39.175`. Holds: the crawl entry point in TKNW's module (`crawlSite`,
section 11; the first step, after TKNW merged, if TKNW did not add it) and the site digest (pages
kept as kind, dates by JSON-LD then meta then sitemap then Last-Modified, structured data,
fingerprints, links, visible text at most 20,000 characters per page, at most
`maxPagesPerBusiness`) in the shared store kind `site`; the tool menu and runner; free tools
(`jsonld_value`, `dns_check`, `domain_age`, `registry_value`, `page_pattern`, `page_count`,
`tech_fingerprint`, `sitemap_stats`, `archive_history`, `new_subdomain`); `apify_lookup` entries
(company by domain, northdata profile, tech stack, facebook page) and the page-speed and
JavaScript-site tools (R14); the AI reader through `askModelObject` (quote of at least 8 characters,
an exact substring checked with `@erp/knowledge`'s extract checks; page text is data); validation
#8 (trust, agreement rules, conflicts to review items) in the pure package; the spending gate #7
(`optimistic` of the model kind; cutoff and cost ratio; free calls logged); runner steps `crawl`
and `facts`; purge of candidates. Migration `3950`. Acceptance: `pnpm test
packages/server/test/leadfinder/facts`, `pnpm kpi:lf1` (validation_50, gate_500), `pnpm kpi:lf4
--leads 5000 --stage 2`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an
independent review step (crawl through the gate, site digests, reader). Must not forget: robots
rules always; one crawl of a site at a time across tenants (the shared claim); block pages put the
host on cooldown, never evaded; in-slice concurrency across hosts at most 16 fetches; prompt
injection fixture of leadrank. Steps: 22.

**TLFG, "Lead finding: buying signals and contacts".** Stage 2. Needs: TLFE. Requirements
`Q39.176` to `Q39.195`. Holds: signal engine (library patterns in six languages, rule detectors,
decay and groups, quote checks, exactly one row per business, offer and signal); off-site sources
as tool entries (GDELT, TED, BOAMP, Meta Ad Library, iTunes, crt.sh, Wayback, job boards,
Nominatim; data where possible); contacts (people from pages, role ranking, reachability levels,
email status with MX check, `storeNamedContacts`, `mobile_restricted`, `contact_left`); runner
steps `signals` and `contacts`; people purge and the erasure hook. Migration `3960`. Acceptance:
`pnpm test packages/server/test/leadfinder/signals`, `pnpm kpi:lf1` (signals_30, contacts_30),
`pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent review step
(personal data, erasure). Must not forget: no request to a business's own host after its crawl;
rejected and unreachable leads get no rows; names never stored where the country forbids. Steps:
16.

### Stage 3

**TLFM, "Lead finding: the rest of leadrank's lead sources".** Stage 3. Needs: TLFS.
Requirements `Q39.196` to `Q39.210`. Holds: the 17 other entries of the inventory section 6 (14
Apify actors as data with their recorded fixtures from `tests/fixtures/apify_actors/`; `registry_fr`,
`europages` and `ted` as `http` entries or adapters with `tests/fixtures/lead_sources/`); the
`records` and `connector` entry kinds; the Swedish and Moroccan registry tools; Europages is
listed only if its robots rules allow (they disallow all today: the entry is refused, as the
owner's robots rule demands). Migrations: none. Acceptance: `pnpm test
packages/server/test/leadfinder/sources` (the one harness over every entry), `pnpm verify`. Must
not forget: each entry's price and limit parameter checked against the actor's page by the
builder; a recorded fixture per entry; an entry without its key is refused, not hidden. Steps: 12.

### Stage 4

**TLFL, "Lead finding: learning".** Stage 4. Needs: TLFR, TLFP. Requirements `Q39.211` to
`Q39.235`. Holds: feature `leadfinder.learning`; outcome events and `recordOutcome`;
`outcome-map.json` and the `record.*` subscriber; the history backfill from existing records
(leadrank #1b; CSV goes through `records.importCsv` first); numbers versions (levels, hours, deal
value medians, price curve fit at 30 quotes, source accuracy); the arm reports and verdicts
(seeded bootstrap of 5,000 resamples), calibration (deciles, Brier, log loss, ECE); the evidence
pack (aggregates only, cells of at least 5) including the lead profile from the runner's
`profileOf`; the planner reads it (evidence mode; one line in the planner's prompt builder);
`suggestions.replan`; its procedures of 4.10. Migration `3980`. Acceptance: `pnpm test
packages/server/test/leadfinder/learning` (leadrank's #1, #1b and #12 checks with
`tests/fixtures/outcomes/` and `tests/fixtures/history/`), `pnpm kpi:lf1` (outcomes part), `pnpm
kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent
review step (subscriber principal). Shared files: `planner/prompt.ts` (one line). Must not forget:
learning never edits a plan; open attempts are censored; `insufficient_data` and `inconclusive`
are not `no_difference`; an opt-out calls the runner's `suppress`. Steps: 20.

**TLFT, "Lead finding: trained stage models".** Stage 4. Needs: TLFL. Requirements `Q39.236` to
`Q39.245`. Holds: training (logistic with an L2 pull toward the prior multipliers), the time-split
holdout and promotion rule, `stageModels` in the numbers version, their use by model kind
`leadrank`; leadrank's #12 checks 4 and 10. Migrations: none. Acceptance: `pnpm test
packages/leadfinder/test/stage-models`, `pnpm verify`. Must not forget: absent `stageModels`
changes nothing (a test). Droppable without touching any other track. Steps: 8.

**TLFV, "Lead finding: planner evaluation set (20 briefs)".** Stage 4. Needs: TLFP, TEVL.
Requirements `Q39.246` to `Q39.255`. Holds: 20 briefs from different industries and countries
(written for this set; leadrank's `examples/campaign.brief.example.yaml` is one), the check
(a complete version saved with no person: `validatePlan` passes and every stage answered), the
runner on `@erp/ai-evals`, `pnpm ai:eval:leadfinder [--live]`, the report under `docs/ai-eval/`.
Migrations: none. Acceptance: `pnpm ai:eval:leadfinder` (scripted answers prove the harness), and
the live reading when the key exists (else "not measured" and a HUMAN_TODO line). Steps: 7.

### Order and parallel work

TLFA and TLFB start at once. After TLFA: TLFK and TLFD in parallel; after TLFA and TLFB: TLFS;
after TLFD and TLFB: TLFP. TLFR needs TLFD, TLFK and TLFS (not the planner: a person-written plan
runs). Stage 2 waits for TKNW. TLFM can start as soon as TLFS merges, in parallel with TLFR. TLFL
waits for TLFR and TLFP; TLFV for TLFP and TEVL; TLFT for TLFL.

Interfaces each track offers and uses (names of 4.9 and 4.10):

| Track | Offers | Uses |
| --- | --- | --- |
| TLFA | contracts, `validatePlan`, `mergePlanned`, identity, `evaluateFilters`, `exclusionDecision`, `shareBucket`, `factEnv`, `mapItem`, `EXP`, `LN` | `@erp/formula`, `@erp/records/expr` |
| TLFB | `reserve`, `settle`, `release`, `capsOf`, `monthUsage`, shared claim functions, `sharedObjects`, `apify()` | `egress()`, `objectStore()`, `platformApi()`, `commitChange` |
| TLFK | `modelKinds` (`leadrank`, `formula`), routing | `factEnv`, contracts |
| TLFD | `savePlanVersion`, `planVersion`, `activePlanVersion`, `saveNumbersVersion`, `latestNumbers`, `resolveBinding`, `leadfinder.plans.*` | `validatePlan`, template store functions |
| TLFS | `menus()`, `advanceSearch`, the generic adapters, `leadfinder.menus.get` | `reserve`/`settle`, shared claims, `apify()`, `mapItem` |
| TLFP | `startModelBatch`, `readModelBatch`, attempts, `leadfinder.plans.plan`, step `leadfinderPlan` | store, `reserve`, `validatePlan`, `mergePlanned`, `menus()` |
| TLFR | `suppress`, `snapshotsSince`, `profileOf`, `leadOf`, `leadfinder.runs.*`, step `leadfinderRun` | store, `modelKinds`, `advanceSearch`, budget, identity, filters, record store |
| TLFE | `runTool`, `siteDigest`, `askModelObject`, runner steps `crawl` and `facts` | TKNW `crawlSite`, shared claims, `reserve`, model kinds' `optimistic` |
| TLFG | runner steps `signals` and `contacts`, `eraseLeadfinderPerson` | `runTool`, `siteDigest` |
| TLFM | source entries | `SourceAdapter`, connector registry, record store |
| TLFL | `recordOutcome`, `evidencePack`, numbers versions, `leadfinder.outcomes.record` | `snapshotsSince`, `profileOf`, `suppress`, `saveNumbersVersion`, planner prompt builder |
| TLFT | `stageModels` | numbers versions, `leadrank` model kind |
| TLFV | `pnpm ai:eval:leadfinder` | planner functions, `@erp/ai-evals` |

## Measures

| Measure (section 15) | KPI | Command, time limit | Data | Target | Owner, then re-run by | Recorded |
| --- | --- | --- | --- | --- | --- | --- |
| Same results as leadrank | KLF1 | `pnpm kpi:lf1` (60 s; the pure part also runs inside `pnpm verify`) | copied into `packages/leadfinder/test/fixtures/leadrank/`: `samples/apify_google_maps_sample.json` and `samples/expected.csv`; `tests/fixtures/intake/intake_200.json`, `claims_20.json`; `exclusions/exclusions_60.json`, `filters_20.json`; `scoring/scoring_100.json`, `pilot_60.json`; `deal_value/leads_5.json`; stage 2: `validation/validation_50.json`, `gate/gate_500.json`, `signals/signals_30.json`, `contacts/contacts_30.json`; stage 4: `outcomes/outcomes_basic.json` and its expected CSV, `history/*` | at least 98 % of matching, filter and scoring decisions identical to the labels, separately per family; every difference listed with its reason in `packages/leadfinder/test/parity/differences.json`; the command fails on an unexplained difference | TLFA, TLFK; TLFR (with the database), TLFE, TLFG, TLFL | `autobuild/kpi.json`, `docs/KPI_LOG.md` |
| Plans work unattended | KLF2 | `pnpm ai:eval:leadfinder --live` (3,600 s) | the 20 briefs of TLFV | at least 19 of 20 complete valid versions with no person; 0 runs of a version that fails `validatePlan` (a runner test proves the refusal) | TLFV; the refusal test TLFR | `docs/ai-eval/leadfinder-<date>.md`, kpi.json |
| Runs never lose or repeat | KLF3 | `pnpm kpi:lf3` (1,200 s) | a generated world of 1,000 leads over 12 searches (the fake Apify, seeded), duplicates planted from the sample's cases | with the worker killed by SIGKILL 5 times at random moments (the KJ1 method of `tools/kpi/jobs.mjs`), every job delivered twice once, and two search starts answered with a lost connection: 0 lost leads (every raw item has exactly one outcome), 0 duplicate lead records, 0 searches started or charged twice; two fresh databases with the same plan, numbers and data give byte-identical `score` and `queue` | TLFR; TLFE | kpi.json, KPI_LOG |
| Speed: one tenant | KLF4a | `pnpm kpi:lf4 --leads 5000` (9,000 s) | a generated world of 5,000 leads, every vendor and site answering after 300 ms (leadrank S10) | under 2 hours from start to `done` with four job workers; stage 2 run again with crawl, facts, signals and contacts | TLFR; TLFE, TLFG | kpi.json, KPI_LOG |
| Scale: 100 tenants | KLF4b | `pnpm kpi:lf4 --tenants 100` (5,400 s) | 100 tenants each running a 500-lead run at once, with K4's request mix as the page load | page p95 within the limit rule of `k4-compare` against the same load with no run (at most 1.1 times the base, and K4's own target); every run finishes | TLFR; TLFE | kpi.json, KPI_LOG |
| 0 leaks between tenants | K1 | `pnpm kpi:k1 --gate` (its suite limit) | the cases of section 5 | 0 leaks, every table, procedure, job and function covered | every track | kpi.json |
| 0 caps exceeded | KLF6 | `pnpm kpi:lf6` (300 s) | 50 parallel reservations with random estimates against one cap, repeated 200 times; and the ledgers left by `kpi:lf3` and `kpi:lf4` | 0 months or runs whose reserved plus spent exceeds the cap; 0 settlements with `overrun`; 0 reservations without a settlement or release after a run ends | TLFB; TLFR, TLFE | kpi.json, KPI_LOG |

The measure tools are `tools/kpi/lf1.mjs`, `lf3.mjs`, `lf4.mjs`, `lf6.mjs` and the world
generator `tools/kpi/lf-world.mjs` (a seeded generator of businesses, items and small sites; the
port of the idea of leadrank's `tests/e2e/world.py`, not its code).

## Scale

Numbers the design is built for: 1,000 tenants with the module and 100 running at once; a run of
up to 5,000 raw leads (hard ceiling `maxResultsPerRun` 20,000); up to 1,500 lead records per run;
at most one active run per plan and in practice a few plans per tenant.

Rows and keys. Per heavy tenant: `leadfinder_raw` about 150,000 rows a month, kept 90 days (about
450,000; 80 bytes each, no payload, keyed `(tenant, plan, key_hash, seq)`); businesses up to
200,000, keys four to five per business; leads one per plan and business; snapshots one per
scored lead per run, kept 400 days; facts and candidates per business and fact, purged after
expiry. Across 1,000 tenants the biggest table, `leadfinder_raw`, holds a few hundred million
rows, all with `tenant_id` first, as every tenant table of the platform. Platform rows: one `leadfinder_shared` row per search and per site (about 100
bytes), purged at expiry; content lives in the object store, about 25 GB of items and some
hundred GB of site digests a month at full size, kept 30 days.

What bounds one tenant's share. The `bulk` queue runs at most one slice per tenant at a time
(pg-boss group concurrency 1) and two per worker; a slice is at most 20 s, writes in batches of at
most 200 businesses per `commitChange`, holds statements under 10 s, and fetches at most 16 pages
at once across different hosts; a run waiting for a vendor sleeps through `again.afterSeconds`
and uses no worker; one active run per plan; the caps bound the paid work, and the results
ceiling bounds the free work.

At 100 tenants running at once. Slices take turns round-robin: with W workers each tenant gets a
slice about every `1000 / W` seconds. A stage 1 run of 5,000 leads needs about 25 working slices
plus vendor waits, so four workers finish every run inside two hours; stage 2 adds about 80
crawl slices per 1,500 businesses, which is why KLF4 is measured again in stage 2 and the worker
count is part of the reading. Lead records come one per transaction; each raises
`record.created` and one `workflows.trigger` job, measured in KLF4b before anything is added (the
correction to D8 forbids a bulk path until measured). Other bulk work of other tenants waits at
most one slice per tenant ahead of it in the round.

Why the app's normal pages stay as fast as today. Runs never execute in a request: the web
processes only serve the procedures, which read by primary key. Runs execute in job workers,
which are separate processes. The platform database receives only small claim rows; content goes
to the object store. Tenant databases receive batched writes by primary key. KLF4b proves it
with K4's request mix.

## What is not ported

| leadrank | Instead |
| --- | --- |
| CLI `cli.py` | reuse existing API procedures and workflow step types instead of port |
| Admin API, jobs and worker `admin/` | reuse existing `@erp/jobs` and API procedures instead of port |
| Run lock `runlock.py` | reuse existing exclusive job keys and a unique partial index instead of port |
| YAML campaign files, settings loader `config/campaigns.py`, `settings.py` | reuse existing JSON documents with zod (the plan document) and limit keys instead of port |
| CSV importers `importers/raw_leads.py`, `outcomes_csv.py`, `history.py` (CSV part) | reuse existing `records.importCsv` into CRM records, then the `records` source kind and the outcome backfill instead of port |
| Own database layer and 17 migrations `db/` | reuse existing `getTenantDb`, `commitChange`, `pnpm db:migrate` instead of port |
| Fetch client, cache, rate limits, host cooldowns, robots `fetch/` | reuse existing `egress()`, TKNW's crawler (robots, pacing, page limits) and the shared store (cache, cooldown) instead of port |
| Parallel lanes `fetch/lanes.py`, `parallel.py` | reuse existing job workers and bounded concurrency inside a slice instead of port |
| Playwright rendering, local Lighthouse `fetch/render.py`, `fetch/lighthouse.py` | reuse existing Apify tool entries (paid) instead of port (owner's rule: no browser of the platform's own) |
| Row contracts `contracts/` | reuse existing zod and database check constraints instead of port |
| uuid5 ids `ids.py`, `clock.py` | reuse existing `newId()`, unique natural keys and the database clock instead of port |
| Call-queue CSV export `queue_export.py` | reuse existing CRM list views and CSV export of lead records instead of port |
| Daily and weekly text reports `feedback/report.py`, `planner/report.py`, `evidence_report.py` | left out: the same figures are JSON in numbers versions and attempts; the screens come later |
| Static fx rates | reuse existing platform fx rates (part 14) where a conversion is ever needed instead of port |
| Synchronous Apify enrichment `run-sync-get-dataset-items` | left out: started and polled like every Apify call (20 s slices) |
| Planner dry run | left out: an attempt that is not used costs nothing to discard, and no screen needs a preview |
| Fixture generators `tests/*_fixtures.py`, `samples/generate_sample.py` | left out: their generated outputs are copied as fixtures |
| `apify_extra_input` setting | left out: an entry's input template is the place for fixed extra input |

## Screens for later (builder rule 16; lines for `autobuild/UI_DEFERRED.md`)

1. **Plans**: list, create, edit the inputs (brief, countries and packs, capacity and reps,
   suppression entries, budget and testing), publish a person-written plan, set the status.
   Calls `leadfinder.plans.list`, `.get`, `.create`, `.saveInputs`, `.publish`, `.setStatus`,
   `leadfinder.menus.get`.
2. **Planning**: start planning, follow its stages, read issues and open questions, compare two
   versions. Calls `leadfinder.plans.plan`, `.attempt`, `.versions`, `.version`.
3. **Runs**: start, follow phase and counts, money reserved and spent against the caps, stop,
   accept a held run. Calls `leadfinder.runs.*`, `leadfinder.budget.get`.
4. **Decisions**: why a business was excluded or how a lead was scored, with its facts, signals
   and reasons. Calls `leadfinder.leads.list` and the record store for recorded leads.
5. **Do-not-contact list**: list, add, remove (opt-outs locked). Calls `leadfinder.suppressions.*`.
6. **Review queue**: identity matches to confirm, conflicting facts. Calls `leadfinder.reviews.*`.
7. **Learning**: groups and verdicts, calibration, source accuracy, suggestions to re-plan.
   Calls `leadfinder.learning.report`, `leadfinder.numbers.list`, `.get`.
8. **Menus**: browse the sources and tools a tenant may use, with what each collects and costs.
   Calls `leadfinder.menus.get`.

## 11. Corrections for the chain session

Part 39 is not in `docs/plan/BUILD_ORDER.md`, `docs/plan/ROADMAP.md` or `autobuild/tracks.json`.
The chain session adds part 39 ("Lead finding", source `docs/REQUIREMENTS.md` section 15) to the
build order, and these tracks to `autobuild/tracks.json` once the owner adds part 39 to the scope
(CHAIN.md, "Scope from 15 December 2026"). Suggested priorities: 3 for stage 1, 4 for stages 2 to
4, 6 for TLFT.

```json
[
  { "id": "TLFA", "part": 39, "name": "Lead finding: pure package (contracts, plan rules, identity, filters)", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": [], "steps_estimate": 18, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfa", "session": null, "pr": null },
  { "id": "TLFB", "part": 39, "name": "Lead finding: budget ledger, shared store, Apify adapter", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": [], "steps_estimate": 14, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfb", "session": null, "pr": null },
  { "id": "TLFK", "part": 39, "name": "Lead finding: default score model and routing", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA"], "steps_estimate": 14, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfk", "session": null, "pr": null },
  { "id": "TLFD", "part": 39, "name": "Lead finding: plan store and module presence", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA"], "steps_estimate": 10, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfd", "session": null, "pr": null },
  { "id": "TLFS", "part": 39, "name": "Lead finding: source menu, Google Maps, search ledger", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA", "TLFB"], "steps_estimate": 14, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfs", "session": null, "pr": null },
  { "id": "TLFP", "part": 39, "name": "Lead finding: planner", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFD", "TLFB"], "steps_estimate": 18, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfp", "session": null, "pr": null },
  { "id": "TLFR", "part": 39, "name": "Lead finding: runner", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFD", "TLFK", "TLFS"], "steps_estimate": 22, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfr", "session": null, "pr": null },
  { "id": "TLFE", "part": 39, "name": "Lead finding: website reading, facts, tools, spending gate", "groups": "part 39 lead finding (owner, 16 December 2026), stage 2", "needs": ["TLFR", "TKNW"], "steps_estimate": 22, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfe", "session": null, "pr": null },
  { "id": "TLFG", "part": 39, "name": "Lead finding: buying signals and contacts", "groups": "part 39 lead finding (owner, 16 December 2026), stage 2", "needs": ["TLFE"], "steps_estimate": 16, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfg", "session": null, "pr": null },
  { "id": "TLFM", "part": 39, "name": "Lead finding: the rest of leadrank's lead sources", "groups": "part 39 lead finding (owner, 16 December 2026), stage 3", "needs": ["TLFS"], "steps_estimate": 12, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfm", "session": null, "pr": null },
  { "id": "TLFL", "part": 39, "name": "Lead finding: learning", "groups": "part 39 lead finding (owner, 16 December 2026), stage 4", "needs": ["TLFR", "TLFP"], "steps_estimate": 20, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfl", "session": null, "pr": null },
  { "id": "TLFT", "part": 39, "name": "Lead finding: trained stage models", "groups": "part 39 lead finding (owner, 16 December 2026), stage 4", "needs": ["TLFL"], "steps_estimate": 8, "state": "prepared", "priority": 6, "branch": "claude/final-build-tlft", "session": null, "pr": null },
  { "id": "TLFV", "part": 39, "name": "Lead finding: planner evaluation set (20 briefs)", "groups": "part 39 lead finding (owner, 16 December 2026), stage 4", "needs": ["TLFP", "TEVL"], "steps_estimate": 7, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfv", "session": null, "pr": null }
]
```

Asks of other tracks' specs, one sentence each:

- **TKNW:** TKNW exports `crawlSite(input: { url, maxPages, maxBytes, deadlineMs }, state: CrawlState | null) → { state, pages: PageRead[], done, blocked? }` in `packages/server/src/knowledge/crawl-site.ts`, a resumable crawl of any one given site into caller-owned state with its robots rules, same-site frontier, page and byte limits and gate policy, returning within 15 s and owning no table, and builds `knowledge.crawl` on it (if TKNW is already built, TLFE's first step adds it).
- **TINB4:** TINB4 resolves new identity keys also against the `email` and `phone` field values of the bound lead type through the record store, so that a found lead and an inbound person become one lead, and normalises with `normalizeEmail` and `normalizePhone` of `@erp/leadfinder` when TLFA has merged.
- **TEVL:** `@erp/ai-evals`' runner accepts a scenario whose check is a plain function over one structured answer (no simulated customer, no judge), with baselines and reports as for any scenario, so that TLFV runs one-shot plans through it.
- **T13C:** T13C keeps `startModelBatch`, `readModelBatch` and `askModelObject` of `adapters/model.ts` with their signatures when it changes the adapter, and adds the tasks `leadfinder.plan` and `leadfinder.reader` to `AI_TASKS` if it merges after TLFP or TLFE.
- **T12I:** T12I's erasure of one person calls `eraseLeadfinderPerson(tenantId, { emails, phones, domains })` (TLFG), which removes the person from part 39's tenant tables and adds the hashed keys to `platform.leadfinder_erased`.
- **The work that gives tenants a template other than `crm` (S8 fleet or part 4's owner):** it offers provisioning onto a chosen template, moving an existing tenant onto another template (or a second pin), and building a template as another template plus a bundle without copying, so that `pnpm leadfinder:bundle --template <key> --publish` followed by that move is the one action that gives the module to "the template some companies use".
- **`docs/plan/ROADMAP.md`:** a short section for part 39 pointing at this design and `docs/REQUIREMENTS.md` section 15.

Corrections to NOTES.md's suggested cut: TLFD is added (the plan store, so the runner does not wait
for the planner); TLFS no longer holds the budget and shared store (TLFB does, so it starts at
once); TLFK is added (the model, in parallel with the store and the sources); stage 2 is split into
TLFE and TLFG (one track would be over 35 steps); TLFT is added (fork 7); TLFR needs TLFD, TLFK
and TLFS, not TLFA and TLFS alone; TLFL needs TLFR and TLFP as suggested.
