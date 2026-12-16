# Names the spec writers say other specs must agree with (for the second review round)

## From the writer of TLFE, TLFF, TLFG
- TKNW's spec has no `crawlSite`: case 2 (merged without it) is likely; Q39.206 writes all three cases.
- Wayback and crt.sh: TLFE owns `archive_history` and `new_subdomain`; TLFG's signal rules use them.
- leadrank's review, social and event off-site sources are left out; one tool per remaining source.
- Person finder (people.py) ported by TLFE to `people/find.ts`, reused by TLFG.
- TLFF adds optional `optimisticRevenue` if TLFK lacks it; cutoff = `counts.queueCutoffMinor` of the plan's last finished run (TLFR's report).
- TLFE adds `packages/leadfinder/data/fact-tools.json` (built-in facts to tools).
- An unknown fact has no row. Site key `{ host, digestVersion, maxPages }`, maxPages 5/15/30/60; rendered digest 'rendered-1'.
- Reader cache 28 days (not 365). Lookup key leaves out the tool's `output` and `category`.
- TLFR must offer: a way to add facts, signals and reachability to `ScoringInput` and the filter environment; `peopleOf` stub replaced by TLFG; the R23 contact choice where TLFR writes phone and email; `counts.queueCutoffMinor`.
- TLFB: a claim on a blocked key answers `busy`.
- TLFK: `optimistic` / `optimisticRevenue`.
- TLFQ: the purge takes extra parts; lf3.mjs and lf4.mjs gain `--stage 2`.
- TLFP: `leadfinder_model_calls` purpose `reader`, `setMockObjects`.
- TLFA: tool entries index, renames.ts, page-kinds/fingerprints/roles/signals data.
- TLFE creates `runner/gate.ts` placeholder (TLFF replaces), `sources/tool-kinds/index.ts` (TLFF appends).
- Catalog keys `leadfinder.sources.tool.<id>`, `leadfinder.runner.step.*`.

## From the writer of TLFR, TLFQ
- Sweep and purge jobs use feature `core`, not `leadfinder.core` (scheduler skips tenants without the feature).
- Snapshots: grant SELECT, INSERT, DELETE, no UPDATE; two added indexes on (tenant_id, business_id) for leadfinder_leads and leadfinder_reviews.
- KLF4b uses tools/rehearse/load.mjs (design says tools/kpi/k4.mjs); rule = 1.1x ratio plus K4's own target.
- Run lease 45 s; a slice finding its own seq under a live lease returns `again`. Intermediate writes commitChange; ctx.commit only for the final state.
- TLFR adds acceptPlanVersion (store/accept.ts) and runUsage (budget/run-usage.ts) only if TLFD or TLFB did not.
- TLFR switches the steps-menu stand-in in TLFS and TLFP code to stepKinds().
- Runner clock runnerClock / setRunnerClock (runner/clock.ts, APP_ENV=test only) passed as { now } to reserve, settle, monthUsage. KLF6 runs part: fake Apify at speed 4 (300 s limit).
- K2 one file per track (part-39-tlfr.test.ts). TLFQ has an independent review of purge and measure methods.
- Names: defineRunnerStep, RunnerStep, stepKinds(), cursor { step, after, state }, addFactProvider (runner/facts-hook.ts), startRun, failRun, RunCounts, definePurgeEntry, onBusinessesPurged (runner/purge/), makeWorld, WORLD_PARTS (tools/kpi/lf-world.mjs), LF_FAKES (tools/kpi/lf-worker.ts), readings KLF3/KLF4a/KLF4b/KLF6-runs, isolation files leadfinder-<track>.
- MISMATCH: TLFE expects `factsOf` in runner/facts.ts; TLFR takes facts as a provider through addFactProvider.
- MISMATCH: TLFP appends one shared part-39.test.ts for K2; TLFR and TLFB use one K2 file per track.

## From the writer of TLFP, TLFL, TLFT
- TLFP: queue expiry is 30 s for every job; a job time limit needs a per-job `expireInSeconds` (limit/1000 + 10); touches queue.ts, dispatch, schedules, run.ts (not listed in the design). Limit used: option, else job's own, else RUN_LIMIT_MS.
- TLFP: a lease still held for the same seq reschedules with `again` (no sweep job); `command_id` and unique index "one running attempt per plan"; event `leadfinder.plan.call`; request text not stored; model call capped at 32,000 output tokens and 270 s; a new plan version becomes active (`activateVersion` added if absent); steps menu from `stepKinds()` in runner/index.ts, fallback until TLFR; lf2 scripted waits 1 s.
- TLFL: CRM `deal` has no reference to `lead`: deal events are history only. `hours` not written. One verdict per test-group pair, metric in `counts.metric`. `sourceAccuracy` keyed by origin id, prior 0.8. Channel `crm` reserved for the daily reader. Citations not ported. Index (tenant_id, record_id, record_version). Seam for TLFT: `NUMBERS_EXTRAS: NumbersExtra[]` in learning/extras.ts, `levelsOf`, `brier`, `logLoss`, `ece`.
- TLFT: `stageModels` keyed by stage only (`reached | meeting | close`), each entry holds every offer's features as `offer:<id>|...`; retrained on Mondays or on `leadfinder.numbers.due`; promotion verdict to the job log.
- Isolation files `isolation-inputs/` and `isolation-jobs/leadfinder-<track id lower case>.ts`.
- K2: permission rows appended to ONE shared `packages/permissions/test/matrix/part-39.test.ts` (TLFR/TLFB say one file per track: MISMATCH).
- Written differences appended to `packages/leadfinder/test/parity/differences.json`.
- Workflow error code `leadfinder_refused` shared with TLFR.
- TLFR must offer: `stepKinds()` in runner/index.ts; `leadOf(db, recordId)` -> `{ planId, businessId } | null`; `suppress` accepts `{ businessId }`; snapshot `features` hold the `ScoringInput` with `origins` and `source`.
- TLFK: exports its level-key function and seeded generator, and `stageParts` (TLFT adds it if absent).
- TLFA: priors carry `minNForModel`. TLFD: `savePlanVersion` plus making the new version active. TLFP: `PlannerEvidence` in planner/prompt.ts.
- `ai` 7.1.1 object-output export left for the builder to read (node_modules not installed).

## From the writer of TLFB, TLFS, TLFM
- TO CHECK against CLAUDE.md ("Ids come from newId()"): TLFB makes ids in SQL with `gen_random_uuid()`.
- TLFB: lost vendor start found through marker `vendor_ref='starting@<ISO>'` via `_started` (helpers `startingRef`, `parseAdoptRef`). A blocked site row answers `busy`.
- TLFS: `leadfinder_searches` gets an extra column `work jsonb` (<= 4 KiB). Retries after an Apify FAILED run reserve again under purpose key `search:<plan>:<keyHash>#<attempt>`; failed runs charged at real cost.
- TLFB: `reserve` reads the month cap itself through `capsOf`; null run ceiling = no ceiling; each ledger write sends a `leadfinder.budget.*` event; `settle` takes optional `meters`.
- TLFS: `advanceSearch` returns `{ state, wait?, items?, chunk?, stop? }`; stop in no_cap, month_cap, run_cap, step_cap, overrun, vendor_credit, vendor_auth.
- TLFS: records entry `records_leads` on type `lead` only, through the binding. Until TLFI's `normalizeEmail` is merged, stripping removes every email.
- TLFB names: `runUsage(db, runId)`, `monthUsage`, `sharedStarted`, `getShared`, `blockShared`, `purgeShared`, `StaleClaimError`, `SHARED_LEASE_S`, `sharedObjects(kind)` with put/get/removeGeneration, `apify()`, `ApifyError` (retry, start_unknown, invalid, auth, out_of_credit, account_limit, not_found, too_large), `createFakeApify`, `kpi:lf6 --part ledger|runs --gate`.
- TLFS names: `recordPicks`, `searchesOf`, `markChunkRead(tx, {planId, keyHash, chunk, results, newResults, last})` (TLFR calls it inside its intake commit), `abortSearch`, `stripForShare`, `searchKeyHash`, `estimateMinor`, `apifyRunOptions`, `sourceCtx`, refusal `source_not_configured`; `menus.get` entries carry `configured`.
- Shared files: one isolation-inputs file and one K2 matrix file per track (`leadfinder-<track>.ts`, `part-39-<track>.test.ts`). Contract keys nest under `leadfinder` (`budget`, `menus`). TLFS creates `runner/steps/index.ts` as an empty registry if TLFR has not.
- To match TLFA: `mapItem`, fixture folder `packages/leadfinder/test/fixtures/entries/`. TLFM keeps leadrank's entry ids (`apify_*`, `lead_registry_fr`, `lead_procurement_ted`); code adapters `registry_fr`, `ted`.
- TLFM has no separate independent-review step (two adapter steps carry independent gate reviews). Europages not built.

## From the writer of TLFC, TLFD, TLFX
- TLFC: `lead.status` is NOT `required` (the inbox creates leads without it); every part-39 writer sets `new` itself. (Design section 11's ask to TINB4 says required: must be corrected.) Test file `packages/config/test/templates/crm-lead-fields.test.ts`. Added `publishedSchemaVersion(tenantId)`. Isolation world moves onto the test template in TLFC. Helper's `settings` option added by TLFD.
- TLFC names: `LEADFINDER_TEST_TEMPLATE` (id `0190f200-0000-7000-8000-000000039901`), `leadfinderTestPin()`, `crmTenant()`, `seedTemplateDoc(conn, actor, {id,key,name,doc})`, `TemplateBundle = { ops }`. Missing binding key: `CONFLICT leadfinder_not_included` with `data: { missing }`.
- TLFD: `savePlanVersion(db, planId, doc, writtenBy, attemptId?, opts?: { actor? })` does NOT call `validatePlan`; callers validate. Store checks shape, capacity share, retirement; returns the existing version for a repeated `attemptId`.
- TLFD: a saved version becomes the active version (TLFP needs no `activateVersion`). `acceptPlanVersion(tx: TenantWriteTx, planId, versionId)` runs inside the caller's `commitChange` (TLFR's spec passes `db`: MISMATCH). TLFD appends `stepKinds()` returning `['filter']` to `runner/index.ts` when absent.
- TLFD: settings table built even if TSET is merged. `settings.get` answers `{ version: 0, doc: null }` when none. Contract file `leadfinder-store.ts` exports `leadfinderStore`; the index entry spreads `plans: { ...leadfinderStore.plans }` so TLFP can add its two procedures. K1 and K2 files one per track. Migration `tenant/3910_leadfinder_store.sql`.
- TLFX: `planMove` must rewrite the old template id on every inheriting entry. An open draft holding a changed full override or hidden object of the old template refuses the move. Codes `same_template`, `not_superset`. A move is written as an upgrade (`upgrades.rollback` undoes it).
- TLFX: provisioning tests in `packages/server/test/signup`. Deviations entry D39.1 appended to `configuration.md`. Review report `autobuild/reports/TLFXS08.review.md`.
- TLFX names: folder `templates/crm-leadfinder/`, key `crm_leadfinder`, id `0190f200-0000-7000-8000-000000000002`. `tenants.moveTemplate` needs staff permission `upgrades.run`, same answer shape as `upgrades.apply`; appended to the procedure list in `gate.test.ts`.
- TO CHECK against CLAUDE.md ("Ids come from newId(); never build ids by hand"): the fixed template ids above (how do existing templates get theirs?).

## From the writer of TLFA, TLFI, TLFK
- Design wrong for the code: formula error `#NUM` does not exist; `EXP` and `LN` return `bad_number`; corpus, catalog and `docs/FORMULAS.md` lines needed.
- `no-crm-code` check would refuse the rename table in `src`: word pairs in `data/renames.json`. `NOT_A_COMPANY` becomes `NOT_A_BUSINESS`; page kind `contact` becomes `contact_page`.
- `samples/README.md` (design says `samples/README`).
- Catalog namespace `leadfinder` must be added to `NAMESPACES` and the i18n test by whichever of TLFA or TLFC merges first.
- `LeadrankParams` is written in TLFA (TLFD saves plans before TLFK exists); TLFK may only append optional members.
- Entries get an extra member `facts: Key[]`. `map` returns a lead with key hash of 64 zeros and item number 0; `mapItem(entry, item, keyHash, seq)` fills them in.
- Fixture rule enforced by the harness test (the loader reads no files).
- `validatePlan` takes the run ceiling as an optional 4th argument. New issue `offer_currency_mix` (all offers of a plan share one currency).
- TLFI adds `tldts` (three dependencies, not two).
- Planner rules 6 (second half), 7 and 8's exploratory segment are left to TLFP.
- NEEDS: TLFK really needs TLFI (`shareBucket`, `inShare`, the `tools/kpi/lf1.mjs` frame); TLFKS10 and TLFKS14 wait for TLFI. Add TLFI to TLFK's needs (design section 11 and tracks list).
- TLFA names: `menus(steps)` takes step-kind names or `StepKindDef`s, looked up in `data/step-kinds.json`; types `PlanInputs`, `PlanIssue {path, code, params?}`, `MEMBER_WRITERS`, `PRIOR_QUANTITIES`, `MODEL_OUTPUTS`, `SearchQuery`, `ToolQuery`, `BusinessView`; new listing fact `gmaps_permanently_closed`; `differences.json` shape `{family, case, field, leadrank, ours, reason}`.
- TLFI names: business key values registry `<country>:<scheme>:<value>`, name_city `<country>:<cityKey>:<nameStd>`; `matchBusiness` adds optional `score`, `candidates`, `conflicts`, `groupWith`, rules `place|registry|domain|phone|name_city|none`; exclusion entry kinds `business|place|registry|domain|phone|name|email`; lists `dnc|competitor|opt_out|customer|open_deal|existing_lead`; `EXISTING_LEAD` right after `OPEN_DEAL`; filter audit `inShare(randomShare, identityKey, 'filter_audit', salt)`; KLF1 readings `KLF1.<family>` (`.db` with `--db`); a family file exports `family`, `run`, optional `runDb`.
- TLFK names: `groupOf`, `capacityOf`, `reachabilityOf`, `SignalHit {offerId, signalId, status, evidenceDate}`, `ScoredLead`, `Capacity`; `Routing.cutoffRankValue` is what TLFR stores as `counts.queueCutoffMinor`; `optimisticRevenue(prepared, input, cutoffMinor?)` offered by TLFK (TLFF need not add it); a business already queued by another plan is refused with `other_plan_active`.
- Catalog keys: `leadfinder.fact.<key>`, `leadfinder.sources.source|tool.<id>`, `leadfinder.runner.step.<kind>`, `leadfinder.plan.issue.<code>`, `leadfinder.exclusion.<code>`, `leadfinder.model.reason.<code>`.
