# Spec of track TLFQ: Lead finding: stage 1 end to end, test world, purge, measures

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15), stage 1, its
last track. Design: `docs/design/part-39.md` (R3, R5, R6, R13, R20, R22; 3.2 "Purge", 3.3; 4.8; 5
cases 1, 5, 6, 7 and the system checks; 8 stand-ins; "Tracks" TLFQ; "Measures" KLF3, KLF4a, KLF4b
and KLF6's `runs` part; "Scale"; review 1.15). Where this spec names a shape without writing it out,
the shape is in that design. Step ids `TLFQS01` to `TLFQS25`. Migrations: none. Branch
`claude/final-build-tlfq`. Suggested priority 3.

Needs, all merged first: TLFP and TLFR and, through them, all of stage 1 (TLFA, TLFI, TLFK, TLFC,
TLFD, TLFB, TLFS). What the track relies on:
- TLFR: the runner (`leadfinder.run`, `leadfinder.sweep`, `startRun`, `failRun`, `RunCounts`, the
  nine run tables), `runnerClock()` and `setRunnerClock(fn)` (`runner/clock.ts`, test only), the
  steps registry with `filter`, `leadfinder.runs.*`, `leadfinder.leads.list`,
  `leadfinder.suppressions.*`, `leadfinder.reviews.*`, the step type `leadfinderRun`.
- TLFP: the planner (`leadfinder.plans.plan`, its job), `setMockObjects` and `mockObjectRequests()`
  (`packages/server/src/adapters/model.ts`), the twenty briefs under
  `packages/server/test/leadfinder/planner/briefs/` (`01-clinic-sites-nl-be` is leadrank's example
  brief with its scripted answers), the step type `leadfinderPlan`.
- TLFB: `createFakeApify({ dir?, speed?, items?, next? }) → { egress, script(…), calls() }`
  (`packages/server/src/adapters/apify-fake.ts`) with the billing modes `exact`, `max`, `half`,
  `double` and the scripted answers; `setEgressForTests`; `reserve`, `settle` and `monthUsage`
  taking `opts?: { now?: Date }`, honoured only under `APP_ENV=test` (TLFR passes `runnerClock()` to
  them and, as `ctx.now`, to TLFS's `advanceSearch`, which forwards it to every budget call); the
  shared store (`platform.leadfinder_shared`) and `sharedObjects`; the frame `tools/kpi/lf6.mjs`
  whose `runs` part exits 1 with "runs part not built (TLFQ)", and whose ledger part writes reading
  `KLF6-ledger`.
- TLFD: plans, versions, settings (`retention.rawDays`), numbers. TLFS: the search ledger, the
  `apify_google_maps` and `records` kinds. TLFC: `leadfinderTenant(opts?)`
  (`packages/server/test/leadfinder/helpers.ts`), the bundle, the binding.
- TLFI: the sample fixtures copied from leadrank under `packages/leadfinder/test/fixtures/`
  (duplicates and identity cases), the identity functions.

Port source (builder rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. The first step attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`, access
`read`), clones it outside the repository and checks out that commit; if that fails the step closes
as blocked with the line of design section 8 for `docs/HUMAN_TODO.md` ("attach `Abdes77/leadrank`
(read) to the chain's sessions"). Files the track needs, all read as ideas (no code is copied):
`tests/e2e/world.py` (a seeded world with a hidden truth), `tests/fake_apify.py` (the vendor
stand-in, already ported by TLFB), `spec/07-system-checks.md` (the checks S1 to S21),
`tests/e2e/test_system_*.py` (how each check is proven), `leadrank/privacy.py` (the retention rules
and the purge).

Words: the *test world* is a seeded, generated set of businesses, search answers, CRM records and
plans that the tests and measures share; the same seed always gives the same world. A *part* of the
world is one generator of it (businesses, items, CRM, plans; TLFE adds sites). A *control case* is a
fault the measures plant on purpose (a vendor answering half, a lost start, an entry expiring
mid-run). The *purge* deletes lead-finding rows past their retention. A *measure* is one `pnpm
kpi:lf*` command; its *reading* goes to `autobuild/kpi.json` and a row of `docs/KPI_LOG.md`. A
*measure database* is a database of its own that only the measures use.

## Where the track starts

On `main` today (checked):
- `tools/kpi/jobs.mjs` and `tools/kpi/jobs-worker.ts` (T02AS18): the KJ1 method. Worker processes
  start as `node --import tsx tools/kpi/jobs-worker.ts <mode> <json>` (never through the `tsx`
  command, whose wrapper would take a SIGKILL meant for the worker); the harness kills one with
  SIGKILL five times at random moments while it works and starts it again; `kj1Reading` is a pure
  function that refuses a measurement too small to judge.
- `tools/kpi/lib.mjs`: `writeReading`, `record` (with `--gate`), `notMeasured`, `isMain`;
  `tools/kpi/k3.mjs` writes `logRow` rows of `docs/KPI_LOG.md` and the owner's rule of 9 December
  2026: without a ready record index K3 is "not measured: <reason>".
- K4's request mix is `tools/rehearse/load.mjs` (`MIX`, `prepare(session)`, `createLoad(states, {
  rate })`, `percentiles`); `tools/kpi/k4.mjs` only runs `pnpm rehearse:upgrade` and reads its
  result. K4's target is "0 failed of at least 5,000 requests"; it has no p95 target.
- `vitest.config.ts`: `*.slow.test.ts` files are collected only with `ERP_SLOW_TESTS=1`.
- `packages/jobs/src/schedules.ts` queues a scheduled job only for tenants that have its feature;
  `run.ts` skips a job whose feature the tenant lacks.
- `tools/kpi/test/` holds one fast test per measure tool (`jobs.test.ts`, `k4.test.ts`, …).

When the needs are merged: stage 1 runs end to end in pieces (each track's own tests), but no test
goes from a business description to lead records; there is no test world, no purge, no `kpi:lf3`,
`kpi:lf4`, and `kpi:lf6 --part runs` exits 1.

## Requirements

- **Q39.177 Port source.** The first step attaches the port source as above and reads the five
  files. Nothing is copied: the world, the system cases and the purge are written new from the
  design. `THIRD_PARTY.md` gets a row only for a file that derives from leadrank (the owner's own
  code, the URL, the commit, what was derived); the acceptance step records "none" if none.
- **Q39.178 The test world.** `tools/kpi/lf-world.mjs` (plain ES module, no product import) exports
  `makeWorld({ seed, leads, tenants?, searches?, stage? })` → `{ seed, businesses, searches, crm,
  plans, planted }` and `WORLD_PARTS`, the ordered list of parts `{ name, make(world, rng) }`:
  `businesses`, `items`, `crm`, `plans` here; TLFE appends `sites`, TLFF a paid-tools plan, TLFG
  people and signals, each as one more part. The random numbers come from one seeded generator (the
  package TLFK chose for the model kinds' seed; a small one of its own in the file if TLFK chose
  none). Businesses: name, address, city, country of the plan's areas, phone, website, place id,
  categories, rating, review count, a hidden `truth` (fit, the reason it fits) that only the
  measures read. `items`: per search the Google Maps item shape of the entry `apify_google_maps`
  (TLFA), so `createFakeApify({ items })` returns them. `crm`: customers, open deals and existing
  leads to be excluded, and do-not-contact entries. `planted`: the duplicates of TLFI's sample
  fixtures (same business through two searches, a changed name, a moved phone), planted personal
  names and personal emails (for attack case 7), and a unique brief, filter, formula and suppression
  value per tenant (for attack case 6). `plans`: a person-written plan document per tenant over the
  world's areas (valid for `validatePlan`). The same seed gives byte-identical output
  (`JSON.stringify` compared in the test).
- **Q39.179 Control cases.** `makeWorld` also returns `controls`, the cases of review 1.15 and
  design "Measures", each a plain description the harness applies: billing mode per search (`half`,
  `double`, `max`), two lost starts, one entry to expire mid-run, two tenants on one search key, a
  month boundary, one doubled delivery of every pending event. They are applied only by the harness
  and the tests, through the fake's `script(…)`, a superuser update of
  `platform.leadfinder_shared.expires_at` in the measure database, `setRunnerClock` and the worker
  modes of Q39.180; no product file knows of them.
- **Q39.180 The measure harness.** `tools/kpi/lf-worker.ts`, always started as `node --import tsx
  tools/kpi/lf-worker.ts <mode> <json>` (the KJ1 rule), modes: `worker` (registers every job as
  `pnpm worker` does, installs the fakes, runs `startWorker` on the queues the measure names, stops
  on SIGTERM; it starts the scheduler exactly as `apps/worker/src/main.ts` does, `startWorker` with
  `role: 'client'`, `dispatch: true` and no `tenantIds` or `scheduleNames`, so every registered
  schedule of the part (sweep, purge, and later the daily job) is synced into the fresh measure
  database due at once and fires during the measure), `seed` (makes the world's tenants with
  `leadfinderTenant`'s steps and caps, saves settings and plan versions, writes the CRM records
  through the record store), `start` (starts runs through `startRun`), `double` (writes a copy of
  every pending `leadfinder.run.next` event of the measure tenants through `commitChange` with the
  tools actor, payload unchanged), `expire` (sets one shared entry's `expires_at` to now), `read`
  (prints the numbers a measure checks as one JSON line). Fakes are installed from the list
  `LF_FAKES` (exported, appendable: TLFE adds the fake sites): the fake Apify with `dir` =
  `LF_FAKE_APIFY_DIR` so every worker process shares one fake, `speed` from `LF_SPEED` (default 1),
  the world's items; the model through `setMockObjects`; the object store through `FILES_DIR`. The
  month boundary: the worker reads `LF_KPI_CLOCK_OFFSET_MS` and calls `setRunnerClock(() => new
  Date(Date.now() + offset))` under `APP_ENV=test`. The runner uses that clock only for months
  (`reserve`, `settle`, `monthUsage`, the month of `resume_at`; TLFR Q39.150), and events'
  `notBefore` and `availableAt` stay on the real clock, so the offset moves money into the next
  month without delaying any slice. The driver `tools/kpi/lf-driver.ts` (imported by the measure
  scripts) makes the measure databases `erp_lf_kpi` and `erp_lf_kpi_b` (dropped and made again with
  `pnpm db:migrate` against them), starts and kills workers, and stops every process and server it
  started, on success, failure and SIGINT. Every measure takes `--smoke` (a world of 50 leads,
  `LF_SPEED` 50, limit 120 s) for the fast tests and for builders.
- **Q39.181 Stage 1 end to end.** `packages/server/test/leadfinder/e2e/stage1.test.ts` (at most 10
  s): on a tenant of `leadfinderTenant()`, the planning half: the brief `01-clinic-sites-nl-be`
  through `leadfinder.plans.plan` with its scripted answers (`setMockObjects`, no delay), the jobs
  run through `runJobsUntilIdle` until the attempt is `done`; the saved version passes
  `validatePlan` and is made active. The run half: `leadfinder.runs.start`, then the test drives
  `runSlice` (TLFR) directly with a stepping clock through its `deps`, one slice after another with
  the clock moved to each slice's `notBefore` (`runJobsUntilIdle` does not wait for delayed jobs,
  and the run polls every 30 s), with the fake Apify at `speed` 1000 and items from a world of 60
  leads with the planted DNC entry, a customer, an existing lead and a duplicate; the run is `done`.
  Then: one `lead` record per passed business and none for an excluded one; each record has `name`,
  `website`, `city`, `country`, `phone`, `leadfinder_score`, `leadfinder_reasons` (saying
  "estimate": no numbers yet), `leadfinder_source`, `leadfinder_plan` (`<name> v1`),
  `leadfinder_queue`, `leadfinder_found_at`; the groups add up to the run's `counts.groups`; the
  duplicate is one business; every reservation of the run is settled or released; the planner's
  stored requests hold no business name, domain or phone of the world (`mockObjectRequests()`).
- **Q39.182 System cases.** `packages/server/test/leadfinder/e2e/system.slow.test.ts` (collected
  with `ERP_SLOW_TESTS=1`; at most 120 s; runs driven by `runSlice` with a stepping clock as in
  Q39.181), one `it` per check of leadrank's `spec/07-system-checks.md` that stage 1 can prove, on
  the world of Q39.178: S1 cold start (no numbers: every passed lead scored, reasons "estimate", a
  queue exists); S2 free only (a tenant without a cap: 0 requests to `api.apify.com`, a `records`
  source still runs); S4 idempotency (a second run of the same version writes no new record, raw row
  or business, and the same groups); S5 determinism (two tenants, same version and items in another
  order: equal `score` and `queue` by identity key); S8 compliance (an opt-out added through
  `leadfinder.suppressions.add` removes the business from the next run's queue, of both plans; a
  business of a country without a pack is never queued; raw rows past retention are purged); S11
  never blocks (50 planted identity conflicts: 50 review items, every lead still scored); S12 two
  plans (overlapping areas: each its own queue, no business queued by both, each search started
  once); S13 inputs, not code (a second plan by `leadfinder.plans.*` only runs; a version that fails
  `validatePlan` leaves the active one unchanged; snapshots of version 1 still say version 1 after
  version 2); S16 planned plan (the brief to records as Q39.181, and planning again with nothing
  changed makes 0 model calls); S19 never twice (a run whose worker stops in sourcing resumes the
  same vendor run; a second run the same day reuses the shared entry; Apify unreachable puts the run
  in `waiting_vendor`, not `failed`); S21 any offer (a plan with a fixed monthly offer and only a
  `records` source runs with no code change). A workflow with the steps `leadfinderPlan` then
  `leadfinderRun` (`wait: true`) ends with the run `done`.
- **Q39.183 Nothing private leaves the tenant (attack cases 6 and 7).**
  `packages/server/test/leadfinder/e2e/shared-privacy.slow.test.ts`: after the system cases, every
  row of `platform.leadfinder_shared` and every object under `s/leadfinder/` of the local object
  store is searched for each tenant's planted brief, filter, formula, suppression value and record
  ids (case 6) and for every planted personal name and personal email (case 7): 0 hits. Two tenants
  with the same `records` source parameters each get only their own records and the shared store
  gains no row. The same scan runs at the end of `kpi:lf3` over its databases.
- **Q39.184 The purge job.** `packages/server/src/leadfinder/runner/purge/`: `registry.ts` exports
  `definePurgeEntry({ name, run(db, ctx) → Promise<{ deleted: number; more: boolean }> })` and
  `onBusinessesPurged(fn: (tx, businessIds: string[]) => Promise<number>)`, re-exported from
  `runner/index.ts`; `index.ts` imports one file per entry; `job.ts` defines job `leadfinder.purge`
  (queue `bulk`, feature `core`) with `defineSchedule` every 86,400 s, registered with the runner's
  jobs. One slice runs the entries in order, each deleting at most 5,000 rows per transaction
  (`commitChange` with event `leadfinder.purge.batch` `{ entry, deleted }`), until an entry says
  `more: false` or 15 s pass; then it returns `{ again: { afterSeconds: 1 } }` with its place in the
  job's idempotency cursor, or ends. A tenant with no lead-finding rows costs one indexed read per
  entry. Each delete goes by an indexed time column (`with doomed as (select … order by … limit
  5000) delete …`), never a table scan. The `ctx` of an entry gives the tenant's current settings
  (`settingsVersion`; defaults when none), the clock (`runnerClock()`) and the signal.
  `definePurgeEntry` and `onBusinessesPurged` are the only seams for later tracks: TLFE adds the
  expiry of fact candidates with `definePurgeEntry` and the facts and candidates of a purged
  business with `onBusinessesPurged`; TLFG adds signals past expiry, people past retention and names
  blanked with `definePurgeEntry`, and a purged business's people and signals with
  `onBusinessesPurged`. Each adds files and one line in `runner/purge/index.ts`. The job is
  registered by this track, with one line appended inside TLFR's `registerLeadfinderRunnerJobs()`.
- **Q39.185 What stage 1 purges (3.2, R22).** Entries, in order: `exclusion-keys` (the
  `leadfinder_exclusion_keys` rows of runs in a final state, a safety net to TLFR's `cleanup`);
  `raw` (`leadfinder_raw` with `created_at` older than `retention.rawDays`, default 90);
  `businesses` (businesses with `last_seen_at` older than `retention.rawDays` and no
  `leadfinder_leads` row in state `passed` or `recorded`: their keys, their lead rows, their review
  items, every dependent added with `onBusinessesPurged`, then the business, in one transaction per
  batch; a business named by another's `merged_into` waits until that one goes); `snapshots`
  (`leadfinder_snapshots` older than 400 days). Never: `lead` records (CRM data), runs,
  suppressions, plans and versions, numbers, the search ledger and the money ledger. A test per
  entry with rows on both sides of each limit, and one that a tenant's purge leaves the rows of two
  other tenants with the same ids and dates untouched.
- **Q39.186 KLF3, runs never lose or repeat.** `tools/kpi/lf3.mjs` (script `kpi:lf3`), time limit
  1,500 s: a world of 1,000 leads over 12 searches in the measure database, two tenants on one
  search key, at real-time delays; four workers, one of them killed by SIGKILL 5 times at random
  moments while a slice is working (counted as in KJ1: the process is gone and had done work); every
  pending event of the runs delivered twice once (`double`); two search starts answered with a lost
  connection; one shared entry expired mid-run; the month boundary passed during the runs (clock
  offset). At the same time a second measure database runs the same plans, settings, numbers and
  world with the items delivered in another order and no faults. Checks: every item the fake
  delivered has exactly one `leadfinder_raw` row and every `ok` row a business and one lead row per
  plan (0 lost); no two `lead` records for one business and no record without its lead row (0
  duplicates); the fake's log shows each search input started once and the ledger one settlement per
  vendor run, with B charged what A was (case 5) (0 twice); the `score` and `queue` of every lead,
  ordered by identity key, are byte-identical between the two databases (sha-256 of the lines
  compared, the first differing key printed); the privacy scan of Q39.183 finds nothing. `--stage 2`
  is parsed now and refused with "stage 2 steps are not on the steps menu" (exit 1); TLFE replaces
  that refusal in `lf3.mjs` with its mode.
- **Q39.187 KLF4a, one tenant's speed.** `tools/kpi/lf4.mjs` (script `kpi:lf4`) `--leads 5000`, time
  limit 9,000 s: one tenant, a world of 5,000 leads, the fake Apify at real time (`speed` 1; start 1
  s, a run ready after 120 s plus 0.2 s per result, a page of 1,000 in 2 s), the planner stand-in at
  60 s per stage, four workers. Reading: seconds from `runs.start` to `done` and the seconds per
  phase from the run's audit rows. Target: under 7,200 s. `--stage 2` is parsed now and refused as
  in Q39.186; TLFG replaces that refusal in `lf4.mjs` with its mode.
- **Q39.188 KLF4b, 100 tenants leave pages as fast.** `pnpm kpi:lf4 --tenants 100`, time limit 7,200
  s: the API server and its database prepared the way `tools/rehearse/upgrade.mjs` does, then K4's
  request mix (`prepare`, `createLoad` of `tools/rehearse/load.mjs`) run twice on the same machine
  for the same time and rate: first alone, then while 100 tenants each run a 500-lead stage-1 run
  with eight workers. The world gives the 100 tenants plans in groups of five over the same areas
  and terms, so the shared store is used as it is meant to be. Target: the page p95 with runs at
  most 1.1 times the p95 alone; K4's own target held in both passes (0 failed requests of at least
  5,000); every run `done` within 7,200 s of its start (the time limit per run is checked from the
  run's `created_at` and `finished_at`, not only the command's limit). TLFL re-runs it with its
  daily job.
- **Q39.189 KLF6, the runs part.** `tools/kpi/lf6.mjs` `--part runs` (TLFB's frame), time limit 300
  s: ten runs of the test world on one tenant with the fake Apify in mode `max` at `speed` 4, the
  month cap set so that it is reached, the month boundary passed during the runs. Read from the
  ledgers the runs leave: 0 months or runs whose reserved plus spent exceeds the cap; 0 settlements
  with `overrun`; 0 reservations neither settled nor released for a run in a final state, `held`,
  `waiting_budget` or `waiting_vendor`. TLFF re-runs it with paid tools.
- **Q39.190 Measure rules.** Each measure: refuses to report a pass when it read no data (fewer than
  90 % of the world's items seen, or fewer than five counted kills for KLF3) and writes the reading
  as missed with the reason; exits 1 with `--gate` on a missed reading; writes readings `KLF3`,
  `KLF4a`, `KLF4b` and `KLF6-runs` (TLFB's ledger part writes `KLF6-ledger`) with value, target,
  pass and detail to `autobuild/kpi.json` through `record`, and one row to `docs/KPI_LOG.md` through
  `logRow`; ends at its time limit with a missed reading, all its processes stopped. The measures
  are not in `tools/accept/suites.json` (they run minutes to hours); four acceptance steps run them
  by name, one measure each, each a check with its own `timeout_s` (KLF3 1,800, KLF4a 9,300, KLF4b
  7,500, KLF6 runs 600) that commits its reading. The reading functions are pure exports
  (`lf3Reading`, `lf4aReading`, `lf4bReading`, `lf6RunsReading`) tested in
  `tools/kpi/test/lf-measures.test.ts` with made-up inputs, in at most 3 s, and the `--smoke` mode
  of each tool in `tools/kpi/test/lf-smoke.slow.test.ts`.
- **Q39.191 Isolation (K1) and time.** `packages/server/test/isolation-jobs/leadfinder-tlfq.ts`
  lists `leadfinder.purge` (K1's job cases: run for A, nothing of B or C read or deleted);
  `packages/server/test/isolation/leadfinder-tlfq.test.ts` holds the purge case of Q39.185 and case
  1 for the purge's ids. This track adds at most 15 s to `pnpm test` (the e2e system, privacy and
  smoke files are slow files), shown by per-file durations in the acceptance report.
- **Q39.192 No screen; records; documents.** No page, block, hook or file under `e2e/` (the browser
  suites); the vitest folder `packages/server/test/leadfinder/e2e/` is not a browser suite. No new
  `docs/HUMAN_TODO.md` line beyond those of design section 8. The documents name the measures, how
  to run them with `--smoke`, the world and the purge.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Stage 1 end to end | the brief to lead records with fields, groups and reasons; every system case of Q39.182 | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/leadfinder/e2e` |
| KLF3 | 0 lost leads, 0 duplicate records, 0 searches started or charged twice, byte-identical `score` and `queue` on two databases | `pnpm kpi:lf3 --gate` |
| KLF4a | 5,000 leads from start to `done` in under 2 hours with four workers | `pnpm kpi:lf4 --leads 5000 --gate` |
| KLF4b | page p95 with 100 runs at most 1.1 times without; K4's target in both passes; every run within 2 hours with eight workers | `pnpm kpi:lf4 --tenants 100 --gate` |
| KLF6 runs | 0 caps exceeded, 0 overruns, 0 reservations left open, across a month boundary | `pnpm kpi:lf6 --part runs --gate` |
| K1 isolation | 0 leaks; the purge job and case 1 covered | `pnpm kpi:k1 --gate` |
| KJ1 to KJ3 | at target with `leadfinder.purge` registered | `pnpm kpi:jobs --gate` |
| K3 | not worse than `main`; "not measured" without a ready index (reported, never counted as met) | `pnpm kpi:k3` |
| Test time | at most 15 s added to `pnpm test` | per-file durations in the acceptance report |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible. Lead-finding rows past their retention are deleted every day: raw search rows after
the tenant's `retention.rawDays` (90 by default), businesses that never passed after the same time,
snapshots after 400 days. Lead records stay in the CRM. No screen changes.

## Frozen clauses changed

None.

## Out of scope

Stage-2 parts of the world (sites: TLFE; paid tools: TLFF; people and signals: TLFG) and their purge
entries; the `--stage 2` modes of `lf3.mjs` and `lf4.mjs` beyond the clear refusal; learning and the
daily job (TLFL; its re-run of KLF4b); the KLF6 ledger part (TLFB); KLF1 and KLF2 (TLFI, TLFK, TLFR,
TLFP); the erasure of one person (T12I); every screen; deploying.

## Decisions taken by default

- `leadfinder.purge` names the feature `core`, not `leadfinder.core` as design 3.2 says: the
  scheduler queues a job only for tenants with its feature and the runner skips it otherwise, so a
  tenant that switched the module off would keep its rows past retention forever. Retention must
  hold after the module is off; a tenant without rows costs one indexed read per entry.
- The purge lives in `runner/purge/` (the runner owns the tables it deletes from) with a registry,
  so TLFE and TLFG add files, not edits; a business's dependent rows are removed through
  `onBusinessesPurged` so its facts and people never outlive it.
- A business that another business's `merged_into` names is kept until that one is purged, so no
  reference dangles.
- Exclusion keys of finished runs are purged too, though TLFR's `cleanup` deletes them: a run failed
  or stopped before `cleanup` would otherwise keep a copy of CRM keys.
- KLF4b uses `tools/rehearse/load.mjs`: design "Measures" names `tools/kpi/k4.mjs`'s load functions,
  but they live in the rehearsal (k4.mjs only reads its result). K4's own target is "0 failed of at
  least 5,000"; there is no K4 p95 to stay within, so the 1.1 ratio is the p95 rule.
- KLF4b's 100 tenants share areas and terms in groups of five, so 100 runs start at most about 80
  vendor runs within the pool of `LEADFINDER_APIFY_RUNS` (20); the measure records the vendor runs
  it started.
- KLF6's runs part runs the fake Apify at `speed` 4: it measures money, not time, and ten runs at
  real time across a month boundary leave no margin in 300 s. KLF3 and KLF4 run at real time.
- The month boundary is passed by shifting the runner's clock in the measure workers only
  (`setRunnerClock`, `APP_ENV=test`); that clock reaches only month arithmetic (TLFR Q39.150, TLFS's
  `ctx.now`), so the database clock, leases, `notBefore` and `availableAt` are not shifted and no
  slice waits for the offset.
- The doubled delivery copies pending events with `commitChange` (a second event row with the same
  payload), which is what a doubled delivery looks like to a job; no queue code is changed.
- The system cases and the privacy scan are slow files (`ERP_SLOW_TESTS=1`), so `pnpm test` grows by
  the 10 s of `stage1.test.ts` and the fast measure tests only; the acceptance runs them.
- Twenty-five steps, three more than the design's 22: the acceptance of the long measures is four
  steps, one measure each with its own `timeout_s`, because the chain's check runner kills a check
  after its timeout (1,800 s by default) and a track with no commit for three hours counts as stuck
  (ruling on C3.13). The added steps take the next free numbers (TLFQS23 to TLFQS25).
- Reading ids `KLF3`, `KLF4a`, `KLF4b`, `KLF6-runs`; TLFB's frame names only `KLF6-ledger`, so
  `KLF6-runs` is this track's.
- An expired shared entry is made by a superuser update in the measure database only; no product
  function to expire entries is added.
- S6, S7, S9, S10, S14, S15, S17, S18 and S20 of leadrank's checks are stage 2 or learning: they
  belong to TLFE, TLFF, TLFG and TLFL. S3 is TLFR's (an invalid version never runs).

## Screens for later

None: this track has no screen and defers none.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFQS01 | Port source and the world's core | build | leadrank attached and read; `tools/kpi/lf-world.mjs` (`makeWorld`, `WORLD_PARTS`, parts `businesses`, `items`, `crm`, `plans`, `planted`); `tools/kpi/test/lf-world.test.ts` (same seed same bytes, plans valid, items in the entry's shape). Proven by the test | opus, high | opus, medium | Q39.177, Q39.178 |
| TLFQS02 | Control cases | build | `controls` of the world; their application helpers; `lf-world.test.ts` cases. Proven by the test | opus, medium | opus, medium | Q39.179 |
| TLFQS03 | Measure harness | build | `tools/kpi/lf-worker.ts` (modes, `LF_FAKES`, clock offset), `tools/kpi/lf-driver.ts` (databases, workers, kills, stop all); a test that the clock offset moves a reservation's month and delays no slice. Proven by `node --import tsx tools/kpi/lf-worker.ts read '{}'` on a smoke world, the test | opus, high | opus, medium | Q39.180 |
| TLFQS04 | Stage 1 end to end: planning half | build | `packages/server/test/leadfinder/e2e/stage1.test.ts` up to the active version; helpers under `e2e/helpers.ts`. Proven by the test | opus, high | opus, medium | Q39.181 |
| TLFQS05 | Stage 1 end to end: run half | build | The run driven by `runSlice` with a stepping clock; the run, records, groups, reasons, exclusions, money and privacy checks of `stage1.test.ts`; repairs in stage-1 code it finds. Proven by the test | opus, high | opus, medium | Q39.181 |
| TLFQS06 | System cases: S1, S2, S4, S5, S8 | build | `e2e/system.slow.test.ts` first part. Proven by `ERP_SLOW_TESTS=1 pnpm test packages/server/test/leadfinder/e2e` | opus, high | opus, medium | Q39.182 |
| TLFQS07 | System cases: S11, S12, S13, S16, S19, S21, workflow | build | `e2e/system.slow.test.ts` second part; repairs. Proven as TLFQS06 | opus, high | opus, medium | Q39.182 |
| TLFQS08 | Shared-store privacy scans | build | `e2e/shared-privacy.slow.test.ts`; the scan function shared with `lf3.mjs`. Proven as TLFQS06 | opus, high | opus, medium | Q39.183 |
| TLFQS09 | Purge registry and job | build | `runner/purge/{registry,index,job}.ts`, schedule, exports; `packages/server/test/leadfinder/purge/job.test.ts` (slices, again, cursor, signal, events, tenant without rows). Proven by the test, `pnpm test packages/jobs/test/schedules.test.ts` | opus, high | opus, medium | Q39.184 |
| TLFQS10 | Stage-1 purge entries | build | `runner/purge/{exclusion-keys,raw,businesses,snapshots}.ts`; `purge/entries.test.ts` (each limit, merged businesses, never records, other tenants). Proven by the test | opus, high | opus, medium | Q39.185 |
| TLFQS11 | KLF3: faults | build | `tools/kpi/lf3.mjs` with the kills, the doubled delivery, lost starts; the lost, duplicate and twice checks. Proven by `pnpm kpi:lf3 --smoke` | opus, high | opus, medium | Q39.186 |
| TLFQS12 | KLF3: two databases and control cases | build | The second database, determinism compare, two tenants on one key, expiry, month boundary, privacy scan, `--stage 2` refusal. Proven by `pnpm kpi:lf3 --smoke` (the full reading is TLFQS21's) | opus, high | opus, medium | Q39.186, Q39.190 |
| TLFQS13 | KLF4a | build | `tools/kpi/lf4.mjs` `--leads`, phase seconds, `--stage 2` refusal. Proven by `pnpm kpi:lf4 --leads 5000 --smoke` | opus, medium | opus, medium | Q39.187, Q39.190 |
| TLFQS14 | KLF4b | build | `lf4.mjs` `--tenants`: API server as the rehearsal, two load passes, 100 runs, per-run limit. Proven by `pnpm kpi:lf4 --tenants 100 --smoke` | opus, high | opus, medium | Q39.188, Q39.190 |
| TLFQS15 | KLF6 runs part | build | The `runs` part of `tools/kpi/lf6.mjs`. Proven by `pnpm kpi:lf6 --part runs --smoke` | opus, medium | opus, medium | Q39.189, Q39.190 |
| TLFQS16 | Measure tool tests | build | `tools/kpi/test/lf-measures.test.ts` (the four reading functions, too-little-data refusals, `--gate` exits), `tools/kpi/test/lf-smoke.slow.test.ts`; script lines in `package.json`. Proven by `pnpm test tools/kpi/test` | sonnet, high | opus, medium | Q39.190 |
| TLFQS17 | Hardening | harden | Attack cases 1, 5, 6, 7 for this track; `isolation-jobs/leadfinder-tlfq.ts`, `isolation/leadfinder-tlfq.test.ts`; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:jobs --gate` | opus, high | opus, medium | Q39.183, Q39.191 |
| TLFQS18 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the purge (only its tenant, only past retention, never records, merged businesses), the doubled delivery and kill method, whether each measure can pass without measuring; findings into `autobuild/FINDINGS.md`; a line in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFQS18` | opus, high | — | Q39.184, Q39.185, Q39.186, Q39.190, Q39.191 |
| TLFQS19 | Licences and port record | docs | `THIRD_PARTY.md` rows if anything derives from leadrank, else "none" in the step report. Proven by `pnpm check:licences`, `pnpm check` | sonnet, medium | opus, medium | Q39.177 |
| TLFQS20 | Acceptance: suites | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:jobs --strict`; `ERP_SLOW_TESTS=1 pnpm test packages/server/test/leadfinder/e2e tools/kpi/test`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` (K3 "not measured" quoted with its reason, not counted as met); per-file test durations; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFQS21 | Acceptance: KLF3 | accept | The check `{ cmd: 'pnpm kpi:lf3 --gate', timeout_s: 1800 }`; the reading in `autobuild/kpi.json` and `docs/KPI_LOG.md`, committed | opus, medium | opus, medium | Q39.186 |
| TLFQS23 | Acceptance: KLF4a | accept | The check `{ cmd: 'pnpm kpi:lf4 --leads 5000 --gate', timeout_s: 9300 }`; the reading, committed | opus, medium | opus, medium | Q39.187 |
| TLFQS24 | Acceptance: KLF4b | accept | The check `{ cmd: 'pnpm kpi:lf4 --tenants 100 --gate', timeout_s: 7500 }`; the reading, committed | opus, medium | opus, medium | Q39.188 |
| TLFQS25 | Acceptance: KLF6 runs | accept | The check `{ cmd: 'pnpm kpi:lf6 --part runs --gate', timeout_s: 600 }`; the reading, committed | opus, medium | opus, medium | Q39.189 |
| TLFQS22 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (the purge), `docs/HOWTO.md` ("Add a part to the lead-finding test world", "Add a purge entry"), `docs/RUNBOOK.md` (running the lead-finding measures, `--smoke`), `docs/BUILD_REPORT.md` (stage 1 closed, the readings). Proven by `pnpm verify` | sonnet, medium | opus, medium | Q39.192 |

Order: TLFQS01, TLFQS02, TLFQS03; TLFQS04 after TLFQS01; TLFQS05 after TLFQS04; TLFQS06 and TLFQS08
after TLFQS05; TLFQS07 after TLFQS06; TLFQS09 after TLFQS01; TLFQS10 after TLFQS09 (TLFQS06's S8
purge part waits for it); TLFQS11 after TLFQS03 and TLFQS05; TLFQS12 after TLFQS11 and TLFQS08;
TLFQS13 and TLFQS15 after TLFQS11; TLFQS14 after TLFQS13; TLFQS16 after TLFQS15 and TLFQS14; then
last, in this order: TLFQS17, TLFQS18, TLFQS19, TLFQS20, TLFQS21, TLFQS23, TLFQS24, TLFQS25,
TLFQS22. Shared files this track appends to: `packages/server/src/leadfinder/runner/index.ts` (the
purge exports), `package.json` (`kpi:lf3`, `kpi:lf4`), `tools/kpi/lf6.mjs` (the `runs` part),
`THIRD_PARTY.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`. TLFE,
TLFF and TLFG append to `tools/kpi/lf-world.mjs` (`WORLD_PARTS`), `tools/kpi/lf-worker.ts`
(`LF_FAKES`) and `runner/purge/index.ts`; TLFE replaces the `--stage 2` refusal of `lf3.mjs`, TLFG
that of `lf4.mjs`. Independent review: `opus` at `high`, an agent that did not see the work, a line
in `autobuild/FABLE_OWED.md`; no step runs on `fable`. The build steps TLFQS11 to TLFQS15 prove
their measure with `--smoke`; the full readings are TLFQS21 and TLFQS23 to TLFQS25; a builder stops
every worker and server they start.
