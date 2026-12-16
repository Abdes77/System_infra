# Spec of track TLFR: Lead finding: runner

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15), stage 1. Design:
`docs/design/part-39.md` (R1, R2, R3, R12, R13, R14, R17, R18, R19, R20, R21, R22, R23; 3.2 row
TLFR, 3.3, 3.4; 4.1, 4.2, 4.3, 4.7, 4.8, 4.11 (score model kind, identity, search planning, runner),
4.12; 5 cases 1, 2, 10 and the K2 matrix; "Tracks" TLFR; "Measures" KLF1 `--db` and KLF2's runner
half; "Screens for later" 4 to 7). Where this spec names a shape without writing it out, the shape
is in that design. Step ids `TLFRS01` to `TLFRS24`. Migration: tenant
`packages/db/migrations/tenant/3940_leadfinder_runner.sql` (block `3900`–`3999`). Branch
`claude/final-build-tlfr`. Suggested priority 3.

Needs, all merged first (the design's list; not the planner: a person-written plan runs):
- TLFA: the contracts of 4.1 to 4.4 (`packages/leadfinder/src/contracts/`), `validatePlan`,
  `menus(steps)`, `factEnv` and the synthetic `RecordTypeDef`, the fact catalog
  `packages/leadfinder/data/facts.json`, the entry `apify_google_maps`, the rename table.
- TLFI: `normalizeName`, `normalizeDomain`, `normalizePhone`, `normalizeEmail`, `identityKey`,
  `matchBusiness`, `keysOf`, `businessKeyRows`, `exclusionDecision`, `evaluateFilters`,
  `shareBucket` (`@erp/leadfinder/identity` and the package root); the KLF1 frame
  `tools/kpi/lf1.mjs` with the families `matching` and `filters`.
- TLFK: `modelKinds` (`leadrank`, `formula`) with `prepare`, `score`, `route`; `groupOf`,
  `reachabilityOf`, `capacityOf`, the types `ScoredLead`, `Capacity` and `Routing`; the reason texts
  `leadfinder.model.reason.<code>`; the KLF1 family `scoring`.
- TLFC (through TLFD and TLFB): the feature key `leadfinder.core`, the six folders under
  `packages/server/src/leadfinder/` with their `index.ts` and the `leadfinder-folders` rule,
  `resolveBinding` (`store/binding.ts`) with the CRM map, `leadfinder_not_included`, the CRM fields
  of 3.4 and the bundle, the helper `leadfinderTenant(opts?)`
  (`packages/server/test/leadfinder/helpers.ts`), the steps-menu stand-in `export function
  stepKinds(): string[] { return ['filter']; }` in `runner/index.ts`.
- TLFD: `savePlanVersion`, `planVersion`, `activePlanVersion`, `latestNumbers`, `settingsVersion`,
  `acceptPlanVersion(tx, planId, versionId)` (`store/index.ts`), the tables of 3.2 row TLFD,
  `leadfinder.plans.*`, `leadfinder.settings.*`.
- TLFB: `reserve`, `markStarted`, `settle`, `release`, `capsOf`, `monthUsage`, `runUsage(db, runId)`
  (`budget/index.ts`; `reserve`, `settle` and `monthUsage` take `opts?: { now?: Date }`, honoured
  only under `APP_ENV=test`), the usage meters, the fake Apify with its delays and billing modes.
- TLFS: `planSearches` (pure), `advanceSearch(db, ctx, search)` (its `ctx` with `store: RecordStore`
  and `now?: () => Date`), the search ledger `tenant.leadfinder_searches` with `recordPicks(tx, …)`
  and `markChunkRead(tx, …)`, the adapter registry, the `records` kind, `leadfinder.menus.get`.

Port source (builder rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. The first step attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`, access
`read`), clones it outside the repository and checks out that commit; if that fails the step closes
as blocked with the line of design section 8 for `docs/HUMAN_TODO.md` ("attach `Abdes77/leadrank`
(read) to the chain's sessions"). Files the track needs: `leadrank/steps/s02_intake.py` (raw rows,
claims, merges, review items), `leadrank/steps/s03_exclusions.py` (the guard's inputs and its
writes), `leadrank/steps/s11_scoring.py` (routing and its writes, snapshots),
`leadrank/pipeline/runner.py` (the order of the spine and the middle steps), `leadrank/review.py`
(review items, dedupe key), `spec/00-overview.md`, `spec/04-11-blocks-pipeline.md`.

Words: a *run* carries out one plan version with one numbers version and one settings version. A
*slice* is one run of the job `leadfinder.run`, at most 20 seconds, started by one event. The *seq*
is the run's slice number; the *lease* says which slice holds the run now. A *phase* is one part of
a run (4.8); the *cursor* is where the phase stands. The *principal* is whose rights the run reads
and writes the CRM with. A *business* is one real company found by any search; a *raw row* records
one item a search returned; a *lead row* is one business's decision for one plan. *Exclusion keys*
are the run's copy of the CRM's keys. A *review item* is a doubt the run writes down and carries on.
A *group* is a lead's test group (`queue`, `random`, `audit`, `pilot`).

## Where the track starts

On `main` today (checked):
- `packages/jobs/src/registry.ts`: `defineJob({ name, queue, feature, handler })`, `onEvent`,
  `defineSchedule` (60 s or more); `JobContext` has `db`, `actor`, `event`, `attempt`,
  `lastAttempt`, `signal`, `idempotencyKey` and `commit`; a handler returns nothing or `{ again: {
  afterSeconds } }`. `packages/jobs/src/run.ts`: a handler gets 20 s (`RUN_LIMIT_MS`); a job whose
  feature the tenant lacks is skipped and its event marked done; `ctx.commit` records "done" for the
  event in the change's transaction. `schedules.ts` queues a scheduled job only for tenants that
  have its feature. `runJobsUntilIdle` of `@erp/jobs/testing` does not wait for delayed jobs.
- `packages/db/src/write-path.ts`: `commitChange` refuses a change that returns no event.
  `packages/db/src/command-log.ts`: `claimCommand`, `completeCommand` (a repeated `commandId` is
  answered as the first).
- `packages/records/src/contract.ts`: `RecordStore.list`, `get`, `getMany` (the re-check of §5),
  `create(typeId, { id?, values, commandId? })`, `update(typeId, id, { expectedVersion, values,
  commandId? })`, `history`; `ConflictError`, `NotFoundError`; `TypePolicy` with `create`, `hidden`
  and `readonly`.
- `packages/server/src/workflows/principal.ts`: `principalOf(db, { kind, userId, roleId },
  requestId)` builds a user's or a role's record store, or throws `RunFailure('principal_gone')` or
  `RunFailure('role_gone')`. No system store is needed.
- Step types: `Step` in `packages/workflow/src/types.ts`, the fixed lists in
  `packages/workflow/src/steps/index.ts`, the corpus `packages/workflow/test/corpus/`, runners in
  `packages/server/src/workflows/steps/` with `StepOutcome` (`done`, `wait`, `hold`, `fail`),
  `WRITING_STEP_TYPES`, the codes `RUN_ERROR_CODES` (`packages/server/src/workflows/codes.ts`).
- K1 loads `packages/server/test/isolation-inputs/*.ts` and `isolation-jobs/*.ts` by glob; K2 runs
  every `packages/permissions/test/matrix/*.test.ts`.
- `packages/db/migrations/tenant/3606_inbox_leads.sql` is the model of a key table
  (`inbox_identity_keys`) and `packages/server/src/inbox/ingest.ts` of ids and command ids stored
  before a record is created.

When the needs are merged: everything listed under "Needs", the tables of TLFB, TLFD and TLFS;
`runner/index.ts` holds TLFC's stand-in `stepKinds()` (`['filter']`), which TLFD, TLFS and TLFP
read. Not there: any run table, any runner code, the step type `leadfinderRun`, a steps registry
(`runner/steps/`).

## Requirements

- **Q39.147 Port source and tables.** The first step attaches the port source as above. Migration
  `3940_leadfinder_runner.sql` creates the nine tables of design 3.2 row TLFR with exactly those
  columns: ids `uuid`, times `timestamptz` (`created_at`, `updated_at` not null, default `now()`),
  money `bigint`, every column not null unless the design marks it `null` or gives a default.
  Checks: the design's value lists; `leadfinder_runs.state` in the nine states of Q39.148, `phase`
  in the eight phases; `octet_length(cursor::text) <= 262144`, `octet_length(listing::text) <=
  8192`. Indexes: the design's, plus `leadfinder_leads (tenant_id, business_id)` and
  `leadfinder_reviews (tenant_id, business_id)` (the purge and "one queue per business" read by
  business). Each table `tenant_fn.protect`, a Drizzle description in
  `packages/db/src/schema/tenant.ts`, a row factory in `packages/db/test/tenant-rows.ts`, an entry
  in `TENANT_TABLES`: `leadfinder_runs` and `leadfinder_suppressions` `keep`, the other seven
  `restore`. Lines in `packages/db/test/client-role.extras.json`: `SELECT, INSERT, DELETE on
  tenant.leadfinder_snapshots` (never updated; only the purge deletes) and `SELECT, INSERT, UPDATE,
  DELETE` on the other eight.
- **Q39.148 Run row and states.** `packages/server/src/leadfinder/runner/runs.ts` owns the run row.
  States and moves are the table of design 4.8: `queued`, `running`, `waiting_budget`,
  `waiting_vendor`, `held`, `stopping` (active) and `stopped`, `done`, `failed` (final); phases in
  order `check`, `exclusions`, `sourcing`, `steps`, `scoring`, `recording`, `report`, `cleanup`.
  `error_code` is one of `binding_stale`, `no_settings`, `invalid_plan`, `principal_gone`,
  `forbidden_create`, `feature_off`, `stalled`, `failed_attempts`. `counts` is `RunCounts` (exported
  from `runner/index.ts`): `{ raw, invalid, unclaimed, businessesNew, businessesMerged, reviews,
  excluded: Record<reason, number>, passed, scored, groups: Record<group | 'none', number>,
  recordsCreated, recordsUpdated, searches: { started, reused, free, failed }, budgetReached?: true,
  paidStopped?: 'no_cap' | 'month_cap' | 'run_cap' | 'step_cap' | 'overrun' | 'vendor_credit',
  held?: { reason: 'filters_reject_share', share }, filterCheck: 'pending' | 'done' | 'skipped',
  pass: number, asOf: string, queueCutoffMinor?: number }`. One active run per plan is the unique
  partial index; a second start answers `CONFLICT run_active`. `finished_at` is set with a final
  state.
- **Q39.149 Slices that never hang and never run twice (R20).** Each slice is started by the event
  `leadfinder.run.next` `{ runId, seq, notBefore }`, written with `availableAt` = `notBefore`; both
  come from the real clock (`Date.now()` plus the wait), never from `runnerClock()`. A slice first
  returns `{ again: { afterSeconds } }` when `notBefore` is in the future. It then takes the lease
  in one `commitChange` (event `leadfinder.run.slice`): `update … set lease_until = now() + interval
  '45 seconds' where id = $runId and seq = $seq and (lease_until is null or lease_until < now()) and
  state in (<active states>)`. No row and a different `seq` or a final state: the slice ends
  quietly. Same `seq` with a live lease: it returns `again` after the lease's remaining seconds plus
  1, so a killed slice's successor continues within a minute and a doubled chain ends at its next
  try. The slice's last commit raises `seq` by one, clears the lease, writes the cursor, counts and
  state, and writes the next `leadfinder.run.next` in the same transaction; the update is
  conditional on the slice's `seq` and keeps `stopping` if a stop arrived meanwhile. A delivery
  repeated or doubled at any moment changes nothing (test: every event of a run delivered twice, and
  two slices of one `seq` started together).
- **Q39.150 Job `leadfinder.run`.** `runner/job.ts`: `defineJob({ name: 'leadfinder.run', queue:
  'bulk', feature: 'leadfinder.core' })`, `onEvent('leadfinder.run.next', job)`, registered by
  `registerLeadfinderRunnerJobs()` with one line in `packages/server/src/jobs/index.ts` (TLFQ
  later appends the purge job `leadfinder.purge` inside that function). The handler
  is a thin wrapper of `runSlice(db, { runId, seq }, deps)` (`runner/slice.ts`), whose `deps` give
  the clock, the deadline and the signal, so tests drive slices directly with a fake clock.
  `runnerClock()` of `runner/clock.ts` (real time; `setRunnerClock(fn)` replaces it only when
  `APP_ENV` is `test`, for tests and TLFQ's measure workers) is used only for months: `{ now:
  runnerClock() }` to `reserve`, `settle` and `monthUsage`, `now: runnerClock` in the `ctx` of
  `advanceSearch`, and the month of `resume_at` (Q39.168). A slice works on one phase until its
  budget (design 4.8: one slice for `check`, 5,000 records for `exclusions`, 2,000 items for
  `sourcing`, 18 s and 32 businesses at once for `steps`, 2,000 businesses for `scoring`, 200
  records for `recording`) or 15 s of work, watching `ctx.signal`. Intermediate writes are
  `commitChange(ctx.db, …)`, each with an event (`leadfinder.run.progress` `{ runId, seq, phase }`
  when no other); only the slice that puts the run in a final state uses `ctx.commit` (reuse map D6
  trap). Audit action `leadfinder.run.<phase>`, object `{ kind: 'leadfinder_run', id: runId }`,
  request id `lf:<runId>:<seq>`.
- **Q39.151 Failing a run settles its money.** `failRun(db, run, code)` first settles or releases
  each reservation of the run through TLFB (each call repeat-safe and its own commit): it releases
  every reservation that is not started and settles every started one, at the real cost when the
  vendor's cost was read, else at its estimate (an upper bound, so no cap is passed; a started
  reservation is never released). Then, in one `commitChange`, it sets each search row of the run in
  `pending` or `running` to `failed` (error `run_failed`), leaves `reading` rows `reading` (the next
  run continues them), and sets the run `failed` with the code and `finished_at`; it deletes
  nothing. A crash in between leaves the run active, and the next slice or the sweep repeats
  `failRun`. Paths: the job's last attempt throws (`ctx.lastAttempt`: `failed_attempts`, the error
  is not rethrown); the principal no longer resolves (`principal_gone`, also for `role_gone`); the
  binding no longer resolves (`binding_stale`); the plan version fails `validatePlan`
  (`invalid_plan`); no settings (`no_settings`); the principal may not create `lead`
  (`forbidden_create`). Before the commit the slice asks TLFS to abort the vendor runs the run
  started (best effort). Each path writes `leadfinder.run.finished`. Test per path: no reservation
  of the run is left `reserved`, no search row of the run is left `pending` or `running`, and a
  crash between the money and the final commit is repaired by the next slice.
- **Q39.152 The sweep.** `runner/sweep.ts`: job `leadfinder.sweep` (queue `automation`, feature
  `core`), `defineSchedule` every 3,600 s. For its tenant it reads active runs by the index
  `(tenant_id, state, updated_at)` and: a run in `queued`, `running`, `waiting_vendor` or `stopping`
  with no slice for an hour past `coalesce(resume_at, updated_at)` gets one `leadfinder.run.next`
  for its current `seq` (`counts.resentAt` set, so once); the same run still stalled 24 hours after
  that fails `stalled`; a `waiting_budget` run past its `resume_at` gets its event; every active run
  of a tenant without `leadfinder.core` fails `feature_off`. `held` runs wait for a person and are
  left alone. Each failure goes through `failRun`. A test makes each case with rows and the clock.
- **Q39.153 The principal.** A run started by `leadfinder.runs.start` acts as the calling user; one
  started by the step type as the workflow run's principal. The row stores `principal` = `{ kind:
  'user' | 'role', userId, roleId }`, `trigger` and `workflow_run_id`. Every slice builds it again
  with `principalOf(db, principal, 'lf:<runId>:<seq>')`; the store it returns is the only way the
  run reads and writes records. No `systemPolicy()` store and no change to
  `system-importers.allow.json`.
- **Q39.154 Presence and the binding per slice.** Every procedure of this track, the step type and
  the first slice refuse with `CONFLICT leadfinder_not_included` (procedures and step:
  `resolveBinding` gives `{ missing }`). `check` stores `binding` and `config_version` on the row.
  Every later slice compares the published configuration's version: unchanged, it uses the stored
  ids; changed, it resolves again and, when that works, stores the new ids and goes on; when it does
  not, the run fails `binding_stale`.
- **Q39.155 Phase `check`.** One slice: binding (Q39.154); the plan version (the row's
  `plan_version_id`) loaded with `planVersion` and checked again with `validatePlan(doc,
  menus(stepKinds()), settings)` (a failure: `invalid_plan`, with the first issue's path in
  `counts`); the settings with `settingsVersion` (none: `no_settings`), the version recorded;
  `latestNumbers(db, planId)` recorded (`null` when none); `run_ceiling_minor` = the smaller of
  `capsOf(limits).runCapMinor` and the plan's `budget.runCapMinor`; the principal's `TypePolicy` for
  `lead` (`create.allow` false: `forbidden_create`); the first part of the filter safety check
  (Q39.156); when `sourcing.maxUnworkedLeads` is set, the count of the plan's recorded leads (at
  most the 5,000 newest by `updated_at`) whose record `status` is `new`, read with `getMany` in
  pages of 500, kept in the cursor. Then phase `exclusions`.
- **Q39.156 The filter safety check (R3).** At `check`, when the plan has at least 100 raw rows of
  the last 30 days (at most the 10,000 newest read), the plan version's `pre` filters are evaluated
  on their businesses' listing facts; otherwise the check runs once the first search of the run has
  been read and taken in. The share is the businesses rejected with `PLAN_FILTER` over those that
  passed the built-in rules (0 when none passed). A share above 0.9 puts the run in `held` with
  `counts.held`, after every search it started is read and taken in; no event is written. Until the
  check is `done`, `planSearches` gets at most one paid pick and no paid step runs. A version in the
  plan's `accepted_version_ids` is not held (`filterCheck: 'skipped'`). `leadfinder.runs.accept`
  calls `acceptPlanVersion(tx, planId, versionId)` (TLFD) inside the `commitChange` that writes the
  event that continues the run.
- **Q39.157 Phase `exclusions` (R22).** The run copies, with its principal's store, the keys of the
  CRM records the binding's CRM map names (customers, open deals, existing `lead` records) into
  `leadfinder_exclusion_keys` (`list` `customer`, `open_deal`, `existing_lead`; `type_id`,
  `record_id` of the record), at most 5,000 records per slice, paging each type with the store's
  cursor and applying the map's rules (the open `deal.stage` options, the `deal.company` reference)
  in memory. Key rows are made with TLFI's `keysOf` and `businessKeyRows` (the record's `country`
  field when the map names one, else each country of the plan's areas): `place`, `registry`,
  `domain`, `phone`, `name_city` in TLFI's stored form. Records whose id is in the plan's own
  `leadfinder_leads` are not `existing_lead` (they are updated, not excluded). Records hidden from
  the principal give no key. The rows are deleted at `cleanup` (Q39.168).
- **Q39.158 Suppressions.** `runner/suppressions.ts`: the tenant's do-not-contact, competitor and
  opt-out entries in `leadfinder_suppressions`, keyed by the identity kinds `place`, `registry`,
  `domain`, `phone`, `name_city`, with values in the stored form of TLFI's `keysOf` and
  `businessKeyRows` (a value that does not normalise is `VALIDATION invalid_value`). `suppress(db,
  keys: { kind, value }[] | { businessId }, list)` (exported from `runner/index.ts` for learning's
  opt-outs) adds rows idempotently; with `businessId` the rows are that business's own key rows; an
  `opt_out` row is permanent: it cannot be removed or given an expiry. An entry with `plan_id`
  applies to that plan only; an expired entry applies to nothing.
- **Q39.159 Phase `sourcing`.** At its start: `SearchStat[]` for the plan from `leadfinder_searches`
  and one grouped query of `leadfinder_raw` and `leadfinder_leads` by key hash (passed businesses,
  mean `rank_value`); `remainingMinor` = the least of the run ceiling less the run's reserved and
  spent (`runUsage`), the month cap less `monthUsage`, and the step ceiling of `sourcing`
  (`floor(run ceiling × budget.sharesByStep.sourcing)` when given); `freeDone`, `paidDone` from the
  run's searches; then `planSearches` (pure, TLFS), whose picks are stored with `recordPicks(tx, {
  planId, runId, picks })` (TLFS) in the slice's `commitChange`. No new pick is made once
  `counts.raw` reaches `sourcing.maxResultsPerRun`; searches already started are read to their end,
  so a run exceeds it by at most one search's `resultLimit`. For each pick and each search of the
  run not yet `complete`, `failed` or `invalid`, `advanceSearch(db, ctx, search)` with `ctx` = `{
  tenantId, runId, planId, deadline, runCeilingMinor, stepCeilingMinor?, store, now }`, where
  `store` is the run principal's record store (Q39.153) and `now` is `runnerClock`; its items are
  taken in by Q39.160; its `wait` becomes the next event's `notBefore` (real clock; polls every 30
  s). A refused reservation stops paid work: `run_cap` and `step_cap` end paid sourcing with
  `counts.budgetReached`; `month_cap` and `no_cap` set `counts.paidStopped`; free picks go on. The
  out-of-credit answer TLFS reports puts the run in `waiting_vendor` with `resume_at` = now + 1
  hour, once every search it started is read. A run never waits, holds or stops while it holds a
  claim. Stop (`stopping`): TLFS aborts the run's started vendor runs, what was delivered is read
  and taken in, then, as in `failRun`, started reservations are settled at the real cost and the
  others released through TLFB (each its own commit), and one `commitChange` sets `stopped`. A
  `records` source (R5) is read by TLFS's `records` kind through `ctx.store` (the principal's store;
  TLFS never calls `principalOf`), never through the shared store, a claim or a reservation; its
  leads carry only `{ typeId, recordId }`.
- **Q39.160 Intake and identity.** `runner/intake.ts` takes in one chunk (at most 500 items) per
  `commitChange`: one `leadfinder_raw` row per item, unique `(plan_id, key_hash, seq)`, so a
  repeated chunk writes nothing twice; status `invalid` (the entry's `map` gave null or no name),
  `unclaimed` (its country is in no area of the plan; no business made), else `ok` with its
  business. The chunk's keys are looked up in one query per kind in `leadfinder_business_keys` (keys
  of each item made by `keysOf`, rows by `businessKeyRows`); same-city candidates by a range on the
  key `name_city` = TLFI's `nameCity` (`<country>:<cityKey>:<nameStd>`); `matchBusiness` decides
  `same` (the existing business, `last_seen_at` moved, its new keys inserted), `review` (a new
  business and a `leadfinder_reviews` row kind `identity_match`, dedupe key from the two identity
  keys) or `new` (`newId()`, `identity_key` = `identityKey(keys)`, its keys inserted). Merging sets
  `merged_into`; nothing is deleted. On every merge or new key, `identity_key` is recomputed from
  all of the business's keys (the least value within the strongest kind), so the order in which
  items arrive never changes it. A business's `listing` is that of its matched raw item with the
  least `(key_hash, seq)`, so the order in which searches finish never changes it. A business from a
  `records` source stores only its record reference and keys (`record_type_id`, `record_id` on the
  business and its keys), no name and no listing. The intake of a chunk calls `markChunkRead(tx, {
  planId, keyHash, chunk, results, newResults, last })` (TLFS) inside the same `commitChange` that
  takes the chunk's leads in, so a chunk is never counted read without its intake, nor taken in
  twice.
- **Q39.161 The guard.** `runner/guard.ts`: per business taken in, `exclusionDecision` (TLFI) with
  the run's exclusion keys, the suppressions, the settings' country packs, the listing facts and the
  lost cooldowns of every provider added with `addLostProvider(provider: (db, planId, businessIds)
  => Promise<{ businessId, closedAt, reason }[]>)` (`runner/facts-hook.ts`; none in stage 1, TLFL
  registers `lostOf`), then `evaluateFilters` with pass `pre`. An exclusion key whose `(type_id,
  record_id)` equals the business's own `record_type_id, record_id` is ignored for that business (a
  `records` source's own records are not excluded by themselves). `leadfinder_leads` gets one row
  per plan and business: `excluded` with `decision.exclusion` or `decision.filters` (reason code and
  rule), or `passed`; a `FILTER_AUDIT` lead is `passed` with `decision.audit = true`. Only a changed
  decision is written. `plan_version_id`, `numbers_version_id` and `last_run_id` are the run's.
- **Q39.162 The steps registry and step `filter` (R21).** `runner/steps/registry.ts` exports
  `defineRunnerStep(step: RunnerStep)` and `stepKinds(): string[]`. This track replaces TLFC's
  stand-in line in `runner/index.ts` with `export { defineRunnerStep, stepKinds } from
  './steps/registry.ts'` (the only edit of another track's line, named here) and creates
  `runner/steps/index.ts`, which imports one file per kind; TLFD, TLFS and TLFP read `stepKinds()`
  and change nothing. `RunnerStep = { kind: Key; concurrency: number /* at most 32 */; run(ctx:
  RunnerStepCtx, batch: BusinessRef[]): Promise<{ finished: string[] /* identity keys */;
  againSeconds?: number; state?: Json }> }`; `RunnerStepCtx` gives `db`, the run, the plan version
  and its step, the settings, the numbers version, the principal, the deadline, the signal and the
  step's own `state` kept in the cursor `{ step, after, state }`. The phase `steps` runs the plan's
  `pipeline.steps` in order over the `passed` businesses by identity key; `after` moves to the
  greatest key up to which every key is finished. After each step the filters with `pass` = its id
  run (`evaluateFilters`). `runner/facts-hook.ts` holds the runner's four hooks, exported from
  `runner/index.ts`, each used in order of registration: `addFactProvider(provider: (db,
  businessIds) => Promise<Record<string, Record<Key, FactValue>>>)` (facts over the listing's, for
  the filters and for `ScoringInput.facts`; TLFE registers `factsOf`); `addSignalProvider(provider:
  (db, businessIds) => Promise<Record<string, SignalHit[]>>)` (for `ScoringInput.signals`; TLFG);
  `addReachabilityProvider(provider: (db, businessIds) => Promise<Record<string, Record<offerId, {
  level, mobileRestricted }>>>)` (for `ScoringInput.reachability`; TLFG); `addLostProvider`
  (Q39.161; TLFL). Stage-2 steps keep their own state in the cursor's `state` (TLFE `{ crawls }`,
  TLFG `{ pending }`). Stage 1 registers kind `filter` (`runner/steps/filter.ts`: no work, every key
  finished).
- **Q39.163 Scoring (R4, R18, R19, R21).** `runner/scoring.ts`: the model kind of the plan's
  `score.model`, `prepare(params, plan, settings, numbers | null, { asOf })` once per slice (`asOf`
  = the numbers version's `asOf`, else the UTC date of the run's `created_at`, stored in
  `counts.asOf` at `check`), then `score` per `passed` business in identity-key order, 2,000 per
  slice. `ScoringInput`: `identityKey`; `facts` (Q39.162); `signals` from the signal providers (none
  in stage 1: `[]`); `reachability` for every offer `reachabilityOf({ phone: normalizePhone(listing
  phone) }, pack)` (TLFK; the business's country pack), replaced for an offer by a reachability
  provider's value when one gives it; `segment` = the first plan segment whose condition holds, else
  `other`; `group` = `audit` for a lead with `decision.audit`, else `groupOf(plan.testing,
  identityKey, plan.offers[0].id)` (TLFK). Then the filters with pass `post` (they may read
  `vars.<output>`). `score` and `rank_value` are written on the lead row. The plan's formula outputs
  are evaluated on top when the plan has them. `leadfinder_reasons` says "estimate" while the
  numbers version is absent or has fewer than `min_n` closed attempts. A test asserts that
  `scoring.ts`, `guard.ts` and `routing.ts` import nothing of `adapters/model`.
- **Q39.164 Routing.** After the last scoring slice, `route(prepared, scored, capacity)` (TLFK) over
  the run's scored leads: `scored` is `ScoredLead[]` with the members of TLFK Q39.85 (`identityKey`,
  `parentGroup`, `languages`, `segment`, `group`, `result`, `reachability`, `excluded`); `capacity`
  is `capacityOf(settings, plan, used)` (TLFK), with `used` the plan's hours already routed in the
  current period, `queuedElsewhere` the businesses other active plans hold in `queue` or `pilot` (by
  the index of Q39.147) and `pilotReached` from the numbers version (empty without one). The
  result's group is `leadfinder_leads.queue` (`queue`, `random`, `audit`, `pilot`, `none`); a lead
  with reachability `none` is never queued; with the plan's `routing.assignReps`, the result's
  `repUserId` is the `assignee`. `counts.queueCutoffMinor` = `Routing.cutoffRankValue`.
- **Q39.165 Snapshots.** One `leadfinder_snapshots` row per scored lead per run (insert on conflict
  do nothing): `identity_key`, `features` = the `ScoringInput` the score used (`identityKey`,
  `facts` with each value's origin, `signals`, `reachability`, `segment`, `group`) plus `source`
  (the source entry id of the business's first raw row); for a `records` business, copied values are
  replaced by presence booleans; `score`, `queue`. Never updated. `snapshotsSince(db, planId, since,
  cursor)` pages them by `(created_at, business_id)`; `profileOf(db, planId, days)` returns
  aggregates only, every cell of at least 5 businesses.
- **Q39.166 Recording.** `runner/recording.ts`, at most 200 leads per slice, one record per
  transaction: the lead row first gets `record_id` (`newId()`) and `command_id` (`newId()`) in a
  `commitChange`; then `principal.store.create(leadTypeId, { id, values, commandId })`; after
  `create` returns, one `commitChange` sets the lead `recorded` (event `leadfinder.run.progress`). A
  row in state `passed` with a `record_id` replays `create` with its stored ids; if the command log
  no longer holds the command (14 days) and the record exists, it continues as an update. Only
  `recorded` rows take the update path: `store.get` then `update(…, { expectedVersion, values,
  commandId })`; that path stores the new `command_id` together with `last_run_id` and
  `counts.pass`, and reuses it when those equal the current run's. A `ConflictError` is retried once
  with the current version. A `records` business whose record is of the `lead` type is updated,
  never created. Fields the principal's policy hides or makes read-only are left out of `values`; a
  `ForbiddenError` on create fails the run `forbidden_create`. Every `passed` lead is recorded,
  whatever its group. `leadOf(db, recordId): Promise<{ planId, businessId } | null>` and
  `peopleOf(db, recordId)` (empty until TLFG) answer only for a record id the caller got from the
  record store in the same request or job (written in their header; the callers in this track do
  so).
- **Q39.167 Record values (3.4, R23).** `name`, `website`, `city`, `country` (alpha-2), `phone` (the
  listing's switchboard phone), `email` (the listing's role address), `leadfinder_score`
  (`rank_value` in minor units), `leadfinder_reasons` (the reasons in the catalog's words, in the
  tenant's default language, `en` when the catalog lacks it; TLFK's texts
  `leadfinder.model.reason.<code>`, no second copy), `leadfinder_source` (the source entry id of the
  business's first raw row), `leadfinder_plan` (`<plan name> v<version>`), `leadfinder_queue`,
  `leadfinder_found_at` (`first_seen_at`); `assignee` when routed to a rep; `status` = `new` on
  create, never on update. A field the binding lacks is never written.
- **Q39.168 Report, cleanup, end.** `report` writes `counts` (Q39.148). `cleanup` deletes the run's
  exclusion keys, 5,000 per slice; every pass ends with `cleanup`. Then `done` through `ctx.commit`
  with `leadfinder.run.finished` `{ runId, state, counts }`. When `counts.paidStopped` is
  `month_cap` and the plan still had paid picks, the run goes to `waiting_budget` instead, with
  `resume_at` = the first instant of the next UTC month of `runnerClock()`, phase `exclusions` (the
  CRM keys are copied afresh; `check` is not repeated), `counts.pass` + 1, and its event's
  `notBefore` = `Date.now() + (resume_at − runnerClock())`; the next pass repeats the later phases
  over the run's businesses (every write of Q39.160 to Q39.167 is idempotent). A test in
  `run.test.ts`: a customer that first appears in pass 2 is excluded.
- **Q39.169 Same plan, same data, same scores (R13).** Every order is by identity key; every random
  choice is `shareBucket` or the model kind's seed, all from content; no `Date.now()` in scoring or
  routing (`asOf`). A test runs one plan on the same items in two fresh tenants with items delivered
  in two different orders and compares `score` and `queue` by identity key: equal bytes.
- **Q39.170 Procedures `leadfinder.runs.*`.** Contract
  `packages/api-contract/src/contract/leadfinder-runner.ts` (exported as `leadfinderRunner`, merged
  under the `leadfinder` key of the contract as the merged group already is), handlers
  `packages/server/src/procedures/leadfinder-runner.ts`; each `scope: 'tenant'`, `grant:
  'customize'`, feature `leadfinder.core`. `runs.start` (`spend`): `{ planId, versionId?, commandId
  }` → `{ runId }`; the version defaults to the plan's active one; a plan not `active` is `CONFLICT
  plan_not_active`; the run row (`queued`, `seq` 0) and its first event are written in one
  `commitChange` that claims the command (`claimCommand`), so the same `commandId` answers the same
  run; another active run: `CONFLICT run_active`. The start is `startRun(db, input, principal)`
  (`runner/start.ts`), which the step type calls too. `runs.get` (`read`): `{ runId }` → `{ id,
  planId, planVersionId, numbersVersionId, settingsVersion, state, phase, counts, errorCode,
  resumeAt, createdAt, finishedAt, reservedMinor, spentMinor, currency }`; `runs.list` (`read`): `{
  planId?, cursor? }` → `{ runs: [same], next }`, 50 a page, newest first. Reserved and spent come
  from `runUsage(db, runId)` (TLFB). `runs.stop` (`change`): `{ runId }` → `{ state }`; an active
  run becomes `stopping` and, unless a slice chain is alive (`queued`, `running`), gets an event; a
  final run is `CONFLICT run_finished`. `runs.accept` (`change`): `{ runId }` → `{ state }`; only
  `held`, else `CONFLICT run_not_held`. Another tenant's id is `NOT_FOUND`.
- **Q39.171 Procedures for leads, suppressions, reviews.** Same file pair, grant and feature.
  `leads.list` (`read`): `{ planId, state?, cursor?, limit? ≤ 100 }` → `{ leads: [{ businessId,
  name, state, decision, rankValue, recordId? }], next }`; for a business with a record the name
  comes from `store.getMany` of the caller and a row the store does not return is left out.
  `suppressions.list` (`read`): `{ list?, cursor?, limit? ≤ 100 }` → `{ entries: [{ kind, value,
  list, planId, expiresAt, note, createdAt }], next }`; `.add` (`change`): `{ kind, value, list,
  planId?, expiresAt?, note? }` → `{ kind, value, list }`; `.remove` (`change`): `{ kind, value,
  list }` → `{}`, an `opt_out` entry `CONFLICT suppression_locked`. `reviews.list` (`read`): `{
  state?, cursor?, limit? ≤ 100 }` → `{ items: [{ id, kind, businessId, detail, state, createdAt }],
  next }`; `.resolve` (`change`): `{ id, resolution: 'same' | 'different' | 'dismissed' }` → `{
  state }`; `same` on an `identity_match` merges the newer business into the older (`merged_into`),
  never deleting.
- **Q39.172 Step type `leadfinderRun`.** `{ type: 'leadfinderRun', plan: Formula, wait?: boolean }`
  in `Step` (`packages/workflow/src/types.ts`), `packages/workflow/src/steps/leadfinderRun.ts`
  (schema, `defineStepType`, the formula `plan` with purpose `value` and type `text`, feature
  `leadfinder.core`), both lists of `steps/index.ts`, a sample in `test/schema.test.ts` and
  `test/gen.ts`, corpus `step-leadfinderrun.valid.json` and `step-leadfinderrun.bad-plan.json`.
  Runner `packages/server/src/workflows/steps/leadfinderRun.ts`: `startRun` with the workflow run's
  principal and `commandId` = the step run's command id; without `wait` it is `done` with output `{
  runId, state, counts }`; with `wait` it answers `wait` five minutes at a time until the run is
  final, then `done`. A refusal fails the step with the refusal's reason as its code (as TLFP's
  `leadfinderPlan` does): `leadfinder_not_included`, `leadfinder_run_active`,
  `leadfinder_plan_not_active`, each in `RUN_ERROR_CODES` with its catalog text
  (`workflows.errors.`); `leadfinder_not_included` is TLFC's entry, used as it is (TLFP's step uses
  it too); this track adds only the other two. In `WRITING_STEP_TYPES`. A part in
  `docs/WORKFLOWS.md`.
- **Q39.173 KLF1 `--db` and KLF2's runner half.** `pnpm kpi:lf1 --family matching,filters,scoring
  --db` runs leadrank's samples through the runner's database path (intake, guard, scoring and
  routing in a test tenant) and compares the same decisions as the pure families. This track adds
  `runDb({ root })` to `tools/kpi/lf1/matching.mjs`, `lf1/filters.mjs` and `lf1/scoring.mjs`, with
  shared helpers in `tools/kpi/lf-db.mjs` (outside the families folder, so a plain `pnpm kpi:lf1`
  never loads it as a family); TLFI's frame `tools/kpi/lf1.mjs` is not changed. Target: at least 98
  % identical per family, every difference explained in
  `packages/leadfinder/test/parity/differences.json`. A test proves that a plan version that fails
  `validatePlan` never runs (`invalid_plan` at `check`, no search, no reservation).
- **Q39.174 Isolation (K1).** Cases in `packages/server/test/isolation/leadfinder-tlfr.test.ts`,
  inputs in `packages/server/test/isolation-inputs/leadfinder-tlfr.ts` (every procedure of Q39.170
  and Q39.171) and `packages/server/test/isolation-jobs/leadfinder-tlfr.ts` (`leadfinder.run`,
  `leadfinder.sweep`). Design 5 case 1 for run, business, review, plan and version ids; case 2 (a
  run of A reads no CRM key, suppression, search row, reservation or business of B or C, while B and
  C hold the same keys); case 10 (a tenant without the bundle: every procedure and the step refuse,
  nothing is written). A run whose principal is a user of A cannot be built for B.
- **Q39.175 Permissions (K2).** `packages/permissions/test/matrix/part-39-tlfr.test.ts`: a member
  without `customize` gets `FORBIDDEN` from every procedure of this track; a run whose principal
  lacks create on `lead` fails `forbidden_create` and creates nothing; a field hidden from the
  principal is never written and a read-only one never changed; a user principal reads only the CRM
  records it may read for exclusions.
- **Q39.176 No screen; recorded.** No page, block, hook or file under `e2e/`. The rows of "Screens
  for later" in `autobuild/UI_DEFERRED.md`; `THIRD_PARTY.md` rows ("the owner's own code", the
  leadrank URL and commit, what was derived) for every file derived from leadrank; catalog texts
  under `leadfinder.runner.` (step labels) in `en.json` and `ar-XB.json`; the reason texts are
  TLFK's (`leadfinder.model.reason.<code>`).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 9 tables, 11 procedures, 2 jobs covered; cases 1, 2, 10 | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 %, the cases of Q39.175 included | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3940` | `pnpm kpi:k4 --gate` |
| KJ1 to KJ3 | at target with the two new jobs registered | `pnpm kpi:jobs --gate` |
| KLF1 (database path) | at least 98 % identical per family, every difference explained | `pnpm kpi:lf1 --family matching,filters,scoring --db` |
| KLF2 (runner half) | a version that fails `validatePlan` never runs | `pnpm test packages/server/test/leadfinder/runner/check.test.ts` |
| Test time | at most 15 s added to `pnpm test` (per-file durations in the acceptance report) | `pnpm test packages/server/test/leadfinder/runner` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

KLF3, KLF4 and KLF6's runs part measure this track's code but are TLFQ's commands.

## What changes for people using the app

Nothing for a tenant without the composed template. With it and `leadfinder.core`, an administrator
starts, follows, stops and accepts runs through the API or a workflow step; a run writes the leads
that pass as `lead` records with their score, reasons, plan, group and source, which fire
`record.created` like any record. No screen changes.

## Frozen clauses changed

None. The snapshot grant and the other table grants go in `client-role.extras.json`; no system
store; new step codes are not a contract clause.

## Out of scope

The planner and its step type (TLFP). The stage-2 steps `crawl`, `facts`, `signals`, `contacts`, the
gate and the reader (TLFE, TLFF, TLFG). Lost cooldowns and outcomes (TLFL). The purge, the test
world and the long measures KLF3, KLF4, KLF6 (TLFQ). The search ledger and the vendor calls
themselves (TLFS, TLFB). Every screen.

## Decisions taken by default

- The lease lasts 45 s, and a slice that finds its own `seq` under a live lease returns `again`
  instead of ending: ending quietly there would leave a killed slice's run to the hourly sweep. A
  `seq` that moved, or a final state, still ends quietly (R20).
- Every slice's last commit is `commitChange` while the run goes on, and `ctx.commit` only for the
  final state, as the design's "must not forget" asks; each slice has its own event, so "done" is
  then recorded by the runner after the handler returns.
- `leadfinder.sweep` names the feature `core`, not `leadfinder.core`: the scheduler queues a job
  only for tenants with its feature and the runner skips a job whose feature is off, so a sweep
  under `leadfinder.core` could never fail the runs of a tenant whose feature was switched off (R20
  asks it to). It reads one index per tenant.
- `leadfinder_snapshots` gets `SELECT, INSERT, DELETE` (no `UPDATE`): the design calls it
  insert-only, but the purge (TLFQ) deletes snapshots older than 400 days.
- Two indexes beyond the design: `leadfinder_leads (tenant_id, business_id)` and `leadfinder_reviews
  (tenant_id, business_id)`, for the purge and for "no business queued by two plans"; the primary
  key of `leadfinder_leads` starts with `plan_id`.
- The runner steps interface (`defineRunnerStep`, `RunnerStep`, the cursor `{ step, after, state }`)
  and the hooks `addFactProvider`, `addSignalProvider`, `addReachabilityProvider` and
  `addLostProvider` are this track's, so stage-2 steps and learning (TLFE's `crawl` keeps `{ crawls
  }` in `state` and registers `factsOf`; TLFG registers signals and reachability; TLFL registers
  `lostOf`) add files and one registration line each, not changes.
- `role_gone` from `principalOf` fails the run `principal_gone`. A deleted workflow does not end a
  run it started: its principal is the workflow run's, which still resolves.
- `RunCounts`, `failRun` and `startRun` are named here; `acceptPlanVersion` is TLFD's and `runUsage`
  TLFB's.
- Out-of-credit (TLFS's answer, whatever its shape when merged) maps to `waiting_vendor`; the hourly
  Sentry error is TLFB's.
- Unworked leads for `maxUnworkedLeads` are counted over the plan's 5,000 newest recorded leads
  only, so `check` stays one slice.
- CRM types are paged in full each run and filtered in memory (the open `deal.stage` options are not
  an indexed filter); a tenant with many CRM records takes one slice per 5,000. KLF4b measures it.
- Every `passed` lead becomes a record, also those in group `none`, so the CRM holds the whole
  ranked list and `leadfinder_queue` says which are queued.
- Reasons are written in the tenant's default language from TLFK's catalog texts; a record keeps the
  language it was written in until the lead is updated.
- A `records` source of the `lead` type itself updates those records; it is not excluded as an
  existing lead by its own record (Q39.161).
- Lost cooldowns come from `addLostProvider`; none is registered in stage 1, TLFL registers
  `lostOf`.
- The group of the single `ScoringInput.group` uses the plan's first offer (`groupOf`, ruling on
  C1.1).
- The step type answers `leadfinder_run_active` as a failure, not a join of the running run.
  `leadfinder_plan_not_active` is a name chosen here for the third refusal.
- The contract merges into the `leadfinder` key with its own line (spread or member) next to TLFD's;
  the procedure names stay those of 4.12.
- The K2 file is `part-39-tlfr.test.ts` (one file per track) rather than the design's single
  `part-39.test.ts`.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TLFR | TLFRS20 | Runs: start a run of a plan, follow its phase and counts, money reserved and spent against the caps, stop it, accept a held run | `leadfinder.runs.*`, `leadfinder.budget.get` |
| TLFR | TLFRS20 | Decisions: why a business was excluded or how a lead was scored, with its facts, group and reasons | `leadfinder.leads.list`; the record store for recorded leads |
| TLFR | TLFRS20 | Do-not-contact list: list, add, remove; opt-outs locked | `leadfinder.suppressions.*` |
| TLFR | TLFRS20 | Review queue: identity matches to confirm (and, from TLFE, conflicting facts) | `leadfinder.reviews.*` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFRS01 | Port source and tables | build | leadrank attached and checked out; `3940_leadfinder_runner.sql`; Drizzle; row factories; `TENANT_TABLES`; extras lines; `packages/db/test/leadfinder-runner-tables.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm test packages/db/test/tenant-tables.test.ts`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q39.147 |
| TLFRS02 | Run row, lease and continuation | build | `runner/runs.ts` (`RunCounts`, create, lease, finish slice, `failRun` with the money first and search rows); `runner/test` helpers; `packages/server/test/leadfinder/runner/lease.test.ts` (double delivery, two slices of one `seq`, live lease, crash inside `failRun`). Proven by the test | opus, high | opus, medium | Q39.148, Q39.149, Q39.151 |
| TLFRS03 | Job, slice driver, principal, binding | build | `runner/job.ts`, `runner/slice.ts`, `runner/clock.ts`, `runner/principal.ts`; line in `jobs/index.ts`; `slice.test.ts` (notBefore on the real clock, the clock only for months, last attempt, principal gone, binding changed and stale, feature skip). Proven by the test | opus, high | opus, medium | Q39.150, Q39.151, Q39.153, Q39.154 |
| TLFRS04 | The sweep | build | `runner/sweep.ts`, schedule `leadfinder.sweep`; `sweep.test.ts`. Proven by the test, `pnpm test packages/jobs/test/schedules.test.ts` | opus, medium | opus, medium | Q39.152 |
| TLFRS05 | Phase `check` | build | `runner/phases/check.ts`; `check.test.ts` (each failure, ceilings, KLF2 runner half, R3 first part). Proven by the test | opus, high | opus, medium | Q39.155, Q39.156, Q39.173 |
| TLFRS06 | Suppressions and phase `exclusions` | build | `runner/suppressions.ts` (`suppress` with keys or `{ businessId }`), `runner/phases/exclusions.ts` (keys by `keysOf`, `businessKeyRows`); `exclusions.test.ts` (CRM map types, hidden records, own plan's leads, `name_city` in TLFI's form). Proven by the test | opus, high | opus, medium | Q39.157, Q39.158 |
| TLFRS07 | Intake and identity | build | `runner/intake.ts` with `markChunkRead` in the intake's commit, review items; `intake.test.ts` (repeat chunk, merges, identity key recomputed on merge, review, listing choice, `records` keys only). Proven by the test | opus, high | opus, medium | Q39.160 |
| TLFRS08 | Phase `sourcing` | build | `runner/phases/sourcing.ts`; `recordPicks`, `ctx.store` and `ctx.now` to `advanceSearch`; `sourcing.test.ts` with the fake Apify (picks, polls, caps, month cap, `maxResultsPerRun`, out of credit, stop, `records` source through `ctx.store`). Proven by the test | opus, high | opus, medium | Q39.159 |
| TLFRS09 | Guard and the filter safety check | build | `runner/guard.ts`, `addLostProvider`, the second part of R3, `held`; `guard.test.ts` (own record not excluded, a lost provider's cooldown). Proven by the test | opus, high | opus, medium | Q39.156, Q39.161 |
| TLFRS10 | Steps registry and `filter` | build | `runner/steps/{registry,index,filter}.ts`, TLFC's stand-in line in `runner/index.ts` replaced by the re-export, `runner/facts-hook.ts` (the four hooks), phase `steps`; `steps.test.ts`. Proven by the test, `pnpm test packages/server/test/leadfinder/sources` | opus, high | opus, medium | Q39.162 |
| TLFRS11 | Scoring, routing, snapshots | build | `runner/scoring.ts`, `runner/routing.ts`, `runner/snapshots.ts` (`snapshotsSince`, `profileOf`); `scoring.test.ts` (`groupOf`, `reachabilityOf` with a mobile number, providers, `capacityOf`, `queueCutoffMinor`, `asOf`, snapshot `features`, estimate, no model adapter import). Proven by the test | opus, high | opus, medium | Q39.163, Q39.164, Q39.165 |
| TLFRS12 | Recording | build | `runner/recording.ts` (state `recorded`), `runner/leads.ts` (`leadOf`, `peopleOf`); `recording.test.ts` (killed after each of the three commits, replay, update, conflict, hidden and read-only fields, forbidden, values with `status` `new` and TLFK's reason texts). Proven by the test | opus, high | opus, medium | Q39.166, Q39.167 |
| TLFRS13 | Report, cleanup, end, second pass, determinism | build | `runner/phases/{report,cleanup}.ts`, `leadfinder.run.finished`, `waiting_budget` (second pass from `exclusions`); `run.test.ts` (a whole run, a customer that first appears in pass 2), `determinism.test.ts`. Proven by the tests | opus, high | opus, medium | Q39.168, Q39.169 |
| TLFRS14 | Run procedures | build | Contract `leadfinder-runner.ts` (runs), handlers, `runner/start.ts`; `acceptPlanVersion(tx, …)` inside the accept commit; `procedures/runs.test.ts`. Proven by the test, `pnpm check` | opus, high | opus, high, independent (permissions; Fable owed) | Q39.170 |
| TLFRS15 | Lead, suppression and review procedures | build | The rest of the contract and handlers; `procedures/leads.test.ts`. Proven by the test | opus, medium | opus, medium | Q39.171 |
| TLFRS16 | Step type `leadfinderRun` | build | Workflow member, definition, corpus files, runner, refusal codes with their `workflows.errors.` texts, step label `leadfinder.runner.step.filter`, `WRITING_STEP_TYPES`, `docs/WORKFLOWS.md` part; `workflow-step.test.ts`. Proven by `pnpm test packages/workflow`, the test, `pnpm i18n:test-language` | opus, medium | opus, medium | Q39.172 |
| TLFRS17 | KLF1 database path | build | `runDb` in `tools/kpi/lf1/{matching,filters,scoring}.mjs`, helpers in `tools/kpi/lf-db.mjs`; the frame unchanged. Proven by `pnpm kpi:lf1 --family matching,filters,scoring --db` | opus, medium | opus, medium | Q39.173 |
| TLFRS18 | Permission matrix | build | `packages/permissions/test/matrix/part-39-tlfr.test.ts`. Proven by `pnpm kpi:k2 --gate` | opus, medium | opus, high, independent (permissions; Fable owed) | Q39.175 |
| TLFRS19 | Hardening | harden | Attack cases 1, 2, 10; isolation inputs and jobs files; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:jobs --gate` | opus, high | opus, medium | Q39.174 |
| TLFRS20 | Screens recorded | docs | The rows above into `autobuild/UI_DEFERRED.md`. Proven by `pnpm verify` | sonnet, low | — | Q39.176 |
| TLFRS21 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the run's principal and its store, the CRM key copies, the `records` source, R20 (lease, `seq`, sweep, failure paths and money), hidden fields; findings into `autobuild/FINDINGS.md`; lines in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFRS21` | opus, high | — | Q39.149, Q39.153, Q39.157, Q39.174 |
| TLFRS22 | Licences and port record | docs | `THIRD_PARTY.md` rows. Proven by `pnpm check:licences`, `pnpm check` | sonnet, medium | opus, medium | Q39.176 |
| TLFRS23 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:jobs --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm kpi:lf1 --family matching,filters,scoring --db`; per-file test durations; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFRS24 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (the runner), `docs/HOWTO.md` ("Add a runner step"), `docs/RUNBOOK.md` (a stalled, held or waiting run), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFRS01, TLFRS02, TLFRS03; TLFRS04 and TLFRS05 after TLFRS03; TLFRS06 after TLFRS05; TLFRS07
after TLFRS02; TLFRS08 after TLFRS06 and TLFRS07; TLFRS09 after TLFRS08; TLFRS10 after TLFRS09;
TLFRS11 after TLFRS10; TLFRS12 after TLFRS11; TLFRS13 after TLFRS12; TLFRS14 after TLFRS13; TLFRS15
and TLFRS16 after TLFRS14; TLFRS17 after TLFRS13; TLFRS18 after TLFRS15; TLFRS19 to TLFRS24 last, in
that order. Shared files this track appends to: `runner/index.ts` (TLFC's `stepKinds` stand-in line
replaced by the re-export; the runner's exports), `packages/server/src/jobs/index.ts`,
`packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts`,
`packages/workflow/src/types.ts`, `packages/workflow/src/steps/index.ts`,
`packages/server/src/workflows/steps/index.ts`, `packages/server/src/workflows/codes.ts`,
`packages/i18n/locales/en.json` and `ar-XB.json`, `packages/db/src/tenant-tables.ts`,
`packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`,
`packages/db/test/client-role.extras.json`, `tools/kpi/lf1/matching.mjs`, `filters.mjs` and
`scoring.mjs` (`runDb`), `THIRD_PARTY.md`, `docs/HOWTO.md`, `docs/WORKFLOWS.md`,
`autobuild/kpi.json`, `docs/KPI_LOG.md`. Independent reviews: `opus` at `high`, an agent that did
not see the work, a line in `autobuild/FABLE_OWED.md`; no step runs on `fable`.
