# TS6DS10d · The app while its tenant moves

Group 2.

## Outcome

A test at the API proves what people using the app notice during a real move, and nothing else (Q30.61, Q30.56).
No product code is expected; a defect it finds is repaired with its case.

- `testApp()` works on the databases of the run, and `packages/server` may not name their variables. So
  `packages/db/test/copy/kit.ts` gains `secondTenantDatabase()`: a scratch database with own id `b` in
  `hosting.settings`, a fresh row in its `jobs.workers`, and the variables a server test routes id `b` with
  through `vi.stubEnv` (`mainTenantAt` in `packages/db/test/registry/scratch.ts` is the pattern). The database
  it leaves behind is dropped; the shared `hosting.settings` is never touched.
- `packages/server/test/hosting/app-during-move.test.ts`: one tenant with records, a signed-in member and a feed
  cursor, moved from the run's `main` to `b` by the engine (imported by path), stopped where a case needs it.

## Read

- `docs/design/part-30.md` 2.22 and section 7; `autobuild/SPEC.md` "What changes for people using the app"
- `packages/db/test/copy/kit.ts`, `packages/db/test/registry/scratch.ts`; `packages/db/src/copy/{index,move}.ts`
- `packages/server/test/request-path/tenant-moving.test.ts`, `packages/server/test/isolation/hosting.test.ts`
  (top 140 lines; its procedures
  run in slices of 64), `packages/server/test/hosting/{notice,read-only-reads}.test.ts`; the table of reads in
  `autobuild/steps/TS6DS10c.md`

- `packages/server/src/jobs/totals-sync.ts` (`syncTotals`), `rebuildReasonOf` in
  `packages/records/src/store/rollup/sync.ts`, `packages/server/test/totals/request.test.ts` (how a rollup is made)

## Owns

- `packages/server/test/hosting/app-during-move.test.ts`, `packages/db/test/copy/kit.ts`; repairs in this
  track's code, each with its case

## Interfaces

- Provides `secondTenantDatabase()` to TS6DS12.

## Done when

- `pnpm test packages/server/test/hosting packages/db/test/copy` passes; one move in the file; no case over 5 s:
  - while it copies: saving and reading work
  - in the window: a save answers `TENANT_MOVING` with `Retry-After`; a list, a record and `hosting.notice`
    answer; a member signs in; an incoming call from another system (a workflow's address) gets 503, so its sender
    tries again; another tenant saves
  - after the switch: saving works; the same list gives the same rows and totals; a report read with
    `{ copy: 'reporting' }` gives the same totals; the session is still signed in; `changes.since` with the old
    cursor answers `reset`, and the next poll works; an event written before the window has run once
  - **stored totals** (`totals.rollups` on, one rollup `live` before the move): right after the switch the grouped
    totals equal those before, computed live, for the copied definition has the old epoch and no data; after
    `totals.sync` has run until it is `live` again, they equal those before and come from it. No single test runs both
    parts yet (`switch.test.ts` and main's own test have one each)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The attack cases (TS6DS12); browser tests (TUI24).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay (`account: 'waits' | 'drops' | 'records'` of `defineJob`) if that field
  exists; if not, its report says the wanted value.
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/totals-tenant-parallel`, `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server-admin/test/plans/billing-policies`, `server/test/isolation/experiments.test.ts` (TAB1 attack 6),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (about 2,300 s since main was merged), in the background
  with a timeout of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
