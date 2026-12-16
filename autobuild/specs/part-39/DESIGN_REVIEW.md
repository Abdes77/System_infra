# Part 39: review of the design

Three independent critics read `docs/design/part-39.md` (commit `f049d88c`) on 16 December 2026,
on `opus` at `high`, before any track spec was written. Each finding has the critic's level, what
is wrong, the change, and the planning session's ruling: **APPLY** (the designer makes the
change), **APPLY, refined** (with the refinement written), or **NOT APPLIED** with the reason.

## Critic 1: completeness, reliability, scale, isolation

**1.1 MUST. A run can hang for ever with its reservations held** (4.6, 4.10; TLFR, TLFE).
A job skipped because the feature is off, a job dead after its last attempt, a principal that is
gone, a restore that brings back a `running` row, and `stopping` waiting for a slice that never
comes: each leaves the run active, blocks the plan (the unique index on active runs) and keeps
its reservations. The job runner also sends the continuation before it completes the current job,
so a crash between the two leaves two job chains for one run.
Change: on the last attempt and on a missing principal, set the run `failed` and settle or
release its reservations in the same commit; a daily sweep fails or re-enqueues runs that are
overdue and finishes `stopping` runs; the run row stores the expected continuation number and a
slice with a stale number ends quietly; `leadfinder_runs` is restore kind `keep`, or is reset to
`failed` on restore. **APPLY.**

**1.2 MUST. Shared content has no generation and the tenant keeps no copy** (R6, 3.1, 4.9;
TLFB, TLFS, TLFR). Object keys are reused when an expired entry is claimed again, the purge
deletes the row first and the objects later, and the tenant's raw rows hold only a position. A run
that waits (for budget, or held) past the expiry reads other content or nothing, while the ledger
says the search is complete: paid leads are lost.
Change: the claim id is a generation in the object key, stored on the tenant's search row; a
reader reads only its generation; the purge deletes objects by generation. **APPLY, refined:**
do not copy raw payloads into tenant rows. The slice that reads a search's chunks does the intake
at once (the tenant's business rows, which it needs anyway), so nothing reads a shared object
after its search was read; the generation protects the reading window.

**1.3 MUST. Nothing keeps tenant-private sources and tenant-derived questions out of the shared
store** (R5, F2, 4.4, section 5; TLFB, TLFS, TLFM, TLFE). `advanceSearch` shares every search,
and the entry kinds `records` (the tenant's own CRM records) and `connector` (the tenant's own
account) go through it, as do answers of the AI reader to a question written from the tenant's
brief. Two tenants with the same parameters would get each other's data. A `records` item copied
into `leadfinder_businesses` is also a copy of record data not keyed by tenant, type and record
id (`CLAUDE.md`).
Change: only entries marked public (the `apify` and `http` sources, free public tools) use the
shared store; `records`, `connector` and reader results stay in tenant tables; a K1 case pins it
(two tenants, same parameters, a `records` source); a business that comes from a record points
at the record (type and record id) and its values are read through the record store. The
independent reviewer checks, per entry kind, that the key is built only from public inputs, and
is told that `busy` reveals a live identical query. **APPLY.**

**1.4 MUST. Personal data in the shared store ignores the country rules and erasure** (R6, R7,
3.1, 4.5). Site digests keep page text with names and emails whatever a tenant's
`storeNamedContacts` says; shared entries live 30 days and the bucket rule 60 while personal
retention may be 30; erasure only adds a hash that readers filter on, and names cannot be erased.
Change: strip personal fields (team-page text, person names, personal emails) from shared items
and digests before they are written, and keep them only per tenant under that tenant's rules; the
shared expiry and the bucket rule are no longer than the shortest personal retention allowed;
erasure deletes or rewrites the shared objects that hold the value. **APPLY.**

**1.5 MUST. Sequences that exceed a cap or count spend nowhere** (4.5; TLFB, TLFS, TLFR).
A reservation has no month, so one made in a month and settled in the next corrupts a counter.
Stop releases the reservation of a vendor run that is still charging, and a later `reserve` with
the same key returns the released one.
Change: a reservation stores its month and its run and settles against them; stop aborts the
vendor run and settles at the real cost, never releasing a started call; `reserve` on a released
key makes a new reservation. **APPLY.**

**1.6 MUST. The estimate is not an upper bound** (4.5, D7, R7; TLFB, TLFS, TLFP, TLFE). The
charge limit is treated as an actor input field, while Apify's hard bounds are options of the
run start; actors billed by compute have none; the AI estimate "characters divided by 3" is not
a bound; and the shared key may omit the result limit, so a tenant is charged above its estimate
or silently gets a shorter result.
Change: every paid Apify start is bounded by the run's own options (the builder checks Apify's
documentation for their names) and a paid entry without a hard bound is refused; the AI input is
bounded by its size in UTF-8 bytes; the result limit is part of the shared key; on an overrun the
run's paid work stops at once. **APPLY.**

**1.7 MUST. Scores cannot be the same on two databases with ids from `newId()`** (R12, TLFK, F6,
KLF3). The test group, the Monte Carlo seed and the tie-breaks all take ids as input.
Change: every seed, bucket and tie-break comes from content (the business's identity key, the
plan's salt, the offer id), never from a generated id; KLF3 compares by natural key. **APPLY.**

**1.8 MUST. The deferred AI call through Message Batches** (R9; TLFP, TLFV), checked against the
vendor's documentation. A batch cannot be found again by its `custom_id`, so a slice killed
after creating one pays twice; batches take no refusal fallback; they do not exist on the other
providers of the same models, which ties the planner to one provider against "the model provider
is replaceable"; a second SDK beside the AI SDK goes against builder rule 14; and three stages
with a repair each mean a wait of hours to days, not minutes.
Change: the planner calls the AI SDK's `generateText` with structured output through the model
adapter (`askModelObject` with a limit on the answer that the caller sets), in a job that has its
own time limit (`RunJobOptions.timeLimitMs` exists) and a matching expiry; a model-call row is
stored as `started` before the call, and after a crash it is settled at its estimate. No batch
functions, no second SDK. **APPLY.** This reverses R9's deferred call.

**1.9 MUST. Nothing bounds the installation's use of the shared vendor accounts** (Scale; TLFB,
TLFS, TLFE, TLFG). One Apify token and one AI key serve every tenant; with 100 tenants Apify's
account limit answers 402, which the design treats as fatal; `http.perMinute` is enforced by
nothing.
Change: the smallest shared limiter in schema `platform` (definer functions with leases): a
count of parallel vendor runs and AI calls for the installation, and a next-allowed time per
host; an answer caused by the shared account's own limits means wait, not fail. **APPLY.**

**1.10 SHOULD. 5,000 leads in two hours is not shown for stage 2** (KLF4a, Scale; TLFR, TLFE,
TLFG). The `bulk` queue runs one slice per tenant, so a run is serial; the count leaves out the
tools, the reader and rate-limited sources; the fakes answer in 300 ms; KLF4b has no time limit.
Change: a slice and time budget per phase; stage 2 either runs a bounded number of parallel
shards or has its own limit per tenant; KLF4a runs with the entries' real rates and a realistic
reader delay; KLF4b has a time limit per run. **APPLY.**

**1.11 SHOULD. The outcome intake doubles the record-event jobs of the whole platform** (4.10,
Scale; TLFL). Change: learning's daily job reads outcome changes from the history of the bound
types, or subscribes only to updates of the bound type ids; the job is part of KLF4b. **APPLY.**

**1.12 SHOULD. A shared claim's lease cannot outlive a long vendor run, and a takeover can start
the vendor run twice** (3.1; TLFB, TLFS, TLFE). Change: every poll renews the lease, which lasts
at least the longest gap between slices; a takeover without a vendor reference looks for the run
by its input before starting one; KLF3 gets a case with two tenants on one key. **APPLY.**

**1.13 SHOULD. The purge has no time indexes and the sizes are too low** (3.2, 3.3, Scale).
Change: an index on `(tenant_id, <time column>)` for every purged table (or `leadfinder_raw`
partitioned by month), and the sizes restated. **APPLY.**

**1.14 SHOULD. Contract gaps** (4.1, 4.4, 4.9): which retention member the purge uses;
`budget.sharesByStep` and `http.perMinute` that nothing reads; `binding_stale` with no procedure
that re-binds; where a version is marked checked when versions are insert-only; the 90 % filter
check runs before any lead exists and after money was spent; contacts reach neither the CRM
record nor any interface, so the email marketing module would have no address to write to.
Change: resolve each in the contract text; the filter check runs after the guard of the first
intake batch and before any paid step; say how the best contact fills the lead record's email
and phone, or add a read interface for people. **APPLY.**

**1.15 SHOULD. Measures that pass without proving the requirement** (KLF2, KLF3, KLF6). The
fakes charge exactly the estimate; no case for a vendor answering half or twice, a month
boundary, an entry expiring mid-run, two tenants on one key; KLF2 reads "not measured" without
the key. Change: add these cases to the test world and the fake vendor; once the key exists a
missing KLF2 reading is a failure. **APPLY.**

Not checked by this critic: Apify's current option names and prices (no network), the queue
library's fairness across groups beyond the repository's comments, TKNW's unmerged spec.

Ruling 1.4 is narrowed by 2.5 below: once personal fields are stripped and shared entries expire
within the shortest personal retention, nothing personal is left to erase in the shared store, so
the erasure table and functions are dropped, not extended.

## Critic 2: reuse and the least code

**2.1 MUST. Entries "as data" that live in source files give no flexibility, only an interpreter**
(4.4, R5; TLFA, TLFS, TLFM). The entries are JSON files loaded once, so a new source is a release
anyway, and the design adds a mapping language, input templates, a generic `http` kind used by no
stage-1 entry, and a Europages entry built only to be refused.
Change: an entry is a small typed module (`defineSource({ id, actorId, input, map, price, … })`,
and the same for a tool), registered in one line and checked by the compiler, with pure `input`
and `map` functions and one recorded fixture. Keep one generic Apify adapter. Drop the mapping
language, the placeholders, the generic `http` kind and Europages. **APPLY.** The entry kinds
become: an Apify entry, a code adapter, and the tenant's own records (see 3.9); a source through
a tenant's own account waits for the OAuth track and is not built now. Adding sources at run time
by staff, without a release, is described under "Screens for later", not built.

**2.2 MUST. The bundle command duplicates staff procedures and puts staff code in `tools/`** (F3,
TLFD). `templates.draftApply` and `templates.publish` exist in `server-admin`.
Change: ship the bundle in the input shape of `templates.draftApply`; no command; one line in
`docs/HOWTO.md` and `docs/HUMAN_TODO.md`. **APPLY.**

**2.3 MUST. Two fields record the same outcome on one lead** (3.4; TLFD, TLFL, TINB4):
`leadfinder_stage` beside TINB4's `status`, and generic facts (website, city, country) with the
module's prefix. Change: one stage or status field on `lead`, defined in `templates/crm`, read by
the outcome map; generic facts get plain keys in the CRM template; the prefix stays only on the
module's own fields (score, reasons, plan, queue, source, found at), which is enough for the
presence rule. **APPLY.** Whichever of part 39 and TINB4 merges first adds the shared field; the
other finds it on main (reuse before port); section 11 says so to TINB4.

**2.4 MUST. Do-not-contact data is stored twice and part of it duplicates the CRM** (4.1, 3.2).
Change: no suppression entries in the plan document; the table holds only do-not-contact,
competitor and opt-out; customers and open deals come from the CRM map; only the copy of CRM keys
is made per run. **APPLY.**

**2.5 MUST. Erasure machinery for a caller that does not exist** (3.1, TLFG; T12I is not in the
chain's scope). Change: drop the platform table, the two functions, their isolation inputs and
the hook; keep the request to T12I in section 11, which must cover part 39's tenant tables when
it is built. **APPLY**, together with the stripping and the expiry of 1.4. The independent
reviewer is told that a sole trader's listing is personal data kept at most 30 days in the
shared store, and `docs/HUMAN_TODO.md` gets a line for the privacy notice.

**2.6 SHOULD. A second subscriber to every record event, plus a backfill job** (4.10; TLFL).
Same as 1.11. Change: no `leadfinder.outcomes.intake` and no backfill job; the daily
`leadfinder.numbers.publish` reads the bound types' changes since its cursor through the record
store; its first run is the backfill. **APPLY.**

**2.7 SHOULD. Two model-adapter exports on two vendor libraries, and a second price table** (R9,
TLFP, TLFE, 4.5). **APPLY in part:** with 1.8 there is one new export, `askModelObject`, on the AI
SDK that the owner's rule of 14 December names (T13C's older plan to leave the AI SDK does not
change that rule). Model prices live where T13C puts them (`packages/server/src/ai/prices.ts`,
with T13C's names); if T13C is not merged, the planner's track creates that file, not a second
table. Apify prices stay on the source entries. The reader does not use a batch path.

**2.8 SHOULD. AI use the owner pays for is counted in the tenant's own AI meters** (4.5), so
lead finding would eat the tenant's AI allowance. Change: its own meters
(`leadfinder_ai_requests`, `leadfinder_ai_tokens`, or T13C's per-task form). **APPLY.**

**2.9 SHOULD. TLFV depends on TEVL for a check that is a plain loop.** Change: `tools/kpi/lf2.mjs`
runs the planner on the 20 briefs (scripted, or `--live`) and writes the report; it belongs to
the planner's track; TLFV, the need for TEVL and the request to TEVL are dropped. **APPLY.**

**2.10 SHOULD. A third copy of "bind types and fields by key"** (3.4; TLFD). `resolveBinding` and
`publishedSchema` exist in the inbox. **APPLY, refined:** part 39 imports what exists; it moves
them to a shared place only as a pure move with the inbox's tests unchanged. Part 39's binding is
then a table of rules and the CRM map.

**2.11 SHOULD. R13 puts the matcher on the wrong side** (R13; TLFA; TINB4). Core inbox code would
depend on a module package; the two rules differ on purpose (the inbox refuses a phone without a
country code, a listing's phone is national with a known country); and the named fuzzy package
does not compute the ratios leadrank's thresholds use. Change: no change to the inbox and no
request to TINB4; the pure package calls the same phone library the inbox uses, with the
business's country; a fuzzy package that has `ratio`, `token_sort` and `token_set` (for example
`fuzzball`, MIT) after the check of builder rule 14. **APPLY.** This reverses "one matcher" of
D8: the two parts share the library, not the rule.

**2.12 SHOULD. The site reading reuses TKNW's entry point but not its page parsing or frontier**
(TLFE; TKNW). Change: the site digest is built on `@erp/knowledge`'s html and robots modules; the
request for `crawlSite` adds a priority for urls and sitemap seeding; pacing per host is the
shared limiter of 1.9. **APPLY.**

**2.13 SHOULD. Two stage-2 tables can be derived** (`leadfinder_crawls`,
`leadfinder_gate_decisions`). Change: drop both, unless the designer names a reader that cannot
get the value elsewhere. **APPLY.**

**2.14 SHOULD. Rules that belong to the tenant are stored per plan** (countries, retention, costs,
capacity), which brings back leadrank's "strictest across campaigns" logic. Change: one set per
tenant; the plan document keeps only what belongs to a plan. **APPLY, refined:** the tenant's
settings are versioned and a run records the version it read, so "the same plan on the same data"
still gives the same scores; one tenant table now, and TSET's registry instead if it is on main
when the track starts. No need for TSET.

**2.15 SHOULD. Size.** One feature key, `leadfinder.core`, is enough (all four were switched on
together). TLFR and TLFE are estimated too low, TLFM and TLFL too high. **APPLY**; the designer
gives new estimates after every change of this file. **NOT APPLIED:** deferring `EXP` and `LN`.
The owner asked for any way of scoring; a decay and a logistic curve cannot be written without
them, and they are two small additive functions.

## Critic 3: the cut into tracks, buildability, measures

**3.1 MUST. Stage 1 cannot produce a ranked or queued lead.** leadrank's guardrails require a
contacts step, which arrives in stage 2, and without one the model gives no reachability, so
every lead scores 0 and none is queued; the planner would also name steps the stage-1 runner
cannot run. Change: a menu of the step kinds the runner has (`menus().steps`); `validatePlan`
refuses unknown kinds and applies a guardrail only when its kind is on the menu; stage-1
reachability is defined (a listing's phone counts as a verified switchboard); the planner's prompt
gets the steps menu. **APPLY.**

**3.2 MUST. The budget ledger locks a run row that a later track creates.** Change: the ledger
computes the run's total from its reservations by run id, and the caller passes the ceiling.
**APPLY.**

**3.3 MUST. Missing needs.** `validatePlan(doc, menus)` needs the menus; procedures need the
feature key; `leadfinder_not_included` needs the binding and the test template; the reservation
contract lives in the pure package; the Swedish and Moroccan registry tools need the tool menu.
Change: the entries (now typed modules, 2.1) and their loader live in the pure package; the
feature key, the binding, the bundle and the test-template helper move into the first server
track; the plan store needs both first tracks; the registry tools move to the track that owns the
tool menu. **APPLY.**

**3.4 MUST. No track proves stage 1 from end to end.** Change: a small track after the planner
and the runner runs one business description through scripted answers, publishes, runs and checks
the lead records; it is the stage-1 acceptance. **APPLY**, and it also takes the test world and
the measures KLF3, KLF4 and the ledger part of KLF6 out of the runner's track (3.11).

**3.5 MUST. Determinism with random ids.** Same as 1.7. **APPLY.**

**3.6 MUST. An unattended track cannot be sure to reach the private port source**, and the
licence line of builder rule 15 names customer-support only. The critic asked to copy every
needed leadrank file into this repository now. **APPLY, refined:** this repository is public and
leadrank is private, so the design pull request copies none of leadrank's files. The design
names, per track, the leadrank files it needs (paths at commit `0ac1c1e7`); a track attaches the
source as its first step (`add_repo`, read) and, if that fails, closes the step as blocked with
the line for `docs/HUMAN_TODO.md` (the chain never asks). Copied files get the `THIRD_PARTY.md`
value "the owner's own code" by the `OWNER (16 December 2026)` line of `docs/DECISIONS.md`. The
owner is told that the port makes leadrank's method public.

**3.7 MUST. "Only the template some companies use" has no track that makes it possible.** No
track provisions a tenant onto another template or moves one. Change: a track of part 39 owns it.
**APPLY:** the designer adds a track (suggested id TLFX) that makes this one staff action for a
new tenant and for an existing one, with the least code and the fewest frozen changes (for
example a second template composed from `crm` plus the bundle, never a copy; the template chosen
when a tenant is created; a move allowed only onto a superset of the tenant's template). It
changes the configuration contract: record lines and an independent review. Until it is merged
the module stays dormant; the bundle is not applied to `crm`.

**3.8 MUST. The first tracks cannot start before TVSP.** Change: `TVSP` in their needs. **APPLY.**

**3.9 MUST. Sources of the tenant's own records or own account do not fit the source interface.**
Change: such a kind bypasses the claim, the shared objects and the reservation, and reads inside
the slice with the run's principal; an attack case proves it writes nothing shared. **APPLY** for
the tenant's own records; the own-account kind is not built now (2.1).

**3.10 MUST. The estimate is not an upper bound and KLF6 cannot catch it.** Same as 1.6, plus:
the fake vendor of KLF6 bills the most its limits allow. **APPLY.**

**3.11 SHOULD. The runner's track and the website track are too large.** Change: split the
website track (crawl entry, site digest, free tools, the `crawl` and `facts` steps, validation)
from a second one (Apify lookups, page checks, the AI reader with `askModelObject`, the spending
gate); move the test world, the measure tools and the purge out of the runner's track. **APPLY.**

**3.12 SHOULD. Files edited by tracks that run in parallel are not all listed.** Change: one file
per track wherever the registry allows it, and an append-only rule for the rest; list them all.
**APPLY.**

**3.13 SHOULD. Four measures are undefined or cannot run as written.** KLF1 does not say what a
decision is per family, nor the tolerance (a Monte Carlo in TypeScript cannot draw the numbers
numpy draws); KLF4b names a comparison tool that does something else; KLF6 needs ledgers left by
other measures; the stand-ins answer at once. Change: define each; give the stand-ins realistic
delays; a track re-runs only the measures its code changes. **APPLY.**

**3.14 SHOULD. Nothing says what happens if another part is late or never built.** Change: one
line each, with the owning track and the fallback (for TKNW: the website track builds what it
needs from TKNW's spec, as a module both can use). **APPLY.**

**3.15 SHOULD. What a spec writer would still have to invent** (the search-planning function, the
test-template helper, the conversion of leadrank's recorded replies, the phone normaliser's
signature, how a measure behaves with no data). Change: decide each in the design. **APPLY.**

## Result

45 findings: 23 MUST and 22 SHOULD. All are applied, eight of them with a refinement written
above, except one part of 2.15 (the two formula functions stay). The designer applies them to
`docs/design/part-39.md`; the track specs are written from the corrected design.
