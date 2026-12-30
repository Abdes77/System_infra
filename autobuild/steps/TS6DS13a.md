# TS6DS13a · The command that measures a move

Group 2. **What holds now:** this is the first of three briefs of the one step TS6DS13c (13a, 13b, 13c, in this order; order 1031). Its own
agent builds it and writes `autobuild/reports/TS6DS13a.md`, first line `STATUS: DONE`. One independent review
(`autobuild/reports/TS6DS13c.review.md`) and one full verify cover all three, after 13c; the line `Verify: exit 0` is asked of
`TS6DS13c.md` only. Everything else in this brief holds in full. Build nothing of 13b and 13c. Where the rules below say "the step", this
brief is meant.

## Outcome

`pnpm kpi:move [--gate] [--log] [--records n]` (`tools/kpi/move.mjs`) moves a big tenant while people work and
says whether the promises hold (Q30.64; design section 9). This step builds it and proves it with 20,000
records; TS6DS13b runs the full size.

| KPI | Target | Judged |
| --- | --- | --- |
| KDB5 | 0 differing rows, 0 lost or wrong writes; canaries unchanged but for their own writes | see "Judge" |
| KDB6 | the read-only window at most 300 s for 1,000,000 records on the build machine | with `--records n` below 1,000,000: at most `max(60, 300 × n / 1,000,000)` s |
| KDB7 | at least 5,000 requests of the other tenants, 0 failed; 0 failed reads of the moving tenant; its writes refused only inside the window | the same |

- **Data.** Target `multi`, both tenant databases in region `eu`; `APP_REGION` stays unset, so the API process serves it. The run drops and rebuilds its three databases before and after, so a big tenant
  never stays in the databases `pnpm test` uses (as `tools/kpi/jobs.mjs` and `feed.mjs` do with theirs). Records
  and index entries come from the statements of `tools/perf/seed.ts` (do not copy them): `seedTenant`
  writes a tenant of `n` records straight into the split tables (`SeedLayout` `split`, state rows and `storage_state`
  too). It takes its type, region, database and the check of the layout from the K3 tenant of `erp_perf`, which `multi`
  does not have: give it those as parameters, `pnpm perf:seed --tenant` unchanged. Versions, audit, outbox,
  `command_log` and `jobs_done` rows in proportion; two canaries, one in each database.
- **Load.** Reads and writes for all three for the whole move, through a real API process on `multi`, with the load
  generator of `tools/rehearse/load.mjs` (it takes `keepAliveAgent` of `tools/rehearse/lib.mjs`); a worker or drain
  serves both databases. A request counts as failed when its answer is not what a user may get at that moment:
  `TENANT_MOVING` is right for a write of the moving tenant between `read_only_started_at` and `read_only_ended_at`,
  and wrong at any other time or for anyone else. The load's reads are plain ones: exports and data sources also write
  (`autobuild/steps/TS6DS10c.md`) and are not in it.
- **Judge** (KDB5), besides the engine's own check: the load keeps a ledger of every write answered 200 (tenant, id,
  version, value) and of every refused one. After the run each is read back through the API, by its id and never from
  a sorted list: every ledger row is there with its value or a later version, no refused write is. Source
  and target sums are compared for the rows older than the switch, leaving out what the ledger wrote after it.
- **A clean-up in between**: after the bulk copy and before the window the run deletes an old slice of
  `command_log` and `jobs_done` on the source, as the daily jobs do; the window must not copy those tables
  again.
- **Move**: `pnpm db:move schedule … --notice-hours 0`, `run --now`, as a child process.
- **Reading**: `KDB5`, `KDB6`, `KDB7` to `autobuild/kpi.json`, each `detail` starting `<n> records, measured
  <ISO time>`, and with `--log` a row each in `docs/KPI_LOG.md`. The output also gives bulk time, rounds, rows
  per second, the verification's share of the window and the estimate of `plan` beside the real window.

## Read

- `docs/design/part-30.md` section 9
- `tools/kpi/jobs.mjs` (a KPI that builds its own database), `tools/kpi/lib.mjs`, `tools/kpi/k4.mjs`,
  `tools/rehearse/load.mjs`, `tools/rehearse/upgrade.mjs` (how it starts an API and reads its load)
- `tools/perf/seed.ts`; `tools/db/move.mjs`

## Owns

- `tools/kpi/move.mjs`, `tools/kpi/test/move.test.ts`, `package.json` (`kpi:move`), `tools/perf/seed.ts`
  (exports and parameters), `tools/kpi/lib.mjs` (targets)

## Interfaces

- Provides `pnpm kpi:move` with `--records` to the briefs TS6DS13b and TS6DS13c of this step, and to TS6DS14, TS6DS15.

## Done when

- `pnpm test tools/kpi/test/move.test.ts tools/perf/test` passes: the verdict for planted results (a differing
  row, a lost ledger write, a refused write that is there, a window of 301 s at full size and 61 s at a small
  one, a write refused outside the window, a failed read of a canary, 4,999 requests)
- `pnpm kpi:move --gate --records 20000` exits 0
- after the run the databases of `multi` are migrated and empty, no process is left, and `pnpm test
  packages/db/test/copy` passes
- typecheck, lint and check pass (the line `Verify: exit 0` is added to `TS6DS13c.md`, for the three briefs)

## Out of scope

- The full size and repairs of the engine's speed (TS6DS13b); suites (TS6DS13c).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- **Builder**: after your last change run typecheck, lint, check and the step's own tests, each exit 0, and report each with its
  exit code. The full verify is NOT run or awaited by you: the coordinator runs it once on your final tree (all parts of
  `tools/verify.mjs` with the eight test shards here, or every job green on GitHub on the track's draft pull request) and adds the
  line `Verify: exit 0` to `TS6DS13c.md`. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- **Builder and reviewer, before the report: the tests that hold reviewed lists** (exports, gates, texts, tables, checks). The full
  verify was once red for one of them after 50 minutes. `pnpm test packages/db/test/write-path packages/db/test/contract
  packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test` exits 0, in one run with the others of this kind
  that the step's files touch (here also `tools/kpi/test`). A list
  takes a new entry only after it was read for what the list guards.
- Since TS6DS11b the independent review runs BEFORE the coordinator's full verify, which runs once, on the reviewed code.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** never runs or awaits a full verify. Who changed nothing outside `autobuild/` writes the line `No changes needed.`
  alone on its line, then what was checked. Who changed something runs typecheck, lint, check and the tests of what changed, and
  says that the coordinator runs the full verify and adds `Verify: exit 0`. The gate looks for one of the two lines.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
