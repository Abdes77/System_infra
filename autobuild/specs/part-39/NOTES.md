# Part 39, lead finding: notes of the planning session

Written on 16 December 2026 by the session that interviewed the owner ("Leadrank automation
integration", branch `claude/happy-bell-99l7cl`). It is read by the agents that prepare part 39
(the two digests, the designer, the spec writers, the critics) and by whoever continues this
work after an interruption. It holds what is not written anywhere else: the decisions already
taken, the forks left open, and the procedure.

## Sources

- What the owner wants: `docs/REQUIREMENTS.md` section 15 (it wins) and the two `OWNER (16
  December 2026 …)` lines at the end of `docs/DECISIONS.md`.
- Port source: `https://github.com/Abdes77/leadrank` (the owner's own repository, **private**),
  branch `main`, commit `0ac1c1e7d25d144b63323172108bc32e570fa326`. In the planning session it
  is cloned read-only at `/home/user/leadrank`. A session that does not have it calls the tool
  `add_repo` (owner `Abdes77`, repo `leadrank`, access `read`) and clones it with `--depth 1`
  into a scratch folder. Nobody writes to it. Its index is `SPEC.md`; the design is `spec/`;
  how the code works is `docs/CODEMAP.md`; made-up labelled sample data is `samples/`.
- leadrank in one paragraph: a Python program (about 57,000 lines, 44,000 of tests) for one
  business. An AI planner turns a brief into a campaign version (a pipeline around a fixed
  spine, the searches, filters, facts and tools, signals, scoring inputs). A runner carries it
  out daily: lead sources, intake and identity, exclusions, site crawl, company facts, need and
  timing signals, contacts, spending gate, validation, deal value, probability, scoring and
  routing; then feedback from outcomes. It ranks by expected revenue per sales hour.

## Rules in force

- `CLAUDE.md`, and `autobuild/CHAIN.md`. The newest chain rules are only on the branch
  `origin/claude/final-build` (read them with `git show origin/claude/final-build:<path>`):
  "Reuse before port" (never port a second copy of what the platform has), the AI rule of
  builder rule 14 in `autobuild/RULES.md` (no own AI harness: the AI SDK on main through the
  platform's model adapter), "No new UI until the owner's mockups" (builder rule 16), "Fable
  reviews wait for the owner" (every agent runs on `opus` at `high`), the restore manifest of
  part 38 (every new tenant table is classified), and the browser suite at its limit (no new
  browser tests).
- `pnpm verify` is at its time limit (track TVSP repairs it). Part 39 adds little to it: fast
  unit tests of pure code run in `pnpm verify`; suites that need a database for long (runs
  killed and resumed, 5,000 leads, 100 tenants) are acceptance suites that run beside it
  (`pnpm accept:run --only <suite>`), each with a time limit.
- Part 39 uses migration and online-step numbers `3900` to `3999`, requirement ids `Q39.<n>`,
  and track ids that start with `TLF`. Feature keys, procedures, jobs, record types, limit keys
  and step types start with `leadfinder`.

## Decisions already taken

The designer may refine these. Reversing one needs a written reason in the design.

**D1. Independent parts, one job each, meeting only through written contracts.**
- A pure package `@erp/leadfinder` (no database, no network, no `@erp/server` import) holds
  the contracts (the plan document, the common lead shape, the fact shape, the outcome event)
  and everything deterministic: plan validation and guardrails, identity normalisation and
  matching, the evaluation of filters and scores. Parity with leadrank is proven there,
  without a database.
- Server code in `packages/server/src/leadfinder/` in four folders that never import each
  other's internals: `sources` (the source menu and the search ledger), `planner`, `runner`,
  `learning`. They share only the pure package and the tables each one owns.

**D2. The plan document is the only thing that passes from the planner to the runner.**
- A plan version is immutable once saved and carries a schema version. It holds everything the
  runner needs: the sources and searches with their budget shares, the steps and their order,
  the filters, the facts to collect and the tools that collect them, the signals, the score
  model, the routing, the budget.
- The runner reads exactly one plan version and one numbers version (D11), and nothing else
  that could change a decision. It does not care who wrote the plan: a person or another
  program may write one, and it passes the same validation.
- Re-planning makes a new version. The runner never re-plans (in leadrank every run starts
  with "keep or re-plan"; here that step belongs to the planner and is started separately).
- The planner never sees a single lead, company or person: only the brief, the menus and
  aggregates (leadrank's rule "the AI writes rules, the code applies them to leads").

**D3. Filters and scores are data in the platform's own languages.**
- A filter is the platform's condition JSON over a lead's facts. A score is one or more
  formulas of `@erp/formula` over facts, signals and numbers.
- leadrank's ranking (deal value × probability ÷ hours, with drivers, fit rules, starting
  values, signal weights, decay and caps) is the **default score model**: a data file of
  formulas and parameters that the planner fills in. The measure "same results as leadrank"
  is taken with it.
- Where the formula language lacks a function the default model needs, a formula function is
  added (`docs/HOWTO.md`, "How to add a formula function"); the score is not hand-coded.
- A plan version's formulas are compiled once and evaluated per lead.
- leadrank's method needs more than arithmetic: levels of Beta estimates that shrink toward
  the broader one, one signal per group with decay, caps per stage, a 101-point price grid
  with half-up rounding, a seeded Monte Carlo (inventory, section 5). If writing it as formulas
  would bend the formula language, it is a built-in **model kind** of the pure package instead,
  with every parameter as data in the plan; a plan may then use formula scores in its place or
  on top of its outputs. Either way a plan names its score model as data, and the runner has
  no scoring rule of its own.

**D4. Every lead source is an entry on one menu.**
- One interface for all: start a search, poll it, read its items page by page, report its
  cost. Nothing waits inside a job for a vendor.
- Three kinds of entry, in order of preference: an Apify actor described as data (actor id,
  input template, mapping of its fields onto the common lead shape, price estimate); another
  public source described as data where a connector operation and a mapping are enough; a
  small code adapter (one file, registered in one line) for a source that fits neither.
- Adding a source is one entry and its recorded fixture. One harness tests every entry.
- A tenant's own imports and leads coming from other modules are sources too.
- The planner chooses among all entries a tenant may use; the runner spends until the budget
  is reached. Google Maps through Apify is only the first entry.
- Apify is paid by the owner: its token is a platform secret, not a tenant's connection.

**D5. Public data is fetched once and shared; who asked stays private.**
- A search result (source, normalised query, area) and a company's public pages are public
  data. They live in a shared store keyed by their content, with the fetch time and an expiry.
- Which tenant asked for what is tenant data: it stays in tenant tables that point at the
  shared entry.
- Nothing derived from a tenant enters the shared store (no brief, filter, score or list).
  A tenant cannot tell a reused entry from a fresh one.
- Personal data in a shared entry follows the shortest retention that applies, and the erasure
  of a person reaches it.
- Model it on how the platform already gives shared reference data to tenants (exchange rates;
  `docs/HOWTO.md`, "Add a table that names a tenant outside schema tenant"). It changes tenant
  isolation, so it gets an independent review. If the isolation contract cannot take it
  cleanly, fall back to stores per tenant and write why.

**D6. A run is a state machine that can stop and resume, on the job system.**
- One row per run: the plan version, the numbers version, the state, the cursors, the money
  reserved and spent.
- Work is done in slices of at most 20 seconds that return `{ again }`. A slice claims a batch
  of leads for one step with an idempotency key, so a killed slice repeats nothing visible.
  Never one job per lead.
- Batch size and parallel slices are bounded per tenant, so 100 tenants progress together and
  the app's normal pages stay as fast as today.
- Stable ordering, randomness from a hash with a salt, stored AI answers: the same plan on the
  same data gives the same scores.
- Stop and progress are states and a procedure. One active run per plan.
- In leadrank the spending gate, the refresh rule and the search priority depend on learned
  scores and the queue cutoff (inventory, sections 1 and 4). Here they are fixed rules applied
  to the plan version and the numbers version: nothing the runner uses can change during a
  run, and it takes no decision of its own.

**D7. A budget ledger with reservations.**
- Every paid call (a search, a paid lookup, an AI call) first reserves its estimate against
  the cap of the run and the cap of the tenant's month, atomically, then settles to the real
  cost. A reservation that does not fit stops that step; the run resumes in the next period.
- The caps are limit keys whose values come with the plan or the template; the default is 0,
  so a tenant whose template lacks the module can spend nothing.
- Everything is counted per tenant with the platform's existing usage meters.
- leadrank checks the budget only before a search starts and lets a started search run to its
  end without a limit on results, so a search can cost more than its estimate (inventory,
  section 4). Here every paid search starts with a hard limit on results (the source's own
  limit parameter) that the reservation covers, so the real cost never exceeds the reservation.
  This is a deliberate difference from leadrank; it is needed for "0 times a cap is exceeded".

**D8. Leads are CRM records; machinery is tables** (part 37, M3).
- A lead that passes the filters is written as a record of the type bound by key `lead`
  (as part 36, D2, binds its types), through the record store's existing bulk path, with its
  score, the reasons, the plan version and the source.
- Raw leads, companies and identity, facts, signals, ledgers, runs: module tables in schema
  `tenant` (primary key starts with `tenant_id`, `tenant_fn.protect`, classified in the
  restore manifest, purged by retention). The CRM does not fill with rejects.
- Customers, open deals and existing leads to exclude are read from the CRM's own records,
  not from CSV files. One matcher only: the identity matching of the pure package (part 36's
  TINB4 also matches leads; the design says which one the other reuses).

**D9. Enrichment reuses the website crawl of part 37 (TKNW).**
- Reading a prospect's site is TKNW's crawler pointed at that site (the gate, robots rules
  always respected, the page size limit). Say in section 11 what TKNW's spec must offer.
- Signals and the fact catalog are data files, ported from leadrank's library.
- Page-speed and mobile checks come from Google's PageSpeed Insights service as one tool on
  the tool menu (the builder checks its documentation). leadrank's own Chromium, rendering and
  Lighthouse are not ported.
- The AI page reader goes through the model adapter and verifies its exact quote.

**D10. The planner is structured output through the model adapter and the AI SDK.**
- Stages as in leadrank (filters and sourcing, then enrichment, then scoring), each a call
  constrained by a schema, then validation with a bounded repair loop. If it still fails, no
  plan is saved and the reason is reported: no plan that breaks a rule reaches a run.
- What the person wrote or pinned is kept exactly ("your keys win").
- Prompts are ported from `leadrank/planner/prompts/`. Answers are stored for audit and reuse.
- Metered per tenant through the existing AI metering, and reserved in the budget ledger.
- The set of 20 briefs is an evaluation set of part 37's toolkit (TEVL, `@erp/ai-evals`).

**D11. Learning is its own part and does not know the channel.**
- One outcome event: which lead, which channel, which kind (a fixed ladder such as attempted,
  reached, replied, meeting, won, lost, with a value), when, which test group.
- Writers today: changes of CRM deals and activities (through the platform's events). Later:
  the email marketing module and the inbox. Learning does not import them; they write events.
- It computes the numbers (rates that blend starting values with observed results), assigns
  test groups by a hash, reports per group (the A/B test), gives verdicts including
  "inconclusive", and builds the evidence pack (aggregates only) that the planner reads.
- It publishes immutable **numbers versions**. A run names the one it used. It never edits a
  plan: it suggests, and the planner is started again.

**D12. The surface is API procedures and workflow step types. No screen.**
- Two step types, `leadfinder.plan` and `leadfinder.run`, let the existing workflow triggers
  (button, schedule, record, webhook) start either automation. Each screen the module will need
  is described under "Screens for later" and goes to `autobuild/UI_DEFERRED.md`.

**D13. Who has it.**
- Feature keys start off, as `CLAUDE.md` requires, and are switched on once for every tenant
  at go-live (one line in `docs/HUMAN_TODO.md`; no code).
- A tenant has the module when its template includes the module's pieces (the workflows, the
  lead fields, the limit values). The base CRM template does not get them silently: staff
  include the module only in the template that some companies use.

**D14. What is not ported**, each with a line "reuse existing <thing> instead of port":
leadrank's CLI and admin API, YAML campaign files, CSV importers, its own database layer and
migrations, the run lock, the fetch layer and its rate limits (the gate), the parallel lanes
(the job worker), its Chromium and Lighthouse.

## Corrections after the reuse map (16 December 2026)

`autobuild/specs/part-39/platform-reuse.md` checked the decisions above against the code. Where
this section and a decision above disagree, this section wins.

- **D5.** The precedent for shared data read by tenants is the exchange-rate tables and their
  adapter, not the HOWTO section named above (that one is about restore).
- **D7 and D13: where the cap and the module come from.** A template cannot carry a limit
  today (limits come from the plan or a per-tenant override, and the existing readers turn 0
  into the default). Only the `crm` template exists, provisioning always pins it, and a tenant
  has one pinned template. The owner's rule still holds and is the requirement: staff give the
  module to some companies by what is in their app's configuration, never by a switch per
  tenant, and a tenant cannot give itself the module or raise its own cap. Two invariants the
  design must guarantee with the least code:
  1. Only staff can put the module's pieces into a configuration (the two step types and the
     module's settings are staff-only to add or change), so a tenant that customizes its own
     app cannot add them.
  2. The cap is read from something only staff can set and that is absent by default, and
     absent means nothing may be spent (its own reader; never "0 means the default").
  Deliver the module's pieces as one bundle of configuration objects that staff can merge into
  any template or tenant configuration with the tools that exist, not as a second full
  template. Say what the platform's multi-template work must offer for "the template some
  companies use" to be one action, and until then how staff include the bundle.
- **D8.** The record store has no bulk path: one record per transaction, and the CSV import
  creates row by row. Do not build one. The runner creates lead records one at a time inside
  its slices; only leads that pass become records, which keeps the number small. Measure it in
  the scale suite before adding anything.
- **D8, collision.** The prepared inbox track TINB4 adds `score`, `reasons` and `status` to the
  same `lead` type. Part 39's fields get their own keys that start with the module's subject,
  and the design says how the two scores sit side by side. One matcher for leads across both
  parts: say which part owns it and what the other calls.
- **D9.** TKNW's crawl is tied to the tenant's own website and promises only
  `retrieveKnowledge` and `coreFacts`. Stage 2 needs an entry point that crawls another
  company's site with the same crawler (robots rules, pacing, page limits). The enrichment
  track adds that entry point to TKNW's module as its first step, after TKNW is merged, as the
  smallest change (listed as touched outside the part); section 11 also asks TKNW to expose it
  if TKNW has not been planned by then.
- **D9, page checks.** Google's PageSpeed Insights often answers later than the gate's 15
  second limit. Prefer a tool that is started and polled (an Apify actor entry on the tool
  menu, as data) to raising the gate's limit; raise the limit for one named policy only if
  that is small and safe.
- **D10.** The model adapter has no structured output and caps an answer at 1,024 tokens. The
  planner needs both. Check main first (TINB3 and T13C also touch the adapter): if main still
  lacks them when the planner's track starts, the track adds the smallest extension of the
  adapter through the AI SDK (an object answer checked against a schema, and a limit on answer
  length that the caller sets), as its own step. It does not wait for T13C.
- **D14.** The gate has no pacing per host, no robots rules and no cache. Politeness toward a
  site that the platform fetches itself comes from the crawler (TKNW's), reused for every
  source that reads a site directly. Sources and tools that go through Apify need none.

## Forks left to the designer

1. Briefs and plan versions: records or module tables (least code, and a version stays
   immutable).
2. The mechanics of the shared store (D5) inside the isolation contract.
3. How a template carries a module that only some templates include (D13), with the least
   code.
4. How a platform-owned secret (the Apify token) passes the gate (D4).
5. Which functions the formula language lacks for the default score model (D3).
6. The smallest design that satisfies "run A/B tests" (D11), leaving experiment management to
   the email marketing module.
7. leadrank's trained stage models (promoted on a holdout): port them as the last track, cut
   so that dropping it changes nothing else, or leave them out with a reason.
8. The cut into tracks, their needs and sizes.

## A suggested cut into tracks (the designer decides)

| Stage | Track | Holds | Needs |
| --- | --- | --- | --- |
| 1 | TLFA | The pure package: contracts, plan validation, identity, filter and score evaluation, the default model, parity tests on leadrank's samples | merged only |
| 1 | TLFS | Source menu, Apify through the gate, the Google Maps entry, shared search store, budget ledger and caps | merged only |
| 1 | TLFP | Planner: brief, plan versions, procedures, the step type `leadfinder.plan` | TLFA |
| 1 | TLFR | Runner: run state machine, intake, exclusions, filters, scoring, leads into the CRM, the step type `leadfinder.run`, resume and scale suites | TLFA, TLFS |
| 2 | TLFE | Enrichment: site crawl, facts and validation, signals, contacts, tool menu, paid lookups, AI page reader | TLFR, TKNW |
| 3 | TLFM | The rest of leadrank's lead sources on the menu | TLFS |
| 4 | TLFL | Learning: outcome events, numbers versions, test groups, verdicts, evidence pack | TLFP, TLFR |
| 4 | TLFV | The evaluation set of 20 briefs | TLFP, TEVL |

## Procedure and where it stands

Every agent runs on `opus` at `high` (the owner's rule on Fable). Tick a line when its files
are committed and pushed.

1. [x] Requirements and decisions recorded (`docs/REQUIREMENTS.md` section 15, `docs/DECISIONS.md`).
2. [x] Two digests, in parallel: `autobuild/specs/part-39/leadrank-inventory.md` (what leadrank
   does, as a port inventory) and `autobuild/specs/part-39/platform-reuse.md` (what the platform
   already has for each decision above, with file paths, and the evidence for each open fork).
3. [x] The design `docs/design/part-39.md`: one designer, `autobuild/kit/design-brief.md` and
   `autobuild/kit/designer-prompt.md` (notes 1 to 9), this file, the two digests,
   `docs/design/part-36.md` and `part-37.md`.
4. [x] (after the first review round; six writers by groups of tracks, brief `spec-writer-brief.md`, what they reported in `spec-crosscheck.md`) The track specs `autobuild/specs/TLF*/SPEC.md`: one writer per stage, in parallel, from
   the reviewed design (examples: `autobuild/specs/TKNW/SPEC.md` on `origin/claude/final-build`,
   `autobuild/specs/T02A/SPEC.md`).
5. [ ] Review, first round on the design before the specs are written (done: 45 findings, rulings in `DESIGN_REVIEW.md`, applied to the design, which now has 17 tracks), second and last round on the specs (done: four critics, brief `spec-critic-brief.md`, 60 findings with the rulings in `SPEC_REVIEW.md`; the fixes are being applied since 16 December: each of the six writers on its own specs by `spec-fix-brief.md`, one agent on the design; when all are back: commit, set `steps_estimate` in design section 11 from the specs' step tables, tick this line): three read-only critics in parallel (completeness, reliability, scale and
   isolation; reuse and least code; track cut, specs and measures), at most fifteen findings
   each, MUST or SHOULD. Fixes by the designer. Two rounds at most. The result is
   `autobuild/specs/part-39/DESIGN_REVIEW.md`.
6. [ ] Hand-over: commit and push; a pull request into `main` with documents only, titled
   "Part 39, lead finding: design and track specs"; one message to the chain session
   (`chain_session` in `git show origin/claude/final-build:autobuild/tracks.json`) with the
   track list (id, part 39, name, needs, steps estimate, state `prepared`, branch) as
   information; the closing lines to the owner in this conversation, with the one line to say
   in the owner conversation ("add part 39 to the scope, from pull request <n>, priority <p>");
   delete the scheduled check-in `trig_011WiCSLYmQSYN7E4wtykDSg`.
