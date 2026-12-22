# Part 39: lead finding (the leadrank automation, in the platform)

Source: `docs/REQUIREMENTS.md` section 15 (it wins over every other document), the two `OWNER (16
December 2026 …)` lines at the end of `docs/DECISIONS.md`, the planning notes
`autobuild/specs/part-39/NOTES.md` (decisions D1 to D14 and their corrections) and the review of
this design, `autobuild/specs/part-39/DESIGN_REVIEW.md`. Port source: the owner's own Python
project leadrank (`github.com/Abdes77/leadrank`, private, branch `main`, commit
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
search, how to filter, what to collect and how to score. The **tenant settings** are the tenant's
own rules that hold for all its plans (countries, retention, capacity, costs). A **run** carries
out one plan version. A **slice** is one execution of a background job, at most 20 seconds unless
the job says otherwise, that ends by finishing or by handing over to the next slice. A
**reservation** is money set aside from a spending cap before a paid call. A **numbers version**
is the immutable set of measured rates that learning publishes and a run reads. A **public entry**
is a source or tool whose answer depends only on public inputs (a public query, a company's public
website); only public entries are shared between tenants.

## 1. What this part delivers, and what stays out

It rebuilds leadrank inside the platform, for every tenant whose app includes the module, as
independent parts that meet only through written contracts (sections 4.1 to 4.11). The
**planner** turns a business description into a plan version. The **runner** carries out exactly
one plan version, one numbers version and one version of the tenant settings: it searches every
source the plan names until the budget is reached, merges duplicates, applies do-not-contact lists
and filters, collects facts, signals and contacts, scores, and writes the leads that pass as CRM
records of the type bound by key `lead`. **Learning** turns outcomes from any channel into
measured rates, test-group reports and suggestions, and never edits a plan. Sources and tools are
small typed modules in one menu. A budget ledger with reservations makes "a cap is never
exceeded" a property of the code. Public data (search results, company websites without their
personal parts) is fetched once and shared between tenants for a set time; who asked stays
private. It is built in four stages, each merged on its own (section 15 "Scope"): (1) plan,
search, filters, do-not-contact lists, scoring, leads in the CRM; (2) reading company websites,
buying signals, contacts; (3) the rest of leadrank's lead sources; (4) learning from results. A
fifth piece, track TLFX, makes "the template some companies use" one staff action; until it is
merged the module stays dormant.

Out: every screen (section "Screens for later"; builder rule 16); the email marketing module
(it writes outcome events and test-group labels into learning's interface, built separately);
sources through a tenant's own account (they wait for the OAuth work; section 10); everything in
"What is not ported".

The owner's words pull apart in four places. "Every possible source" against "no more code than
necessary": a source is a small typed module of a few lines, checked by the compiler, with one
generic Apify adapter behind it; there is no mapping language and no generic HTTP kind (R5).
"Reliable and scale" against "no more code": the design adds two small mechanisms the platform
lacks, a shared store for public results and an installation-wide limiter for the shared vendor
accounts, because without them the sign-in database would hold hundreds of GB and one hundred
tenants would exhaust one Apify account (R6, R9). "Everything leadrank does" against "no more
code": leadrank's trained stage models are ported, as the last track, which can be dropped without
changing anything else (F7). "Every part does its own job independently" against "no more code":
the immutable documents get their own small folder rather than living inside the planner or
learning, so that no part reads another part's tables (R2).

## 2. Design decisions

D1 to D14 of `NOTES.md` hold as corrected there, except where a decision below (R) says
otherwise. Then come the eight forks (F1 to F8).

### Refinements of D1 to D14

**R1 (D1). Six server folders and a rule that enforces the boundary.** Under
`packages/server/src/leadfinder/`: `store` (the plan, settings and numbers documents and the
module's binding), `budget` (caps, the ledger and the installation limiter), `sources` (running
source and tool entries, the search ledger, the shared store), `planner`, `runner`, `learning`. A
folder may import another folder only through that folder's `index.ts`. The rule is a path rule
`leadfinder-folders` in `.dependency-cruiser.cjs` (the existing mechanism; `pnpm check:imports`
fails on a breach). Reason: the budget is used by three parts and belongs to none of them; the
documents are written by one part and read by another, so their tables must not belong to either.
Rejected: four folders with the budget inside `sources` (the planner would import `sources` for an
AI reservation).

**R2 (D2, D11). The immutable documents live in `store`.** Plan versions, numbers versions and
tenant settings versions are insert-only rows of `store`'s tables. The planner and a person write
plan versions through `store`; learning writes numbers versions through `store`; a person writes
the settings through `store`; the runner reads all three through `store` and records the three
versions on the run. Reason: D2 says the runner reads one plan version and one numbers version and
nothing else that could change a decision, and D1 says each part owns its tables; a shared store
of the contracts satisfies both. Rejected: plan versions in the planner's folder (the runner would
read the planner's tables, and a person-written plan would need the planner).

**R3 (D2). The filter safety check is a run state, run when there are leads to check.** leadrank
holds a plan whose filters reject more than 90 % of the last 30 days of raw leads. The planner
never sees a lead, so the runner checks. At `check` it uses this plan's raw leads of the last 30
days when there are at least 100; otherwise it checks after the first search has been read and
taken in (guard and pre-filters applied), and until then the run starts no second paid search and
no paid step. A share above 0.9 stops the run in state `held` (reason `filters_reject_share`). A
person continues it with `leadfinder.runs.accept`, which adds the version id to the plan row's
`accepted_version_ids` (the plan row is mutable; versions stay insert-only), so later runs of that
version are not held again. Rejected: the planner calling the runner (it would read leads through
a back door); checking before any lead exists (there is nothing to check).

**R4 (D3). The default score model is a built-in model kind; formulas sit on top.** leadrank's
method (Beta levels that shrink toward the broader level, one signal per group with decay, caps
per stage, a 101-point price grid with half-up rounding, a seeded Monte Carlo, hours and routing)
is model kind `leadrank` of the pure package, with every parameter as data in the plan. A plan may
add formula outputs over facts and the model's outputs and rank by any of them, or use model kind
`formula` alone. Reason: written as formulas the method would need loops and products over lists
the formula language does not have (reuse map, fork 5); NOTES D3 allows exactly this.

**R5 (D4). Sources and tools are small typed modules, with three kinds of source.** An entry is a
TypeScript module made with `defineSource({ … })` or `defineTool({ … })` (4.5), registered with one
line in the pure package and checked by the compiler; its `input` and `map` functions are pure and
it carries one recorded fixture. The kinds of source are `apify` (one generic Apify adapter runs
every such entry), `adapter` (a code adapter of the server, for a free public API such as the
French register or TED) and `records` (the tenant's own records of a bound type: its imports and
the leads of other modules). A source through a tenant's own account waits for the OAuth work and
is not built now. Adding a source at run time, without a release, is under "Screens for later".
Reason: entries in source files are released with the code anyway, so data files would add only
an interpreter; a typed module is the least code. Rejected: JSON entries with a mapping language
and input placeholders; a generic HTTP kind (no stage-1 entry uses it); an entry for Europages,
whose robots rules disallow everything.

**R6 (D5). The shared store holds public entries only: small index rows in schema `platform`,
content in the object store, by generation, without personal fields.** Only entries marked
`public` (the `apify` and `adapter` sources, site digests, and the tools that make a request with
parameters the catalog fixes, such as paid lookups by a company's domain or registry id) use it. The
`records` source, any future own-account source and every answer of the AI page reader stay in
tenant tables. The index is the fx pattern (a platform table with every privilege revoked,
`platform_api` definer functions, lines in `client-role.extras.json`, isolation inputs): one row per
entry with its kind, the hash of its key, its state, its claim, its **generation** (the claim id
that produced the current content) and its expiry. The content is compressed JSON in the object
store under a platform-owned prefix `s/leadfinder/<kind>/<key hex>/<generation>/<chunk>.json.gz`,
built by the adapter only from a fixed kind, a 64-hex hash and a UUID. A tenant's search row stores
the generation it read, and the slice that reads a chunk takes its items in at once (identity,
guard, pre-filters), so nothing reads a shared object after its search was read; the generation
protects the reading window, and the purge deletes objects by generation, one day after the
generation was superseded or expired. Personal fields are stripped before anything is written: no
person names, no personal email addresses (an email is kept only when its local part is on the role
list of `packages/leadfinder/data/identity.json`, such as `info` or `contact`), no team-page text,
no review texts. The shared expiry is at most 28 days for searches and lookups and 14 days for
sites, and the bucket lifecycle rule on the prefix is 30 days, so nothing shared outlives the
shortest personal retention a tenant may set (30 days). With nothing personal left and every entry
gone within 30 days, the shared store has no erasure machinery; the independent reviewer is told
that a sole trader's listing (a business name that is a person's name, a phone) is personal data
kept at most 30 days in the shared store, and `docs/HUMAN_TODO.md` gets a line for the privacy
notice. Reason: at 1,000 tenants the items alone are about 25 GB a month and site digests ten times
that; the platform database also serves sign-in (reuse map D5 trap). Rejected: content in `platform`
tables (size); per-tenant stores (the owner's accepted default says fetch once and share); a copy of
raw payloads in tenant rows (doubles storage, and the immediate intake makes it unnecessary); an
erased-keys table (nothing personal stays to erase).

**R7 (D5). "A tenant cannot tell a reused entry" is about data, not timing.** A reused entry
returns the same items, with no fetch time, no claimant and no vendor reference, and it is charged
to the tenant's cap at the cost the entry was first bought for, exactly as a fresh one. A reused
entry can finish sooner than a fresh one, and the answer `busy` (another claim is fetching the same
key now) shows that somebody runs the same public query at this moment; neither tells who.
Accepted and written down for the independent reviewer; equalising time would add waiting to every
run.

**R8 (D7). Caps come from the platform plan's limits, presence from the template.** The month cap
`leadfinder.monthCapMinor` and the run ceiling `leadfinder.runCapMinor` are limit keys of the
platform plan (staff set plans, not tenants), read by their own reader `capsOf(limits)` in which an
absent, zero or invalid value means 0, and 0 means no reservation fits. The per-tenant override of
limits exists for every key of the platform and is not a module switch. The module's presence is
decided by the configuration (R12). So a tenant cannot give itself the module, cannot raise its
cap, and a tenant without the module spends nothing. The plan document's `budget.runCapMinor` can
only lower the run ceiling. Money is counted in US cents (`USD`, minor units), the currency Apify
and the AI provider bill in. Nothing of it reaches a tenant's invoice: the owner pays.

**R9 (new). One installation-wide limiter for the shared vendor accounts.** One Apify token and
one AI key serve every tenant. A platform table of leases (definer functions, no tenant id) counts
the parallel Apify runs (pool `apify_runs`, size `LEADFINDER_APIFY_RUNS`, default 20) and the
parallel AI calls of lead finding (pool `ai_calls`, size `LEADFINDER_AI_CALLS`, default 8); a slice
takes a lease before a start and drops it when the vendor run or call ends, and leases expire so a
killed worker frees its slot. A second platform table holds a next-allowed time per host for the
hosts of public API entries, from each entry's `perMinute`. Company websites are paced inside their
crawl, which holds the site's shared claim, so one crawl of a site runs at a time in the whole
installation and needs no row per request. An answer caused by the shared account's own limits
(Apify's concurrency or memory limit, the AI provider's 429 or 529) means wait (the slice ends and
the run tries again after 60 seconds), never fail; an Apify answer that the account is out of
credit puts the run in state `waiting_vendor`, re-checked every hour, with one error to Sentry per
hour. Rejected: no limiter (100 tenants would turn Apify's 402 into failed runs); a limiter per
tenant (it bounds nothing of the shared account).

**R10 (D10). Every AI call is one structured call through the model adapter, inside a job with its
own time limit.** The model adapter gets one new export, `askModelObject` (4.11): the AI SDK's
`generateText` with an object output (the builder checks the installed version's name for it), a
limit on the answer that the caller sets, a timeout, and a scripted stand-in. A planner stage
answers with several thousand tokens and takes one to three minutes, so the planner's job declares
its own time limit: `defineJob` gains the optional member `timeLimitMs` (at most 600,000), which the
worker passes to the runner's existing `RunJobOptions.timeLimitMs` and uses for the queue job's
expiry. The planner job declares 300,000, runs one stage call per slice and runs on a work queue of
its own, `ai` (4.12), so that a long slice never holds a tenant's only `automation` slot. Before
each call the slice stores a call id on its attempt with its lease, reserves under `ai:<callId>`,
stores the model-call row as `started` in its own commit and marks the reservation started; a
slice whose time left is too short to finish a call starts none and runs again later. A slice that
finds a `started` row older than the time limit settles it at its estimate (the call may have been
billed) and starts a new call; the hourly sweep `leadfinder.plan.sweep` fails an attempt that
stopped moving and settles its started reservations at their estimates. The page reader (stage 2)
uses the same export with a short answer inside a normal slice. Model prices live where T13C puts
them (`packages/server/src/ai/prices.ts`, with T13C's names); if T13C is not merged, the planner's
track creates that file with those names, not a second table. AI use is counted in the module's own
meters (`leadfinder_ai_requests`, `leadfinder_ai_tokens`), so it never eats the tenant's own AI
allowance. Reason: builder rule 14 and the owner's rule of 14 December (AI through the AI SDK and
the model adapter, no second SDK; the model provider stays replaceable). Rejected: Message Batches
through `@anthropic-ai/sdk` (a batch cannot be found again after a crash, takes no refusal fallback,
exists on one provider only, and three stages with repairs would wait hours); raising the 20 s limit
for every job.

**R11 (D12). Step types are `leadfinderPlan` and `leadfinderRun`.** The existing step types are
camelCase words (`createRecord`, `callConnector`); a dot is untried in the editor and the corpus.
The names still start with the module's subject.

**R12 (D13, invariant 1). Presence is the bound `leadfinder_` fields, which only a template can
carry; one feature key.** configuration.md §1.4 gives every object a tenant writes a key that
starts with `x_` and refuses any other key in a tenant document. The module's own fields on the
`lead` type (score, reasons, plan, queue, source, found at) have keys that start with
`leadfinder_`, so they can only come from a template layer, which only staff publish. Generic
facts get plain keys in the CRM template itself (`website`, `city`, `country` on `lead`), and the
lead's progress is one shared field `status` on `lead`, also in the CRM template (3.4), read by
learning's outcome map; whichever of part 39 and TINB4 merges first adds it, and the other finds
it on main. The step types need not be staff-only: a tenant that adds one without the fields is
refused (`leadfinder_not_included`) and spends nothing. All four parts use the one feature key
`leadfinder.core` (they are switched on together). Rejected: marking the step types staff-only (a
new rule in the builder and the tenant store); a second status field beside TINB4's; four feature
keys.

**R13 (D8). Ids come from `newId()`; uniqueness and every random choice come from content.**
leadrank's uuid5 ids (cells, raw leads) become `newId()` ids plus unique indexes on the natural key
(the search key hash and item number, the plan and business). Every seed, test-group bucket and
tie-break is computed from content, never from a generated id: a business's **identity key** is
its strongest key in the order place id, registry id, domain, phone, name and city (`kind:value`
as normalised); the plan's `testing.salt` and the offer id complete it. So two databases given the
same plan, settings, numbers and data give the same groups, the same Monte Carlo draws, the same
order and the same scores, and KLF3 compares them by identity key.

**R14 (D8). Lead finding has its own matcher; it shares the phone library, not the rule.**
`@erp/leadfinder/identity` normalises names, domains, phones and emails and matches businesses in
leadrank's order (4.11). The inbox is not changed: its rules differ on purpose (it refuses a phone
without a country code, while a listing's phone is national with a known country). The pure
package calls the same phone library the inbox uses (`libphonenumber-js`, its `max` metadata for
the mobile test) with the business's country, and a fuzzy-matching package that has `ratio`,
`token_sort` and `token_set` (for example `fuzzball`, MIT, after the check of builder rule 14). The
runner excludes a business whose key equals that of an existing `lead`, customer or open deal
record (`EXISTING_LEAD`, `CUSTOMER`, `OPEN_DEAL`). This reverses "one matcher" of D8.

**R15 (D9). Page checks come from the public PageSpeed Insights service, reached through an Apify
actor that waits for it.** PageSpeed Insights often answers after the gate's 15 s, and a slice
cannot wait longer; an Apify tool entry that calls the public service (the builder picks a
maintained actor and checks its documentation) is started and polled like any search. Websites
that show content only through JavaScript are read through another Apify tool entry (a paid
source, as the owner accepted). Rejected: calling PageSpeed Insights in a slice (time-outs); a
browser of the platform's own (the owner's default).

**R16 (D11). Numbers versions carry counts; the model applies priors.** A numbers version holds
age-weighted successes and trials per level and stage, measured as of its own date. The model kind
blends them with the plan's priors when it scores. The same counts serve any plan version, and the
blend stays deterministic for a given numbers version (age weights use the version's date, never
"now").

**R17 (D12). Who starts what inside a tenant.** "From any member's app that has the module" means
every tenant (member company) whose template carries the module's fields. Inside a tenant, every
procedure needs the existing grant `customize` (tenant administrators), reads included, because
they show module data that is not records; lead records themselves follow the record store's own
rules. The step types can be put in any workflow by whoever may edit workflows, and a workflow's
schedule trigger is how a plan is planned or run on a schedule (no schedule of the module starts a
run). The planner and the runner are each usable alone: a person-written plan is published with
`leadfinder.plans.publish` and run with no planner; a planned version can be read and never run.
Rejected: a new grant key (a frozen change of the permissions contract for one module).

**R18 (D10, limits the owner accepted). The AI writes rules and reads pages; it never judges a
lead.** The planner writes plans. The page reader (stage 2) answers one fact question with a value
and an exact quote from one page, as a tool of the tool menu; its answer is a fact candidate that
the validation rules accept or reject like any other tool's. No AI output decides a filter, a
score, a route or a record. A test asserts that the scoring, filter and routing functions take no
model adapter.

**R19 (limits the owner accepted). Written down so that no builder adds them back.** Leads are not
exclusive: the same business may become a lead record of many tenants, and each tenant's own CRM
and do-not-contact list are its only exclusions. Scores start as estimates: with no numbers
version the model kind scores from the plan's priors, and `leadfinder_reasons` says "estimate"
until the plan's numbers version has at least `min_n` closed attempts. The law of each country
stays with each tenant: the country packs are in the tenant settings, which only a person writes,
and the module only enforces them. A run stops at its budget and resumes in the next period
(4.8).

**R20 (new). A run can neither hang nor run twice.** The run row holds a slice number `seq` and a
lease. Each slice is started by the event `leadfinder.run.next` `{ runId, seq, notBefore }`; it
first takes the lease for that `seq` in one update (same `seq`, lease free or expired) and ends
quietly when it cannot, so a repeated delivery or a doubled chain does nothing. Its last commit
raises `seq` by one, clears the lease and writes the next event in the same transaction, so the
continuation exists exactly when the work is stored. A slice that finds `notBefore` in the future
returns `{ again: { afterSeconds } }` with the same data. On the job's last attempt, and when the
run's principal is gone (the user removed or the workflow deleted), the slice first settles or
releases each of the run's reservations (each repeat-safe, in its own commit), then sets the run
`failed` in one `commitChange`; a crash in between leaves the run active, and the next slice or the
sweep fails it again. The sweep
(`leadfinder.sweep`, every hour) sends the event again once for an active run with no slice for an
hour past its `resume_at`, fails a run still stalled 24 hours later or whose tenant has the feature
off, and finishes `stopping` runs; each failure settles or releases its reservations. The run,
reservation, ledger and search rows are restore kind `keep`, so a restore never brings back a
`running` row with money that was since spent.

**R21 (new). Stage 1 can rank and queue.** The runner publishes the step kinds it has
(`menus().steps`, from `stepKinds()` of `runner/index.ts`: TLFC's one-line stand-in gives
`['filter']` until TLFR replaces that line with its registry): stage 1 has `filter`; stage 2 adds
`crawl`, `facts`, `signals`, `contacts`.
`validatePlan` refuses a step kind that is not on the menu and applies a pipeline guardrail only
when the kind it names is on the menu (so the guardrail "a plan needs a contacts step" applies from
stage 2). In stage 1 a listing's phone counts as reachability `verified_switchboard`, and a lead
without a phone, or with a mobile number where the country pack forbids cold calls to mobiles, has
`none` (never queued; `reachabilityOf`, 4.11). The planner's prompt gets the steps menu.

**R22 (new). Do-not-contact data is stored once.** The plan document holds no suppression entries.
`tenant.leadfinder_suppressions` holds only the tenant's do-not-contact, competitor and opt-out
entries. Customers and open deals come from the CRM through the CRM map (3.4), copied as keys once
per run into `leadfinder_exclusion_keys` and deleted when the run ends.

**R23 (new). The best contact fills the lead record.** When a lead record is created or updated,
its `phone` is the rank-1 person's direct phone when that person's reachability is
`verified_direct` and the number may be called under the country pack (`mobile_restricted` false or
`mobileColdCallAllowed` true), else the business's switchboard phone; its `email` is the rank-1
person's email when its status is `verified` or `mx_valid_guess` and the country pack has
`storeNamedContacts`, else the business's role address. The runner exports `peopleOf(db,
recordId)` (the ranked people of a recorded lead, after the record store re-checked the record id)
for the email marketing module. In stage 1 the record gets the listing's phone and role email.

**R24 (D11). Outcomes are read once a day from the bound types' history.** No subscriber to record
events and no backfill job: the daily job `leadfinder.numbers.publish` reads, through the record
store and as the role the outcome map names, the records of the bound types changed since its
cursor and at least five minutes before the job started (the cursor never passes that horizon, so
a change committed late is never skipped), and for each the versions since the last one it saw
(`store.history`), turning each change of a mapped field into an outcome event at the version's
time. Its first run reads all of them and is the backfill. Reason: a second subscriber would double
the record-event jobs of the whole platform (review 1.11).

**R25 (new). Stage 2 works in parallel inside a slice.** A run's slices are serial (the `bulk`
queue runs one slice per tenant), so each slice of the `steps` phase works on up to 32 businesses
at once, within the installation limiter and the per-host pacing, and each phase has a slice and
time budget (4.8). There are no shards, and runs get no queue of their own. KLF4a measures stage 2
with realistic vendor, site and reader delays.

**R26 (D13 corrections). The binding reuses the inbox's lookup.** The inbox's `publishedSchema` and
the key-to-id lookup inside `resolveBinding` (`packages/server/src/inbox/binding.ts`) move as a pure
move to `packages/server/src/config-binding.ts` (`publishedSchema(tenantId)`, `bindByKeys(schema,
rules)`), with the inbox calling them and its tests unchanged. Part 39's binding is then a table of
rules (3.4) and the CRM map.

**R27 (new). The port source is reached by each track, not copied now.** This repository is public
and leadrank is private, so the design copies no file of leadrank. Each track names the leadrank
files it needs (paths at commit `0ac1c1e7`, section "Tracks"). Its first step attaches the source
with `add_repo` (owner `Abdes77`, repo `leadrank`, access `read`) and clones it outside the
repository; if that fails, the step closes as blocked with a line for `docs/HUMAN_TODO.md` (the
chain never asks). Files the track copies or derives get the `THIRD_PARTY.md` value "the owner's
own code" by the `OWNER (16 December 2026)` line of `docs/DECISIONS.md`. The owner is told, through
a `docs/HUMAN_TODO.md` line, that the port makes leadrank's method public.

### The eight forks

**F1. Plans and plan versions are module tables, not records.** `tenant.leadfinder_plans` (one
row per plan: name, status, the person's mutable inputs with an optimistic version, the accepted
version ids) and `tenant.leadfinder_plan_versions` (insert-only: `SELECT, INSERT` for `erp_client`
through `client-role.extras.json`, as `config_versions`). Reason: a version must be immutable,
which a record cannot be (a role may update it); a plan is a document, not a field set (no `json`
field type; a text value holds at most 10,000 characters); no template change is needed; part 37
M3 ("machinery is tables"). Rejected: records of a `leadfinder_plan` type. Leads, by contrast, are
records (D8). The tenant settings follow the same pattern (`tenant.leadfinder_settings_versions`),
also when TSET's settings registry is on main: that registry keeps one value per key and no past
versions, and a run must read the settings version it recorded.

**F2. The shared store is the fx pattern for the index plus a platform object prefix for the
content, public entries only (R6, R7).** Definer functions `platform_api.leadfinder_shared_claim`,
`_renew`, `_started`, `_finish`, `_get`, `_block` and `_purge` (3.1), each with an isolation input;
no function lists entries or returns a tenant id; no frozen clause changes (the fx functions are not
in tenancy.md §3). The object prefix is one new export of `adapters/object-store.ts`,
`sharedObjects(kind)`, whose keys are built only from a kind of `LEADFINDER_SHARED_KINDS`, a 64-hex
hash and a generation UUID. The limiter of R9 uses the same pattern. It changes tenant isolation:
independent review (section 5). Rejected: per-tenant stores.

**F3. The module's fields are a bundle; a composed template carries it; TLFX makes the choice one
staff action.** The bundle is `templates/crm/leadfinder/bundle.json` in the input shape of
`templates.draftApply` (`{ ops: DraftOp[] }`, only `add` operations of the fields of 3.4) and is not
under `templates/crm/objects/`, so the CRM template itself never gets it. Track TLFX adds the
template "CRM with lead finding" (`templates/crm-leadfinder/template.json`, key `crm_leadfinder`)
composed from `crm` plus the bundle, never a copy: `pnpm seed:templates` builds its document from
the CRM folder and the bundle (`composeTemplateDoc`, pure, `@erp/config`) and publishes a new version
whenever either changes. Staff choose it when they create a tenant (`tenants.create` gains
`templateKey`) and move an existing tenant onto it with `tenants.moveTemplate` (allowed only onto a
template that contains every object of the tenant's current template; 4.12, TLFX). A staff member
who wants to include the bundle in another template uses `templates.draftApply` with the file and
`templates.publish` (a line in `docs/HOWTO.md`). Until TLFX is merged the module stays dormant: the
bundle is not applied to `crm`, and the tests use a test template of CRM plus the bundle (the
helper of TLFC). Rejected: a staff command in `tools/` (it would duplicate the staff procedures); a
copy of the CRM template; a module layer with `PINS_MAX` 2 (a frozen change of configuration.md
§3.1 and §10.1).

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
`LN` of a value at most 0 and `EXP` of a value above 700 are the error `bad_number`, with their
corpus, catalog and `docs/FORMULAS.md` lines. Nothing else is
added. Rejected: a fractional `POWER` (it changes an existing function in every tenant's formulas);
deferring them (the owner asked for any way of scoring, and they are two small additive functions).

**F6. The smallest A/B test: hashed groups, labelled outcomes, a verdict per pair.** The runner
assigns each lead to a group from a salted hash of content (R13): `queue`, `random`, `audit` (as
leadrank's random group and filter audit) or `pilot`, writes it on the record (`leadfinder_queue`)
and in the snapshot. Any writer may label an outcome event with its own `testGroup` (the email
marketing module will label its variants). Learning reports every pair of groups that has
outcomes: counts, rates, revenue per hour, and a seeded bootstrap verdict (`insufficient_data`,
`a_better`, `b_better`, `no_difference`, `inconclusive`, `weeksToAnswer`), as leadrank's
`feedback/arms.py` and `stats.py`. Experiment management (creating variants, splitting sends) is
left to the email marketing module. Rejected: experiment tables and assignment in part 39.

**F7. leadrank's trained stage models are ported, as the last track (TLFT), droppable.** They are
an optional member `stageModels` of the numbers version: trained by learning when a stage has
`min_n` closed attempts, promoted only when better on a time-split holdout (Brier and log loss
both 2 % better, ECE at most 0.05), read by model kind `leadrank` in place of the multipliers. If
TLFT is never built, `stageModels` is absent and the Beta method runs; nothing else changes.
Rejected: leaving them out (it breaks "everything leadrank does" for no saving of interface).

**F8. The cut into tracks** is in section "Tracks": seventeen tracks; TLFA and TLFC need only TVSP
and start first.

## 3. Data

Every tenant table: primary key starting with `tenant_id`, no foreign key, `tenant_fn.protect`,
a Drizzle description, a row factory in `packages/db/test/tenant-rows.ts`, a line in
`client-role.extras.json`, and an entry in `TENANT_TABLES` with the restore kind named below
(CHAIN.md, "Tenant tables and the restore manifest"). Money is `bigint` minor units with a
`currency` column. Times are `timestamptz` in UTC. Every table the purge deletes from has an index
on `(tenant_id, <its time column>)`. No online step: existing tenants are untouched until staff
move them onto the composed template, except that the CRM template gains the plain fields of 3.4,
which reach tenants by the normal template upgrade.

### 3.1 Platform (TLFB, `packages/db/migrations/platform/3900_leadfinder_shared.sql`)

- `platform.leadfinder_shared (kind text check (kind in ('search','site','lookup')), key_hash
  bytea check (length(key_hash) = 32), generation uuid not null, state text check (state in
  ('running','ready','failed')), claim_until timestamptz, vendor_ref text, chunks int not null
  default 0, items int not null default 0, cost_minor bigint not null default 0, currency text not
  null default 'USD', error_code text, blocked_until timestamptz, ready_at timestamptz, expires_at
  timestamptz, primary key (kind, key_hash))`; index `(expires_at)`.
- `platform.leadfinder_shared_old (kind text, key_hash bytea, generation uuid, drop_after
  timestamptz not null, primary key (kind, key_hash, generation))`; index `(drop_after)`: the
  generations whose objects the purge deletes.
- `platform.leadfinder_leases (pool text check (pool in ('apify_runs','ai_calls')), lease_id uuid,
  until timestamptz not null, primary key (pool, lease_id))`.
- `platform.leadfinder_hosts (host text primary key, next_at timestamptz not null)`.

None of them has a `tenant_id` column, so none has a `RESTORE_OUTSIDE` entry. Every privilege is
revoked from app roles. Functions (SECURITY DEFINER, owner `erp_migrator`, `search_path =
pg_catalog, platform, pg_temp`, schema-named types, never overloaded, errors `P0001` with a code;
HOWTO "How to add a definer function"), each granted to `erp_client`, listed in `SURFACE` of
`packages/server/test/isolation/client-functions.test.ts` and in the CF-8 row of
`docs/THREAT_MODEL.md`. A key travels as `text`, 64 lower-case hex characters (else `INVALID_KEY`),
and is decoded inside the function:

- `leadfinder_shared_claim(p_kind text, p_key text, p_lease_seconds int) returns table (outcome
  text, generation uuid, vendor_ref text, chunks int, items int, cost_minor bigint)`: `fresh` (ready
  and not expired: its generation and figures), `claimed` (the caller now fetches it under a new
  generation; an expired or failed row is taken over, its old generation goes to
  `leadfinder_shared_old` with `drop_after` = now + 1 day, and a `vendor_ref` of a run still going is
  handed over so the caller adopts it, never starts it twice), `busy` (another claim holds a lease
  that has not expired).
- `leadfinder_shared_renew(p_kind, p_key, p_generation uuid, p_lease_seconds int) returns boolean`:
  every poll renews; false means the claim was taken over (`STALE_CLAIM` for the caller).
- `leadfinder_shared_started(p_kind, p_key, p_generation, p_vendor_ref text)` and
  `leadfinder_shared_finish(p_kind, p_key, p_generation, p_state text, p_chunks int, p_items int,
  p_cost_minor bigint, p_error text, p_ttl_seconds int)`: both refuse a stale generation
  (`STALE_CLAIM`). `p_ttl_seconds` is at most 2,419,200 (28 days) and at most 1,209,600 for `site`.
- `leadfinder_shared_get(p_kind, p_key) returns (state, generation, chunks, items, cost_minor)`:
  never the fetch time, the lease or the vendor reference.
- `leadfinder_shared_block(p_kind text, p_key text, p_until timestamptz)` (kind `site`: a host that
  answered with a block page or CAPTCHA goes on cooldown, 7 days as leadrank).
- `leadfinder_shared_purge(p_kind text, p_limit int) returns table (kind, key_hash, generation)`:
  deletes up to `p_limit` rows of that kind that expired more than one day ago, and rows of
  `leadfinder_shared_old` past `drop_after`, returning their generations so the caller deletes
  their objects first; the cron loops over the kinds.
- `leadfinder_lease_take(p_pool text, p_max int, p_seconds int) returns uuid` (null when the pool is
  full after expired leases are removed), `leadfinder_lease_renew(p_pool, p_lease uuid, p_seconds)
  returns boolean`, `leadfinder_lease_drop(p_pool, p_lease)`.
- `leadfinder_host_slot(p_host text, p_interval_ms int) returns int`: 0 and the slot is taken
  (`next_at` = greatest(`next_at`, now) + interval), or the milliseconds to wait; a `p_host` with
  no dot or not matching a host pattern is refused (`INVALID_HOST`).

Object prefix: `s/leadfinder/<kind>/<key hex>/<generation>/<chunk>.json.gz`, at most 500 items or
2 MiB per chunk; the local stand-in writes under `FILES_DIR` like every object. The bucket
lifecycle rule on `s/leadfinder/` (30 days) is a backstop of the purge (a `docs/HUMAN_TODO.md`
line).

Shared keys (the reviewer checks each against "public inputs only"): a search key is the SHA-256
of the canonical JSON `{ entry, version, input, resultLimit }`, where `input` is what the entry's
`input` function built from the search's public parameters; a site key is the SHA-256 of `{
host, digestVersion, maxPages }`; a lookup key is the SHA-256 of `{ tool, version, params, public
key }`, where the public key is the business's domain or registry id and `params` are the ones the
catalog fixes; an off-site lookup key is `{ tool, version, public key, maxAgeDays }`, and its
patterns are matched per tenant after the read. Only tools that make a request (cost `request` or
`paid`) and whose params the catalog fixes use the shared store; page tools never do: they read the
shared site digest and compute per tenant. A stored tool result has no `observedAt`; the reader
sets it to its own now. No key holds a tenant id, a plan id, a brief, a filter, a suppression, or
params that a plan may write (patterns, questions).

### 3.2 Tenant tables by track

| Track | Migration | Table (restore kind) |
| --- | --- | --- |
| TLFB | `tenant/3901_leadfinder_budget.sql` | `tenant.leadfinder_budget_months (tenant_id, month date, reserved_minor bigint, spent_minor bigint, currency text, updated_at, primary key (tenant_id, month))` (keep); `tenant.leadfinder_reservations (tenant_id, id uuid, run_id uuid null, step text, purpose text check in ('search','tool','ai_plan','ai_reader'), purpose_key text, month date, estimate_minor bigint, settled_minor bigint null, currency text, state text check in ('reserved','settled','released'), started_at timestamptz null, overrun boolean not null default false, created_at, settled_at, primary key (tenant_id, id))`, unique partial index `(tenant_id, purpose_key) where state <> 'released'`, index `(tenant_id, run_id, step)` (keep) |
| TLFD | `tenant/3910_leadfinder_store.sql` | `tenant.leadfinder_plans (tenant_id, id, name text, status text check in ('active','paused','retired'), inputs jsonb (at most 262,144 bytes), inputs_version int, active_version_id uuid null, accepted_version_ids uuid[] not null default '{}', created_by uuid, created_at, updated_at, primary key (tenant_id, id))` (restore); `tenant.leadfinder_plan_versions (tenant_id, id, plan_id, version int, schema_version int, doc jsonb (at most 524,288 bytes), doc_hash text, written_by text check in ('person','planner'), attempt_id uuid null, created_by uuid, created_at, primary key (tenant_id, id), unique (tenant_id, plan_id, version))`, insert-only (restore); `tenant.leadfinder_numbers_versions (tenant_id, id, plan_id, version int, schema_version int, doc jsonb (at most 1,048,576 bytes), created_at, primary key (tenant_id, id), unique (tenant_id, plan_id, version))`, insert-only (restore); `tenant.leadfinder_settings_versions (tenant_id, version int, schema_version int, doc jsonb (at most 131,072 bytes), created_by uuid, created_at, primary key (tenant_id, version))`, insert-only (restore) |
| TLFS | `tenant/3920_leadfinder_searches.sql` | `tenant.leadfinder_searches (tenant_id, plan_id, key_hash bytea, source_id text, params jsonb, result_limit int, generation uuid null, read_chunks int not null default 0, first_run_id uuid, state text check in ('pending','running','reading','complete','failed','invalid'), attempts int, results int, new_results int, charged_minor bigint, reservation_id uuid null, work jsonb not null default '{}' (at most 4,096 bytes: the search's working state, such as its lease, vendor run and reservation count), created_at, updated_at, primary key (tenant_id, plan_id, key_hash))` (keep: a paid search is never paid twice, also after a restore) |
| TLFP | `tenant/3930_leadfinder_planner.sql` | `tenant.leadfinder_plan_attempts (tenant_id, id, plan_id, inputs_version int, input_hash text, state text check in ('running','done','failed','unchanged'), stage text, seq int, lease_until timestamptz, version_id uuid null, report jsonb, created_by uuid, created_at, updated_at, primary key (tenant_id, id))` (restore); `tenant.leadfinder_model_calls (tenant_id, id, attempt_id uuid null, run_id uuid null, purpose text check in ('plan','reader'), stage text null (the planner stage; check `(purpose = 'plan') = (stage is not null)`), input_hash text, model text, prompt_version text, state text check in ('started','done','failed','lost'), answer jsonb null, tokens_in int, tokens_out int, cost_minor bigint, reservation_id uuid, created_at, updated_at, primary key (tenant_id, id))`, index `(tenant_id, input_hash)` (keep) |
| TLFR | `tenant/3940_leadfinder_runner.sql` | `tenant.leadfinder_runs (tenant_id, id, plan_id, plan_version_id, numbers_version_id null, settings_version int, state text, phase text, seq int not null default 0, lease_until timestamptz, cursor jsonb (at most 262,144 bytes), binding jsonb, config_version int, run_ceiling_minor bigint, started_by uuid null, principal jsonb, trigger text check in ('procedure','workflow'), workflow_run_id uuid null, counts jsonb, error_code text, resume_at timestamptz, created_at, updated_at, finished_at, primary key (tenant_id, id))`, unique partial index `(tenant_id, plan_id) where state in ('queued','running','waiting_budget','waiting_vendor','held','stopping')`, index `(tenant_id, state, updated_at)` (keep); `tenant.leadfinder_raw (tenant_id, id, run_id, plan_id, source_id, key_hash bytea, seq int, business_id uuid null, status text check in ('new','ok','invalid','unclaimed'), created_at, primary key (tenant_id, id), unique (tenant_id, plan_id, key_hash, seq))`, index `(tenant_id, created_at)` (restore); `tenant.leadfinder_businesses (tenant_id, id, identity_key text, name text, country text, city text, domain text, phone text, registry jsonb, place_id text, listing jsonb (at most 8,192 bytes), record_type_id uuid null, record_id uuid null, merged_into uuid null, first_seen_at, last_seen_at, primary key (tenant_id, id))`, index `(tenant_id, last_seen_at)` (restore; a business that came from a `records` source holds only its record reference and keys, never copied values); `tenant.leadfinder_business_keys (tenant_id, kind text check in ('place','registry','domain','phone','name_city'), value text, business_id uuid, record_type_id uuid null, record_id uuid null, primary key (tenant_id, kind, value, business_id))`, index `(tenant_id, business_id)` (restore); `tenant.leadfinder_leads (tenant_id, plan_id, business_id, state text check in ('excluded','passed','recorded'), decision jsonb (exclusion, filters, gate per tool), queue text, score jsonb, rank_value numeric, plan_version_id, numbers_version_id, record_type_id uuid null, record_id uuid null, command_id uuid null, last_run_id uuid, updated_at, primary key (tenant_id, plan_id, business_id))`, index `(tenant_id, record_id)` (restore); `tenant.leadfinder_snapshots (tenant_id, run_id, plan_id, business_id, identity_key text, features jsonb, score jsonb, queue text, created_at, primary key (tenant_id, run_id, business_id))`, index `(tenant_id, created_at)`, insert-only (restore); `tenant.leadfinder_exclusion_keys (tenant_id, run_id, kind text, value text, list text, type_id uuid, record_id uuid, primary key (tenant_id, run_id, kind, value, type_id, record_id))` (working rows of one run, deleted at its end; restore); `tenant.leadfinder_suppressions (tenant_id, kind text, value text, list text check in ('dnc','competitor','opt_out'), plan_id uuid null, expires_at timestamptz null, note text, created_by uuid null, created_at, primary key (tenant_id, kind, value, list))` (keep: an opt-out survives a restore); `tenant.leadfinder_reviews (tenant_id, id, kind text, dedupe_key text, business_id uuid, detail jsonb, state text check in ('open','resolved'), created_at, resolved_at, resolved_by, primary key (tenant_id, id), unique (tenant_id, dedupe_key))` (restore) |
| TLFE | `tenant/3950_leadfinder_facts.sql` | `tenant.leadfinder_fact_candidates (tenant_id, business_id, fact_key text, origin text, origin_id text, value jsonb, confidence numeric, quote text, url text, observed_at, expires_at, cost_minor bigint, currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'), run_id uuid, primary key (tenant_id, business_id, fact_key, origin_id))`, index `(tenant_id, expires_at)` (restore); `tenant.leadfinder_facts (tenant_id, business_id, fact_key text, value jsonb null, status text check in ('confirmed','conflicting','expired'), trust numeric, origins text[], record_hash text, updated_at, primary key (tenant_id, business_id, fact_key))` (restore) |
| TLFG | `tenant/3960_leadfinder_signals.sql` | `tenant.leadfinder_signals (tenant_id, business_id, offer_id text, signal_id text, status text check in ('found','not_found','not_checked'), quote text, url text, evidence_date date, expires_at, run_id uuid, primary key (tenant_id, business_id, offer_id, signal_id))`, index `(tenant_id, expires_at)` (restore); `tenant.leadfinder_people (tenant_id, id, business_id, person_key text, full_name text null, role_id text, email text, email_status text, phone text, mobile_restricted boolean, proof_url text, proof_at, left_at, primary key (tenant_id, id), unique (tenant_id, business_id, person_key))`, index `(tenant_id, proof_at)` (keep: personal data an erasure removes; HOWTO "Add a tenant table" step 1); `tenant.leadfinder_reachability (tenant_id, business_id, offer_id, level text check in ('verified_direct','verified_switchboard','none'), proof_url, proof_at, primary key (tenant_id, business_id, offer_id))` (restore) |
| TLFL | `tenant/3980_leadfinder_learning.sql` | `tenant.leadfinder_outcomes (tenant_id, id, channel text, source_key text, plan_id uuid null, business_id uuid null, record_type_id uuid null, record_id uuid null, record_version int null, kind text, value_minor bigint null, currency text null, reason text null, test_group text null, history boolean not null default false, occurred_at, created_at, primary key (tenant_id, id), unique (tenant_id, channel, source_key))`, index `(tenant_id, plan_id, occurred_at)` (restore); `tenant.leadfinder_outcome_cursors (tenant_id, type_id uuid, updated_at timestamptz, record_id uuid, primary key (tenant_id, type_id))` (restore) |
| TLFA, TLFI, TLFC, TLFK, TLFQ, TLFF, TLFM, TLFT, TLFX | none | |

There is no table of crawls and none of gate decisions: the crawl's state lives in the run's cursor
while it runs and its result is the shared site digest plus the fact candidates; a gate decision is
part of `leadfinder_leads.decision` and of the reservations by step.

A snapshot's `features` are the `ScoringInput` the score used (`identityKey`, `facts` with each
value's origin, `signals`, `reachability`, `segment`, `group`) plus `source` (the source entry id
of the business's first raw row); for a `records` business, copied values are replaced by presence
booleans.

Purge (TLFQ): the schedule `leadfinder.purge` (daily, feature `core`) deletes
in batches of 5,000 rows per slice, by the indexed time columns: `leadfinder_raw` older than the
settings' `retention.rawDays` (default 90); businesses with no lead in state `passed` or
`recorded`, unseen for `retention.rawDays`; snapshots older than 400 days; fact candidates past
expiry plus 30 days; signals past expiry; people older than the `retentionDaysPersonal` of their
business's country pack in the current settings (default 365), and names and guessed addresses
(`email_status` `mx_valid_guess`, built from the name) blanked where that pack's
`storeNamedContacts` is false; exclusion keys of finished runs. Lead records are CRM
data and are never purged by the module.

### 3.3 Indexes and keys that matter for speed

Every read of a slice goes by primary key or by the indexes named above: raw rows by `(plan,
key_hash, seq)`, identity by `leadfinder_business_keys (tenant, kind, value)`, leads by `(plan,
business)`, records back to leads by `(tenant, record_id)`, the sweep by `(tenant, state,
updated_at)`. No query scans a whole tenant table: the purge deletes by an indexed time column in
bounded batches.

### 3.4 The CRM template, the bundle and the binding (TLFC)

Fields added to `lead` (`0190f200-0000-7000-8000-000000036003`) in the CRM template itself
(`templates/crm/objects/lead.json`), for every CRM tenant: `status` (choice `new`, `attempted`,
`reached`, `qualified`, `meeting`, `proposal`, `won`, `lost`, `not_a_fit`, `opt_out`, `merged`;
indexed and not required: no default member exists, and every part-39 writer sets `new` on create;
the shared field of R12, the same key and options TINB4 uses),
`website` (url), `city` (text), `country` (text, ISO 3166-1 alpha-2). The one of part 39 and TINB4
that merges first adds `status` with all eleven options; the other finds it on main.

The bundle `templates/crm/leadfinder/bundle.json` (`{ ops: DraftOp[] }`, `add` operations only)
adds the module's own fields to `lead`, ids `0190f200-0000-7000-8000-0000000393NN`:

| Key | Type | Use |
| --- | --- | --- |
| `leadfinder_score` | number, indexed | the plan's ranking value (default: expected revenue per sales hour, minor units) |
| `leadfinder_reasons` | longText | the score's reasons and the decisive facts, in the catalog's words; "estimate" until learned |
| `leadfinder_source` | text | the source entry id |
| `leadfinder_plan` | text | plan name and version number |
| `leadfinder_queue` | choice `queue`, `random`, `audit`, `pilot`, `none` | the test group and whether it is in the queue |
| `leadfinder_found_at` | dateTime, indexed | |

The binding rules (`LEADFINDER_BINDING` in `packages/server/src/leadfinder/store/binding.ts`) are
the keys and field types above plus the lead's `name` (text), `email` (email), `phone` (phone),
`assignee` (user), and the types and fields the CRM map names. The CRM map
`templates/crm/leadfinder/crm-map.json` (data) names which records are customers, open deals and
existing leads and which key fields they carry (`company.website`, `company.phone`, the `deal.stage`
options that are open, the `deal.company` reference); the outcome map
`templates/crm/leadfinder/outcome-map.json` (data, TLFL) maps changes of `lead.status` and
`deal.stage` to outcome kinds and names the role key that reads them (`admin`); the CRM `deal` has
no reference to a `lead`, so deal events are history only (no plan or business; they feed the
evidence pack, not the numbers levels). The binding is
resolved by `bindByKeys` (R26) at run start from the published configuration and stored on the run
with the configuration version. At each slice, if the published version changed, the binding is
resolved again: when it still resolves the run continues with the new ids; when it does not, the
run fails `binding_stale` and its reservations are settled or released (the next run binds afresh;
no procedure re-binds). A tenant whose configuration lacks a `leadfinder_` field gets
`leadfinder_not_included` from every procedure and step. CRM words stay in `templates/crm`
(`no-crm-code`).

## 4. Server and API, with the contracts the parts meet through

Sections 4.1 to 4.11 are the written contracts; 4.12 is the procedures, feature key, jobs, step
types and client. All contracts are zod schemas with TypeScript types in `@erp/leadfinder`
(`packages/leadfinder/src/contracts/`), each with `schemaVersion: 1`. A document of a higher
`schemaVersion` than the code knows is refused (`schema_too_new`). Identifiers: `Id` is a
lower-case UUID; `Key` matches `^[a-z][a-z0-9_]{0,39}$`; `Cc` is ISO 3166-1 alpha-2; `Lang` is
ISO 639-1; `Minor` is a whole number of minor units at most 9,007,199,254,740,991.

### 4.1 The plan document

Who may write each member: **person** (the planner never sets it), **planner** (the planner
proposes; the person may also write it, and then the person's value wins), **system** (set when the
version is saved). leadrank's "never decided by the planner" list (inventory section 3) is the set
of **person** members here and in the tenant settings.

| Member | Type and limits | Written by |
| --- | --- | --- |
| `schemaVersion` | `1` | system |
| `planId`, `version` | `Id`, int ≥ 1 | system |
| `basedOn` | `{ inputsVersion: int, menus: Record<menu, string>, numbersVersionId?: Id, evidenceHash?: string, attemptId?: Id, promptVersion?: string, model?: string }` | system |
| `name` | text ≤ 200 | person |
| `brief` | `{ business: text ≤ 4000, idealCustomer?: ≤ 4000, avoid?: ≤ 4000, notes?: ≤ 4000 }`; `business` required to plan | person |
| `capacityShare` | number 0..1 (1.0): the share of the tenant's capacity this plan routes into; the active plans' shares add up to at most 1 (checked by `publish` and `setStatus`) | person |
| `budget` | `{ runCapMinor: Minor (≤ the limit `leadfinder.runCapMinor`), currency: 'USD', paidSources: Key[], paidTools: Key[], sharesByStep?: Record<'sourcing' \| stepId, number 0..1> }`; the shares add up to at most 1; read by the runner as each step's ceiling (`floor(run ceiling × share)`); absent means no ceiling per step | person |
| `testing` | `{ randomShare: 0.05..0.5 (0.10), salt: text 8..64 (required; `plans.create` fills it with a random value the person may change), auditShare: 0..0.5 (0.2), pilotMinShare: 0..0.25 (0.15), pilotMinReached: int 5..200 (20) }` | person |
| `offers` | `[Offer]` 1..5; `Offer = { id: Key, category: Key, pricing: { billing: 'one_off'\|'monthly'\|'yearly', expectedPeriods: int 1..120, mode: 'quote'\|'fixed', marginShare: (0,1], currency: ISO 4217, floorMinor?, listMinor?, ceilingMinor? (all or none) }, drivers: [{ fact: Key, buckets: [{ when: Condition, multiplier: number }] }] ≤ 10, priceCurve: { slopeK: 1.5..6.0 }, targetRoles: Key[] ≤ 10, requiredFacts: Key[] ≤ 20, fitRules: [{ fact: Key, when: Condition, multipliers: { pReached?, pMeeting?, pClose? } }] ≤ 30, signals: { useLibrary: boolean, disable: Key[], weights: Record<Key, number>, custom: [SignalDef] ≤ 30 }, priors: Record<quantity, { value: number, strength: number }> }`; prices only when the person gave none | planner (prices: person first) |
| `sourcing` | `{ searches: [{ sourceId: Key, params: Record<Key, string\|number>, value: 0..1 (0.5), passShare: 0..1 (0.5), why: text ≤ 300 }] ≤ 200, areas: [{ country: Cc, city?: text, postalCode?: text, region?: text, languages: Lang[], value: 0..2 (1.0) }] ≤ 500, exploreShare: 0..0.5 (0.2), maxSearchesPerRun: int 1..200 (10), maxFreeSearchesPerRun: int 0..500 (20), resultsPerSearch: int 1..5000 (1000), maxResultsPerRun: int 1..20000 (5000), maxUnworkedLeads?: int }`; an area's country must be `allowed` in the tenant settings | planner (`resultsPerSearch`, `maxResultsPerRun` and the `max…PerRun` members: person) |
| `pipeline` | `{ steps: [{ id: Key, kind: <a kind of menus().steps>, use: 'free'\|'paid'\|'all', offers?: Key[], tools?: Key[] }] ≤ 30, sources: Key[] ≤ 10 }`; the spine (intake, guard, validation, gate, scoring, routing) is fixed and never in the list | planner |
| `filters` | `[{ id: Key, pass: 'pre'\|'post'\|stepId, when: Condition, onUnknown: 'continue'\|'reject', why: text ≤ 300 }] ≤ 20` | planner |
| `facts` | custom facts `[{ key: 'cf_' + 12 hex, question: text ≤ 300, type: FactType, values?: text[], range?: { min, max }, ttlDays: int, stable: boolean, targetConfidence: 0.5..1 (0.7), collect: [{ toolId: Key, params: Record, valueIfFound?, valueIfNotFound? }] 1..10, why }] ≤ 30` | planner |
| `segments` | `[{ id: Key, when: Condition (1..5 comparisons) }] ≤ 4`; `other` is reserved | planner |
| `scraping` | `{ maxPagesPerBusiness: int 1..60 (15) }` | planner |
| `lostCooldownDays` | `Record<reason, int ≥ 30>` (leadrank's defaults) | planner |
| `score` | `{ model: { kind: 'leadrank', params: LeadrankParams } \| { kind: 'formula' }, formulas?: [{ name: Key, formula: text ≤ 4000 }] ≤ 10, rankBy: 'revenuePerHour' \| <a formula name> }` | planner |
| `routing` | `{ maxQueuedPerParentGroup: int 1..10 (1), assignReps: boolean }` | planner |
| `plannedBy` | `Record<jsonPointer, 'person'\|'planner'>` | system |
| `notes` | `{ openQuestions: text[] ≤ 10, changes: text[] ≤ 20 }` | planner |

`Condition` is the platform's condition JSON (records.md §4) over a synthetic record type whose
fields are the fact catalog's keys (TLFA builds the `RecordTypeDef` from the catalog); a filter
after scoring may also read the model's outputs through `{ var: 'vars.<output>' }`. `FactType` is
`boolean|integer|number|money|enum|text|date|code|band`. `LeadrankParams` is the parameter schema of
the model kind (deal value, probability, hours and routing settings of inventory section 5, each
with its range), written in TLFA because plans are saved before TLFK exists; TLFK may only append
optional members. A plan version is saved only after `validatePlan(doc, menus, settings)` returned
no issue (the caller validates, with `planId` and the next `version` set first; the store re-checks
the shape and its own rules): the zod shape, the planner rules 1 to 12, the pipeline guardrails G1
to G10 of inventory section 2 for the step kinds on the menu (R21), "a rule can only use facts that
some source or tool can collect", formulas that check against the fact environment, every named
source, tool, signal, role, step kind and fact present in the menus, every area's country allowed in
the settings, and `budget.runCapMinor` at most the tenant's run ceiling. The runner calls the same
function at `check`, so no plan that breaks a rule reaches a run. The person's inputs on the plan
row (`planInputsSchema`, `PlanInputs`, TLFA) are the plan document without `schemaVersion`,
`planId`, `version`, `basedOn`, `plannedBy` and `name`: every top-level member optional, each
present member checked whole (a brief is needed only to plan, which the planner checks).

### 4.2 The tenant settings

```ts
type TenantSettings = {
  schemaVersion: 1;
  countries: Record<Cc, CountryPack>;              // ≤ 60
  capacity: { period: 'day' | 'week'; hours?: number;                  // one of hours, reps
              reps?: [{ userId: Id; languages: Lang[]; hours: number }] };   // ≤ 50
  costs: { telephonyCostMinorPerMin: Minor };      // 0
  history: { halfLifeDays: number };               // 30..3650, 365
  retention: { rawDays: number };                  // 7..365, 90
};
type CountryPack = {
  allowed: boolean; languages: Lang[]; callHoursLocal?: { from: 'HH:MM'; to: 'HH:MM' };
  mobileColdCallAllowed: boolean; storeNamedContacts: boolean;
  retentionDaysPersonal: number;                   // 30..3650, 365
  registrySourceId?: Key; lawfulBasisNote?: string; // ≤ 500
};
```

Written only by a person (`leadfinder.settings.set`), each write a new version; a run records the
version it read, so the same plan on the same data gives the same scores. A tenant with no settings
has none allowed and every run fails `no_settings` at `check`.

### 4.3 The common lead shape (what every source entry maps its items to)

```ts
type Lead = {
  schemaVersion: 1;
  source: { id: Key; version: number; keyHash: string /* 64 hex */; seq: number };
  name: string;                      // 1..200, required; an item without a name is invalid
  website?: string;                  // http(s) URL ≤ 500
  phone?: string;                    // as given ≤ 40; normalised by identity, not by the source
  email?: string;                    // ≤ 254; a role address only in shared content (R6)
  address?: { line?: string; city?: string; postalCode?: string; region?: string; country?: Cc };
  location?: { lat: number; lng: number };
  registryId?: { scheme: Key; value: string };     // e.g. { scheme: 'fr_siren', value }
  placeId?: string;
  categories?: string[];             // ≤ 20
  languages?: Lang[];
  facts: Record<Key, FactValue>;     // listing facts the entry maps (gmaps_rating, frreg_naf, …)
  record?: { typeId: Id; recordId: Id };   // only from a `records` source; then no other value is stored
};
type FactValue = boolean | number | string | { amountMinor: number; currency: string } | null;
```

Numbers are JSON numbers with at most 15 significant digits; dates are `YYYY-MM-DD` strings. An
item is at most 4 KiB once mapped. The lead shape carries no fetch time and no tenant data.

### 4.4 The fact shape and the fact catalog entry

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
  label: string;                                     // catalog key leadfinder.fact.<key>
};
```

### 4.5 Source and tool entries, the menus, and the code adapter

Entries are modules of the pure package: sources under `packages/leadfinder/src/sources/entries/`,
tools under `packages/leadfinder/src/tools/entries/`, one file each, registered with one line in
the folder's `index.ts`. The loader `menus()` (pure) returns `{ sources, tools, steps, facts,
signals, roles }`, each with a version (the SHA-256 of its entries' ids and versions); `steps` is
given by the runner's registry (R21), so `menus(steps)` takes it as an argument.

```ts
defineSource({
  id: Key; version: number; label: string /* catalog key leadfinder.sources.source.<id> */;
  kind: 'apify' | 'adapter' | 'records';
  public: boolean;                        // false for 'records'; only public entries are shared
  paid: boolean;
  countries: Cc[] | 'any';
  params: [{ name: Key; type: 'term'|'language'|'country'|'city'|'postalCode'|'region'|'code'|'url'|'keywords'; required: boolean; max?: number }];
  apify?: { actorId: string;
            bound: { kind: 'perResult'; price: { perResultMicros: number; perRunMinor: number } }
                 | { kind: 'compute'; memoryMbytes: number; timeoutSecs: number; perComputeUnitMicros: number;
                     extraUsdMax: number /* proxy, dataset and storage use */ } };
  input?(query: SearchQuery, limit: number): Json;  // pure: the actor's input (apify)
  map(item: unknown): Lead | null;                  // pure; null: invalid item
  adapter?: Key;                                    // the server adapter's name (adapter)
  hosts?: [{ host: string; perMinute: number }];    // adapter: its hosts and their pacing
  records?: { typeKey: Key; where?: Condition; fieldKeys: Record<'name'|'website'|'phone'|'email'|'city'|'country', Key> };
  ttlDays: number;                                  // shared reuse: at most 28
  fixture: string;                                  // the recorded sample the harness maps
});
defineTool({
  id: Key; version: number; label: string;           // catalog key leadfinder.sources.tool.<id>
  kind: 'page' | 'apify' | 'adapter' | 'reader';
  public: boolean;                                  // false for 'reader'
  cost: 'none' | 'request' | 'paid';
  returns: FactType[]; params: Record<Key, 'text'|'regex'|'number'|'url'|'key'>;
  apify?: SourceDef['apify']; input?(q: ToolQuery): Json; map?(item: unknown): ToolResult;
  adapter?: Key; hosts?: SourceDef['hosts'];
  ttlDays: number; accuracyPrior: number; fixture: string;
});
type ToolResult = { status: 'found'|'not_found'|'not_checked'; value?: FactValue; quote?: string;
                    url?: string; observedAt: string; confidence: number; costMinor: number };
```

The loader refuses an entry that is paid and has no hard bound (an `apify` entry without `bound`,
an `adapter` entry marked paid), a `records` or `reader` entry marked public, a `ttlDays` above 28,
and a fixture that does not map to at least one valid item. The hard bound becomes options of the
Apify run start, not actor input: `perResult` sets the run's result limit and its charge limit,
`compute` sets its memory and timeout (the builder checks Apify's documentation for the option
names); the estimate of 4.7 is computed from the same numbers, so it is an upper bound (for a
`compute` entry, memory × timeout plus its `extraUsdMax`, since Apify's run cost also counts
proxy, dataset and storage use; the fake's billing mode `max` bills extra use up to it). The code
adapter interface, one file per adapter registered with one line in
`packages/server/src/leadfinder/sources/adapters/index.ts`:

```ts
interface SourceAdapter {
  id: Key;
  start(ctx: SourceCtx, query: SearchQuery, limit: number): Promise<{ ref: string }>;
  poll(ctx: SourceCtx, ref: string): Promise<{ state: 'running'|'ready'|'failed'; total?: number; error?: string }>;
  read(ctx: SourceCtx, ref: string, cursor: string | null): Promise<{ items: unknown[]; next: string | null }>;
  cost(ctx: SourceCtx, ref: string): Promise<{ minor: number; currency: 'USD' }>;
  abort?(ctx: SourceCtx, ref: string): Promise<void>;
}
interface ToolAdapter {
  id: Key;
  run(ctx: ToolCtx, input: { business: BusinessView; params: Json; site?: SiteDigest }): Promise<ToolResult | { pending: string }>;
  poll?(ctx: ToolCtx, ref: string): Promise<ToolResult | { pending: string }>;
}
```

`SourceCtx` and `ToolCtx` give `egress` (with the entry's fixed hosts and their pacing through the
host limiter), the deadline of the slice, and nothing of the tenant but its id. Every call returns
within the deadline; nothing waits for a vendor inside a slice. A free adapter answers in one call
when it can (`start` returns a ready ref). The `apify` kind runs through one generic adapter
(`sources/apify-entry.ts`). The `records` kind bypasses the shared store, the claim and the
reservation: it reads the bound type with the run's principal inside the slice, through the record
store, and its leads carry only the record reference (4.3).

### 4.6 The shared store and the limiter, as the sources folder uses them

```ts
// sources/shared.ts (server)
claimShared(kind, keyHash, leaseSeconds): { outcome: 'fresh', generation, chunks, items, costMinor }
                                         | { outcome: 'claimed', generation, adoptRef: string | null }
                                         | { outcome: 'busy' }
renewShared(kind, keyHash, generation, leaseSeconds): boolean
writeChunk(kind, keyHash, generation, index, items): void      // sharedObjects(kind).put
readChunk(kind, keyHash, generation, index): unknown[] | null  // null: the generation is gone
finishShared(kind, keyHash, generation, outcome): void
getShared(kind, keyHash); blockShared(kind, keyHash, until); purgeShared(kind, limit)
// keyHash: 64 lower-case hex characters everywhere
// budget/limiter.ts (server)
takeLease(pool: 'apify_runs' | 'ai_calls', seconds): LeaseId | null
renewLease, dropLease
hostSlot(host, intervalMs): number                               // 0 or milliseconds to wait
```

The lease of a claim lasts 600 s and is renewed at every poll (polls every 30 s), so it outlives
the longest gap between slices of a run that is not waiting. A run never waits, holds or stops
while it holds a claim: it first polls, reads and takes in every search it started (4.8); a stop
aborts the vendor run and reads what was delivered before the abort. A claim lapses only when its
worker died; then the next claimant adopts the vendor run through its reference, and a takeover
with no vendor reference first looks for the vendor run by its input and run options since the
claim time (leadrank's `find_run`; `findRun(actorId, input, options: { maxItems, maxTotalChargeUsd,
memoryMbytes, timeoutSecs }, since)` adopts only a run whose options match exactly) before
starting one.

### 4.7 The budget reservation

```ts
type Reservation = {
  id: Id; runId: Id | null;
  step: 'sourcing' | 'planner' | stepId;
  purpose: 'search' | 'tool' | 'ai_plan' | 'ai_reader';
  purposeKey: string;            // 'search:<plan>:<keyHash>' (then '#<n>' for each later one of that search),
                                 // 'tool:<run>:<identityKey>:<tool>', 'ai:<callId>'
  month: string;                 // 'YYYY-MM' (UTC) of the reservation, stored as the month's first day; settled against this month
  estimateMinor: Minor; currency: 'USD';
  state: 'reserved' | 'settled' | 'released';
  startedAt: string | null;      // set before the vendor call; a started reservation is never released
  settledMinor: Minor | null; overrun: boolean;
};
reserve(db, { runId, step, purpose, purposeKey, estimateMinor, runCeilingMinor, stepCeilingMinor },
        opts?: { now?: Date }):
  { ok: true; reservation } | { ok: false; reason: 'no_cap' | 'month_cap' | 'run_cap' | 'step_cap' }
markStarted(db, id)
settle(db, id, actualMinor, meters?, opts?: { now?: Date })  // actual > estimate: settled at actual, overrun = true
release(db, id)                  // refused for a started reservation
monthUsage(db, opts?: { now?: Date })
```

`now` is honoured only under `APP_ENV=test`, so that the measures can cross a month boundary: the
runner's test clock (`runnerClock()`) reaches only the months (`reserve`, `settle`, `monthUsage`,
the month of `resume_at`, also through the `ctx` of `advanceSearch`); `notBefore` and
`availableAt` always use the real clock.

`reserve` runs in one `commitChange`: it locks the month row (insert on conflict, then `for
update`), which serialises every reservation of the tenant; it computes the run's total and the
step's total from the reservations by run id and step (reserved estimates plus settled amounts);
it checks `month.reserved + month.spent + estimate ≤ monthCap`, `run total + estimate ≤
runCeilingMinor` and, when given, `step total + estimate ≤ stepCeilingMinor`, then inserts. The
caller passes the ceilings (the runner from the limit and the plan, the planner `null` for the run
and the month cap only). A second call with the same `purposeKey` returns the reservation that is
not released; after a release it makes a new one. The estimate is an upper bound by construction:
a search's from its entry's hard bound and the result limit, a priced tool's from its price, an AI
call's from the input size in UTF-8 bytes (a token covers at least one byte) plus 1,000 tokens of
framing, times the input price, plus the output limit times the output price. Prices: Apify prices
on the entries, AI prices in `packages/server/src/ai/prices.ts` (R10). Stop never releases a
started reservation: it aborts the vendor run and settles at the real cost read after the abort.
A settlement above its reservation is stored at the real cost with `overrun = true` and reported,
and every later `reserve` of that run is refused `run_cap`; the estimate of a `compute` bound adds
the entry's `extraUsdMax`. So an overrun stops every paid call of the run at once
(`counts.paidStopped = 'overrun'`, one error to Sentry); KLF6 requires none. Every settlement
adds the platform meters (`usage_add`: `leadfinder_searches`, `leadfinder_results`,
`leadfinder_spend_minor`, `leadfinder_ai_requests`, `leadfinder_ai_tokens`).

### 4.8 The states of a run

| State | Meaning | Next |
| --- | --- | --- |
| `queued` | made by `leadfinder.runs.start` or the step; the first event written | `running` |
| `running` | a slice works on `phase` | any |
| `waiting_budget` | a reservation did not fit the month cap and all free work is done; `resume_at` = the first instant of the next UTC month | `running` at `resume_at` |
| `waiting_vendor` | the shared Apify account is out of credit (R9); `resume_at` = now + 1 hour | `running` |
| `held` | the filter safety check (R3) | `running` after `leadfinder.runs.accept`; `stopped` |
| `stopping` | `leadfinder.runs.stop` asked; the next slice aborts started vendor runs, settles and releases | `stopped` |
| `stopped`, `done`, `failed` | final; `failed` carries `error_code` (`binding_stale`, `no_settings`, `invalid_plan`, `principal_gone`, `forbidden_create`, `feature_off`, `stalled`, `failed_attempts`) | none |

Phases in order, with each phase's budget per slice: `check` (bind fields, load caps, settings and
numbers, re-validate the plan version, the first part of R3; one slice), `exclusions` (copy the CRM
keys of the CRM map into `leadfinder_exclusion_keys`; 5,000 records per slice), `sourcing` (plan
searches with `planSearches`, claim, reserve, start, poll every 30 s, read chunks and take each in
at once: identity, guard, pre-filters; at most 2,000 items per slice; the second part of R3 after
the first search), `steps` (the plan's middle steps in order, cursor `{ step, after, state }`,
where `state` is the step's own working state, such as its crawls; up to 32
businesses at once, 18 s per slice; stage 2), `scoring` (2,000 businesses per slice), `recording`
(lead records created or updated, one per transaction with ids and command ids stored first; 200 per
slice), `report` (counts, lead profile), `cleanup` (exclusion keys deleted). The cursor of every
phase is the last identity key done, so a repeated slice starts after it. The run row is updated in
the same `commitChange` as the work of the slice (R20); only the last slice of a run uses
`ctx.commit` (reuse map D6 trap). A search, once ready, is read and taken in to its end before the
run waits, holds or stops. A run that reaches its run ceiling finishes its free work and ends
`done` with `counts.budgetReached = true`; the next run continues from the search ledger, which
never searches twice. One active run per plan: the unique partial index; a second start answers
`CONFLICT run_active`.

### 4.9 The outcome event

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
  history?: boolean;             // read from records older than the plan's first run
  signerRole?: Key;              // a role of the roles data: who signed ('won')
};
recordOutcome(db, event): { id, duplicate: boolean }    // learning/index.ts; idempotent
```

The ladder is `attempted < reached < replied < meeting < proposal < won`; `lost`, `opt_out`,
`bounced` and `unreachable` close an attempt. An `opt_out` also adds a permanent suppression of the
business's keys (`runner/index.ts` `suppress`), called after the commit also when the event is a
duplicate (it is idempotent), so a crash in between loses no opt-out. Writers: the daily job of R24
(channel `crm`, `sourceKey` = `crm:<recordId>:<version>`), the API (`leadfinder.outcomes.record`),
and later the email marketing module and the inbox, which call `recordOutcome`; learning imports
none of them.

### 4.10 The numbers version

```ts
type NumbersVersion = {
  schemaVersion: 1; id: Id; planId: Id; version: number;
  asOf: string;                                   // the date age weights are measured at
  basedOn: { outcomesThrough: string; events: number; planVersionId: Id; settingsVersion: number };
  levels: Record<levelKey, {                      // 'all', 'offer:<id>', 'offer:<id>|size:<b>', 'offer:<id>|segment:<s>', 'offer:<id>|sector:<c>|size:<b>'
    reached: { s: number; n: number }; meeting: { s: number; n: number }; close: { s: number; n: number } }>;
  hours?: { minPerDial: { mean, n }, minPerConversation: { mean, n }, meeting: { mean, n }, proposal: { mean, n }, close: { mean, n } };
  dealValue?: Record<offerId, { medianRatio: number; nWon: number }>;
  priceCurve?: Record<offerId, { slopeK: number; mRatio: number; nQuotes: number }>;
  sourceAccuracy: Record<Key, { accuracy: number; n: number }>;
  signerRoles?: Record<offerId, { role: Key; won: number; share: number }[]>;  // won attempts with a signer, most won first, then by role key; shares sum to 1
  stageModels?: Record<stage, { features: string[]; beta: number[]; promotedAt: string; holdout: { brier, logLoss, ece } }>;  // TLFT
  arms: [{ a: string; b: string; window: { from, to }; counts: …; verdict: 'insufficient_data'|'a_better'|'b_better'|'no_difference'|'inconclusive'; weeksToAnswer: number | null }];
  calibration?: { deciles: …; brier: number; logLoss: number; ece: number };
  suggestions: { replan: boolean; reasons: string[] };
};
```

`signerRoles` are learned as leadrank does it (`LEARN_FROM_WON = 10`): the contacts step orders an
offer's roles by them, in place of the plan's `targetRoles`, once the offer has at least 10 won
attempts with a signer.

### 4.11 Other interfaces

- Score model kind (pure, `packages/leadfinder/src/model/kinds.ts`, one registration line per
  kind): `{ kind, paramsSchema, needs(params) → { facts, signals }, prepare(params, plan, settings,
  numbers | null, { asOf }) → Prepared, score(prepared, input: ScoringInput) → ScoreResult,
  route(prepared, scored: ScoredLead[], capacity: Capacity) → Routing, optimistic?(prepared,
  input) → Minor, optimisticRevenue?(prepared, input, cutoffMinor?) → Minor }`.
  `ScoringInput = { identityKey, facts: Record<Key, FactValue|null>, signals: SignalHit[],
  reachability: Record<offerId, level>, segment: Key, group: 'queue'|'random'|'audit'|'pilot' }`;
  the Monte Carlo seed is the SHA-256 of `salt|identityKey|offerId`; ties break by identity key.
  `ScoreResult = { perOffer: [{ offerId, outputs: Record<Key, number> }], bestOffer, rankValue,
  reasons: [{ code, fact?, signal?, effect }] }`; a reason's text is the catalog key
  `leadfinder.model.reason.<code>` (TLFK). Outputs of `leadrank`: `pReached`, `pMeeting`,
  `pClose`, `closeMultiplier`, `pWon`, `priceMinor`, `bandLowMinor`, `bandHighMinor`,
  `valueIfWonMinor`, `expectedHours`, `futureCashMinor`, `revenuePerHour`, `rphP10`, `rphP90`,
  `fitScore`, `timingScore`. Beside the kinds (pure, TLFK): `groupOf(testing, identityKey,
  offerId) → 'random'|'queue'` (`inShare` of `testing.randomShare` with the plan's
  `testing.salt`; the caller passes the plan's first offer for the one `ScoringInput.group`);
  `capacityOf(settings, plan, used?) → Capacity`; `reachabilityOf({ phone, person? }, pack) →
  { level, mobileRestricted }`; `economicsOf({ pReached, pMeeting, pClose, pWon, pWonP10,
  pWonP90, priceMinor, priors, valueIfWonMinor, valueLowMinor, valueHighMinor,
  telephonyCostMinorPerMin }) → { expectedHours, futureCashMinor, revenuePerHour, rphP10, rphP90
  }`. The runner stores
  `Routing.cutoffRankValue` as the run's `counts.queueCutoffMinor`, which the gate reads.
- Identity (pure, `@erp/leadfinder/identity`): `normalizeName(name: string, country: Cc | null):
  string`; `normalizeDomain(url: string): string | null` (null for blocked and generic domains);
  `normalizePhone(raw: string, country: Cc | null): { e164: string; mobile: boolean } | null`
  (`parsePhoneNumberFromString` of `libphonenumber-js/max` with the country as default, null when
  not valid); `normalizeEmail(raw: string): { address: string; role: boolean } | null`;
  `identityKey(keys | { kind, value }[]): string` (given key rows, the least value within the
  strongest kind); `matchBusiness(candidate, found: BusinessKeys[]) → { kind:
  'same'|'review'|'new', businessId?, rule }` in leadrank's order (place id, registry and country,
  domain, phone, fuzzy name in the same city: at least 0.92 merges, 0.80 to 0.92 review).
- Search planning (pure, `packages/leadfinder/src/sourcing/plan.ts`): `planSearches({ sourcing,
  entries, stats: SearchStat[], remainingMinor, unworkedLeads, freeDone, paidDone }) →
  SearchPick[]`. Candidates are every search crossed with every area whose country the search's
  entry serves, keyed by the search key hash; `SearchStat = { keyHash, state, results,
  newResults, passed, rphMeanMinor }`. Priority = `value × passShare × newShare × area.value`,
  each blended `(k × prior + n × data) / (k + n)` (k 20, 20 and 5; inventory 4.1). Picks:
  `round(n × exploreShare)` explore picks with the least data first, the rest by priority; ties
  by key hash; never a `complete`, `running` or `invalid` search; stop at `maxSearchesPerRun`,
  `maxFreeSearchesPerRun`, `maxUnworkedLeads` and when the next pick's estimate exceeds
  `remainingMinor`. `SearchPick = { keyHash, sourceId, params, area, resultLimit, estimateMinor,
  pick: 'best'|'explore' }`.
- Store (`store/index.ts`): `savePlanVersion(db, planId, doc, writtenBy, attemptId?, opts?: {
  actor? })` (does not validate: its callers do; the saved version becomes the plan's active
  version), `acceptPlanVersion(tx, planId, versionId)` (inside the caller's `commitChange`),
  `planVersion(db, id)`, `activePlanVersion(db, planId)`, `saveNumbersVersion(db, doc)`,
  `latestNumbers(db, planId)`, `saveSettings(db, doc, actor)`, `settingsVersion(db, version?)`,
  `resolveBinding(db) → Binding | { missing: Key[] }`.
- Budget (`budget/index.ts`): `reserve`, `markStarted`, `settle`, `release`, `capsOf(limits)`,
  `monthUsage(db, opts?)` (4.7), `runUsage(db, runId)`, `takeLease`, `renewLease`, `dropLease`,
  `hostSlot`.
- Sources (`sources/index.ts`): `menus()`, `advanceSearch(db, ctx, search) → { state, wait?:
  seconds, items?: Lead[], chunk?, stop? }` (TLFS), whose `ctx` carries `store: RecordStore` (the
  run principal's) and `now?: () => Date`, forwarded to every budget call (the sources folder never
  calls `principalOf`), `runTool(db, ctx, …)`, `siteDigest(…)` (stage 2).
- Model adapter (`adapters/model.ts`): `askModelObject<T>({ task: 'leadfinder.plan' |
  'leadfinder.reader', system, messages, schema: ZodType<T>, maxOutputTokens, timeoutMs }) → {
  object: T, tokens: { input, output }, model }`, with `setMockObjects` for tests.
- Runner (`runner/index.ts`): `suppress(db, keys: { kind, value }[] | { businessId }, list)` (with
  `businessId`, that business's own key rows), `snapshotsSince(db, planId, since, cursor)`,
  `profileOf(db, planId, days)` (aggregates only, cells of at least 5 businesses), `leadOf(db,
  recordId): Promise<{ planId, businessId } | null>`, `peopleOf(db, recordId)` (R23),
  `defineRunnerStep`, `stepKinds()`, and the hooks through which later parts feed a run (in
  `runner/facts-hook.ts`), one registration line each: `addFactProvider((db, businessIds) =>
  Promise<Record<id, Record<Key, FactValue>>>)` (TLFE; over the listing's facts, for the filters and
  `ScoringInput.facts`), `addSignalProvider((db, ids) => Promise<Record<id, SignalHit[]>>)` and
  `addReachabilityProvider((db, ids) => Promise<Record<id, Record<offerId, { level, mobileRestricted
  }>>>)` (TLFG), `addLostProvider((db, planId, businessIds) => Promise<{ businessId, closedAt,
  reason }[]>)` (TLFL, the lost cooldowns).
- Learning (`learning/index.ts`): `recordOutcome(db, event)`, `evidencePack(db, planId)`.
- The pure package's public names: `validatePlan`, `mergePlanned`, `planInputsSchema`,
  `defineSource`, `defineTool`, `menus`, `planSearches`, the identity functions,
  `evaluateFilters`, `exclusionDecision`, `shareBucket`, `inShare`, `factEnv`, `modelKinds`,
  `groupOf`, `capacityOf`, `reachabilityOf`, `economicsOf`.

### 4.12 Procedures, feature key, jobs, events and client

Feature key (starts off; one `docs/HUMAN_TODO.md` line switches it on for every tenant at
go-live): `leadfinder.core` (TLFC), named by every procedure, job and step type of the part except
the three schedules below that name `core`. Every
procedure has `scope: 'tenant'`, `grant: 'customize'` (R17), and refuses with `CONFLICT
leadfinder_not_included` when the binding of 3.4 is missing. Lead records are read and changed
through the record store's own procedures and permissions; the module returns machinery rows only
for ids the record store just returned, or for businesses that are not records (excluded or not
yet recorded), which are module data.

| Procedure | Track | Effect | Input → output |
| --- | --- | --- | --- |
| `leadfinder.settings.get` / `.set` | TLFD | read/change | `{}` → `{ version, doc }` / `{ doc, version }` → `{ version }` or `CONFLICT stale_version` |
| `leadfinder.plans.list` | TLFD | read | `{ cursor?, limit? ≤ 50 }` → `{ plans: [{ id, name, status, activeVersion, inputsVersion, updatedAt }], next }` |
| `leadfinder.plans.get` | TLFD | read | `{ planId }` → `{ plan, inputs, inputsVersion }` |
| `leadfinder.plans.create` | TLFD | change | `{ name, inputs?, commandId }` → `{ planId }` |
| `leadfinder.plans.saveInputs` | TLFD | change | `{ planId, inputs, inputsVersion }` → `{ inputsVersion }` or `CONFLICT stale_version` |
| `leadfinder.plans.publish` | TLFD | change | `{ planId, inputsVersion }` → `{ versionId }` or `VALIDATION { issues }` (a person-written plan, no AI) |
| `leadfinder.plans.versions` / `.version` | TLFD | read | `{ planId, cursor? }` / `{ versionId }` → summaries / the document |
| `leadfinder.plans.setStatus` | TLFD | change | `{ planId, status }` |
| `leadfinder.budget.get` | TLFB | read | `{}` → `{ monthCapMinor, runCapMinor, reservedMinor, spentMinor, month }` |
| `leadfinder.menus.get` | TLFS | read | `{ menu: 'sources'\|'tools'\|'steps'\|'facts'\|'signals'\|'roles' }` → entries with versions |
| `leadfinder.plans.plan` | TLFP | spend | `{ planId, inputsVersion, ifChanged?: boolean, commandId }` → `{ attemptId }` |
| `leadfinder.plans.attempt` | TLFP | read | `{ attemptId }` → `{ state, stage, versionId?, issues, openQuestions }` |
| `leadfinder.runs.start` | TLFR | spend | `{ planId, versionId?, commandId }` → `{ runId }` or `CONFLICT run_active` |
| `leadfinder.runs.get` / `.list` | TLFR | read | `{ runId }` / `{ planId?, cursor? }` → state, phase, counts, reserved and spent |
| `leadfinder.runs.stop` / `.accept` | TLFR | change | `{ runId }` |
| `leadfinder.leads.list` | TLFR | read | `{ planId, state?, cursor?, limit ≤ 100 }` → `[{ businessId, name, state, decision, rankValue, recordId? }]` (record-sourced and recorded businesses: values through the record store only) |
| `leadfinder.suppressions.list` / `.add` / `.remove` | TLFR | read/change | entries of `tenant.leadfinder_suppressions` (opt-outs cannot be removed) |
| `leadfinder.reviews.list` / `.resolve` | TLFR | read/change | review items |
| `leadfinder.outcomes.record` | TLFL | change | `OutcomeEvent` → `{ id, duplicate }` |
| `leadfinder.numbers.list` / `.get` | TLFL | read | numbers versions |
| `leadfinder.learning.report` | TLFL | read | `{ planId }` → arms, verdicts, calibration, source accuracy, suggestions |

Jobs (each with a K1 case; feature `leadfinder.core`, except the schedules `leadfinder.sweep`,
`leadfinder.purge` and `leadfinder.plan.sweep`, which have feature `core`: the scheduler queues a
job only for tenants with its feature):
- `leadfinder.run` (queue `bulk`, `onEvent('leadfinder.run.next')`, R20).
- `leadfinder.plan` (queue `ai`, `onEvent('leadfinder.plan.next')`, `timeLimitMs` 300,000; one
  stage call per slice, the attempt row with its own `seq` and lease as R20). `ai` is a new work
  queue in `WORK_QUEUES` and `QUEUE_SETTINGS` (`packages/db/src/queue.ts`; `perWorker` 8,
  `perTenant` 1, `attempts` 5, retries 30 s to 3,600 s, polling 2 s), so a planning slice never
  holds a tenant's only `automation` or `bulk` slot; the job is sent with its own expiry
  (`expireInSeconds` = its time limit plus 10 s), every other job exactly as today.
- `leadfinder.plan.sweep` (schedule every hour, `automation`; TLFP): an attempt `running` with no
  update for an hour becomes `failed` (`stalled`) and its started reservations are settled at
  their estimates.
- `leadfinder.sweep` (schedule every hour, `automation`; R20).
- `leadfinder.purge` (schedule daily, `bulk`; TLFQ).
- `leadfinder.numbers.publish` (schedule daily, `bulk`; R24; also when a plan goes from below 50 to
  50 or more closed attempts, through the event `leadfinder.numbers.due` that `recordOutcome`
  writes; events the daily job itself writes raise none, since its own publish follows).
- Cron entry `leadfinder-shared-purge` (installation-wide, as `money-rates-fetch`, every hour):
  deletes the objects of the generations `leadfinder_shared_purge` returns, then the rows.

Events written with `commitChange`: `leadfinder.run.next`, `leadfinder.plan.next`,
`leadfinder.numbers.due`, and `leadfinder.run.finished` `{ runId, state, counts }` (for workflows
that wait). Lead records raise the record store's own `record.created` and `record.updated`.

Step types (`packages/workflow/src/steps/`, runners in `packages/server/src/workflows/steps/`, a
valid and a refused corpus file each, a `docs/WORKFLOWS.md` part, both in `WRITING_STEP_TYPES`):
`{ type: 'leadfinderPlan', plan: Formula /* plan id */, wait?: boolean }` (output `{ attemptId,
state, versionId? }`) and `{ type: 'leadfinderRun', plan: Formula, wait?: boolean }` (output `{
runId, state, counts }`). With `wait`, the step answers `wait` for five minutes at a time until the
attempt or run ends. Both call the same functions as the procedures, with the workflow run's
principal.

Principals. A run started by a procedure acts as the starting user; one started by a workflow acts
as the workflow run's principal (`principalOf`, `packages/server/src/workflows/principal.ts`). The
principal reads the CRM for exclusions and `records` sources and creates and updates lead records;
it is stored on the run row so every slice uses the same one, and a principal that no longer
resolves fails the run (R20). No system store, so `system-importers.allow.json` is untouched.
Learning's daily job reads changed records as the role whose key the outcome map names (`admin`),
resolved from the published configuration.

Staff procedures (TLFX, `api-contract-admin` and `server-admin`): `tenants.create` gains the
optional input `templateKey` (default `crm`); `tenants.moveTemplate({ tenantId, templateKey })` →
`UpgradeOutcome`, with the staff grant of template upgrades.

Client: no block, hook or page (builder rule 16). The limit keys `leadfinder.monthCapMinor` and
`leadfinder.runCapMinor` get one line each in the existing list of
`apps/admin/src/views/tenants/plan.tsx` (HOWTO "Add a limit key" step 3; no new screen).

## 5. Isolation, sign-in and permissions

Sign-in is unchanged. Permissions: every procedure needs `customize`; lead records follow the
record store's rules and hidden fields; the run's principal limits what a run reads and writes.

K1 cases (each track adds its own, in its own isolation-inputs file): every new tenant table (row
factory), procedure, job, `platform_api` function. Attack cases:
1. Tenant A's procedures, given B's plan, version, settings version, run, attempt, business,
   reservation or numbers ids, answer `NOT_FOUND` and change nothing.
2. A run of A never reads B's CRM keys, suppressions, search ledger, reservations or people.
3. The shared and limiter functions return no tenant id, fetch time, lease or vendor reference;
   nothing lists entries; a stale generation of A cannot finish or renew a claim B took over.
4. `sharedObjects(kind)` refuses a key that is not 64 hex, a generation that is not a UUID and a
   kind outside the list; no key it builds starts with `t/`; a tenant file key cannot be reached
   through it.
5. A reused search costs B exactly what A's fresh one cost (ledger rows compared); B's run sees no
   field that differs between a fresh and a reused entry.
6. Nothing derived from a tenant enters the shared store: a test plants a unique brief, filter,
   score formula, custom fact question and suppression value in A and searches the shared rows and
   objects for them; two tenants with the same parameters on a `records` source each get only
   their own records, and the shared store gains no row; AI reader answers stay in A's tables.
7. Shared items and site digests hold no person name, personal email or team-page text (a scan of
   every object the measures write against the planted names and addresses of the test world).
8. `leadfinder.numbers.publish` of A reads only A's records, and only of bound types.
9. The planner's request contains no lead, business, person or record data (a privacy scan of every
   stored request, as leadrank P1 check 10).
10. A tenant without the bundle gets `leadfinder_not_included` from every procedure and step, and
    no reservation fits a tenant without a cap.
11. A tenant moved with `tenants.moveTemplate` keeps every object, override and record (TLFX); a
    move onto a template that is not a superset changes nothing.

K2 matrix (one file per track, `packages/permissions/test/matrix/part-39-<track>.test.ts`): a member
without `customize` gets `FORBIDDEN` from every procedure; a principal without create on `lead`
makes the run fail `forbidden_create`; a field hidden from the principal is never written.

The independent reviews (Opus at high, an agent that did not see the work; a `FABLE_OWED` line
each) examine: the shared store, its keys per entry kind (public inputs only), the generations, the
object prefix and the limiter, told that `busy` reveals a live identical query and that a sole
trader's listing is personal data kept at most 30 days in the shared store (TLFB, TLFS); the
binding, the bundle and the CRM template fields (TLFC); the run's principal, the CRM key copies and
the `records` source (TLFR); the crawl, the stripping of personal parts from digests, and team pages
fetched per tenant (TLFE); the reader's answers kept per tenant (TLFF); the people table and its
purge (TLFG); the daily outcome reader's role principal (TLFL); the template move and the
configuration change (TLFX).

## 6. Frozen contract clauses changed

One, by TLFX: configuration.md gets an appended section "Deviations" (the contract allows only
that) with one entry: "D39.1 Move. `planMove(current, target)` (pure, `@erp/config`) and
`applyMove(tenantId, templateKey, actor)` (`@erp/server-admin/config`) change a tenant's pin to the
newest version of another template, only when that version holds every object (id, kind, key) live
in the tenant's pinned version; the plan is the one `planUpgrade` gives with the target in the place
of the pinned version and every entry whose `base.layer` names the pinned template (overrides,
patch entries and tombstones) rewritten to name the target, and it is written by `commitVersion`
with `source: 'upgrade'` (§7.16), so §7.7 and §7.8 hold unchanged and `upgrades.rollback` undoes
it. Refused, with nothing written: the same template (`same_template`); a target that lacks an
object (`not_superset`); an open draft holding a changed entry that is no patch entry and has its
`base` on the pinned template (`invalid_base`)." The
track records the clause and the reason in `docs/DECISIONS.md` and has it independently reviewed.
Nothing else: new `platform_api` functions follow the fx precedent (not listed in tenancy.md §3);
insert-only grants use `client-role.extras.json`; no system store; no new grant key; no change to
the condition format (records.md §4); provisioning's choice of template is not in a contract.

## 7. What people using the app notice

Nothing, until staff move a tenant onto "CRM with lead finding" (or create it there). Every CRM
tenant sees the four plain fields of 3.4 on `lead` after its next template upgrade. A tenant on the
composed template sees six more fields, filled for found leads. Lead records created by a run fire
`record.created` like any record, so the tenant's own workflows react to them; a run creates at most
the leads that pass the filters (typically a few hundred to 1,500), one record per transaction
inside its slices. No screen changes. The app's normal pages stay as fast as today (section
"Scale").

## 8. Stand-ins and `docs/HUMAN_TODO.md`

Stand-ins, all with realistic delays: the fake Apify (the port of the idea of leadrank's
`tests/fake_apify.py`: start 1 s; a run ready after 120 s plus 0.2 s per result; a dataset page of
1,000 in 2 s; lost start, 429, 5xx, 401/402/403/404, account limit, out of credit, TIMED-OUT,
FAILED, ABORTED; a mode that bills the most the run's bounds allow, one that delivers half the
results and one that bills twice the estimate; every delay divided by its `speed` option, 1 by
default, so the speed measures run at real time and KLF6, which measures money and not time, runs
faster to stay within its 300 s); the model through
`setMockObjects` (a planner stage after 60 s, a reader answer after 4 s); websites through the fake
site world (300 ms plus 50 ms per 10 KB, robots files, block pages, team pages with planted names);
free APIs through `FAKE_EGRESS_DIR` fixtures; the object store through `FILES_DIR`. Lines (each
written by the step that needs it, after reading `docs/ACCOUNTS.md`):
- `APIFY_TOKEN` for the client project and the job workers (the owner's Apify account), with
  `pnpm test:live leadfinder-apify`; `LEADFINDER_APIFY_RUNS` set to the account's concurrent-run
  limit; the bucket lifecycle rule on `s/leadfinder/` (30 days).
- `ANTHROPIC_API_KEY` and `AI_MODEL` for the job workers too, if not already there; the live
  planner measure `pnpm kpi:lf2 --live`.
- Stage 2 and 3 keys, each optional (the entry is refused `source_not_configured` without it):
  `META_AD_LIBRARY_TOKEN`, `BOLAGSVERKET_CLIENT_ID` and `_SECRET`.
- Switch on `leadfinder.core` for every tenant at go-live, and set `leadfinder.monthCapMinor` and
  `leadfinder.runCapMinor` on the platform plans.
- Move the companies that use lead finding onto "CRM with lead finding" (`tenants.moveTemplate`),
  once TLFX is merged.
- The privacy notice: lead finding processes public business listings and websites, including sole
  traders' listings, kept at most 30 days in the shared store.
- For the owner's information: the port makes leadrank's method public in this repository.
- When a track could not attach the leadrank source: attach `Abdes77/leadrank` (read) to the
  chain's sessions.

## 9. Tests and measurements

Each track's own tests run in `pnpm test` and therefore in `pnpm verify`, which is at its limit
(TVSP repairs it): a track adds at most 15 s of test time (vitest's per-file durations, printed in
the track's acceptance report), part 39 at most 120 s in all. Pure tests (contracts, validation,
identity, filters, the model, entry fixtures, parity on leadrank's samples) are fast and run there.
The long suites are measure commands beside `pnpm verify`, run by the owning track's acceptance step
with a time limit; they are not entries of `tools/accept/suites.json`, whose caps leave 20 s free
(reuse map fork 8). A track re-runs only the measures whose code it changes (section "Measures").
Readings go to `autobuild/kpi.json` and `docs/KPI_LOG.md`. A measure with no data fails: it never
passes empty.

Also every track: `pnpm verify`; `pnpm test:e2e` with no new browser test; `pnpm kpi:k1 --gate`;
`pnpm kpi:k2 --gate` where procedures are added; `pnpm kpi:k4 --gate` for each migration;
`node tools/checks/frozen.mjs --reviewed`; `node tools/checks/findings.mjs --closed <review
step>`; `pnpm kpi:jobs --gate` where a job is added.

## 10. Interfaces other parts rely on, and assumptions

Stable names and shapes: sections 4.1 to 4.11 in full, and the procedure names of 4.12. The email
marketing module (later) calls `recordOutcome` with its own `channel` and `testGroup`, reads
`peopleOf` for addresses, and may read `leadfinder.learning.report`. The inbox (TINB4 or later) may
call `recordOutcome` with `channel: 'inbox'`.

What happens if another part is late or never built (each line: the owning track and the fallback):
- **TVSP** (repairs `pnpm verify`): TLFA and TLFC wait for it; nothing else of part 39 starts before.
- **TKNW** (`crawlSite`, `@erp/knowledge`), four cases. 0: merged with `crawlSite`; TLFE pins its
  shape with a test. 1: late; TLFE waits (TKNW is in its needs). 2: merged without `crawlSite`
  (built before this ask reached it); TLFE adds `crawlSite` in
  `packages/server/src/knowledge/crawl-site.ts` by taking TKNW's fetch loop out of
  `knowledge/crawl.ts` (the job `knowledge.crawl` then calls `crawlSite`, its tests unchanged as
  the proof), and `frontier.ts` gains an optional caller priority and a sitemap seed additively,
  its tests unchanged. 3: never built (the chain session removes TKNW from the scope); the chain
  session drops the need and TLFE builds `crawlSite` and the pure modules it uses
  (`packages/knowledge/src/` robots, frontier, html, extract) from TKNW's spec, as the module
  `@erp/knowledge` both can use; TKNW's spec is then corrected to reuse them.
- **T13C** (model per task, prices): TLFP creates `packages/server/src/ai/prices.ts` with T13C's
  names and uses `AI_MODEL`; when T13C merges it keeps `askModelObject` and adds the tasks.
- **TINB4** (the shared `status` field): TLFC adds `status` with all eleven options if TINB4 has not;
  TINB4 then finds it.
- **T12I** (erasure of one person): until it exists, the purge's retention is the only removal of
  people (TLFQ, TLFG); `leadfinder_people` is restore kind `keep` so a restore never brings back an
  erased person; the ask of section 11 tells T12I which tables to cover.
- **TSET** (typed settings registry): TLFD makes `tenant.leadfinder_settings_versions` whether or
  not TSET is on main (F1: the registry keeps no past versions).
- **The OAuth work** (own-account sources): not built now; the source kind is added when it exists.
- **Email marketing**: nothing waits; the interface is `recordOutcome`, `testGroup`, `peopleOf`.

## Tracks

Steps estimates are honest (the designs so far came out at twice their first estimate) and no track
is above 25 steps. Every track ends with its own integration, acceptance and documents steps, and an
independent review step where it touches isolation, sign-in or permissions (Opus at high;
`FABLE_OWED` lines). Model tiers: builds on `opus` at `high`, small documents steps on `sonnet`.

Every track's first step attaches the port source with `add_repo` (owner `Abdes77`, repo
`leadrank`, access `read`), clones it outside the repository and checks out commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`; if that fails, the step closes as blocked with the line
of section 8 for `docs/HUMAN_TODO.md`. The leadrank files below are paths at that commit; the design
copies none of them, and what a track copies gets the `THIRD_PARTY.md` value "the owner's own code".
Tracks marked "leadrank: none" skip that step.

Files outside a track's own folders follow one rule: one file per track wherever the registry
allows it (an isolation-inputs file `packages/server/test/isolation-inputs/leadfinder-<track>.ts`,
an isolation-jobs file, a K2 matrix file `packages/permissions/test/matrix/part-39-<track>.test.ts`,
a contract file, a procedures file, a step-type file, a corpus file, an entry file, a migration, a
KLF1 family file `tools/kpi/lf1/<family>.mjs`); every shared file is
**append-only**: a track adds lines and never edits or
reorders another track's lines, with one named exception: TLFR replaces TLFC's `stepKinds()`
stand-in line in `runner/index.ts`. The shared files are: the `index.ts` of each of the six folders
under `packages/server/src/leadfinder/` (TLFC creates them; e.g. `store` gets the binding from TLFC
and the documents from TLFD), `packages/leadfinder/src/index.ts` and
`packages/leadfinder/package.json` (exports), `packages/leadfinder/src/sources/entries/index.ts`,
`packages/leadfinder/src/tools/entries/index.ts`, `packages/server/src/leadfinder/sources/adapters/index.ts`,
`packages/server/src/leadfinder/runner/steps/index.ts`,
`packages/api-contract/src/contract/index.ts` and `packages/server/src/procedures/index.ts` (TLFC
creates their `leadfinder` entry, to which each track adds its members),
`packages/server/src/jobs/index.ts`, `packages/workflow/src/types.ts`,
`packages/workflow/src/steps/index.ts`, `packages/server/src/workflows/steps/index.ts`,
`packages/i18n/locales/en.json` and `ar-XB.json` (each track only under its own namespace
`leadfinder.<folder>.`), `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`,
`packages/server/src/cron.ts`, `package.json` (one script line per measure command, added by the
track that creates the command), `.env.example`, `THIRD_PARTY.md`, `docs/HUMAN_TODO.md`,
`docs/HOWTO.md`, `docs/WORKFLOWS.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`.

### Stage 1

**TLFA, "Lead finding: contracts, catalogs, menus and plan rules".** Needs: TVSP. Requirements
`Q39.1` to `Q39.24`. Holds: `packages/leadfinder` (one line in `tools/checks/layout.mjs`, its
folder and allowed imports in `.dependency-cruiser.cjs`: `formula`, `records` (`expr`, `model`),
`money`); every contract of 4.1 to 4.10 as zod schemas, with the tenant settings; the fact catalog,
roles, priors, page kinds, fingerprints, sectors and the signal library as JSON under
`packages/leadfinder/data/` (signals and page kinds are used from stage 2); `defineSource`,
`defineTool`, the loader `menus(steps)` and its refusals (4.5); the Google Maps source entry
`apify_google_maps` with its recorded fixture, and the harness that maps every entry's fixture to
valid leads (one test for all entries, leadrank L3 check 15); `validatePlan` (rules 1 to 12, G1 to
G10 by the steps menu, size limits, the settings); `mergePlanned` ("your keys win"); the synthetic
`RecordTypeDef` and `factEnv`; `planInputsSchema` and `LeadrankParams` (4.1); the formula
functions `EXP` and `LN` (F5); the rename table `packages/leadfinder/src/port/renames.ts` over the
word pairs of `packages/leadfinder/data/renames.json` (data outside `src`, for `no-crm-code`:
company→business, so `NOT_A_COMPANY` becomes `NOT_A_BUSINESS`, contact→person, deal→opportunity,
campaign→plan, page kind `contact`→`contact_page`, snake case→camel case) every later track uses
on leadrank data, and `packages/leadfinder/data/vendor-names.json` for vendor actor ids and field
names that hold those words (created empty, with its only loader `vendorName(alias)` in
`src/port/vendor-names.ts`; TLFF and TLFM append aliases `<entry id>_<role>`). Offers: the
contracts, `planInputsSchema`, `defineSource`, `defineTool`, `menus`, `validatePlan`,
`mergePlanned`, `factEnv`, `vendorName`. Migrations: none.
Acceptance: `pnpm test packages/leadfinder`, `pnpm test packages/formula`, `pnpm i18n:test-language`,
`pnpm verify`. Files outside its folders: `tools/checks/layout.mjs` (one line), `.dependency-cruiser.cjs`
(its entries), `packages/formula/src/functions/` (two files) and the formula catalog and corpus lines,
the shared files above. leadrank: `leadrank/config/campaign.py`, `spec/04-02-campaign-format.md`,
`spec/04-11-blocks-pipeline.md`, `leadrank/pipeline/check.py`, `leadrank/library/` (`blocks.yaml`,
`fields.yaml`, `facts.py`, `roles.yaml`, `priors.yaml`, `page_kinds.yaml`, `signals.yaml`,
`fingerprints.yaml`, `gmaps_sectors.yaml`, `lead_sources.yaml`, `sources.yaml`, `tools.yaml`),
`leadrank/sources/lead/google_maps.py`, `samples/apify_google_maps_sample.json`. Must not forget:
`no-crm-code`; fact keys are plain identifiers (no dot); condition values are JSON numbers and
formula values decimals (the conversion rule); the corpus and catalog lines of the two formula
functions. Steps: 18.

**TLFI, "Lead finding: identity, exclusions and filters".** Needs: TLFA. Requirements `Q39.25` to
`Q39.40`. Holds, in `packages/leadfinder/src/{identity,exclusions,filters}/`: the identity
functions of 4.11 (legal forms, blocked and generic domains, role emails from `identity.json`;
`libphonenumber-js`, `fuzzball` and `tldts` after the rule-14 check); `exclusionDecision` (the
built-in order DNC … PERMANENTLY_CLOSED with `CUSTOMER`, `OPEN_DEAL`, `EXISTING_LEAD` from given CRM
keys, lost cooldowns, filter audit by `shareBucket`); `evaluateFilters` with `onUnknown`;
`shareBucket` and `identityKey` (R13); the KLF1 families matching and filters. Offers: those
functions and `inShare`. Migrations: none. Acceptance: `pnpm test
packages/leadfinder/test/{identity,exclusions,filters}`, `pnpm kpi:lf1 --family matching,filters`,
`pnpm verify`. Files outside its folders: `packages/leadfinder/package.json` (three dependencies:
`libphonenumber-js`, `fuzzball` and `tldts`, the public suffix list), `tools/kpi/lf1.mjs` (new: the
frame, which loads one file per family from `tools/kpi/lf1/`; its test
`tools/kpi/test/lf1.test.ts`), `tools/kpi/lf1/matching.mjs` and `filters.mjs`, the shared files.
leadrank: `spec/06-02-intake-identity.md`, `leadrank/identity.py`, `leadrank/library/identity.yaml`,
`leadrank/steps/s02_intake.py`, `spec/06-03-exclusions.md`, `leadrank/steps/s03_exclusions.py`,
`leadrank/sampling.py`, `samples/apify_google_maps_sample.json`, `samples/expected.csv`,
`samples/README.md`, `tests/fixtures/intake/`, `tests/fixtures/exclusions/`. Must not forget: the
token-set cap at 0.90 unless the word sets are equal; rules 3 to 5 merge only within one country;
the differences file. Steps: 14.

**TLFC, "Lead finding: feature key, binding, CRM fields and bundle".** Needs: TVSP. Requirements
`Q39.41` to `Q39.52`. Holds: the feature key `leadfinder.core` (`packages/config/src/features.ts`);
the six folders and the `leadfinder-folders` dependency rule (R1), with the `stepKinds()` stand-in
in `runner/index.ts` (`['filter']`, R21) and the `leadfinder` entry of both contract index files;
the pure move of R26
(`packages/server/src/config-binding.ts`, the inbox calling it, its tests unchanged); the binding
rules and `resolveBinding` (3.4) in `packages/server/src/leadfinder/store/binding.ts`,
`leadfinder_not_included` (also the workflow error code in `RUN_ERROR_CODES`, which TLFP and TLFR
use); the CRM template fields `status`,
`website`, `city`, `country` (`templates/crm/objects/lead.json`, tested by
`packages/config/test/templates/crm-lead-fields.test.ts`);
the bundle `templates/crm/leadfinder/bundle.json` and `crm-map.json`; `composeTemplateDoc` (pure,
`packages/config/src/compose.ts`); the test-template helper `leadfinderTenant(opts?: {
monthCapMinor?: number; runCapMinor?: number; settings?: Partial<TenantSettings> }) → Promise<{
tenantId, ownerUserId, actor }>` in `packages/server/test/leadfinder/helpers.ts`, which publishes once
per test database a test template composed from the CRM folder and the bundle, provisions a tenant on
it through the existing test tenant helper of `packages/server/src/testing.ts`, sets the caps as a
tenant override and, when given, the settings. Offers: `resolveBinding`, `bindByKeys`,
`publishedSchema`, `composeTemplateDoc`, `leadfinderTenant`. Migrations: none. Acceptance: `pnpm test
packages/server/test/leadfinder/binding packages/server/test/inbox packages/config`, `pnpm kpi:k1
--gate`, `pnpm verify`. Includes an independent review step (presence, binding, template fields).
Files outside its folders: `packages/config/src/features.ts` (append), `.dependency-cruiser.cjs`
(one rule), `packages/server/src/inbox/binding.ts` (the move), `templates/crm/objects/lead.json`
(four fields; append to the object list), the shared files. leadrank: none. Must not forget: a
tenant document cannot add a `leadfinder_` key (test through the tenant store); the bundle never
under `templates/crm/objects/`; the eleven `status` options, `status` not required, and the TINB4
rule of R12. Steps: 12.

**TLFB, "Lead finding: budget ledger, shared store, limiter, Apify adapter".** Needs: TLFC.
Requirements `Q39.53` to `Q39.72`. Holds: the folder `budget` and `sources/shared.ts`; the ledger
(4.7) and `capsOf` with the two limit keys (`packages/server/src/leadfinder/budget/limits.ts`);
`leadfinder.budget.get`; the shared store (3.1, 4.6) with generations and `sharedObjects`; the limiter
(R9) and its pools; `adapters/apify.ts` (F4: start an actor run with its bounds as run options, poll,
read dataset pages of 1,000 with `clean`, run cost, abort, find a run by input and run options
since a time (`findRun`, 4.6); every
leadrank Apify answer handled as inventory 4.1 lists, account limits as waits); the usage meters;
the cron `leadfinder-shared-purge`; `APIFY_TOKEN` and `LEADFINDER_APIFY_RUNS` in `.env.example`; the
fake Apify with its billing modes and `speed`; KLF6's reservation part (reading `KLF6-ledger`).
Offers: `reserve`, `markStarted`, `settle`, `release`, `capsOf`, `monthUsage`, `runUsage`, the
shared functions, the lease functions, `apify()`.
Uses: `egress()`, `objectStore()`, `platformApi()`. Migrations `3900`, `3901`. Acceptance: `pnpm
kpi:lf6 --part ledger`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm test
packages/server/test/leadfinder/budget packages/server/test/leadfinder/shared`, `pnpm verify`.
Includes an independent review step (shared store, keys, generations, object prefix, limiter).
Files outside its folders: `packages/server/src/adapters/object-store.ts` (one export),
`packages/server/src/adapters/apify.ts` (new), `apps/admin/src/views/tenants/plan.tsx` (two lines),
`tools/kpi/lf6.mjs` (new, with the `ledger` part and the frame of the `runs` part), the shared
files. leadrank:
`leadrank/sources/lead/apify.py`, `leadrank/sources/lead/actor.py`, `leadrank/sources/lead/base.py`,
`spec/06-13-sourcing.md`, `tests/fake_apify.py`. Must not forget: the fx-pattern traps (isolation
inputs, extras lines, definer rules); `keep` restore kind for the ledger; a released key gives a new
reservation; a started reservation is never released; the `STALE_CLAIM` race test; month boundary
test. Steps: 20.

**TLFK, "Lead finding: default score model and routing".** Needs: TLFA, TLFI (`shareBucket`,
`inShare` and the `tools/kpi/lf1.mjs` frame). Requirements `Q39.73` to
`Q39.90`. Holds, in `packages/leadfinder/src/model/`: model kind `leadrank` (deal value with the
101-point grid and half-up rounding, the price curve, close multiplier; probability with levels,
shrinkage toward the broader posterior, reachability, one signal per group with decay, stage caps,
timing and fit scores, the Monte Carlo of 2,000 draws with a seeded generator found by rule 14,
seeded from content; hours and future cash; revenue per hour; `economicsOf`); model kind
`formula`; the registry; `groupOf`, `capacityOf` and `reachabilityOf` (4.11); routing (random group,
filter audit hours, pilot per segment, capacity by hours or reps times the
plan's `capacityShare`, parent-group limit, cutoff, reps by language, no business queued by two
plans); the `optimistic` and `optimisticRevenue` hooks for the gate; the reason texts
`leadfinder.model.reason.<code>`; the KLF1 family scoring, with a distribution test of its own for
the Monte Carlo. Migrations: none. Acceptance:
`pnpm test packages/leadfinder/test/model`, `pnpm kpi:lf1 --family scoring`, `pnpm verify`. Files
outside its folders: the shared files. leadrank: `leadrank/steps/s09_deal_value.py`,
`leadrank/steps/s10_probability.py`, `leadrank/steps/s11_scoring.py`, `leadrank/library/priors.yaml`,
`tests/fixtures/scoring/`, `tests/fixtures/deal_value/`, and the tests of steps 9 to 11 under
`tests/`. Must not forget: no `Date.now()` (age weights at `numbers.asOf`); stage-1 reachability
(R21); the written differences (`packages/leadfinder/test/parity/differences.json`). Steps: 18.

**TLFD, "Lead finding: plan store and tenant settings".** Needs: TLFA, TLFC, TLFB (`publish`
reads the run ceiling through `capsOf`). Requirements `Q39.91` to `Q39.104`. Holds: folder `store`
(3.2 row TLFD); `savePlanVersion` (it does not validate: its callers do; the saved version becomes
the active one), `acceptPlanVersion`, `latestNumbers`, `saveSettings`, `settingsVersion`; the
procedures `leadfinder.plans.*` except `.plan` and `leadfinder.settings.*` (`publish` sets `planId`
and the next `version`, then validates with `menus(stepKinds())`); the capacity-share check; the
settings table also when TSET is on main (F1). Migration `3910`. Acceptance: `pnpm test
packages/server/test/leadfinder/store`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4
--gate`, `pnpm verify`. Files outside its folders: the shared files. leadrank:
`leadrank/config/campaign.py` (the person-owned keys), `leadrank/privacy.py` (country packs),
`spec/04-02-campaign-format.md`. Must not forget: insert-only grants; `jsonb` size checks; the
`menus` and settings arguments of `validatePlan` are passed by the caller. Steps: 14.

**TLFS, "Lead finding: sources, search ledger, records source".** Needs: TLFA, TLFB, TLFI (role
emails kept by `normalizeEmail` when stripping). Requirements
`Q39.105` to `Q39.122`. Holds: the generic `apify` entry adapter, the adapter registry, the
`records` kind (R5, 4.5) with its attack case; `planSearches` (pure, 4.11); the search ledger and
`advanceSearch` (reserve with the bound, claim, renew, start with the run options, poll, read chunks
by generation, settle; adopt a lost start through `findRun`; never twice through
`leadfinder_searches`, its `work` column and the shared claim); stripping of personal fields before
shared writes; `leadfinder.menus.get` (its steps from `stepKinds()`). Migration
`3920`. Acceptance: `pnpm test packages/server/test/leadfinder/sources`, `pnpm kpi:k1 --gate`,
`pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent review step (keys from public inputs,
the `records` kind writes nothing shared). Files outside its folders: the shared files. leadrank:
`leadrank/steps/s13_sourcing.py`, `leadrank/sourcing/targeting.py`, `spec/06-13-sourcing.md`. Must
not forget: a short read stores nothing (all or nothing per chunk); the result limit in the key; a
reused entry charged at its stored cost. Steps: 18.

**TLFP, "Lead finding: planner".** Needs: TLFD, TLFB. Requirements `Q39.123` to `Q39.146`. Holds:
`timeLimitMs` on `defineJob` and `JobContext.deadline` (`packages/jobs`, the worker and the per-job
queue expiry; TLFF's reader uses the deadline); the work
queue `ai` (4.12); `askModelObject`
in `adapters/model.ts` with `setMockObjects` (first check main for T13C's and TINB3's changes to the
adapter and extend what is there); `packages/server/src/ai/prices.ts` if T13C is not merged; prompts
ported from leadrank into `packages/server/src/leadfinder/planner/prompts/` with the menus (steps
included) as data; the three stages, each with an output schema; validation and one repair per
stage; attempts and model calls (R10), stored answers reused by `input_hash`; the AI reservation per
call and the `ai_calls` lease; `ifChanged`; `leadfinder.plans.plan`, `.attempt`; job
`leadfinder.plan` and the schedule `leadfinder.plan.sweep` (R10); step type `leadfinderPlan`;
hypothesis mode (the evidence member is optional and empty until TLFL); the conversion of leadrank's
recorded replies (each stage's JSON reply from the copied `tests/fixtures/planner/*.json`, renamed
through `renames.ts`, registered as `setMockObjects` answers by stage; differences in the
differences file); the 20 briefs (written for this set, different industries and countries;
leadrank's example brief is one) and `pnpm kpi:lf2 [--live]` (`tools/kpi/lf2.mjs`). Migration
`3930`. Acceptance: `pnpm test packages/server/test/leadfinder/planner` (leadrank's P1, P2, P3
checks), `pnpm test packages/jobs packages/workflow`, `pnpm kpi:lf2`, `pnpm kpi:k1 --gate`, `pnpm
kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:jobs --gate`, `pnpm verify`. Files outside its
folders: `packages/jobs/src/registry.ts` and the worker (one member), `packages/db/src/queue.ts`
(the queue `ai` and the per-job expiry), `packages/server/src/adapters/model.ts` (one export),
`packages/server/src/ai/prices.ts` (one file per T13C's names), the shared files. leadrank:
`leadrank/planner/` (`run.py`, `prompt.py`, `stages.py`, `scoring.py`, `enrichment.py`, `daily.py`,
`client.py`, `changes.py`), `leadrank/planner/prompts/`, `spec/06-00-planner.md`,
`tests/fixtures/planner/`, `tests/fake_claude.py`, `examples/campaign.brief.example.yaml`. Must not
forget: no model call inside a transaction; the request privacy scan; a failed attempt saves no
version; Opus 5.5 rejects forced tool choice (structured output; the builder checks the vendor
documentation). Steps: 25.

**TLFR, "Lead finding: runner".** Needs: TLFD, TLFI, TLFK, TLFS. Requirements `Q39.147` to
`Q39.176`. Holds: the run state machine (4.8) with `seq`, lease and the event continuation (R20);
job `leadfinder.run`; the sweep; the binding check per slice; exclusions from the CRM map and
suppressions (R22); intake and identity persistence (businesses, keys, merges never delete, review
items); guard and pre/post filters; R3; scoring with the plan's model, the numbers version (none yet:
priors) and the settings, groups by `groupOf`, reachability by `reachabilityOf`, capacity by
`capacityOf`; routing, its cutoff stored as `counts.queueCutoffMinor`; lead records with the fields
of 3.4 (`status` `new` on create, never on update) and R23's stage-1 values; snapshots (3.2); the
runner steps registry with `filter`, replacing TLFC's `stepKinds()` stand-in; the hooks
`addFactProvider`, `addSignalProvider`, `addReachabilityProvider` and `addLostProvider` (4.11);
`leadfinder.runs.*`, `leadfinder.leads.list`,
`.suppressions.*`, `.reviews.*`; step type `leadfinderRun`; `peopleOf` (empty until TLFG). Migration
`3940`. Acceptance: `pnpm test packages/server/test/leadfinder/runner`, `pnpm kpi:lf1 --family
matching,filters,scoring --db`, `pnpm kpi:jobs --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`,
`pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent review step (principal, CRM key copies,
`records` source). Files outside its folders: `runDb` in `tools/kpi/lf1/matching.mjs`,
`filters.mjs` and `scoring.mjs` with shared helpers in `tools/kpi/lf-db.mjs` (the frame is not
changed), the shared files. leadrank:
`leadrank/steps/s02_intake.py`, `leadrank/steps/s03_exclusions.py`, `leadrank/steps/s11_scoring.py`
(routing and its writes), `leadrank/pipeline/runner.py` (order), `leadrank/review.py`,
`spec/00-overview.md`, `spec/04-11-blocks-pipeline.md`. Must not forget: middle slices use
`commitChange`, the last `ctx.commit`; every `commitChange` has an event; re-validate the plan
version at `check`; the run ceiling from the limit and the plan; stop aborts and settles; the
last-attempt and principal failures settle or release. Steps: 24.

**TLFQ, "Lead finding: stage 1 end to end, test world, purge, measures".** Needs: TLFP, TLFR.
Requirements `Q39.177` to `Q39.192`. Holds: the stage-1 acceptance test (one business description
through scripted planner answers, published, run against the fake Apify, lead records checked with
their fields, groups and reasons); the test world `tools/kpi/lf-world.mjs` (a seeded generator of
businesses, items and, from TLFE on, small sites; the idea of leadrank's `tests/e2e/world.py`, not
its code) with the cases of review 1.15 (a vendor answering half or billing twice, a month boundary,
an entry expiring mid-run, two tenants on one key); the purge (3.2) and its schedule; `pnpm
kpi:lf3`, `pnpm kpi:lf4`, and the `runs` part of `pnpm kpi:lf6` (KLF6 read on the ledgers the runs
themselves leave). Migrations: none. Acceptance: `pnpm
test packages/server/test/leadfinder/e2e`, `pnpm kpi:lf3`, `pnpm kpi:lf4 --leads 5000`, `pnpm kpi:lf4
--tenants 100`, `pnpm kpi:lf6 --part runs`, `pnpm kpi:k3` (not worse), `pnpm verify`. Files outside
its folders: `tools/kpi/lf-world.mjs`, `lf3.mjs` and `lf4.mjs` (new), `tools/kpi/lf6.mjs` (its
`runs` part), the shared files.
leadrank: `tests/e2e/world.py`, `tests/fake_apify.py`, `spec/07-system-checks.md`,
`tests/e2e/test_system_*.py`, `leadrank/privacy.py`. Must not forget: the K3 reading without a ready
index is "not measured"; KLF4b's time limit per run; readings into `autobuild/kpi.json`. Steps: 25.

**TLFX, "Lead finding: the template some companies use".** Needs: TLFC. Requirements `Q39.193` to
`Q39.204`. Holds: the composed template `templates/crm-leadfinder/template.json` (`compose: { base:
'crm', bundles: ['crm/leadfinder/bundle.json'] }`, no objects folder) and its build in `pnpm
seed:templates` through `composeTemplateDoc`; provisioning with a template key
(`packages/server/src/provision.ts`, default `crm`) and `tenants.create`'s `templateKey`;
`planMove` (pure, `@erp/config`; it rewrites the old template id on every inheriting entry, and
refuses `same_template` and `not_superset`), `applyMove` (`@erp/server-admin/config`) and
`tenants.moveTemplate`; the Deviations entry of section 6, its `docs/DECISIONS.md` line; the
`docs/HOWTO.md` line for including the bundle in another template with `templates.draftApply`.
Migrations: none. Acceptance: `pnpm test packages/config packages/server-admin
packages/server/test/signup`, `pnpm seed:templates` twice (the second publishes nothing),
`node tools/checks/frozen.mjs --reviewed`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm
verify`. Includes an independent review step (configuration contract, move, provisioning). Files
outside its folders: `docs/contracts/configuration.md` (appended Deviations), `tools/seed/templates.mjs`,
`packages/server/src/provision.ts`, `packages/server-admin/src/procedures/tenants.ts`,
`packages/api-contract-admin/src/contract.ts`, `docs/DECISIONS.md`, the shared files. leadrank:
none. Must not forget: a move onto a template that is not a superset is refused and writes nothing;
an open draft's patch entries are rebased (§7.7), and an open draft holding another changed entry
on the old template refuses the move; after a CRM upgrade the composed template is republished
and its tenants upgraded as usual. Steps: 14.

### Stage 2

**TLFE, "Lead finding: website reading and facts".** Needs: TLFQ, TKNW. Requirements `Q39.205` to
`Q39.224`. Holds: the use of TKNW's `crawlSite` (section 11), or its build by the fallbacks of
section 10;
the site digest on `@erp/knowledge`'s html and robots modules (pages kept as kind, dates by JSON-LD
then meta then sitemap then Last-Modified, structured data, fingerprints, links, visible text at
most 20,000 characters per page, at most `maxPagesPerBusiness`), stripped of team-page text and
personal emails and shared as kind `site`; team and contact page URLs listed in the digest for the
contacts step (page kind `contact_page`); the crawl's state in the step's `state` of the run
cursor; free tools (`jsonld_value`, `dns_check`,
`domain_age`, `registry_value` with the Swedish and Moroccan registry tools, `page_pattern`,
`page_count`, `tech_fingerprint`, `sitemap_stats`, `archive_history`, `new_subdomain`) and the tool
runner; validation #8 (trust, agreement, conflicts to review items) in the pure package; runner
steps `crawl` and `facts` on the steps menu, its facts given to the runner by registering
`factsOf` with `addFactProvider`; the world's sites. Migration `3950`. Acceptance: `pnpm
test packages/server/test/leadfinder/facts`, `pnpm kpi:lf1 --family validation`, `pnpm kpi:lf3
--stage 2`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent
review step (crawl through the gate, stripping, digests). Files outside its folders:
`tools/kpi/lf-world.mjs` (its sites; TLFQ has merged), `packages/server/src/knowledge/crawl-site.ts`
and, in TKNW's cases 2 and 3, `packages/server/src/knowledge/crawl.ts` and
`packages/knowledge/src/` (the fallbacks of section 10), the shared files.
leadrank: `leadrank/steps/s04_crawl.py`, `leadrank/sources/free/company_site.py`,
`leadrank/library/page_kinds.yaml`, `leadrank/steps/s04_company_data.py`, `leadrank/sources/free/`
(`registry.py`, `site_facts.py`, `domain.py`, `listing.py`), `leadrank/sources/base.py`,
`leadrank/tools/__init__.py`, `leadrank/tools/company.py`, `leadrank/tools/pages.py`,
`leadrank/tools/offsite.py`, `leadrank/steps/s08_validation.py`, `spec/06-04-company-data.md`,
`spec/06-08-validation.md`, `tests/fixtures/validation/`, `tests/e2e/world_sites.py`. Must not
forget: robots rules always; one crawl of a site at a time across tenants (the shared claim) with
per-host pacing inside it; block pages put the host on cooldown, never evaded; 32 businesses at once
per slice (R25); the prompt-injection fixture. Steps: 22.

**TLFF, "Lead finding: paid lookups, page checks, AI reader, spending gate".** Needs: TLFE, TLFP.
Requirements `Q39.225` to `Q39.240`. Holds: `apify_lookup` tool entries (company by domain,
northdata profile, tech stack, facebook page) and the page-speed and JavaScript-site tools (R15), all
with hard bounds; the AI page reader through `askModelObject` (quote of at least 8 characters, an
exact substring checked with `@erp/knowledge`'s extract checks; page text is data; answers only in
tenant tables; no team pages where the country forbids names); the spending gate #7 (`optimistic`
and `optimisticRevenue` of the model kind; cutoff `counts.queueCutoffMinor` of the plan's last
finished run and cost ratio 0.02; free calls pass; decisions in `leadfinder_leads.decision`);
the KLF1 family gate. Migrations: none. Acceptance: `pnpm test packages/server/test/leadfinder/gate
packages/server/test/leadfinder/reader`, `pnpm kpi:lf1 --family gate`, `pnpm kpi:lf6 --part runs`,
`pnpm kpi:k1 --gate`, `pnpm verify`. Includes an independent review step (reader answers per
tenant). Files outside its folders: the shared files. leadrank: `leadrank/tools/apify.py`,
`leadrank/sources/paid/apify.py`, `leadrank/tools/reader.py`, `leadrank/tools/paid.py`,
`leadrank/steps/s07_gate.py`, `leadrank/spending.py`, `spec/06-07-spending-gate.md`,
`tests/fixtures/apify_enrichment/`, `tests/fixtures/gate/`. Must not forget: no paid call before
every free tool for the same fact; the `ai_calls` lease; the reader's reservation per call; vendor
actor ids and field names holding CRM words go in `packages/leadfinder/data/vendor-names.json`
(`no-crm-code`). Steps: 18.

**TLFG, "Lead finding: buying signals and contacts".** Needs: TLFE, TLFF (its `apify_pagespeed`,
`ai_question` and reader). Requirements `Q39.241` to
`Q39.258`. Holds: the signal engine (library patterns in six languages, rule detectors, decay and
groups, quote checks, exactly one row per business, offer and signal); off-site sources as tool
entries (GDELT, TED, BOAMP, Meta Ad Library, iTunes, crt.sh, Wayback, job boards, Nominatim) with
their hosts' pacing; contacts (team and contact pages fetched per tenant through the gate and never
shared, people from pages, role ranking by the plan's target roles or, for an offer with at least
10 won attempts with a signer, the numbers version's `signerRoles` (4.10), reachability levels,
email status with MX check, `storeNamedContacts` (no guessed address where it is false),
`mobile_restricted`, `contact_left`); R23's filling of the lead record and `peopleOf`; runner steps
`signals` and `contacts`, their signal hits and people-based reachability given to the runner
through `addSignalProvider` and `addReachabilityProvider`; the purge of people and signals.
Migration `3960`. Acceptance: `pnpm test packages/server/test/leadfinder/signals
packages/server/test/leadfinder/contacts`, `pnpm kpi:lf1 --family signals,contacts`, `pnpm kpi:lf4
--leads 5000 --stage 2`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an
independent review step (personal data, retention). Files outside its folders: the shared files.
leadrank: `leadrank/steps/s05_need_timing.py`, `leadrank/signals/`, `leadrank/signals/rules.py`,
`leadrank/sources/offsite/`, `leadrank/sources/free/history.py`, `leadrank/sources/free/fingerprints.py`,
`leadrank/steps/s06_contact.py`, `leadrank/sources/free/people.py`, `leadrank/library/roles.py`,
`spec/06-05-need-timing.md`, `spec/06-06-contact.md`, `tests/fixtures/signals/`,
`tests/fixtures/offsite/`, `tests/fixtures/contacts/`. Must not forget: no request to a business's own
host after its crawl except the team and contact pages; rejected and unreachable leads get no rows;
names never stored where the country forbids. Steps: 21.

### Stage 3

**TLFM, "Lead finding: the rest of leadrank's lead sources".** Needs: TLFS. Requirements `Q39.259`
to `Q39.270`. Holds: the other entries of inventory section 6 as typed modules: 14 Apify entries
with their recorded fixtures and bounds; `registry_fr` and `ted` as code adapters with their hosts'
pacing. Europages is not built (its robots rules disallow everything). Migrations: none. Acceptance:
`pnpm test packages/leadfinder/test/entries packages/server/test/leadfinder/sources`, `pnpm verify`.
Files outside its folders: the entry files and the two adapter files, the shared files. leadrank:
`leadrank/library/lead_sources.yaml`, `leadrank/sources/lead/` (`directories.py`, `registers.py`,
`job_boards.py`, `marketplaces.py`, `registry_fr.py`, `ted.py`), `tests/fixtures/apify_actors/`,
`tests/fixtures/lead_sources/`. Must not forget: each entry's price and bound checked against the
actor's page by the builder; an entry without its key is refused, not hidden; `registry_fr` skips
`opposition_diffusion_commerciale`; vendor actor ids and field names holding CRM words go in
`packages/leadfinder/data/vendor-names.json` (`no-crm-code`). Steps: 11.

### Stage 4

**TLFL, "Lead finding: learning".** Needs: TLFQ (and through it TLFR and TLFP). Requirements
`Q39.271` to `Q39.292`. Holds: outcome events and `recordOutcome`; `outcome-map.json` (deal events
as history only, 3.4); the daily `leadfinder.numbers.publish` reading the bound types' changes
(R24), its first run as the backfill; numbers versions (levels, hours, deal value medians, price
curve fit at 30 quotes, source accuracy, learned signer roles); the lost cooldowns (`lostOf`,
registered with the runner's `addLostProvider`); the arm reports and
verdicts (seeded bootstrap of 5,000 resamples), calibration (deciles, Brier, log loss, ECE); the
evidence pack (aggregates only, cells of at least 5) with the runner's `profileOf`; the planner's
evidence mode (one line in the planner's prompt builder); `suggestions.replan`; its procedures of
4.12; the KLF1 family outcomes. Migration `3980`. Acceptance: `pnpm test
packages/server/test/leadfinder/learning` (leadrank's #1, #1b and #12 checks), `pnpm kpi:lf1
--family outcomes`, `pnpm kpi:lf4 --tenants 100` (the daily job in the load), `pnpm kpi:k1 --gate`,
`pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm verify`. Includes an independent review step
(role principal). Files outside its folders: `packages/server/src/leadfinder/planner/prompt.ts` (one
line), the shared files. leadrank: `leadrank/steps/s01_outcomes.py`, `leadrank/history.py`,
`leadrank/importers/history.py` (its rules), `leadrank/library/roles.py` (`RolePriority`),
`leadrank/planner/evidence_builder.py`,
`leadrank/planner/evidence.py`, `leadrank/planner/profile.py`, `leadrank/steps/s12_feedback.py`,
`leadrank/feedback/`, `spec/06-01-outcomes.md`, `spec/06-01b-history.md`, `spec/06-12-feedback.md`,
`tests/fixtures/outcomes/`, `tests/fixtures/history/`, `tests/feedback_sim.py`. Must not forget:
learning never edits a plan; open attempts are censored; `insufficient_data` and `inconclusive` are
not `no_difference`; an opt-out calls the runner's `suppress`, also when the event is a
duplicate. Steps: 21.

**TLFT, "Lead finding: trained stage models".** Needs: TLFL. Requirements `Q39.293` to `Q39.300`.
Holds: training (logistic with an L2 pull toward the prior multipliers), the time-split holdout and
promotion rule, `stageModels` in the numbers version, their use by model kind `leadrank` through
`stageParts` (factored out of TLFK's `model/leadrank/probability.ts` here, not in TLFK); leadrank's
#12 checks 4 and 10. Migrations: none. Acceptance: `pnpm test packages/leadfinder/test/stage-models`,
`pnpm verify`. Files outside its folders: the shared files. leadrank: `leadrank/feedback/models.py`,
`leadrank/steps/s10_probability.py` (model use), `spec/06-12-feedback.md`. Must not forget: absent
`stageModels` changes nothing (a test). Droppable without touching any other track. Steps: 8.

### Order and parallel work

TLFA and TLFC start once TVSP is merged. After TLFA: TLFI; after TLFI: TLFK; after TLFC: TLFB and
TLFX; after TLFA, TLFC and TLFB: TLFD; after TLFA, TLFB and TLFI: TLFS; after TLFD and TLFB: TLFP.
TLFR needs TLFD, TLFI, TLFK and TLFS (not the planner: a person-written plan runs). TLFQ closes
stage 1 after TLFP and TLFR. Stage 2 starts with TLFE once TLFQ and TKNW are merged; TLFF follows
TLFE and TLFP, and TLFG follows TLFE and TLFF. Until TLFX is merged no tenant has the bundle, so the
module stays dormant whatever else is merged. TLFM can start as soon as TLFS merges. TLFL waits for
TLFQ (its measure runs TLFQ's `tools/kpi/lf4.mjs`); TLFT for TLFL.

Interfaces each track offers and uses (names of 4.11 and 4.12):

| Track | Offers | Uses |
| --- | --- | --- |
| TLFA | contracts, `planInputsSchema`, `defineSource`, `defineTool`, `menus`, `validatePlan`, `mergePlanned`, `factEnv`, `EXP`, `LN`, `renames.ts`, `vendor-names.json` | `@erp/formula`, `@erp/records/expr` |
| TLFI | identity functions, `exclusionDecision`, `evaluateFilters`, `shareBucket`, `inShare`, `identityKey`, the `lf1.mjs` frame | contracts |
| TLFC | `leadfinder.core`, the six folders with the `stepKinds()` stand-in, the `leadfinder` contract entry, `resolveBinding`, `bindByKeys`, `publishedSchema`, `composeTemplateDoc`, `leadfinderTenant` | `@erp/config`, the template store |
| TLFB | `reserve`, `markStarted`, `settle`, `release`, `capsOf`, `monthUsage`, `runUsage`, shared functions (`getShared`, `blockShared`, `purgeShared`, …), `sharedObjects`, leases, `hostSlot`, `apify()` with `findRun` | `egress()`, `objectStore()`, `platformApi()`, `commitChange` |
| TLFK | `modelKinds` (`leadrank`, `formula`), routing, `groupOf`, `capacityOf`, `reachabilityOf`, `economicsOf`, `optimisticRevenue` | `factEnv`, contracts, `shareBucket`, `inShare`, the `lf1.mjs` frame |
| TLFD | store functions, `leadfinder.plans.*`, `leadfinder.settings.*` | `validatePlan`, `menus`, `planInputsSchema`, binding, `stepKinds()`, `capsOf` |
| TLFS | `advanceSearch`, `planSearches`, adapters, `leadfinder.menus.get` | budget, shared store, `apify()`, entries, `normalizeEmail`, `stepKinds()` |
| TLFP | `timeLimitMs`, `JobContext.deadline`, the queue `ai`, `askModelObject`, attempts, `leadfinder.plans.plan`, `leadfinderPlan`, `leadfinder.plan.sweep`, `kpi:lf2` | store, budget, `validatePlan`, `mergePlanned`, `menus`, `stepKinds()` |
| TLFR | runs, `suppress`, `snapshotsSince`, `profileOf`, `leadOf`, `peopleOf`, `leadfinderRun`, steps registry and `stepKinds()`, `addFactProvider`, `addSignalProvider`, `addReachabilityProvider`, `addLostProvider` | store, `modelKinds`, `groupOf`, `capacityOf`, `reachabilityOf`, `advanceSearch`, budget, identity, filters, record store |
| TLFQ | test world, purge, `kpi:lf3`, `kpi:lf4`, `kpi:lf6 --part runs` | planner, runner |
| TLFX | composed template, `planMove`, `applyMove`, `tenants.moveTemplate` | `composeTemplateDoc`, `commitVersion` |
| TLFE | `runTool`, `siteDigest`, steps `crawl` and `facts`, `factsOf` | `crawlSite`, shared store, limiter, `addFactProvider` |
| TLFF | lookup and reader tools, the gate | `askModelObject`, `JobContext.deadline`, `runTool`, model kinds' `optimistic` and `optimisticRevenue`, `counts.queueCutoffMinor` |
| TLFG | steps `signals` and `contacts`, `peopleOf` filled | `runTool`, `siteDigest`, `addSignalProvider`, `addReachabilityProvider`, `signerRoles`, TLFF's `apify_pagespeed`, `ai_question` and reader |
| TLFM | source entries | `defineSource`, the adapter registry |
| TLFL | `recordOutcome`, `evidencePack`, numbers versions (with `signerRoles`), `lostOf`, `leadfinder.outcomes.record` | `snapshotsSince`, `profileOf`, `suppress`, `leadOf`, `addLostProvider`, `saveNumbersVersion`, record history, `kpi:lf4` |
| TLFT | `stageModels` | numbers versions, `leadrank` model kind |

## Measures

How each measure of section 15 is taken. Inside `pnpm verify` run only the pure parity tests of
KLF1 (`packages/leadfinder/test/parity`, at most 10 s in all) and each track's own tests; every
command below runs beside it, with the time limit given.

**KLF1, same results as leadrank.** `pnpm kpi:lf1 [--family …] [--db]` (`tools/kpi/lf1.mjs`, 120 s;
`--db` runs the runner's database path on the same data). The data are leadrank's labelled samples,
copied by the owning track into `packages/leadfinder/test/fixtures/leadrank/`. A decision, per
family:
- **matching** (TLFI; re-run by TLFR with `--db`): per pair of raw rows of `intake_200` and of the
  sample with `expected.csv`, same business or not, and the match rule.
- **filters** (TLFI; TLFR): per business and pass of `exclusions_60` and `filters_20`, continue or
  reject and the reason code.
- **scoring** (TLFK; TLFR): per lead of `scoring_100` and `pilot_60`, whether it is queued, its
  place among the queued, its price (`leads_5`), and its revenue per hour, `rphP10` and `rphP90`
  within ±1 cent, computed by `economicsOf` and `route` from the fixture's own per-lead
  probabilities and price (leadrank's fixtures hold no numbers a `NumbersVersion` could carry).
  The Monte Carlo is not compared (a TypeScript generator cannot draw numpy's numbers): it has a
  distribution test of its own.
- **validation** (TLFE): per field of `validation_50`, the confirmed value or the conflict.
- **gate** (TLFF): per lead and tool of `gate_500`, continue or stop and the reason.
- **signals** and **contacts** (TLFG): per business, offer and signal of `signals_30`, found or not;
  per business of `contacts_30`, the rank-1 person's role.
- **outcomes** (TLFL): per attempt of `outcomes_basic` that has a snapshot (32 of 40), the outcome
  row against its expected CSV; the 8 others (arms `manual`, `historic`) are written differences,
  outside the denominator.

Target: at least 98 % identical per family; every difference listed with its reason in
`packages/leadfinder/test/parity/differences.json`; the command fails on an unexplained difference
and on a family without data. Recorded in `autobuild/kpi.json` and `docs/KPI_LOG.md`.

**KLF2, plans work unattended.** `pnpm kpi:lf2 [--live]` (`tools/kpi/lf2.mjs`, owned by TLFP;
scripted 300 s, live 3,600 s): the planner on the 20 briefs, each to a saved version with no person.
Target: at least 19 of 20 complete valid versions; and a runner test (TLFR) proves a version that
fails `validatePlan` never runs. Without the key the reading is "not measured" with a
`docs/HUMAN_TODO.md` line; once `ANTHROPIC_API_KEY` exists for the workers, a missing live reading is
a failure of the next acceptance that runs it. Recorded in `docs/ai-eval/leadfinder-<date>.md` and
`kpi.json`.

**KLF3, runs never lose or repeat.** `pnpm kpi:lf3 [--stage 2]` (TLFQ; re-run by TLFE; 1,500 s): a
world of 1,000 leads over 12 searches (the fake Apify with its delays, seeded), duplicates planted
from the sample's cases, two tenants on one search key, one entry expiring mid-run, a month
boundary. The worker is killed by SIGKILL 5 times at random moments (the KJ1 method of
`tools/kpi/jobs.mjs`), every event is delivered twice once, and two search starts are answered with
a lost connection. Target: 0 lost leads (every raw item has exactly one outcome), 0 duplicate lead
records, 0 searches started or charged twice; two fresh databases with the same plan, settings,
numbers and data give byte-identical `score` and `queue` compared by identity key.

**KLF4a, one tenant's speed.** `pnpm kpi:lf4 --leads 5000 [--stage 2]` (TLFQ stage 1; TLFG stage 2;
9,000 s): a world of 5,000 leads with the stand-ins' realistic delays and the entries' real rates.
Target: under 2 hours from start to `done` with four job workers; stage 2 with crawl, facts, signals,
contacts and the reader.

**KLF4b, 100 tenants leave pages as fast.** `pnpm kpi:lf4 --tenants 100` (TLFQ; re-run by TLFL;
7,200 s): K4's request mix (`prepare` and `createLoad` of `tools/rehearse/load.mjs`) is run twice
on the same machine, first alone, then while 100 tenants each run a 500-lead stage-1 run (and, from
TLFL, the daily job).
Target: the page p95 with runs is at most 1.1 times the p95 without, and within K4's own target;
every run finishes within 2 hours with eight workers.

**K1, 0 leaks between tenants.** `pnpm kpi:k1 --gate` (its suite limit), every track, with the cases
of section 5.

**KLF6, 0 caps exceeded.** `pnpm kpi:lf6 --part ledger|runs` (300 s each): `ledger` (TLFB) makes 50
parallel reservations with random estimates against one cap, 200 times, on its own ledger, with the
fake vendor billing the most each run's bounds allow; `runs` (TLFQ; re-run by TLFF) runs ten runs of
the test world with the fake vendor in that mode, across a month boundary. Target: 0 months or runs
whose reserved plus spent exceeds the cap; 0 settlements with `overrun`; 0 reservations neither
settled nor released after a run ends. Readings `KLF6-ledger` (TLFB) and `KLF6-runs` (TLFQ).

The measure tools are `tools/kpi/lf1.mjs` with one family file each under `tools/kpi/lf1/` (TLFI
the frame; a family file may export `runDb` for `--db`, which TLFR adds to matching, filters and
scoring), `lf2.mjs` (TLFP), `lf3.mjs` and `lf4.mjs` (TLFQ), `lf6.mjs` (TLFB the frame and
`ledger`, TLFQ `runs`) and the world `tools/kpi/lf-world.mjs` (TLFQ; TLFE adds its sites).
Every command fails when it reads no data.

## Scale

Numbers the design is built for: 1,000 tenants with the module and 100 running at once; a run of up
to 5,000 raw leads (hard ceiling `maxResultsPerRun` 20,000); up to 1,500 lead records per run; one
active run per plan and in practice a few plans per tenant.

Rows and keys. A heavy tenant running daily: `leadfinder_raw` about 150,000 rows a month, kept 90
days (about 450,000; 80 bytes each, no payload); businesses up to 300,000 with four to five keys
each; leads one per plan and business; snapshots one per scored lead per run, about 1.5 million a
year, kept 400 days; facts and candidates per business and fact, purged after expiry. Across 1,000
tenants `leadfinder_raw` holds up to about 450 million rows and the snapshots up to 1.5 billion, all
with `tenant_id` first and a `(tenant_id, created_at)` index for the purge, spread over the tenant
databases. Platform rows: one `leadfinder_shared` row per search, site and lookup (about 120 bytes),
purged one day after expiry, plus at most a few hundred lease and host rows. Content lives in the
object store: about 25 GB of items and up to 250 GB of site digests a month at full size, kept at
most 30 days.

What bounds one tenant's share. The `bulk` queue runs at most one slice per tenant at a time
(pg-boss group concurrency 1) and two per worker; a slice is at most 20 s, writes in batches of at
most 200 to 2,000 rows per `commitChange` (by phase), holds statements under 10 s, and works on at
most 32 businesses at once; a run waiting for a vendor or a budget sleeps through the next event's
`notBefore` and uses no worker; one active run per plan; the caps bound the paid work, the results
ceiling bounds the free work, and the installation limiter bounds every tenant's use of the shared
Apify and AI accounts together.

At 100 tenants running at once. Slices take turns: with W workers each tenant gets a slice about
every `100 / (2W)` slice lengths. A stage-1 run of 5,000 leads needs about 25 working slices plus
vendor waits, which the limiter spreads over the account's 20 parallel Apify runs. Stage 2 adds
about 1,500 businesses × 15 pages paced per site (one page a second, 32 sites at once: about 12
minutes of slice time) and the reader's calls through the `ai_calls` pool, which is why KLF4a is
measured again in stage 2 and the worker count is part of every reading. Lead records come one per
transaction; each raises `record.created` and one `workflows.trigger` job; learning adds one daily
job per tenant and no record-event job. Other bulk work of other tenants waits at most one slice per
tenant ahead of it in the round.

Why the app's normal pages stay as fast as today. Runs never execute in a request: the web processes
serve only the procedures, which read by primary key. Runs execute in job workers, separate
processes. The platform database receives only small claim, lease and host rows; content goes to the
object store. Tenant databases receive batched writes by primary key. KLF4b proves it with K4's
request mix.

## What is not ported

| leadrank | Instead |
| --- | --- |
| CLI `cli.py` | reuse existing API procedures and workflow step types instead of port |
| Admin API, jobs and worker `admin/` | reuse existing `@erp/jobs` and API procedures instead of port |
| Run lock `runlock.py` | reuse existing job events, the run's `seq` and lease, and a unique partial index instead of port |
| YAML campaign files, settings loader `config/campaigns.py`, `settings.py` | reuse existing JSON documents with zod (the plan document, the tenant settings) and limit keys instead of port |
| CSV importers `importers/raw_leads.py`, `outcomes_csv.py`, `history.py` (CSV part) | reuse existing `records.importCsv` into CRM records, then the `records` source kind and the daily outcome reader instead of port |
| Own database layer and 17 migrations `db/` | reuse existing `getTenantDb`, `commitChange`, `pnpm db:migrate` instead of port |
| Fetch client, cache, rate limits, host cooldowns, robots `fetch/` | reuse existing `egress()`, TKNW's crawler (robots, frontier, page limits), the shared store (cache, cooldown) and the limiter (pacing) instead of port |
| Parallel lanes `fetch/lanes.py`, `parallel.py` | reuse existing job workers and bounded concurrency inside a slice instead of port |
| Playwright rendering, local Lighthouse `fetch/render.py`, `fetch/lighthouse.py` | reuse existing Apify tool entries (paid) instead of port (owner's rule: no browser of the platform's own) |
| Row contracts `contracts/` | reuse existing zod and database check constraints instead of port |
| uuid5 ids `ids.py`, `clock.py` | reuse existing `newId()`, unique natural keys, identity keys and the database clock instead of port |
| Call-queue CSV export `queue_export.py` | reuse existing CRM list views and CSV export of lead records instead of port |
| Daily and weekly text reports `feedback/report.py`, `planner/report.py`, `evidence_report.py` | left out: the same figures are JSON in numbers versions and attempts; the screens come later |
| Static fx rates | reuse existing platform fx rates (part 14) where a conversion is ever needed instead of port |
| Synchronous Apify enrichment `run-sync-get-dataset-items` | left out: started and polled like every Apify call (20 s slices) |
| Planner dry run | left out: an attempt that is not used costs nothing to discard, and no screen needs a preview |
| Fixture generators `tests/*_fixtures.py`, `samples/generate_sample.py` | left out: their generated outputs are the fixtures the tracks copy |
| `apify_extra_input` setting | left out: an entry's `input` function is the place for fixed extra input |
| Europages source `sources/lead/europages.py` | left out: its robots rules disallow everything, and the owner's rule is to respect them |
| Own accounts `authenticated_sources` | left out now: they wait for the OAuth work (section 10) |
| "Strictest pack across campaigns" | left out: one set of country packs per tenant (the tenant settings) makes it unnecessary |
| Claims of a business between campaigns (`claims_20`) | left out: `other_plan_active` (the first plan to queue a business keeps it) and the plans' capacity shares replace them |

## Screens for later (builder rule 16; lines for `autobuild/UI_DEFERRED.md`)

1. **Settings**: countries and their packs, capacity and reps, costs, retention. Calls
   `leadfinder.settings.get`, `.set`.
2. **Plans**: list, create, edit the inputs (brief, budget, testing, capacity share), publish a
   person-written plan, set the status. Calls `leadfinder.plans.list`, `.get`, `.create`,
   `.saveInputs`, `.publish`, `.setStatus`, `leadfinder.menus.get`.
3. **Planning**: start planning, follow its stages, read issues and open questions, compare two
   versions. Calls `leadfinder.plans.plan`, `.attempt`, `.versions`, `.version`.
4. **Runs**: start, follow phase and counts, money reserved and spent against the caps, stop, accept
   a held run. Calls `leadfinder.runs.*`, `leadfinder.budget.get`.
5. **Decisions**: why a business was excluded or how a lead was scored, with its facts, signals and
   reasons. Calls `leadfinder.leads.list` and the record store for recorded leads.
6. **Do-not-contact list**: list, add, remove (opt-outs locked). Calls `leadfinder.suppressions.*`.
7. **Review queue**: identity matches to confirm, conflicting facts. Calls `leadfinder.reviews.*`.
8. **Learning**: groups and verdicts, calibration, source accuracy, suggestions to re-plan. Calls
   `leadfinder.learning.report`, `leadfinder.numbers.list`, `.get`.
9. **Menus**: browse the sources and tools a tenant may use, with what each collects and costs.
   Calls `leadfinder.menus.get`.
10. **Sources without a release** (staff, `apps/admin`): add an Apify source at run time from an
    actor id, an input template and a field map, checked against a recorded sample. This needs a
    stored entry form and its interpreter, which are not built now (R5); the screen and the form are
    designed together when the owner asks for it.

## 11. Corrections for the chain session

Part 39 is not in `docs/plan/BUILD_ORDER.md`, `docs/plan/ROADMAP.md` or `autobuild/tracks.json`.
The chain session adds part 39 ("Lead finding", source `docs/REQUIREMENTS.md` section 15) to the
build order, and these tracks to `autobuild/tracks.json` once the owner adds part 39 to the scope
(CHAIN.md, "Scope from 15 December 2026"). Suggested priorities: 3 for stage 1 and TLFX, 4 for
stages 2 to 4, 6 for TLFT. Total: 17 tracks, 303 steps.

```json
[
  { "id": "TLFA", "part": 39, "name": "Lead finding: contracts, catalogs, menus and plan rules", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TVSP"], "steps_estimate": 18, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfa", "session": null, "pr": null },
  { "id": "TLFI", "part": 39, "name": "Lead finding: identity, exclusions and filters", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA"], "steps_estimate": 14, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfi", "session": null, "pr": null },
  { "id": "TLFC", "part": 39, "name": "Lead finding: feature key, binding, CRM fields and bundle", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TVSP"], "steps_estimate": 12, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfc", "session": null, "pr": null },
  { "id": "TLFB", "part": 39, "name": "Lead finding: budget ledger, shared store, limiter, Apify adapter", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFC"], "steps_estimate": 20, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfb", "session": null, "pr": null },
  { "id": "TLFK", "part": 39, "name": "Lead finding: default score model and routing", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA", "TLFI"], "steps_estimate": 18, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfk", "session": null, "pr": null },
  { "id": "TLFD", "part": 39, "name": "Lead finding: plan store and tenant settings", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA", "TLFC", "TLFB"], "steps_estimate": 14, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfd", "session": null, "pr": null },
  { "id": "TLFS", "part": 39, "name": "Lead finding: sources, search ledger, records source", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFA", "TLFB", "TLFI"], "steps_estimate": 18, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfs", "session": null, "pr": null },
  { "id": "TLFP", "part": 39, "name": "Lead finding: planner", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFD", "TLFB"], "steps_estimate": 25, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfp", "session": null, "pr": null },
  { "id": "TLFR", "part": 39, "name": "Lead finding: runner", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFD", "TLFI", "TLFK", "TLFS"], "steps_estimate": 24, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfr", "session": null, "pr": null },
  { "id": "TLFQ", "part": 39, "name": "Lead finding: stage 1 end to end, test world, purge, measures", "groups": "part 39 lead finding (owner, 16 December 2026), stage 1", "needs": ["TLFP", "TLFR"], "steps_estimate": 25, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfq", "session": null, "pr": null },
  { "id": "TLFX", "part": 39, "name": "Lead finding: the template some companies use", "groups": "part 39 lead finding (owner, 16 December 2026), presence", "needs": ["TLFC"], "steps_estimate": 14, "state": "prepared", "priority": 3, "branch": "claude/final-build-tlfx", "session": null, "pr": null },
  { "id": "TLFE", "part": 39, "name": "Lead finding: website reading and facts", "groups": "part 39 lead finding (owner, 16 December 2026), stage 2", "needs": ["TLFQ", "TKNW"], "steps_estimate": 22, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfe", "session": null, "pr": null },
  { "id": "TLFF", "part": 39, "name": "Lead finding: paid lookups, page checks, AI reader, spending gate", "groups": "part 39 lead finding (owner, 16 December 2026), stage 2", "needs": ["TLFE", "TLFP"], "steps_estimate": 18, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlff", "session": null, "pr": null },
  { "id": "TLFG", "part": 39, "name": "Lead finding: buying signals and contacts", "groups": "part 39 lead finding (owner, 16 December 2026), stage 2", "needs": ["TLFE", "TLFF"], "steps_estimate": 21, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfg", "session": null, "pr": null },
  { "id": "TLFM", "part": 39, "name": "Lead finding: the rest of leadrank's lead sources", "groups": "part 39 lead finding (owner, 16 December 2026), stage 3", "needs": ["TLFS"], "steps_estimate": 11, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfm", "session": null, "pr": null },
  { "id": "TLFL", "part": 39, "name": "Lead finding: learning", "groups": "part 39 lead finding (owner, 16 December 2026), stage 4", "needs": ["TLFQ"], "steps_estimate": 21, "state": "prepared", "priority": 4, "branch": "claude/final-build-tlfl", "session": null, "pr": null },
  { "id": "TLFT", "part": 39, "name": "Lead finding: trained stage models", "groups": "part 39 lead finding (owner, 16 December 2026), stage 4", "needs": ["TLFL"], "steps_estimate": 8, "state": "prepared", "priority": 6, "branch": "claude/final-build-tlft", "session": null, "pr": null }
]
```

Asks of other tracks' specs, one sentence each:

- **TKNW:** TKNW exports `crawlSite(input: { url, maxPages, maxBytes, deadlineMs, priority?: (url, kind) => number, seedFromSitemap?: boolean }, state: CrawlState | null) → { state, pages: PageRead[], done, blocked? }` in `packages/server/src/knowledge/crawl-site.ts`, a resumable crawl of any one given site into caller-owned state, with its robots rules, same-site frontier ordered by the caller's url priority, seeding from the sitemap, page and byte limits and gate policy, returning within 15 s and owning no table, and builds `knowledge.crawl` on it (if TKNW is already merged without it, or never built, section 10).
- **TINB4:** TINB4's `status` field on `lead` is the shared field of part 39 with the eleven options `new`, `attempted`, `reached`, `qualified`, `meeting`, `proposal`, `won`, `lost`, `not_a_fit`, `opt_out`, `merged` (indexed; not required until TINB4's inbox writes `new`), added by whichever of TINB4 and TLFC merges first and found on main by the other, and TINB4 adds no second stage or status field on `lead`.
- **T13C:** T13C keeps `askModelObject` of `adapters/model.ts` with its signature and the AI SDK under it when it changes the adapter, keeps the names of `packages/server/src/ai/prices.ts` that TLFP may have created, and adds the tasks `leadfinder.plan` and `leadfinder.reader` to `AI_TASKS`, metered as `leadfinder_ai_requests` and `leadfinder_ai_tokens` rather than in the tenant's own AI allowance.
- **T12I:** T12I's erasure of one person covers part 39's tenant tables itself (`leadfinder_people` by email and phone; the `leadfinder_businesses`, `leadfinder_business_keys`, `leadfinder_fact_candidates` and `leadfinder_suppressions` rows of a sole trader by phone, email and domain), and needs nothing in the shared store, which keeps no personal fields and nothing longer than 30 days.
- **`docs/plan/ROADMAP.md`:** a short section for part 39 pointing at this design and `docs/REQUIREMENTS.md` section 15.

Corrections to NOTES.md's suggested cut: TLFC is added first (feature key, binding, bundle, test
template); TLFI is split from the pure package (identity, exclusions, filters); TLFD is added (plan
store and tenant settings, so the runner does not wait for the planner); TLFS no longer holds the
budget and shared store (TLFB does); TLFK is added (the model); TLFQ closes stage 1 end to end and
owns the test world and the long measures; stage 2 is split into TLFE, TLFF and TLFG; TLFT is added
(F7); TLFX is added (the template some companies use); TLFV is dropped (its measure is
`tools/kpi/lf2.mjs` in TLFP, with no need for TEVL).
