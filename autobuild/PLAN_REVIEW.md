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
