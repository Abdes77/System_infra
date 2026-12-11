# Plan review of track T02B

Round 1 (9 December 2026): three read-only critics in parallel.
- Completeness and architecture: `fable` `high` (A1 to A14).
- Step design: `opus` `high` (B1 to B15).
- Model, effort and cost: `opus` `high` (C1 to C14).

They returned 43 findings (14 + 15 + 14, overlapping: A1 = B6, A2 ≈ B8, A4 = B12 = C3 in part,
A5 = C2, A8 = B7, A10 = B5, A11 ≈ B9 = C9, B4 = C5). The planning agent applied all of them and
rejected none. A1 and A4 were applied in a form the critic offered as an alternative, as noted
below. `node autobuild/ab.mjs validate`: valid, 22 steps, 0 errors, 0 warnings.

The plan went from 21 to 22 steps: the old T02BS03 was split into T02BS03 (the seam) and
T02BS04 (new databases and the tests move to split), and every later step moved up by one.
The step numbers below are the new ones.

## Findings and how they were applied

- **A1 / B6** (long text against the frozen tests): applied with the critic's first option, so
  no frozen test changes. `insertRawRecord` keeps every value in `data`, because records.md §7.2
  says its values go to `data`. `fieldSql` outside a tenant transaction returns today's SQL. The
  store never compiles outside its transaction (T02BS03). T02BS05 writes the choice into
  DECISIONS and stays on an opus review, since no frozen file changes.
- **A2** (the write path of the engine): the second option, a new frozen clause, was not taken.
  Instead every write of the engine, the revert and `setRecordStorage` goes through
  `commitChange` as the migrator. The actions are `record_storage.set`, `.begin`, `.copy`,
  `.catch_up`, `.flip`, `.repair` and `.revert`, with the event `record_storage.changed`
  (T02BS01, T02BS07, T02BS08). This keeps tenancy.md §5.1 unchanged.
- **A3** (no "Indexed" control): the field form gets an "Indexed" checkbox for the indexable
  types, with catalog text and a builder test (T02BS16, renamed). The out-of-scope sentence is
  corrected.
- **A4 / B12 / C3** (the integrate step T02BS09 has no review): every file reviewed for
  isolation is now protected for it, and repairs there go to "Plan changes needed". Its check
  rebuilds `erp_dev` with the default `legacy`, seeds it, runs the move and compares counts. The
  DECISIONS line for the check's extra allowed places is written by T02BS06, the step that adds
  them; T02BS09 confirms it.
- **A5 / C2**: T02BS20 has a Fable `high` review, protects `tenant-db.ts`, `records-split.ts`,
  the migrations and `store/get.ts`, and has reviewer items.
- **A6**: the K4 exception goes into DECISIONS pointing at repair track TK4 (T02BS10). The K4
  check requires 0 failed of at least 5,000, 0 jobs run twice and at most 166 jobs lost (main's
  worst recent reading) in T02BS10 and T02BS21. K5, K6 and K7 are compared with the start values
  within stated bounds. T02BS21 runs `pnpm perf:seed --resplit` (added in T02BS18) before its
  `kpi:k3`, so KS2 is measured on the final code.
- **A7**: the rehearsal migration also adds its column to `records_v2`. The KS1 pass rule
  includes a longest lock of at most 500 ms.
- **A8 / B7**: `storage.defaults` is handled per tenant database. The helpers take a database
  id. The online step repeats its walk until a full pass finds no tenant without a row, then
  flips that database. Leftover tenants are copied with on-conflict-do-nothing under the lock,
  and that window is recorded in DECISIONS. `pnpm db:storage status` prints per database. A
  test runs in the three-database environment.
- **A9**: `rowColumns` gets the type as the caller sees it, and a case hides the long-text
  field (T02BS05).
- **A10 / B5**: T02BS04 owns `tools/perf/test/seed-entries.test.ts` and pins its tenant to
  `legacy`. T02BS01 no longer asserts the shared default. Q2.30 is added to T02BS04's covers.
- **A11**: the 100,000-record fill runs through both `runJobsUntilIdle` and `drainOnce`.
  `pnpm test:legacy` gains `packages/server/test/background/records-` (T02BS13).
- **A12**: a browser case with a `record_counts` row of 50,000 checks the refusal text with the
  field label (T02BS16).
- **A13**: the re-split upsert resets `data_long`. The revert test does split, long text,
  revert, change, split again, then read (T02BS07, T02BS08).
- **A14**: the counts job commits only when a count changed or the last write is an hour old.
  The rule goes into DECISIONS (T02BS11).
- **B1**: `records_copy_dirty` (T02BS01) and `record_index_v2` (T02BS02) join the
  derived-table lists of the export, its test and `restore.mjs`. A tenant's archive holds only
  the record table of its layout (T02BS03).
- **B2**: the `storage_state` factory key is `k1.<newId()>`.
- **B3**: T02BS02 owns `ADMIN_READ_ONLY` in `packages/db/test/tenant/base-tables.test.ts` and
  checks `packages/db/test/tenant`.
- **B4 / C5**: the store step is split into T02BS03 (seam, statements inside the transaction,
  index code, `insertRawRecord`, export, a layouts test on pinned tenants; opus, Fable review)
  and T02BS04 (migration, test layouts, global setup, test conversions, `support.ts`,
  `test:legacy`; sonnet `high`, Fable review). A new `recordTablesOf(db)` helper lets T02BS03
  convert the five tests that call `tableOf` outside a transaction while the default is still
  `legacy`.
- **B8**: the store-level split test pins every tenant and passes an in-memory default, so it
  does not depend on the run's layout.
- **B9 / C9**: slow and timing tests are named `*.slow.test.ts` and left out of `pnpm verify`
  unless `ERP_SLOW_TESTS=1` (T02BS13). The guard has a test hook that lowers its limits. Suite
  `records:slow` (T02BS14) carries KS3 and the 100,000-record fill, and T02BS21 runs it.
- **B10**: `RECORDS_TEST_LAYOUT` (T02BS04), `ERP_SLOW_TESTS` (T02BS13), `KS1_STEP` (T02BS10) and
  `KS4_STEP` (T02BS19) are declared in `.env.example`, with checks.
- **B11**: T02BS03 exports `jsonRecordTable()`, and the counts use it (T02BS11).
- **B13**: the guarded statement runs under a savepoint, and a case checks that the next
  statement has the normal limit (T02BS14).
- **B14**: `recordStorage.tenant` joins `READ_ONLY_PROCEDURES`, with a check. The coverage test
  path is corrected (T02BS17).
- **B15**: every brief that uses `pnpm test:split` says it means the three-database
  environment. The default migration is now `0253` and the counts table `0254`.
- **C4**: the online step T02BS07 is built on opus `xhigh` (no `xhigh_reason` needed below
  Fable).
- **C6**: T02BS02 is built on sonnet `high` and keeps its Fable review.
- **C7**: T02BS21 is built on haiku `medium`.
- **C10**: KS1 needs at least 1,000 records compared, with at least one in every tenant the load
  wrote to, plus unit tests. The `rehearse:split` suite timeout is 3,600 s, as in the step check.
- **C11**: T02BS17 (staff page) has a Fable `high` review, with reviewer items.
- **C12**: reviewer items were added to T02BS11, T02BS13, T02BS16 and T02BS18.
- **C13**: the check `record-tables` gets the fixtures `tools-src` and `mixed`, plus a unit test
  that allowed places pass.
- **C1, C8, C14**: these are session deviations, listed in the next section.

## Deviations the track session applies while running the plan

- **C1, Fable builds nothing.** `plan.models` must contain `fable` for the Fable reviews, so the
  retry ladder (attempts 3 and 4), a `rescue` retry and a replan can print a build on `fable`.
  The session starts any build, retry, rescue retry or replan printed on `fable` on `opus` at
  `high` instead. A third review try runs on `fable` (`high`) only for the steps whose planned
  review is Fable: T02BS01, T02BS02, T02BS03, T02BS04, T02BS07, T02BS08, T02BS17 and T02BS20.
  Every other step's third review try runs on `opus` `high`. While Fable is at its usage limit,
  those reviews run on `opus` `high` and are owed in `autobuild/FABLE_OWED.md`.
- **C8, the measuring steps.** If T02BS21 (acceptance) or T02BS10 (rehearsal) fails, the session
  chooses rescue, then block or replan, not a plain retry: a retry would rerun hours of
  measurement without a change. T02BS18 (K3 through the split) gets at most one retry on the
  same model before rescue.
- **C14, the revert.** If the Fable review of T02BS08 falls back to opus (Fable at its usage
  limit), its builder runs on `opus` `high` instead of `medium`.

## Validate warnings, accepted

- None. The documents step T02BS22 has kind `accept`, as in T02A, so the last step is of kind
  accept.

The step outline in `autobuild/SPEC.md` predates the review; `plan.json` and the briefs are the
current truth.

## Owner rules of 9 December 2026

Two owner rules arrived after the plan was made (verified on `claude/final-build`). Steps
T02BS01 to T02BS05 are done and unchanged. `node autobuild/ab.mjs validate`: valid, 22 steps,
0 errors, 0 warnings.

**Rule 1, no new UI until the owner's mockups** (builder rule 16 on the trunk; this branch's
`autobuild/RULES.md` does not have it and is not edited). Every remaining brief (T02BS06 to
T02BS22) carries the rule in its own words in a section "No new UI (owner, 9 December 2026)",
including how a builder reports a UI part as a line for the trunk's `autobuild/UI_DEFERRED.md`
(`T02B | step | what the screen must do | the API procedures it calls`). Per step:

- **T02BS06, T02BS07, T02BS08, T02BS10, T02BS12, T02BS13, T02BS18, T02BS19**: no UI planned;
  only the rule section added (T02BS07's contract paragraph was re-worded to keep the brief
  within 140 lines).
- **T02BS09**: the browser suite still runs as it is; a failing browser test is repaired in the
  product or in a helper that reads a record table, never by changing what a test asserts.
- **T02BS11**: "the staff page shows the counts" became "the staff procedure
  `recordStorage.tenant` returns them".
- **T02BS14**: unchanged API (422 `QUERY_LIMIT` with `code`, `typeId`, `field`; `notice`). New
  paragraph: the existing blocks already show their "could not be loaded" state for any API
  error and ignore `notice`, so no existing screen breaks and no block, runtime or catalog change
  is made; the field-naming messages are deferred (listed by T02BS16).
- **T02BS15**: unchanged store and API; notes that the existing figure would show a capped count
  as 10,000 and that T02BS16 makes the one change that keeps it truthful.
- **T02BS16** (was "The guard's messages, capped counts and the Indexed setting in the UI"; now
  "The figure block stays truthful with capped counts (the guard's UI is deferred)"): kept only
  the minimal change an API change forces on an existing screen: optional `TotalsState.capped`,
  its pass-through in the runtime, and the figure showing a capped count as "10,000+" (one
  catalog key `records.count.capped`). Deferred, with four "Deferred UI" lines for the report:
  the guard's three messages in list, board, chart and figure; the `INDEX_SUGGESTED` note; the
  "Indexed" checkbox in the builder's field form; the hook additions (`data` on the error,
  `notice`) and the four `records.query.*` catalog texts that only those parts use. The new e2e
  case in `e2e/blocks-list.spec.ts` is dropped. Checks: `pnpm test packages/blocks
  packages/runtime` (the builder is no longer touched), a check of the catalog key, and the
  existing `e2e/crm.spec.ts` (it shows dashboard counts in the figure) in place of the list and
  board specs, whose blocks are no longer changed; `packages/builder`, `apps` and `e2e` are
  protected. Effort `high` to `medium` (a small step; the opus review stays).
- **T02BS17** (was "Record storage on the staff tenant page"; now "The staff procedure
  recordStorage.tenant (its page is deferred)"): keeps the contract, the procedure, its
  `tenants.read` permission, `READ_ONLY_PROCEDURES`, the matrix and coverage rows and
  `record-storage.test.ts`. Deferred, with one "Deferred UI" line: the "Record storage" section
  on the staff tenant page, its catalog texts and its e2e case. Checks: the e2e spec, the
  literal-text and logical-css checks and the no-server-left check dropped (no screen is built); a check
  that the contract and the test exist added; `apps`, `e2e` and `packages/i18n` protected.
- **T02BS20**: no UI; staff isolation case of `recordStorage.tenant` unchanged.
- **T02BS21**: the K6 note no longer expects the shell to grow by new catalog texts; the
  existing browser suites run as they are.
- **T02BS22**: ARCHITECTURE names the staff procedure instead of the staff section, how today's
  blocks show `QUERY_LIMIT`, and "10,000+" in the figure; the RUNBOOK section `## A list says
  "too large" or "being prepared"` became `## A large list cannot be loaded (QUERY_LIMIT)`
  (codes, flagging a field `indexed` in the configuration while the builder has no control, the
  counts through `recordStorage.tenant`); BUILD_REPORT lists the deferred UI and names
  `UI_DEFERRED.md`. Its checks follow (the new RUNBOOK heading, `recordStorage.tenant` in
  ARCHITECTURE, `UI_DEFERRED.md` and `recordStorage.tenant` in the T02B section of
  BUILD_REPORT).

No step became UI only, so none was removed or merged and no `depends_on` changed.

**Rule 2, no agent runs on Fable.** The reviews of T02BS07, T02BS08, T02BS17 and T02BS20 moved
from `fable` `high` to `opus` `high`; their briefs say this is the independent review that
`docs/REQUIREMENTS.md` section 12 requires (the reviewer did not see the work), and their `why`
says the same. By C14, T02BS08's builder moved from `opus` `medium` to `opus` `high`, since its
review is no longer on Fable. No remaining step builds or reviews on Fable. `plan.models` still
lists `fable` only because the done steps T02BS01 to T02BS04 name it as their review model
(validate refuses a model that is not listed). Deviation C1 therefore becomes: anything the
tooling prints on `fable` for a remaining step (a retry, a rescue retry, a replan, a third
review try) the session starts on `opus` at `high`; the third-review-on-Fable exception now
covers no remaining step, and nothing more is owed in `autobuild/FABLE_OWED.md`.

## Rescue of T02BS18

T02BS18 ("K3 through the split, and KS2") built everything and K3 passed, but KS2 measured 32 to
33 minutes against 20 (`autobuild/reports/T02BS18.md`): the copy batch `COPY_AFTER` of
`packages/db/src/records-split.ts`, which T02BS18 protects, plans a Merge Left Join that scans
and sorts the tenant's whole `records_v2` part on every batch of 1,000, so the copy is
quadratic (1,320 ms per batch at 1,077,000 copied rows; a correlated subselect on
`(tenant_id, id)` took 30 ms). The replan replaces it with two steps in M5:

- **T02BS18a "The split engine's copy batch stays linear"** (opus high, review opus high): owns
  `records-split.ts` and its tests; fixes the copy batch (and `COPY_IDS`, built by the same
  `upsertSql`), checks the engine's other per-batch statements for the same plan shape, keeps
  every semantic (version rule, `written`/`current`, stop and resume, tenant isolation), and adds
  `packages/db/test/records-split-plan.test.ts`, which must be shown red on the old statement.
  Its review is the independent review `docs/REQUIREMENTS.md` section 12 requires (the migrator
  copies tenant data; the reviewer did not see the work).
- **T02BS18b "K3 through the split, and KS2"** (opus high, review opus high, same goal, protect
  list and Done when as T02BS18, depends on T02BS18a): starts with
  `git apply --3way autobuild/failed/T02BS18.patch` (the blocked attempt's work), then
  `pnpm perf:seed --resplit && K3_STEP=T02BS18b pnpm kpi:k3 --gate`. Its KS2 check now also
  requires the last KS2 row to name `T02BS18b`, so an old row cannot pass it. No target changed.
  C8's clause for T02BS18 applies to T02BS18b: at most one retry on the same model before rescue.

T02BS20's `depends_on` and the K3 and KS2 entries of `plan.kpis` point at T02BS18b; T02BS19's
brief names T02BS18b. `node autobuild/ab.mjs validate`: valid, 23 steps, 0 errors, 0 warnings.

## Rescue of T02BS21

T02BS21 (acceptance) reported BLOCKED on 10 December 2026: every command passed except its K6
rule, navigation p95 at most 100 ms, which read 107.4 ms and then 122.7 ms (shell 271.58 kB
within 280 kB; `tools/kpi/k6.mjs` target 150 ms met). The 100 ms bound came from a start value
of 69.7 ms read on `main` at another time and possibly on another machine, while this machine
was heavily loaded (K4 latency p50 25 s) and `main`'s own K6 rows range from 65.4 to 101.6 ms.
So the reading may be noise or a regression of the track (the storage-state read and shared
lock per tenant transaction of T02BS01, the guard's count read of T02BS14, statements built in
the transaction of T02BS03). Not a plain retry (C8): T02BS21 is replaced by two steps.

- **T02BS21a, K6 navigation against main on this machine** (`optimize`, opus `high`, review
  opus `high`, depends on T02BS20): a scratch worktree of `origin/main` in `/tmp`, sharing
  `erp_e2e` and the ports with this branch (no prefix setting exists, so the runs are strictly
  sequential; each rebuilds `erp_e2e`), three `pnpm kpi:k6` runs on each side, alternating,
  rows labelled `T02BS21a-main` and `T02BS21a-branch` in `docs/KPI_LOG.md`. If the branch's
  median is worse than main's beyond the spread (the larger range of the two series), it finds
  the slower request and repairs the product (never the measurement or its bound), with a test,
  and measures again. It writes one `docs/DECISIONS.md` line with both series and
  `K6 acceptance bound: navigation p95 <= N ms`, N = max(100, main's median + spread): the start
  value is replaced by main's reading on this machine. This corrects a check that compared
  readings from different machines, not a weakening: the branch still may not be worse than main
  on the same machine beyond run-to-run spread, and the bound is never below the old 100 ms.
  Checks: the series and the bound recomputed from the log (refused if looser than the rule), a
  gate run of `kpi:k6` within the bound, the T02BS21b placeholder filled, the worktree removed,
  no server left. Tools, e2e and the Playwright configs are protected. Its review is the
  independent review `docs/REQUIREMENTS.md` section 12 requires if a repair touches tenant
  isolation.
- **T02BS21b, Acceptance: run and record**: the T02BS21 brief and checks, haiku `medium`, no
  review, depends on T02BS20 and T02BS21a; it runs everything again, skipping nothing. Step env
  labels are `T02BS21b`. Its K6 check measures and compares in one command
  (`K6_STEP=T02BS21b pnpm kpi:k6 && <bound from the DECISIONS line>`, shell at most 280 kB), so
  the gate's repeat of a red check measures again; K6 left the "worse than the start" check,
  which keeps K5 and K7. C8 applies to T02BS21b as it did to T02BS21: if it fails, rescue, then
  block or replan, not a plain retry.

T02BS22 depends on T02BS21b, and the `K5-K7` and `E2E` KPIs name T02BS21b as their step; its
reading list names the reports up to T02BS21b. Both new briefs carry the no-new-UI rule (16) and
the existing-code note (rule 14). `node autobuild/ab.mjs validate`: valid, 24 steps, 0 errors,
0 warnings.

The two sections above were parked with the failed work of T02BS18 and T02BS21 (the replans
that wrote them were uncommitted when those steps were taken out) and are re-added here from
`autobuild/failed/T02BS18.patch` and `autobuild/failed/T02BS21.patch`, unchanged.

## Rescue after the block of T02BS21a

T02BS21a ("K6 navigation against main on this machine") did its real work in every attempt
(`autobuild/reports/T02BS21a.md`): alternating runs found that the branch lacked main's T04S24
repair (`knownSort`, main commit `b9b4d4c4`; the Notes page's prefetch read with the unknown sort
`created_at`, got 422 and the click waited for a second read), ported it unchanged with its tests
(`packages/runtime/src/nav/prefetch.ts`, `packages/blocks/src/blocks/list/query.ts`,
`Component.tsx`, `packages/blocks/src/index.ts`), and recorded 6 + 6 K6 rows in
`docs/KPI_LOG.md` (last three: main 44.4, 44.6, 49.4 ms, median 44.6; branch 43.9, 43.5, 44.4 ms,
median 43.9; spread 5.0 ms) and the `docs/DECISIONS.md` line with `K6 acceptance bound:
navigation p95 <= 100 ms`. It was blocked by one check of its own that was wrong: it required
filling a placeholder in `autobuild/steps/T02BS21b.md`, a brief, and briefs are frozen for
builders (builder rule 11; the guard restores them), so no attempt could pass it. The code,
the KPI rows and `kpi.json` are parked in `autobuild/failed/T02BS21a.patch` (it applies cleanly;
after it the seven files equal `b9b4d4c4`); the DECISIONS line and the report stayed in the tree.
T02BS21b and T02BS22 were skipped as dependents. They and T02BS21a stay in the plan as they are.
Three steps are appended, none depending on a blocked or skipped step:

- **T02BS21c "Re-apply the K6 repair"** (`optimize`, opus `medium`, review opus `high`, depends
  on T02BS20): `git apply --3way autobuild/failed/T02BS21a.patch`, keeping what applies and
  redoing what does not (the port identical to `b9b4d4c4`, its tests, the KPI rows only if
  missing, the bound line only if absent); `main` is not measured again unless rows are missing.
  It adds one `docs/DECISIONS.md` line recording that T02BS21a's placeholder check was wrong and
  was dropped. Checks: the seven files equal `b9b4d4c4`; `pnpm test packages/runtime
  packages/blocks`; T02BS21a's comparison check unchanged; T02BS21a's gate K6 run, labelled
  `T02BS21c-gate`; the DECISIONS line; one worktree; no server left. The placeholder check is
  dropped, which removes a wrong check, not a measurement or a bound: K6 is still compared with
  main on this machine and still has to meet the bound in T02BS21c's gate and in T02BS21d.
- **T02BS21d "Acceptance: run and record"**: the T02BS21b brief and checks with the K6 bound
  written in by this replan (`100 ms; main 44.4, 44.6, 49.4 ms, branch 43.9, 43.5, 44.4 ms on
  this machine`), haiku `medium`, no review, depends on T02BS20 and T02BS21c; step labels in the
  env vars are `T02BS21d`. C8 applies: if it fails, rescue, then block or replan, not a plain
  retry.
- **T02BS22b "Documents describe what is now built"**: the T02BS22 brief and checks, sonnet
  `high`, no review, depends on T02BS21d. In addition it marks the `docs/HUMAN_TODO.md` block
  line of T02BS21a (and any of T02BS21b or T02BS22) done in the file's `- [x] (Resolved ...)`
  form, since the work is redone; writes anything about the accounts or keys of the hosted
  services (Vercel, Neon, Resend, Stripe, Render, Sentry, Better Stack, which exist) as
  "Claude, at go-live, with the stored key", never asking the owner to create them. Its
  no-deleted-lines check now allows only those open block lines to change, and also catches
  removed list items, which the old `^-[^-]` pattern let through; a check confirms no open block
  line remains, and that the K3 line carries the go-live wording.

The `K5-K7` and `E2E` entries of `plan.kpis` point at T02BS21d. All three briefs carry the
no-new-UI rule (16) and the existing-code note (rule 14). `node autobuild/ab.mjs validate`:
valid, 27 steps, 0 errors, 0 warnings.

## Rescue after the block of T02BS21f

T02BS21f ("Acceptance: run and record", `autobuild/reports/T02BS21f.md`) passed every command
but one: verify, the browser suite, legacy, K1 0, K2 100 %, K3 56 / 697 ms in the split layout,
K4 0 failed of 8,231, KS1, KS2 4.5 min, K6 55.6 ms, K7 100 %. Its K5 rule "signup at most 4.5 s"
read 4.66 s, then 4.53 s. That bound was derived from a start value of 3.25 s read on `main`
earlier, possibly on another machine; earlier readings of this track were 4.16 s and
5.37 / 4.37 s on a loaded machine. The track adds a storage-state read to every tenant
transaction and a storage-state write at tenant creation, so a real slowdown is possible, and
the question is the same one T02BS21a answered for K6. T02BS21f and its dependent T02BS22b are
blocked; T02BS21f's partial work (readings only, no code) is parked in
`autobuild/failed/T02BS21f.patch` and is not needed, since the acceptance runs again. Both stay
in the plan as they are. Three steps are appended, none depending on a blocked step:

- **T02BS21g "K5 signup against main on this machine"** (`optimize`, opus `high`, review opus
  `high`, depends on T02BS20, T02BS21c and T02BS21e): T02BS21a's method for K5. A scratch
  worktree of `origin/main` in `/tmp/t02bs21g-main`; `pnpm kpi:k5` three times on each tree,
  alternating, one at a time (shared `erp_e2e` and port 3000), rows labelled `T02BS21g-main` /
  `T02BS21g-branch` in `docs/KPI_LOG.md`. If the branch's signup median is worse than main's
  beyond the spread, the cause is found by measurement (which statements of signup and
  provisioning got slower; a merge-base worktree separates the track from `main`'s newer
  commits) and repaired in product code with a test, never in `tools/`, the KPI or its bound,
  then measured again. It writes the `docs/DECISIONS.md` line `K5 acceptance bound: signup <= N s`
  with N = max(4.5, main median + spread), worded as correcting a cross-machine comparison;
  provisioning stays at most 1.0 s. Checks: the comparison of the last three rows of each label;
  the bound line (names T02BS21g, says `different machines`, N equal to the rule within
  rounding); one worktree; no server; verify as for every step. Unlike T02BS21a it has **no check
  on any brief** (T02BS21a's placeholder check could not pass, builder rule 11): T02BS21h reads N
  from the DECISIONS line itself. A repair of `tenant-db.ts` is a change to tenant isolation; its
  opus `high` reviewer did not see the work, as REQUIREMENTS section 12 requires.
- **T02BS21h "Acceptance: run and record"**: T02BS21f's brief and checks with the step labels
  `T02BS21h`, haiku `medium`, no review, depends on T02BS20, T02BS21c, T02BS21e and T02BS21g. The
  K5 rule now reads the signup bound from the `K5 acceptance bound` line in one
  measure-and-compare command (`K5_STEP=T02BS21h pnpm kpi:k5 && <signup <= N, provisioning <=
  1.0 s>`), like the K6 one, so the gate's repeat of a red check measures again; K5 left the
  "worse than the start" check, which keeps K7. Provisioning (1.0 s) and K6 (100 ms) bounds are
  unchanged. C8 applies: if it fails, rescue, then block or replan, not a plain retry.
- **T02BS22c "Documents describe what is now built"**: T02BS22b's brief and checks, sonnet
  `high`, no review, depends on T02BS21h; the acceptance readings are T02BS21h's. It marks done
  the open `docs/HUMAN_TODO.md` block lines of this track (T02BS21a's, still open, and
  T02BS21f's, which also names T02BS22b; any other open `T02BS...` line too) in the file's
  `- [x] (Resolved ...)` form. Its no-deleted-lines check allows exactly the removal of open
  `- [ ] Autobuild could not build step T02BS...` lines; a check confirms none stays open, and a
  new check that the T02BS21a and T02BS21f lines read `- [x] (Resolved ...)`, so they are marked,
  not deleted.

The `K5-K7` and `E2E` entries of `plan.kpis` point at T02BS21h; the `K5-K7` target names the
DECISIONS bound for K5 signup. All three briefs carry the no-new-UI rule (16) and the
existing-code note (rule 14). `node autobuild/ab.mjs validate`: valid, 31 steps, 0 errors,
0 warnings.
