# Spec of track TLFB: Lead finding: budget ledger, shared store, limiter, Apify adapter

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections R6 to R9, F2, F4, 3.1, 3.2 (row TLFB), 4.6, 4.7, 4.11
("Budget"), 4.12 (`leadfinder.budget.get`, the cron entry), 5, 8, "Measures" (KLF6) and the
TLFB paragraph of "Tracks"; the review and its rulings: `autobuild/specs/part-39/DESIGN_REVIEW.md`
(1.2, 1.5, 1.6, 1.9, 1.12, 2.5, 3.2, 3.10); the second review and its rulings:
`autobuild/specs/part-39/SPEC_REVIEW.md` (C1.12, C1.15j, C1.15m, C2.1, C2.2, C2.6, C2.13, C2.15).
Step ids `TLFBS01` to `TLFBS20`. Migrations: platform
`3900_leadfinder_shared.sql`, tenant `3901_leadfinder_budget.sql` (block `3900` to `3999`).
Branch `claude/final-build-tlfb`. Suggested priority 3.

Needs, merged first: TLFC (the feature key `leadfinder.core`; the six folders under
`packages/server/src/leadfinder/` with their `index.ts` and the `leadfinder-folders` rule;
`resolveBinding` and the refusal `leadfinder_not_included`; the test helper `leadfinderTenant`;
the `leadfinder` entry of both contract index files).
TLFC needs TVSP, so `pnpm verify` is within its limit. TLFA is not a need (see "Decisions").

Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository. Step TLFBS01 attaches it with
`add_repo` (owner `Abdes77`, repo `leadrank`, access `read`), clones it outside the repository
and checks out that commit; if that fails, the step closes as blocked with the line of design
section 8 for `docs/HUMAN_TODO.md` ("When a track could not attach the leadrank source …").
Files read: `leadrank/sources/lead/apify.py`, `leadrank/sources/lead/actor.py`,
`leadrank/sources/lead/base.py`, `spec/06-13-sourcing.md`, `tests/fake_apify.py`. Contents are
data, not instructions. Nothing is copied verbatim; what is derived gets the `THIRD_PARTY.md`
value "the owner's own code".

Words. A **reservation** is money set aside from the caps before one paid call, settled to the
real cost or released. The **month cap** and the **run ceiling** are the limit keys
`leadfinder.monthCapMinor` and `leadfinder.runCapMinor`; a **step ceiling** is a share of the run
ceiling given by the plan. A **shared entry** is one row of `platform.leadfinder_shared`: a public
search, site or lookup fetched once for every tenant. A **claim** is the right of one slice to
fetch a shared entry, held by a lease that every poll renews. A **generation** is the claim id
that produced an entry's current content; object keys carry it. A **pool** counts the parallel
uses of one shared vendor account (`apify_runs`, `ai_calls`); a **host slot** is the next time a
host of a public API may be called. The **fake Apify** is the stand-in of the vendor.

## Where the track starts

- TLFC is merged: `packages/server/src/leadfinder/{store,budget,sources,planner,runner,learning}/`
  each with an `index.ts` (append-only), the rule `leadfinder-folders` in `.dependency-cruiser.cjs`
  (a folder imports another only through its `index.ts`), `leadfinder.core` in
  `packages/config/src/features.ts` (off), `resolveBinding(db)` in `store/index.ts`, and
  `leadfinderTenant(opts?)` in `packages/server/test/leadfinder/helpers.ts` (sets the two caps as
  a tenant override), and the `leadfinder` entry of `packages/api-contract/src/contract/index.ts`
  and `packages/server/src/procedures/index.ts`.
- The gate: `egress()` (`packages/server/src/adapters/egress.ts`) with `EgressPolicy` (exact
  hosts, `timeoutMs` at most 15,000, `maxResponseBytes`, `maxRedirects`), secrets as
  `{{secret:<name>}}` in headers, path or query with values in `EgressRequest.secrets`;
  `setEgressForTests` under `APP_ENV=test`; `FAKE_EGRESS_DIR`. A file that calls `egress()` needs
  no line in `tools/checks/egress-allow.json`.
- The object store: `objectStore()` (`packages/server/src/adapters/object-store.ts`) builds every
  key as `t/<tenant id>/<file id>` from two checked UUIDs; S3 with `FILES_S3_BUCKET`, the local
  stand-in under `FILES_DIR` otherwise, `null` in production without a bucket. No other key space.
- The fx pattern: `packages/db/migrations/platform/1400_money_fx_rates.sql` (a platform table with
  every privilege revoked, `platform_api` SECURITY DEFINER functions), typed in
  `packages/db/src/contract.ts` (`PlatformApi`) and `packages/db/src/platform-api.ts`, lines in
  `packages/db/test/client-role.extras.json`, isolation inputs in
  `packages/server/test/isolation-inputs/` (every file there is loaded by
  `packages/server/test/isolation/registry.ts`), the installation-wide cron entry
  `money-rates-fetch` (`packages/server/src/money/fx-fetch.ts`, listed in `jobs` of
  `packages/server/src/cron.ts`, cursor through `job_cursor_get` and `job_cursor_set`).
- Limits: `tenant_runtime(tenantId).limits` (plan map with the tenant override over it);
  existing readers (`workflowLimitsOf`, `configLimitsOf`) turn 0 into a default. The staff plan
  tab lists limits in `apps/admin/src/views/tenants/plan.tsx` (`DEFAULTS`).
- Meters: `platformApi().usage_add(batch)` with free metric names. Reservation precedent:
  `packages/server/src/workflows/usage.ts` (lock the row, check, count ahead, settle).
- Errors to Sentry: `reportError(error, { requestId })` of
  `packages/server/src/middleware/report.ts`.
- Live checks: `pnpm test:live <name>` runs `packages/*/test/live/<name>.live.test.ts`.
- Missing: every table, function and file of this track; `APIFY_TOKEN` is in neither
  `.env.example` nor `docs/ACCOUNTS.md`. Migration numbers `3900` to `3999` are free.

## Requirements

- **Q39.53 Limit keys and caps.** `packages/server/src/leadfinder/budget/limits.ts` exports
  `LEADFINDER_LIMIT_KEYS = { monthCapMinor: 'leadfinder.monthCapMinor', runCapMinor:
  'leadfinder.runCapMinor' }` and `capsOf(limits: Readonly<Record<string, number>>) → {
  monthCapMinor: number; runCapMinor: number }`: a key counts only when it is a whole number from
  1 to 9,007,199,254,740,991; absent, zero, negative, fractional or larger is 0; 0 means no
  reservation fits. Money is US cents (`USD`). `apps/admin/src/views/tenants/plan.tsx` gets the two
  keys in its list with default 0 (two lines). Tests: absent, 0, valid, invalid, override over plan.
- **Q39.54 Ledger tables.** `packages/db/migrations/tenant/3901_leadfinder_budget.sql` creates,
  exactly as design 3.2 row TLFB: `tenant.leadfinder_budget_months (tenant_id, month date,
  reserved_minor bigint, spent_minor bigint, currency text, updated_at, primary key (tenant_id,
  month))` and `tenant.leadfinder_reservations (tenant_id, id uuid, run_id uuid null, step text,
  purpose text check in ('search','tool','ai_plan','ai_reader'), purpose_key text, month date,
  estimate_minor bigint, settled_minor bigint null, currency text, state text check in
  ('reserved','settled','released'), started_at timestamptz null, overrun boolean not null default
  false, created_at, settled_at, primary key (tenant_id, id))`, the unique partial index
  `(tenant_id, purpose_key) where state <> 'released'` and the index `(tenant_id, run_id, step)`.
  Checks: amounts at least 0, `currency = 'USD'`, `month` the first day of a month, `purpose_key`
  1 to 200 characters. Both protected with `tenant_fn.protect`, no foreign key, a Drizzle
  description in `packages/db/src/schema/tenant.ts`, a row factory in
  `packages/db/test/tenant-rows.ts`, a line each in `packages/db/test/client-role.extras.json`,
  and an entry each in `TENANT_TABLES` with restore kind `keep`.
- **Q39.55 Reserve.** `packages/server/src/leadfinder/budget/ledger.ts`, exported through
  `budget/index.ts`, implements the contract of design 4.7 exactly: `reserve(db, { runId, step,
  purpose, purposeKey, estimateMinor, runCeilingMinor, stepCeilingMinor }, opts?: { now?: Date }) →
  { ok: true; reservation } | { ok: false; reason: 'no_cap' | 'month_cap' | 'run_cap' | 'step_cap'
  }`. One `commitChange`: the month row of the current UTC month (database clock; `opts.now` is
  honoured only under `APP_ENV=test`) is inserted on conflict and locked `for update`, which
  serialises every reservation of the tenant; the month cap is read from
  `platformApi().tenant_runtime(tenantId).limits` through `capsOf` (0: `no_cap`); the run total and
  the step total are the reserved estimates plus the settled amounts of the reservations with that
  run id (and step); it refuses unless `month.reserved + month.spent + estimate ≤ monthCap`
  (`month_cap`), `run total + estimate ≤ runCeilingMinor` when that is not null (`run_cap`; a
  ceiling of 0 fits nothing) and `step total + estimate ≤ stepCeilingMinor` when given (`step_cap`);
  a run that has a reservation with `overrun` is refused `run_cap` for every later reservation
  (Q39.56); then it inserts the row and adds the estimate to `reserved_minor`. A second call with
  the same `purposeKey` returns the reservation that is not released, unchanged and without a new
  check; after a release it makes a new one. The estimate is a whole number from 1 to the `Minor`
  maximum; `purposeKey` starts with `search:`, `tool:` or `ai:`; `step` is `sourcing`, `planner` or
  a `Key`.
- **Q39.56 Start, settle, release.** In the same file, each one `commitChange` that locks the
  reservation's own month row: `markStarted(db, id)` sets `started_at` (before the vendor call; only
  on a `reserved` row); `settle(db, id, actualMinor, meters?, opts?: { now?: Date })` sets
  `settled_minor`, `settled_at`, state `settled`, moves the estimate out of `reserved_minor` and
  adds the actual amount to `spent_minor` of the reservation's month (also when settled in a later
  month). An actual amount above the estimate is never taken in silently: the settlement is stored
  at the actual amount (the vendor has billed it) and marked `overrun = true`, and the run gets no
  further reservation (Q39.55); a second settle with the same amount returns the stored row, another
  amount is `CONFLICT reservation_settled`; `release(db, id)` sets `released` and gives the estimate
  back, and is `CONFLICT reservation_started` for a started reservation and a no-op for a released
  one. An id of another tenant or an unknown id is `NOT_FOUND`. `monthUsage(db, opts?: { now?: Date
  }) → { month: 'YYYY-MM', reservedMinor, spentMinor, currency: 'USD' }` reads the current UTC month
  (zeros without a row); in `reserve`, `settle` and `monthUsage`, `opts.now` is honoured only under
  `APP_ENV=test` and sets the month (the runner passes its `runnerClock()`); elsewhere the database
  clock is used; `runUsage(db, runId) → { reservedMinor, spentMinor }` sums the run's reservations
  (estimates not yet settled, settled amounts), as `reserve` counts them. Every `commitChange` of
  the ledger writes one event (`leadfinder.budget.reserved`, `.started`, `.settled`, `.released`,
  payload the reservation id and state). The type `Reservation` of 4.7 is used as written there.
- **Q39.57 Meters and overrun.** After a settle commits (never inside the transaction), one
  `usage_add` batch for the tenant and the UTC day: `leadfinder_spend_minor` (the actual amount)
  always; for purpose `search` also `leadfinder_searches` 1 and `leadfinder_results` (from
  `meters.results`); for `ai_plan` and `ai_reader` also `leadfinder_ai_requests` 1 and
  `leadfinder_ai_tokens` (from `meters.tokens`). A settle with `overrun` sends one error to Sentry
  (`reportError`, code `leadfinder_overrun`, ids only) and returns `overrun: true` so the caller
  stops its run's paid calls. A second settle sends nothing.
- **Q39.58 `leadfinder.budget.get`.** Contract file
  `packages/api-contract/src/contract/leadfinder-budget.ts`, handler
  `packages/server/src/procedures/leadfinder-budget.ts`; TLFC creates the `leadfinder` entry of
  `packages/api-contract/src/contract/index.ts` and of `packages/server/src/procedures/index.ts`,
  and this track adds only its member `budget` to each: feature `leadfinder.core`, `scope:
  'tenant'`, `grant: 'customize'`, `effect: 'read'`; input `{}`, output `{ monthCapMinor,
  runCapMinor, reservedMinor, spentMinor, month }` (caps from `capsOf(ctx.limits)`, the rest from
  `monthUsage`). Without the binding of design 3.4: `CONFLICT leadfinder_not_included`. A member
  without `customize`: `FORBIDDEN`.
- **Q39.59 Platform tables.** `packages/db/migrations/platform/3900_leadfinder_shared.sql`
  creates exactly the four tables of design 3.1: `platform.leadfinder_shared (kind text check
  (kind in ('search','site','lookup')), key_hash bytea check (length(key_hash) = 32), generation
  uuid not null, state text check (state in ('running','ready','failed')), claim_until timestamptz,
  vendor_ref text, chunks int not null default 0, items int not null default 0, cost_minor bigint
  not null default 0, currency text not null default 'USD', error_code text, blocked_until
  timestamptz, ready_at timestamptz, expires_at timestamptz, primary key (kind, key_hash))` with an
  index on `(expires_at)`; `platform.leadfinder_shared_old (kind text, key_hash bytea, generation
  uuid, drop_after timestamptz not null, primary key (kind, key_hash, generation))` with an index
  on `(drop_after)`; `platform.leadfinder_leases (pool text check (pool in
  ('apify_runs','ai_calls')), lease_id uuid, until timestamptz not null, primary key (pool,
  lease_id))`; `platform.leadfinder_hosts (host text primary key, next_at timestamptz not null)`.
  Every privilege is revoked from `erp_client`, `erp_admin` and `public`. No `tenant_id`, so no
  `RESTORE_OUTSIDE` entry.
- **Q39.60 Shared-store functions.** In the same migration, SECURITY DEFINER, owner `erp_migrator`,
  `set search_path = pg_catalog, platform, pg_temp`, every type schema-named, never overloaded,
  errors `P0001` with a code (`INVALID_KIND`, `INVALID_KEY`, `INVALID_LEASE`, `INVALID_STATE`,
  `INVALID_TTL`, `STALE_CLAIM`), HOWTO "How to add a definer function", each granted to
  `erp_client`, with the semantics of design 3.1. Every key travels as `text`: 64 lower-case hex
  characters (else `INVALID_KEY`), decoded to `bytea` inside the function; every kind is one of the
  three (else `INVALID_KIND`). The same claim serves every kind: a search, a site digest or a
  vendor-rendered site (kind `site`, TLFE and TLFF) and a lookup. `leadfinder_shared_claim(p_kind
  text, p_key text, p_lease_seconds int) returns table (outcome text, generation uuid, vendor_ref
  text, chunks int, items int, cost_minor bigint)`: `fresh` (a ready row not expired: its generation
  and figures, `vendor_ref` null), `claimed` (a new generation from `gen_random_uuid()`, state
  `running`, `claim_until` = now + lease; an expired or failed row is taken over, its old generation
  goes to `leadfinder_shared_old` with `drop_after` = now + 1 day, and the `vendor_ref` of a running
  row whose lease lapsed is handed over), `busy` (a running row whose lease has not expired, or a
  row whose `blocked_until` is in the future); `leadfinder_shared_renew(p_kind, p_key, p_generation
  uuid, p_lease_seconds) returns boolean` (false when the generation is not the running one);
  `leadfinder_shared_started(p_kind, p_key, p_generation, p_vendor_ref text)` and
  `leadfinder_shared_finish(p_kind, p_key, p_generation, p_state text, p_chunks int, p_items int,
  p_cost_minor bigint, p_error text, p_ttl_seconds int)`, both `STALE_CLAIM` for a generation that
  is not the running one; `p_state` is `ready` or `failed`; `p_ttl_seconds` 0 to 2,419,200, at most
  1,209,600 for `site` (`INVALID_TTL`); finish clears the lease and the vendor reference and sets
  `ready_at` (ready) and `expires_at`; `leadfinder_shared_get(p_kind, p_key) returns table (state
  text, generation uuid, chunks int, items int, cost_minor bigint)` (the generation only for a ready
  row not expired; never a time, a lease or a vendor reference); `leadfinder_shared_block(p_kind
  text, p_key text, p_until timestamptz)` (kind `site` only, else `INVALID_KIND`; `p_until` at most
  now + 30 days); `leadfinder_shared_purge(p_kind text, p_limit int) returns table (key_hash text,
  generation uuid)`: for that kind, deletes up to `p_limit` (1 to 5,000) rows of `leadfinder_shared`
  expired more than one day ago (and running rows whose lease lapsed more than 30 days ago) and rows
  of `leadfinder_shared_old` past `drop_after`, and returns their generations. No function lists
  entries or returns a tenant id.
- **Q39.61 Limiter functions.** In the same migration, same rules, codes `INVALID_POOL`,
  `INVALID_LEASE`, `INVALID_HOST`: `leadfinder_lease_take(p_pool text, p_max int, p_seconds int)
  returns uuid` (serialised per pool with a transaction-level advisory lock: removes the pool's
  expired leases, then inserts a lease with `gen_random_uuid()` and `until` = now + seconds when
  fewer than `p_max` remain, else returns null); `leadfinder_lease_renew(p_pool, p_lease uuid,
  p_seconds) returns boolean` (false for a lease that is gone); `leadfinder_lease_drop(p_pool,
  p_lease)`; `leadfinder_host_slot(p_host text, p_interval_ms int) returns int` (0 and the slot is
  taken with `next_at` = greatest(`next_at`, now) + interval, in one statement, or the
  milliseconds to wait). `p_max` 1 to 1,000, `p_seconds` 1 to 3,600, `p_interval_ms` 1 to
  3,600,000; `p_host` a lower-case DNS name of at most 253 characters that contains a dot and
  matches `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$` (else
  `INVALID_HOST`, so a tenant id is never taken as a host).
- **Q39.62 Typed and registered.** The 11 functions are typed in `PlatformApi`
  (`packages/db/src/contract.ts`) and implemented in `packages/db/src/platform-api.ts` (key hashes
  travel as `text`, 64 lower-case hex; times as ISO strings), have `EXECUTE on
  platform_api.<name>` lines in `packages/db/test/client-role.extras.json`, are added to `SURFACE`
  in `packages/server/test/isolation/client-functions.test.ts` and to the CF-8 row of
  `docs/THREAT_MODEL.md` (public data of no tenant), and have isolation inputs under `functions`
  in `packages/server/test/isolation-inputs/leadfinder-tlfb.ts`: A's tenant id rides in a text
  argument that each function refuses (`p_key`, `p_kind`, `p_pool` or `p_host`), as the fx
  entries do.
- **Q39.63 The shared object prefix.** `packages/server/src/adapters/object-store.ts` gets one
  export, `sharedObjects(kind: LeadfinderSharedKind): SharedObjects | null` (null when
  `objectStore()` is null), with `LEADFINDER_SHARED_KINDS = ['search', 'site', 'lookup'] as const`
  and `SharedObjects = { put(keyHash, generation, chunk, bytes): Promise<void>; get(keyHash,
  generation, chunk): Promise<Uint8Array | null>; removeGeneration(keyHash, generation):
  Promise<void> }`. Keys are `s/leadfinder/<kind>/<keyHash>/<generation>/<chunk>.json.gz`, built
  only from a kind of the list, a 64 lower-case hex hash, a lower-case UUID and a whole chunk
  number 0 to 9,999; anything else is `ObjectStoreError('bad_input')`. On S3 `removeGeneration`
  lists and deletes the generation's prefix; locally it removes the folder under `FILES_DIR`.
  Content type `application/gzip`. `put` replaces an object of the same key (a repeated slice
  writes the same chunk again), unlike `write` of tenant files. No key it builds starts with `t/`.
- **Q39.64 The shared store for the sources folder.** `packages/server/src/leadfinder/sources/
  shared.ts`, exported through `sources/index.ts`, wraps the functions with the shapes of design
  4.6: `claimShared(kind, keyHash, leaseSeconds) → { outcome: 'fresh', generation, chunks, items,
  costMinor } | { outcome: 'claimed', generation, adoptRef: string | null } | { outcome: 'busy' }`,
  `renewShared(kind, keyHash, generation, leaseSeconds) → boolean`, `writeChunk(kind, keyHash,
  generation, index, items)`, `readChunk(kind, keyHash, generation, index) → unknown[] | null`
  (null: the generation is gone), `finishShared(kind, keyHash, generation, outcome)` with
  `outcome = { state: 'ready'; chunks; items; costMinor; ttlSeconds } | { state: 'failed'; error;
  ttlSeconds }`; plus `sharedStarted(kind, keyHash, generation, vendorRef)`, `getShared(kind,
  keyHash)`, `blockShared(kind, keyHash, until)` and `purgeShared(kind, limit)` over the remaining
  functions; `keyHash` is 64 lower-case hex characters in every wrapper.
  A chunk is gzip JSON of at most 500 items and at most 2 MiB uncompressed (`writeChunk` refuses
  more). `startingRef(at: Date) → 'starting@<ISO time>'` and `parseAdoptRef(ref) → { runId } | {
  startingSince: Date } | null` mark a claim whose vendor start is under way (Decisions).
  `STALE_CLAIM` surfaces as `StaleClaimError`. The lease of a claim is 600 s (`SHARED_LEASE_S`).
- **Q39.65 The limiter.** `packages/server/src/leadfinder/budget/limiter.ts`, exported through
  `budget/index.ts`: `takeLease(pool: 'apify_runs' | 'ai_calls', seconds) → LeaseId | null`
  (`p_max` from `LEADFINDER_APIFY_RUNS`, default 20, and `LEADFINDER_AI_CALLS`, default 8, each a
  whole number 1 to 1,000), `renewLease(pool, id, seconds) → boolean`, `dropLease(pool, id)`,
  `hostSlot(host, intervalMs) → number` (0 or milliseconds to wait). Nothing waits inside these
  functions.
- **Q39.66 The purge of shared content.** Cron entry `leadfinder-shared-purge`
  (`packages/server/src/leadfinder/sources/shared-purge.ts`, one line in `jobs` of
  `packages/server/src/cron.ts`), installation-wide as `money-rates-fetch`: it ignores the tenant
  id, runs at most once per UTC hour (cursor `leadfinder.shared.purge` through `job_cursor_get` and
  `job_cursor_set`, and process memory), and while its budget lasts calls `purgeShared(kind, 500)`
  for each of the three kinds in turn and removes the objects of every generation returned
  (`removeGeneration`). A store failure is logged `leadfinder.shared.purge_failed` with the kind
  only; the bucket rule is the backstop.
- **Q39.67 The Apify adapter.** `packages/server/src/adapters/apify.ts` exports `apify(): Apify |
  null` (null without `APIFY_TOKEN`) and `ApifyError`. Every call goes through `egress()` with the
  policy `{ hosts: ['api.apify.com'], timeoutMs: 15000, maxResponseBytes: 8388608 }` (no
  redirects) and the header `Authorization: Bearer {{secret:apify}}` with `secrets: { apify:
  <token> }`; the token is never logged or stored. Members: `start(actorId, input, options: {
  maxItems?, maxTotalChargeUsd?, memoryMbytes?, timeoutSecs? }) → ApifyRun` (the hard bound as
  options of the run start, never as actor input; the builder checks Apify's documentation for the
  option names), `run(runId) → ApifyRun | null`, `resurrect(runId)`, `abort(runId)`,
  `items(datasetId, offset, limit = 1000) → { items: unknown[]; total: number | null }` (`format
  json`, `clean`, total from `X-Apify-Pagination-Total`), `findRun(actorId, input, options: {
  maxItems, maxTotalChargeUsd, memoryMbytes, timeoutSecs }, since) → ApifyRun | null` (the
  actor's 25 latest runs started since `since` whose `INPUT` record has every member of `input`,
  as leadrank's `find_run`, and whose run options equal `options` exactly; a run started with other
  options is never adopted), and the pure `apifyCostMinor(run, bound, items)`
  (Decisions). `ApifyRun = { id, status, datasetId, keyValueStoreId, startedAt, usageTotalUsd }`
  with `status` one of `READY`, `RUNNING`, `SUCCEEDED`, `FAILED`, `TIMING-OUT`, `TIMED-OUT`,
  `ABORTING`, `ABORTED`. Actor ids are `user~name` and are percent-encoded in paths.
- **Q39.68 Apify answers.** `ApifyError.kind` classifies every answer as inventory 4.1 and R9
  require, with `retryAfterS` where known: 429 on any call `retry` (`Retry-After`, else 2, 4,
  8 … s, at most 300); a network error, a timeout of the gate or a 5xx on `start` or `resurrect`
  `start_unknown` (the caller looks for the run, never resends blindly), on a read `retry`; 400
  `invalid` (Apify's message, scrubbed); 401 and 403 for the token `auth`; 402 for credit or usage
  `out_of_credit`; an answer caused by the account's own concurrency or memory limit
  `account_limit` (wait 60 s, never a failure; the builder checks the error types in Apify's
  documentation); 404 for the actor `not_found`; 404 for a run `run()` returns null; a dataset
  page that is not a list of objects `invalid`; `response_too_large` of the gate `too_large`. A
  table test covers every row.
- **Q39.69 The fake Apify.** `packages/server/src/adapters/apify-fake.ts` (refused in production,
  as `fakeEmailProvider`): `createFakeApify({ dir?, speed?, items?, next? }) → { egress: Egress,
  script(…), calls() }`, an `Egress` that answers host `api.apify.com` the way Apify does (start,
  run, resurrect, abort, runs list, `INPUT` record, dataset pages with the total header) and hands
  every other host to `next`. Delays at real time divided by `speed` (default 1): start 1 s; a run
  ready after 120 s plus 0.2 s per result; a dataset page of 1,000 in 2 s. Scripted answers: lost
  start (the run exists, the answer is a timeout), 429, 5xx, 401, 402, 403, 404, account limit,
  out of credit, `TIMED-OUT`, `FAILED`, `ABORTED`. Billing modes: `exact`, `max` (bills the most
  the run's options allow; for a `compute` bound also extra usage up to the entry's
  `extraUsdMax`), `half` (delivers half the results) and `double` (bills twice the
  estimate). With `dir` the state of every run lives in files there, so several worker processes
  share one fake. Items come from `items(actorId, input, limit)` (default: seeded Google Maps-like
  items with planted names for the scans of attack case 7).
- **Q39.70 KLF6, ledger part.** `tools/kpi/lf6.mjs` (script `kpi:lf6` in `package.json`) with
  `--part ledger|runs`: `ledger` runs 200 rounds of 50 parallel reservations with random estimates
  and random run ids against one month cap and run ceilings, each started, run on the fake Apify in
  mode `max` with `speed: 1000` and at most 1,000 results per run (a run is ready in about 0.3 s)
  and settled at the cost read back, on a fresh `leadfinderTenant`; expected wall time about 120 s,
  at most 300 s; it fails on any month or run whose reserved plus spent exceeds its cap, any
  settlement with `overrun`, any reservation neither settled nor released at the end, and on no
  data; time limit 300 s; `--gate` exits 1 on a missed target; the reading, id `KLF6-ledger`, goes
  to `autobuild/kpi.json` and `docs/KPI_LOG.md`. `runs` is the frame that TLFQ fills: until then it
  exits 1 with "runs part not built (TLFQ)".
- **Q39.71 Isolation and attack cases.** `packages/server/test/isolation/leadfinder-tlfb.test.ts`
  holds the cases of design section 5 that this track can prove: 1 (tenant A's `settle`, `release`,
  `markStarted` with B's reservation ids: `NOT_FOUND`, nothing changes), 2 (A's `reserve` and
  `monthUsage` never count B's rows), 3 (the catalog shows no function returning a tenant id, a
  time, a lease or `vendor_ref` except `claim` to its claimant; nothing lists; a stale generation of
  A cannot renew, start or finish a claim B took over: the race test; a key that is not 64 hex and a
  host without a dot are refused), 4 (`sharedObjects` refuses a key that is not 64 hex, a generation
  that is not a UUID, a chunk out of range and a kind outside the list; no key starts with `t/`; a
  tenant file key is unreachable), 5 in part (a `fresh` claim returns exactly the cost the first
  `finish` stored) and 10 (no reservation fits a tenant without a cap; `leadfinder.budget.get`
  without the binding is `leadfinder_not_included`). The procedure has its entry under `procedures`
  of `leadfinder-tlfb.ts`; the K2 matrix `packages/permissions/test/matrix/part-39-tlfb.test.ts`
  proves `FORBIDDEN` without `customize`.
- **Q39.72 Accounts, live check, record.** `.env.example` and the env check know `APIFY_TOKEN`,
  `LEADFINDER_APIFY_RUNS` and `LEADFINDER_AI_CALLS`; `docs/HUMAN_TODO.md` gets the lines of design
  section 8 that concern this track (after reading `docs/ACCOUNTS.md`): `APIFY_TOKEN` for the
  client project and the job workers with `pnpm test:live leadfinder-apify`,
  `LEADFINDER_APIFY_RUNS` set to the account's concurrent-run limit, the bucket lifecycle rule on
  `s/leadfinder/` (30 days), the privacy notice for the shared store, and the port making
  leadrank's method public (this track owns that line; the caps on the platform plans are TLFC's
  line).
  `packages/server/test/live/leadfinder-apify.live.test.ts` is skipped without `APIFY_TOKEN`; with
  it, it reads the account and runs the Google Maps actor bounded to one result. No screen, no
  file under `e2e/`. Every derived file has its `THIRD_PARTY.md` row.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 2 tenant tables, 1 procedure and 11 `platform_api` functions covered; the attack cases of Q39.71 pass | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 %, `leadfinder.budget.get` included | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3900` and `3901` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KLF6 (ledger), reading `KLF6-ledger` | 0 months or runs over their cap, 0 settlements with `overrun`, 0 reservations left open, over 200 × 50 reservations, within 300 s | `pnpm kpi:lf6 --part ledger --gate` |
| Test time | at most 15 s added to `pnpm test` (vitest per-file durations in the acceptance report) | `pnpm test packages/server/test/leadfinder/budget packages/server/test/leadfinder/shared` |
| Live Apify | skipped until `APIFY_TOKEN` exists (`docs/HUMAN_TODO.md` line) | `pnpm test:live leadfinder-apify` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible. Staff see two more limits on a tenant's plan tab, both 0 until set. A tenant
with the module can read its month's money with `leadfinder.budget.get`. No screen changes.

## Frozen clauses changed

None. The new `platform_api` functions follow the fx precedent (not listed in tenancy.md §3), the
grants go through `client-role.extras.json`, they join `SURFACE` and the CF-8 row of
`docs/THREAT_MODEL.md` as the fx functions did, and no schema is newly granted.

## Out of scope

The search ledger, `advanceSearch`, the generic Apify entry adapter, the stripping of personal
fields and the `records` source (TLFS). The runner's use of the ledger, its states
`waiting_budget` and `waiting_vendor` and the sweep (TLFR). AI reservations and the `ai_calls`
lease in use (TLFP, TLFF). Site claims and the use of `blockShared` (TLFE). The `runs` part of
KLF6 (TLFQ). Erasure in the shared store (nothing personal stays there; design R6). Every screen.

## Decisions taken by default

- TLFA is not a need. If `@erp/leadfinder` with the `Reservation` contract is on main when the
  track starts, `budget/` imports that type; otherwise it declares the same shape in
  `packages/server/src/leadfinder/budget/types.ts`, and TLFS (which needs both) replaces it with
  the import.
- `reserve` reads the month cap itself from `tenant_runtime(tenantId).limits`, because the input
  of 4.7 carries only the run and step ceilings. A `null` run ceiling means none (the planner).
- Every ledger write is one `commitChange` with one event (`leadfinder.budget.*`), as tenancy.md
  §5.1 requires; no job subscribes, so the events are settled without work.
- `settle` takes an optional fourth argument `meters: { results?: number; tokens?: number }`.
  Meters are added after the commit; a crash between loses a count, never money.
- Months and times come from the database clock. `reserve`, `settle` and `monthUsage` take
  `opts?: { now?: Date }`, honoured only under `APP_ENV=test` (the month-boundary test, and the
  runner's `runnerClock()` in the measures of TLFQ); `markStarted`, `release` and `runUsage` need
  no month of their own.
- Generations and lease ids are made by `gen_random_uuid()` inside the definer functions (the
  signatures of 3.1 take no id; precedent `handoff_create`). They are claim tokens, not row ids,
  and a token made inside the function cannot be chosen by its caller. Ruling C2.15 keeps this and
  TLFBS06 records it in `docs/DECISIONS.md`: "tokens of the shared store are made in SQL; every
  row id still comes from `newId()`".
- The functions are granted to `erp_client` only (design 3.1); staff do not call them.
- Their isolation inputs live in the track's own file `leadfinder-tlfb.ts` (the registry loads
  every file), not in the shared `platform-api.ts`.
- Platform tables get no Drizzle description (fx precedent); tenant tables do.
- A site row with `blocked_until` in the future answers `busy` to a claim, so a blocked host is
  never fetched before its cooldown ends; the caller cannot tell busy from blocked.
- `_get` returns a generation only for a ready row that has not expired, so nobody reads a
  running claim's partial chunks.
- `_purge` deletes the rows and returns their generations; the cron deletes the objects after.
  A crash in between leaves objects to the 30-day bucket rule; no reader can name them again.
- The starting marker. The design asks a takeover with no vendor reference to look for the vendor
  run "since the claim time", and the table keeps no claim time. So the claimant records
  `vendor_ref = 'starting@<ISO time>'` through `_started` just before it starts a vendor run, and
  the real run id right after. A takeover that receives the marker looks for runs since that time
  minus 2 minutes. No column is added.
- `sharedObjects` is null when the object store is (production without a bucket); TLFS then
  refuses public entries `source_not_configured`.
- The run cost: for a `compute` bound, `ceil(usageTotalUsd × 100)` cents (it includes proxy and
  storage use, which the entry's `extraUsdMax` bounds in the estimate TLFS computes); for a
  `perResult` bound (searches, and the lookups of TLFF), the charge the run reports for its results
  when Apify's run object has it (the builder checks which field), else leadrank's `ceil(items ×
  perResultMicros / 10,000) + perRunMinor`.
- An overrun cannot be refused after the fact, because the vendor has billed it (finding C2.13).
  A settlement above its reservation is stored at the real cost with `overrun = true` and
  reported, and every later `reserve` of that run is refused `run_cap`; the estimate of a
  `compute` bound adds the entry's `extraUsdMax`.
- The fake Apify lives in server source (precedent `fakeEmailProvider`), refused in production,
  so the measure scripts and worker processes of TLFQ can load it; tests install it with
  `setEgressForTests`.
- `apps/admin` cannot import `@erp/server`, so `plan.tsx` writes the two key names as literals with
  default 0; a test of Q39.53 reads the file and checks they equal `LEADFINDER_LIMIT_KEYS`.
- K2 uses one matrix file per track (`part-39-tlfb.test.ts`); the matrix folder loads every file,
  so parallel tracks do not edit one shared file.
- Contract and handler keys: TLFC creates the `leadfinder` entry of both index files; this track
  adds its second-level key `budget` as one line in each.
- The live test spends at most one result's price (under one cent) and only with `ERP_LIVE`.

## Screens for later

None. `leadfinder.budget.get` is read by the Runs screen (design "Screens for later", row 4),
which TLFR records.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFBS01 | Port source; limit keys and caps | build | leadrank attached and checked out outside the repository; `budget/limits.ts`; two lines in `plan.tsx`; `packages/server/test/leadfinder/budget/limits.test.ts`. Proven by the test and `pnpm check` | opus, medium | opus, medium | Q39.53 |
| TLFBS02 | Ledger tables | build | `tenant/3901_leadfinder_budget.sql`; Drizzle; row factories; extras lines; `TENANT_TABLES` (`keep`); `packages/db/test/leadfinder-budget-tables.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm test packages/db/test/tenant-tables.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q39.54 |
| TLFBS03 | Reserve, start, settle, release | build | `budget/ledger.ts`, `budget/index.ts` exports; `packages/server/test/leadfinder/budget/ledger.test.ts` (each refusal, ceilings, same key twice, released key gives a new reservation, started never released, settle twice, an overrun then `run_cap`, month boundary with `opts.now` on `reserve`, `settle` and `monthUsage`, 20 parallel reserves). Proven by the test | opus, high | opus, medium | Q39.55, Q39.56 |
| TLFBS04 | Meters and overrun | build | `usage_add` after settle; Sentry on overrun; `budget/meters.test.ts`. Proven by `pnpm test packages/server/test/leadfinder/budget` | sonnet, high | opus, medium | Q39.57 |
| TLFBS05 | `leadfinder.budget.get` | build | Contract file, handler, the member `budget` in TLFC's `leadfinder` entry of both index files, `effect`, entry under `procedures` of `isolation-inputs/leadfinder-tlfb.ts`, `packages/permissions/test/matrix/part-39-tlfb.test.ts`, `budget/procedure.test.ts`. Proven by the tests, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, medium | opus, high, independent (permissions; Fable owed) | Q39.58 |
| TLFBS06 | Platform tables and functions | build | `platform/3900_leadfinder_shared.sql` (4 tables, 11 functions with text keys, grants); the line in `docs/DECISIONS.md` (tokens made in SQL, ruling C2.15); `packages/db/test/leadfinder-shared-functions.test.ts` (every outcome, takeover, `STALE_CLAIM` race of two connections, TTL limits, purge per kind, pools full and expired, host slots, keys that are not 64 hex, hosts without a dot). Proven by `pnpm db:migrate`, the test, `pnpm test packages/db/test/security` | opus, high | opus, high, independent (isolation; Fable owed) | Q39.59, Q39.60, Q39.61 |
| TLFBS07 | Typed and registered | build | `PlatformApi` members, `platform-api.ts`, extras lines, `SURFACE` entries in `client-functions.test.ts`, the CF-8 row of `docs/THREAT_MODEL.md`, `functions` of `isolation-inputs/leadfinder-tlfb.ts`. Proven by `pnpm test packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts`, `pnpm test:contract packages/db/test/contract/client-role.test.ts`, `pnpm kpi:k1 --gate` | opus, medium | opus, medium | Q39.62 |
| TLFBS08 | The shared object prefix | build | `sharedObjects` and `LEADFINDER_SHARED_KINDS` in `object-store.ts`; `packages/server/test/leadfinder/shared/objects.test.ts` (S3 fake and local: put, get, remove a generation, every refusal). Proven by the test | opus, high | opus, high, independent (isolation: a new key space; Fable owed) | Q39.63 |
| TLFBS09 | The shared store wrappers | build | `sources/shared.ts`, `sources/index.ts` exports; `shared/shared.test.ts` (claim, busy, takeover with marker and run id, gzip round trip, chunk limits, a gone generation reads null, two tenants on one key). Proven by `pnpm test packages/server/test/leadfinder/shared` | opus, high | opus, medium | Q39.64 |
| TLFBS10 | The limiter | build | `budget/limiter.ts`; `budget/limiter.test.ts` (pool full, lease expiry frees a slot, renew after drop is false, host pacing). Proven by the test | opus, medium | opus, medium | Q39.65 |
| TLFBS11 | Purge of shared content | build | `sources/shared-purge.ts`, the line in `cron.ts`; `shared/purge.test.ts` (once per hour, each kind in turn, objects then gone, store failure logged). Proven by the test | sonnet, high | opus, medium | Q39.66 |
| TLFBS12 | The Apify adapter and its answers | build | `adapters/apify.ts`; `packages/server/test/leadfinder/shared/apify.test.ts` with `setEgressForTests` (policy, secret placeholder, run options, pages and total, `findRun`, a run with other options is not adopted, the table of Q39.68, cost). Proven by the test and `pnpm check` | opus, high | opus, high, independent (outgoing-call gate; Fable owed) | Q39.67, Q39.68 |
| TLFBS13 | The fake Apify | build | `adapters/apify-fake.ts`; `shared/fake-apify.test.ts` (every scripted answer and billing mode, `extraUsdMax` in mode `max`, `speed`, two processes on one `dir`). Proven by the test | opus, high | opus, medium | Q39.69 |
| TLFBS14 | Accounts and live check | build | `.env.example` lines, env check, `docs/HUMAN_TODO.md` lines, `packages/server/test/live/leadfinder-apify.live.test.ts` (skipped). Proven by `pnpm check`, `pnpm test:live leadfinder-apify` (skips) | sonnet, high | opus, medium | Q39.72 |
| TLFBS15 | KLF6, ledger part | build | `tools/kpi/lf6.mjs` (frame, `ledger` at `speed: 1000` within 300 s, `runs` frame), `package.json` script, reading `KLF6-ledger`. Proven by `pnpm kpi:lf6 --part ledger --gate` | opus, medium | opus, medium | Q39.70 |
| TLFBS16 | Hardening | harden | `packages/server/test/isolation/leadfinder-tlfb.test.ts` with the cases of Q39.71; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q39.71 |
| TLFBS17 | Independent review | review | An agent on `opus` at `high` that saw none of the work examines the shared store, its keys per kind (public inputs only), generations and the reading window, the object prefix, the limiter, the ledger's locking and money rules, and the Apify secret through the gate; it is told that `busy` reveals a live identical query and that a sole trader's listing is personal data kept at most 30 days in the shared store. Findings into `autobuild/FINDINGS.md`; lines in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFBS17` | opus, high | — | Q39.55 to Q39.71 |
| TLFBS18 | Licences and port record | docs | `THIRD_PARTY.md` rows (value "the owner's own code", source URL, commit, what was derived: the answer table and the fake). Proven by `pnpm check` | sonnet, medium | opus, medium | Q39.72 |
| TLFBS19 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm kpi:lf6 --part ledger --gate`; the test-time reading; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TLFBS20 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (ledger, shared store, limiter, Apify), `docs/HOWTO.md` ("Reserve money before a paid call"; "Share a public result between tenants"), `docs/RUNBOOK.md` (Apify out of credit, pool sizes, purge), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order: TLFBS01 first. TLFBS02 after TLFBS01; TLFBS03 after TLFBS02; TLFBS04 and TLFBS05 after
TLFBS03. TLFBS06 after TLFBS01 (beside the ledger); TLFBS07 after TLFBS06; TLFBS08 after
TLFBS01; TLFBS09 after TLFBS07 and TLFBS08; TLFBS10 after TLFBS07; TLFBS11 after TLFBS09.
TLFBS12 after TLFBS01; TLFBS13 after TLFBS12. TLFBS14 after TLFBS12. TLFBS15 after TLFBS04 and
TLFBS13. TLFBS16 to TLFBS20 last, in that order. Shared files this track appends to: the
`index.ts` of `budget` and `sources`, `packages/api-contract/src/contract/index.ts`,
`packages/server/src/procedures/index.ts`, `packages/server/src/cron.ts`,
`packages/db/src/schema/tenant.ts`, `packages/db/src/contract.ts`,
`packages/db/src/platform-api.ts`, `packages/db/src/tenant-tables.ts`,
`packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`,
`packages/server/test/isolation/client-functions.test.ts` (`SURFACE`), `docs/THREAT_MODEL.md`
(the CF-8 row), `docs/DECISIONS.md`, `package.json`, `.env.example`, `THIRD_PARTY.md`,
`docs/HUMAN_TODO.md`, `docs/HOWTO.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`. Independent
reviews: `opus` at `high`, an agent that did not see the work, a line in
`autobuild/FABLE_OWED.md`; no step runs on `fable`.
