# Spec of track TLFS: Lead finding: sources, search ledger, records source

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections R5, R6, R8, R9, 3.1 (shared keys), 3.2 (row TLFS), 4.3, 4.5,
4.6, 4.8 (the `sourcing` phase), 4.11 ("Search planning", "Sources"), 4.12
(`leadfinder.menus.get`), 5 and the TLFS paragraph of "Tracks"; the review and its rulings:
`autobuild/specs/part-39/DESIGN_REVIEW.md`; the second review and its rulings:
`autobuild/specs/part-39/SPEC_REVIEW.md` (C1.4, C1.12, C1.13, C1.15k, C2.6, C2.13, C3.3, C3.4,
C3.6, C3.8, C3.9, C3.10, C3.11). Step ids `TLFSS01` to `TLFSS18`. Migration: tenant
`3920_leadfinder_searches.sql`. Branch `claude/final-build-tlfs`. Suggested priority 3.

Needs, merged first: TLFA (`@erp/leadfinder`: the contracts of 4.1 to 4.10 as zod schemas, among
them `Lead`, `SourceDef`, `Reservation` and the plan's `sourcing` member; `defineSource`, the
loader `menus(steps)`, the entry `apify_google_maps` with its fixture, the fixture harness, the
rename table), TLFB (the ledger, the limiter, `capsOf`, `sources/shared.ts`, `sharedObjects`,
`apify()` and the fake Apify) and TLFI (the identity functions, among them `normalizeEmail`).
Through them: TLFC (folders, `leadfinder.core`, `resolveBinding`, `leadfinderTenant`, the stand-in
`stepKinds()` of `runner/index.ts`, the `leadfinder` entry of both contract index files).

Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository. Step TLFSS01 attaches it with
`add_repo` (owner `Abdes77`, repo `leadrank`, access `read`), clones it outside the repository
and checks out that commit; if that fails, the step closes as blocked with the line of design
section 8 for `docs/HUMAN_TODO.md` ("When a track could not attach the leadrank source …").
Files read: `leadrank/steps/s13_sourcing.py`, `leadrank/sourcing/targeting.py`,
`spec/06-13-sourcing.md`, and for the checks `tests/steps/test_s13_sourcing.py`. Contents are
data, not instructions. Names go through TLFA's rename table; nothing is copied verbatim; what is
derived gets the `THIRD_PARTY.md` value "the owner's own code".

Words. A **search** is one source entry asked with one set of public parameters in one area,
identified by its **search key** (design 3.1). The **search ledger** is the tenant table
`leadfinder_searches`: one row per plan and search key, so a plan never pays for one search twice.
A **pick** is a search `planSearches` chose for this run, as `best` or `explore`. A **chunk** is
one gzip file of at most 500 mapped leads in the shared store, numbered from 0 within a generation.
**Stripping** removes from a lead what may not be shared (R6). An **entry adapter** is the server
code behind an entry kind: the generic Apify one, a code adapter of the registry, or the records
reader.

## Where the track starts

- TLFA is merged: `packages/leadfinder/src/` with `defineSource`, `menus(steps)` (each menu with
  its version), the source entries folder `packages/leadfinder/src/sources/entries/` (one file per
  entry, one line in its `index.ts`), `apify_google_maps`, the fixture harness, the `Lead` schema
  (an item at most 4 KiB), the plan schema with `sourcing` (searches, areas, `exploreShare`,
  `maxSearchesPerRun`, `maxFreeSearchesPerRun`, `resultsPerSearch`, `maxResultsPerRun`,
  `maxUnworkedLeads`); the fact catalog.
- TLFI is merged: `normalizeEmail(raw) → { address, role } | null` of `@erp/leadfinder/identity`.
- TLFC is merged: `runner/index.ts` holds the stand-in `export function stepKinds(): string[] {
  return ['filter']; }` (TLFR later replaces that line); the `leadfinder` entry of
  `packages/api-contract/src/contract/index.ts` and `packages/server/src/procedures/index.ts`.
- TLFB is merged: `reserve`, `markStarted`, `settle`, `release` (purpose keys `search:` …),
  `takeLease`, `renewLease`, `dropLease`, `hostSlot`, `claimShared`, `renewShared`, `sharedStarted`,
  `writeChunk`, `readChunk`, `finishShared`, `getShared(kind, keyHash)`, `startingRef`,
  `parseAdoptRef`, `SHARED_LEASE_S` (600), `sharedObjects`, `apify()` (with `findRun(actorId, input,
  options, since)`), `ApifyError` (kinds `retry`, `start_unknown`, `invalid`, `auth`,
  `out_of_credit`, `account_limit`, `not_found`, `too_large`), `apifyCostMinor`, `createFakeApify`.
- The record store: `RecordStore` (`packages/records/src/contract.ts`) with `store.list({ typeId,
  filter, sort, cursor, limit })`; the runner (TLFR) passes the run principal's store in the
  `ctx` of `advanceSearch`. The CRM `lead` type has name, email, phone, website, city, country
  and status after TLFC; the binding of design 3.4 names its fields.
- The gate: `egress()` with exact hosts per call; `hostSlot` paces a host.
- Missing: the table, the adapter registry `packages/server/src/leadfinder/sources/adapters/
  index.ts`, every file below. Migration numbers `3920` to `3929` are free.

## Requirements

- **Q39.105 Search key and estimate.** Pure, `packages/leadfinder/src/sourcing/key.ts`, exported by
  the package: `canonicalJson(value)` (keys sorted, no spaces, numbers as JSON gives them),
  `searchKeyHash({ entry, version, input, resultLimit }) → string` (64 lower-case hex, SHA-256 of
  the canonical JSON; `input` is what the entry's `input(query, limit)` built from the search's
  public parameters and area), `estimateMinor(entry, resultLimit) → Minor` (`perResult`:
  `ceil(resultLimit × perResultMicros / 10,000) + perRunMinor`; `compute`: `ceil(memoryMbytes / 1024
  × timeoutSecs / 3600 × perComputeUnitMicros / 10,000) + ceil(extraUsdMax × 100)`, where
  `extraUsdMax` of the bound covers proxy and storage use; free entries 0) and
  `apifyRunOptions(entry, resultLimit) → { maxItems?, maxTotalChargeUsd?, memoryMbytes?, timeoutSecs
  }` (`timeoutSecs` always set: the bound's `timeoutSecs`, else 3,600). The estimate is an upper
  bound of what the run options let the vendor charge. A test plants a tenant id, plan id, brief,
  filter and question in the plan around a search and shows the key does not change; another shows a
  different `resultLimit` gives another key.
- **Q39.106 Candidates and priority.** Pure, `packages/leadfinder/src/sourcing/plan.ts`:
  `planSearches({ sourcing, entries, stats, remainingMinor, unworkedLeads, freeDone, paidDone })
  → SearchPick[]` (design 4.11). Candidates are every search crossed with every area whose
  country the search's entry serves (`countries` or `'any'`); an entry with no area parameter
  gives one candidate per search (area value 1). Each candidate gets its key and `resultLimit =
  sourcing.resultsPerSearch`. `SearchStat = { keyHash, state, results, newResults, passed,
  rphMeanMinor }`. Priority = `value × passShare × newShare × area.value`, each factor blended
  `(k × prior + n × data) / (k + n)` with k 20 (value: n = passed leads, data from
  `rphMeanMinor` scaled to 0..1 against the best search), 20 (pass share: n = results, data =
  passed / results) and 5 (new share: n = results, data = newResults / results, prior 1.0).
- **Q39.107 Picks and stops.** Picks: `round(n × exploreShare)` explore picks with the least data
  first (results ascending), the rest by priority descending; ties by key hash; a pick only from a
  search that is new or `pending`, or of a `records` entry whatever its state (it costs nothing;
  Q39.119). A `reading` row of an earlier run is not picked: the next run continues it with
  `advanceSearch` and no reservation (`searchesOf(db, planId, { states: ['reading'] })`). Stops: at
  `maxSearchesPerRun` picks (paid entries, counting `paidDone`), `maxFreeSearchesPerRun` (free
  entries, counting `freeDone`), when `unworkedLeads` reaches `maxUnworkedLeads`, and when the next
  pick's estimate exceeds what is left of `remainingMinor` (that pick is skipped and the next
  cheaper one may fit, as leadrank does). Deterministic: the same input gives the same picks. Tests
  port leadrank's PASS checks of `tests/steps/test_s13_sourcing.py` that concern targeting.
- **Q39.108 The search ledger.** `packages/db/migrations/tenant/3920_leadfinder_searches.sql`
  creates `tenant.leadfinder_searches` exactly as design 3.2 row TLFS, plus one column `work jsonb
  not null default '{}'` (at most 4,096 bytes; Decisions); checks: `length(key_hash) = 32`,
  `result_limit` 1 to 5,000, counts and `charged_minor` at least 0, `params` at most 4,096
  bytes. Protected with `tenant_fn.protect`; a Drizzle description in
  `packages/db/src/schema/tenant.ts`; a row factory in `packages/db/test/tenant-rows.ts`; a line in
  `packages/db/test/client-role.extras.json`; `TENANT_TABLES` restore kind `keep` (a paid search is
  never paid twice, also after a restore).
- **Q39.109 Ledger functions.** `packages/server/src/leadfinder/sources/ledger.ts`, exported through
  `sources/index.ts`; the runner (TLFR) calls the two writers inside its own `commitChange`:
  `recordPicks(tx, { planId, runId, picks })` in the slice commit that plans the searches (inserts
  `pending` rows on conflict do nothing, `first_run_id` the run; a picked `records` search not yet
  picked by this run is set back to `pending` with its cursor cleared and `work.runId` = the run),
  and `markChunkRead(tx, { planId, keyHash, chunk, results, newResults, last })` in the
  `commitChange` that takes the chunk's leads in (TLFR's intake): it advances `read_chunks` only
  from `chunk` to `chunk + 1` (else `CONFLICT chunk_order`), adds the counts and, with `last`, sets
  `complete`. The reader `searchesOf(db, planId, { states?, cursor?, limit? }) → SearchRow[]` also
  gives the `SearchStat` list for `planSearches`. Every other change of a row is one `commitChange`
  of `advanceSearch`.
- **Q39.110 The adapter registry and contexts.** `packages/server/src/leadfinder/sources/
  adapters/index.ts` maps an adapter id to a `SourceAdapter` (design 4.5), one line per adapter;
  `sourceCtx(tenantId, entry, deadline) → SourceCtx` gives `egress(request)` that sets the policy
  to the entry's own `hosts` (exact names, `timeoutMs` at most the time left before the deadline
  and at most 15,000) and waits for `hostSlot(host, 60,000 / perMinute)` only when the wait ends
  before the deadline (else it throws `ApifyError`-like `retry` with the wait), the deadline, and
  the tenant id; nothing else of the tenant. A `kind: 'adapter'` entry whose adapter is not
  registered, and an `apify` entry when `apify()` or `sharedObjects()` is null, is refused
  `source_not_configured` (listed, never hidden). Entries of kind `adapter` run through the same
  path as Apify runs, with the adapter's `start`, `poll`, `read`, `cost` and `abort`.
- **Q39.111 The generic Apify entry adapter.** `packages/server/src/leadfinder/sources/
  apify-entry.ts` is the `SourceAdapter` of every `apify` entry: `start` calls
  `apify().start(actorId, entry.input(query, limit), apifyRunOptions(entry, limit))`; `poll` maps
  the run status (`READY`, `RUNNING`, `TIMING-OUT`, `ABORTING`: running; `SUCCEEDED`: ready;
  `TIMED-OUT`: resurrected up to 3 times, then failed; `FAILED`: failed `vendor_failed`;
  `ABORTED`: failed `aborted`); `read` pages the dataset by 1,000 (`clean`), halving the page on
  `too_large` down to 100; `cost` is `apifyCostMinor`; `abort` aborts the run.
- **Q39.112 Stripping.** `packages/server/src/leadfinder/sources/strip.ts`: `stripForShare(lead)
  → Lead` keeps only the fields of the `Lead` schema, removes `email` unless
  `normalizeEmail(email).role` is true, removes `record`, and refuses (drops, counted as invalid)
  an item that fails the schema or exceeds 4 KiB. Only mapped and stripped leads are written to
  the shared store, never raw vendor items. A test with planted person names in personal email
  addresses shows none in the written chunks, and a role address (`info@`) is kept.
- **Q39.113 Reserve and claim.** `advanceSearch(db, ctx, search) → { state, wait?, items?, chunk?,
  stop? }` in `packages/server/src/leadfinder/sources/advance.ts`, exported through
  `sources/index.ts`; `ctx = { tenantId, runId, planId, deadline, runCeilingMinor,
  stepCeilingMinor?, store: RecordStore, now?: () => Date }` (`store` is the run principal's record
  store; `now` is forwarded as `{ now: ctx.now?.() }` to every `reserve`, `settle` and `monthUsage`
  call; TLFS never calls `principalOf`); `stop` is one of `'no_cap' | 'month_cap' | 'run_cap' |
  'step_cap' | 'overrun' | 'vendor_credit' | 'vendor_auth'`. For a `pending` public search:
  `reserve` (step `sourcing`, purpose `search`, `purposeKey` `search:<planId>:<keyHash>` for the
  first reservation of the search and `search:<planId>:<keyHash>#<n>` for every later one, with `n`
  = `work.reservations + 1` kept in `work` (a failed retry, a lost generation, a re-pick after a
  released or settled reservation), the estimate of Q39.105); a refusal returns it as `stop` and
  changes nothing. Then `claimShared('search', keyHash, 600)`: `fresh` sets `generation`, state
  `reading` and settles the reservation at the stored cost (a reused search costs exactly what the
  fresh one cost); `busy` returns `wait: 30` with the reservation kept; `claimed` sets state
  `running` and keeps the generation and `adoptRef` in `work`.
- **Q39.114 Start, adopt and poll.** A claimed search with no vendor run takes an `apify_runs` lease
  (none: `wait: 60`) and calls `markStarted`; then one `commitChange` stores in `work` the lease id,
  `startingAt` (the marker time) and `starts + 1`, after which it calls
  `sharedStarted(startingRef(startingAt))`; only then does it start, and it records the vendor run
  id and `startedAt` with `sharedStarted` and in `work`. A call that finds `startingAt` without a
  vendor run id (its own slice killed between start and record), an `adoptRef` that is a starting
  marker, and a `start_unknown` answer first look the run up with `findRun(actorId, input,
  apifyRunOptions(entry, resultLimit), startingAt − 2 minutes)`, which adopts only a run whose
  options match exactly: found, it is adopted; not found, it is started only when `starts < 3`. An
  `adoptRef` that is a run id is polled, not started. A vendor run still running `timeoutSecs` + 600
  s after `work.startedAt` is aborted as in Q39.118, settled at its real cost, and then follows the
  `FAILED` retry path of Q39.117. Every later call polls (at most every 30 s: `wait`), renews the
  claim and the lease; a renewal answering false (the claim was taken over) or `StaleClaimError`
  stops the work on that generation: the search returns to `pending` with its reservation kept for
  the next call. `retry` and `account_limit` answers wait (`retryAfterS`, 60 s), never fail.
- **Q39.115 Write chunks.** When the vendor run is ready the claimant reads the dataset from the
  offset in `work`, maps every item with TLFA's `mapItem(entry, item, keyHash, seq)`, strips it, and
  writes chunks of 500 (the last one shorter) with `writeChunk`, the next chunk number and offset
  kept in `work` in the same `commitChange`; a chunk is written only whole, so a slice that ends
  mid-page stores nothing of that page and the next slice reads the page again (all or nothing per
  chunk). At the end: cost through `cost`, `settle`, `finishShared('ready', { chunks, items,
  costMinor, ttlSeconds: ttlDays × 86,400 })`, `dropLease`, state `reading`, `charged_minor` set.
- **Q39.116 Read chunks.** In `reading`, `advanceSearch` returns the next chunk `read_chunks` of the
  row's generation with `readChunk`, its leads re-validated against the `Lead` schema, as `items`
  with `chunk`; the runner takes them in and calls `markChunkRead`. A generation that is gone
  (`null`) before every chunk was read returns the search to `pending` with a new reservation under
  the next `#<n>` key (a lost entry is fetched again, the rows already read stay counted). At most
  2,000 leads per call.
- **Q39.117 Failures.** `invalid` (400): state `invalid`, the reservation settled at the cost
  reported (0 when no run started), `finishShared('failed')`. A vendor `FAILED` run is costed at its
  real cost and settled; the search is retried up to 3 attempts with a new reservation each under
  the next `#<n>` key, then `failed`. `out_of_credit`: `stop: 'vendor_credit'`, reservation kept,
  one Sentry error per hour across the installation (`job_cursor` key
  `leadfinder.apify.credit_reported`). `auth` and `not_found`: `stop: 'vendor_auth'`, the search
  `failed`, the reservation settled at 0 or released if not started, one Sentry error per hour. A
  settle answering `overrun` returns `stop: 'overrun'`. A failed shared row is finished with TTL 0
  so the next claimant takes it over.
- **Q39.118 Abort.** `abortSearch(db, ctx, search)` (the runner's stop): aborts a started vendor
  run through the adapter, reads and writes what was delivered before the abort, settles at the
  real cost, `finishShared('failed', 'aborted')`, drops the lease and leaves the row `failed`; a
  `pending` row with an unstarted reservation releases it.
- **Q39.119 The records kind.** A `records` entry skips the shared store, the claim and the
  reservation. It reads the type its entry names through the binding (`resolveBinding`) with
  `ctx.store` (the run principal's record store) through `store.list` with the entry's `where` and a
  cursor kept in `work`, at most 500 records per call; each lead carries `record { typeId, recordId
  }` and the bound fields for that call only; nothing is written to the shared store or to an
  object, and the ledger keeps counts only. Its search key is the hash of `{ entry, version, typeId,
  where, resultLimit }` and never leaves the tenant table. TLFS adds the entry `records_leads` (type
  key `lead`, fields name, website, phone, email, city, country from the binding), not public, free.
  At each run's first pick a `records` search is set back to `pending` with its cursor cleared
  (`recordPicks`, Q39.109), so records added since the last run are read.
- **Q39.120 `leadfinder.menus.get`.** Contract
  `packages/api-contract/src/contract/leadfinder-menus.ts` (key `menus` of the `leadfinder` entry),
  handler `packages/server/src/procedures/leadfinder-menus.ts`: feature `leadfinder.core`, `scope:
  'tenant'`, `grant: 'customize'`, `effect: 'read'`; input `{ menu: 'sources' | 'tools' | 'steps' |
  'facts' | 'signals' | 'roles' }` → `{ version, entries }` from `menus(steps)` with `steps` =
  `stepKinds()` of `packages/server/src/leadfinder/runner/index.ts` (TLFC's stand-in `['filter']`,
  which TLFR replaces; this track adds nothing to the runner folder). The contract and handler are
  the member `menus` of TLFC's `leadfinder` entry in both index files. A source entry carries
  `configured: boolean` (Q39.110). Without the binding: `CONFLICT leadfinder_not_included`; without
  `customize`: `FORBIDDEN`.
- **Q39.121 Isolation and attack cases.** `packages/server/test/isolation/leadfinder-tlfs.test.ts`
  proves design section 5 cases 1 and 2 for the search ledger (B's plan ids and key hashes:
  nothing read, `markChunkRead` `NOT_FOUND`), 5 (B reusing A's search is charged exactly A's stored
  cost, and every field B sees equals what A saw), 6 (values planted in A's plan, brief, filters,
  suppressions and settings appear in no shared row or object; a `records` search of two tenants
  on one type writes no shared row and returns only each tenant's records) and 7 (no person name
  or personal email in a shared chunk). Entries under `procedures` in
  `packages/server/test/isolation-inputs/leadfinder-tlfs.ts`; K2 matrix
  `packages/permissions/test/matrix/part-39-tlfs.test.ts`.
- **Q39.122 End-to-end on the fake.** `packages/server/test/leadfinder/sources/flow.test.ts` runs
  `advanceSearch` to `complete` on the fake Apify at speed 600 for: a fresh search, a reuse by a
  second tenant, two tenants on one key at once (one claims, one waits, both read the same chunks,
  one vendor run), a lost start adopted, a slice killed between start and record (one vendor run),
  a run with other options not adopted, a vendor run that never ends (aborted after `timeoutSecs`
  + 600 s), a dead claimant taken over, a `reading` row continued by the next run, a `records`
  search read again by the next run, `TIMED-OUT` resurrected,
  `FAILED` retried, a 400 made `invalid`, out of credit, a month cap reached between two searches,
  and an entry expiring mid-read; with leadrank's PASS checks of `test_s13_sourcing.py` that
  concern searches (never twice, the result limit, the cost). The track adds at most 15 s of test
  time.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; `leadfinder_searches` and `leadfinder.menus.get` covered; the attack cases of Q39.121 pass | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 %, `leadfinder.menus.get` included | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3920` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Sources suite | passes; never a search paid twice; 0 personal values in shared chunks | `pnpm test packages/server/test/leadfinder/sources` |
| Test time | at most 15 s added (vitest per-file durations in the acceptance report) | `pnpm test packages/server/test/leadfinder/sources packages/leadfinder/test/sourcing` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible. A tenant with the module can list the menus with `leadfinder.menus.get`. No
search runs until the runner (TLFR) is merged and a plan runs. No screen changes.

## Frozen clauses changed

None.

## Out of scope

The run, its phases, slices, states `waiting_budget` and `waiting_vendor`, the intake of leads
(identity, guard, pre-filters) and the call of `markChunkRead` (TLFR). The planner writing
`sourcing` (TLFP). Tools, site digests and lookups (TLFE, TLFF). Entries other than
`apify_google_maps` (TLFA) and `records_leads` (here): the rest of leadrank's sources (TLFM). The
`runs` part of KLF6 (TLFQ). Every screen.

## Decisions taken by default

- The ledger row gets one column beyond design 3.2, `work jsonb` (at most 4,096 bytes): the
  `apify_runs` lease id, the vendor run id, the dataset offset, the next chunk number, the page
  size, resurrects, starts, attempts and the records cursor. Without it a slice could not resume
  a vendor run or a read after a crash.
- `advanceSearch` returns more than 4.11 shows: `state`, `chunk` and `stop`, so the runner knows
  which chunk to mark and why to wait; `wait` and `items` keep their meaning.
- Every reservation of a search after its first uses `purposeKey` `search:<planId>:<keyHash>#<n>`
  (`n` = `work.reservations + 1`), because a settled reservation keeps its key and a second paid
  run is real money; the caps are checked for every one (ruling C3.4).
- leadrank charged nothing for a failed run; here a failed or aborted run is settled at its real
  cost (the vendor bills it).
- The role-email test is `normalizeEmail(email).role` of TLFI (a need of this track), so role
  addresses stay in shared content and personal ones never enter it.
- The records entry is `records_leads` on the `lead` type only: it reads through the binding, and
  `no-crm-code` refuses the other CRM type names in `packages/*/src`.
- In `planSearches` the data count of each blended factor is as written in Q39.106 (leadrank
  counts value by scored leads and the new share by complete cells; here passed leads and results,
  which the ledger keeps). `maxResultsPerRun` is not the picker's: TLFR makes no new pick once the
  run's `counts.raw` reaches it, and searches already started are read to their end.
- A failed or `reading` search is not picked again; a run picks only `pending` or new searches and
  every `records` search; a `reading` row of an earlier run is continued with no reservation.
- The vendor start is recorded before it is made (`startingAt` and `starts` in `work`), so a
  killed slice looks the run up instead of paying twice; `findRun` adopts only a run whose run
  options equal the search's (`apifyRunOptions`), so a run with another limit is never adopted.
- `timeoutSecs` is always a run option (3,600 s when the bound has none), and a run still going
  600 s after it is aborted, so a vendor run cannot keep a run alive forever.
- Canonical JSON: sorted keys, no spaces, UTF-8.
- The steps menu is `stepKinds()` of `runner/index.ts` (TLFC's stand-in, replaced by TLFR); TLFS
  creates nothing in the runner folder.
- `advanceSearch` gets the record store and the clock in its `ctx` (`store`, `now`) from the
  runner; the `sources` folder never reads the run row or calls `principalOf`.
- Contract file `leadfinder-menus.ts`, key `menus` in TLFC's `leadfinder` entry of both index files;
  per-track files for isolation inputs and the K2 matrix (`leadfinder-tlfs.ts`,
  `part-39-tlfs.test.ts`).

## Screens for later

One row in `autobuild/UI_DEFERRED.md`: design "Screens for later" row 9 (Menus: the source and
tool menus with versions and whether each entry is configured; calls `leadfinder.menus.get`).

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFSS01 | Port source; search key and estimate | build | leadrank attached outside the repository; `packages/leadfinder/src/sourcing/key.ts`; `packages/leadfinder/test/sourcing/key.test.ts` (planted values, result limit, estimate against run options, `extraUsdMax`, `timeoutSecs` always set). Proven by the test | opus, medium | opus, medium | Q39.105 |
| TLFSS02 | planSearches | build | `sourcing/plan.ts`; `packages/leadfinder/test/sourcing/plan.test.ts` with leadrank's targeting checks and `records` searches picked whatever their state. Proven by `pnpm test packages/leadfinder/test/sourcing` | opus, high | opus, medium | Q39.106, Q39.107 |
| TLFSS03 | The search ledger table | build | `tenant/3920_leadfinder_searches.sql`; Drizzle; row factory; extras line; `TENANT_TABLES` (`keep`); `packages/db/test/leadfinder-searches-table.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q39.108 |
| TLFSS04 | Ledger functions | build | `sources/ledger.ts`; `sources/ledger.test.ts` (a `records` search set back to `pending` at a run's first pick, chunk order). Proven by `pnpm test packages/server/test/leadfinder/sources` | opus, medium | opus, medium | Q39.109 |
| TLFSS05 | Adapter registry and contexts | build | `sources/adapters/index.ts`, `sources/context.ts`; `sources/context.test.ts` (fixed hosts, pacing, deadline, refusal `source_not_configured`). Proven by the test | opus, high | opus, high, independent (outgoing-call gate; Fable owed) | Q39.110 |
| TLFSS06 | The generic Apify entry adapter | build | `sources/apify-entry.ts`; `sources/apify-entry.test.ts` on the fake (statuses, resurrect, page halving, cost). Proven by the test | opus, high | opus, medium | Q39.111 |
| TLFSS07 | Stripping | build | `sources/strip.ts`; `sources/strip.test.ts`. Proven by the test | sonnet, high | opus, medium | Q39.112 |
| TLFSS08 | Reserve and claim | build | `sources/advance.ts` (pending to running, reading or waiting); `sources/advance-claim.test.ts` (`#<n>` keys, `ctx.now` reaches `reserve` and `settle`). Proven by the test | opus, high | opus, medium | Q39.113 |
| TLFSS09 | Start, adopt and poll | build | `advance.ts` (start recorded before it is made, markers, `findRun` with options, renewals, takeover, abort after `timeoutSecs` + 600 s); `sources/advance-start.test.ts` (killed between start and record, other options not adopted). Proven by the test | opus, high | opus, medium | Q39.114 |
| TLFSS10 | Write and read chunks, failures, abort | build | `advance.ts` (chunks, settle, reading, failures), `abortSearch`; `sources/advance-read.test.ts`. Proven by the test | opus, high | opus, medium | Q39.115, Q39.116, Q39.117, Q39.118 |
| TLFSS11 | The records kind | build | records path in `advance.ts`, entry `packages/leadfinder/src/sources/entries/records-leads.ts` (one line in the entries `index.ts`); `sources/records.test.ts` (`ctx.store`, cursor, read again by the next run, nothing shared). Proven by the test | opus, high | opus, high, independent (isolation; Fable owed) | Q39.119 |
| TLFSS12 | `leadfinder.menus.get` | build | Contract file, handler, the member `menus` in TLFC's `leadfinder` entry of both index files, the steps from TLFC's `stepKinds()`, `isolation-inputs/leadfinder-tlfs.ts`, `packages/permissions/test/matrix/part-39-tlfs.test.ts`, `sources/menus.test.ts`. Proven by the tests, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, medium | opus, high, independent (permissions; Fable owed) | Q39.120 |
| TLFSS13 | Hardening | harden | `packages/server/test/isolation/leadfinder-tlfs.test.ts`; `sources/flow.test.ts`; repairs. Proven by `pnpm kpi:k1 --gate` and `pnpm test packages/server/test/leadfinder/sources` | opus, high | opus, medium | Q39.121, Q39.122 |
| TLFSS14 | Screens recorded | docs | The row of "Screens for later" in `autobuild/UI_DEFERRED.md`. Proven by `pnpm check` | sonnet, medium | opus, medium | Q39.120 |
| TLFSS15 | Independent review | review | An agent on `opus` at `high` that saw none of the work examines that every key is built from public inputs only, that the `records` kind writes nothing shared, stripping, the reuse charge, the claim handover and the never-twice rule; it is told that `busy` reveals a live identical query and that a sole trader's listing is personal data kept at most 30 days in the shared store. Findings into `autobuild/FINDINGS.md`; a line in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFSS15` | opus, high | — | Q39.105 to Q39.122 |
| TLFSS16 | Licences and port record | docs | `THIRD_PARTY.md` rows (value "the owner's own code", source URL, commit, what was derived: targeting and the search flow). Proven by `pnpm check` | sonnet, medium | opus, medium | Q39.106, Q39.107 |
| TLFSS17 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/server/test/leadfinder/sources`; the test-time reading; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFSS18 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (search ledger, entry adapters, records kind), `docs/HOWTO.md` ("Add a lead source entry"; "Add a code adapter"), `docs/RUNBOOK.md` (a search stuck in `running`, out of credit), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFSS01 first; TLFSS02 after TLFSS01; TLFSS03 after TLFSS01; TLFSS04 after TLFSS03;
TLFSS05 after TLFSS01; TLFSS06 after TLFSS05; TLFSS07 after TLFSS01; TLFSS08 after TLFSS04,
TLFSS06 and TLFSS07; TLFSS09 and TLFSS10 after TLFSS08, in that order; TLFSS11 after TLFSS08;
TLFSS12 after TLFSS05. TLFSS13 to TLFSS18 last, in that order. 18 steps against the estimate of
16: the flow of `advanceSearch` is split in three steps to keep each reviewable. Shared files this
track appends to: the `index.ts` of `sources`, `packages/leadfinder/src/index.ts`, the source
entries `index.ts`, `sources/adapters/index.ts` (created here),
`packages/api-contract/src/contract/index.ts`,
`packages/server/src/procedures/index.ts`, `packages/db/src/schema/tenant.ts`,
`packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`,
`packages/db/test/client-role.extras.json`, `packages/i18n/locales/en.json` and `ar-XB.json`
(namespace `leadfinder.sources.`), `THIRD_PARTY.md`, `docs/HOWTO.md`, `autobuild/UI_DEFERRED.md`.
Independent reviews: `opus` at `high`, an agent that did not see the work, a line in
`autobuild/FABLE_OWED.md`; no step runs on `fable`.
