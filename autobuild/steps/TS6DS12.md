# TS6DS12 · Isolation cases of a move

Group 2.

## Outcome

The ten attack cases of design 5.4 are cases of the isolation suite, with a canary tenant beside the moving one
in each database, and any defect they find is repaired in the code with that case as its test (Q30.63).

`packages/server/test/isolation/hosting-move.test.ts`, titles starting `hosting: move <n>. …` (numbers of 5.4),
`hosting.notice: …` and `tenant job hostingNoticeSweep: …`. A is moved from `main` to a scratch second database
(`secondTenantDatabase()` of TS6DS10d); canary B lives in the source, C in the target. One move per file,
stopped at the points a case needs, not one per case.

1. After the move B and C have the same counts and bucket sums per table as before (`tenantSums`).
2. A forged batch with a row of B through `writeTenant` is refused with `42501` and nothing is written.
3. In `read_only`: every procedure of A that writes answers `TENANT_MOVING`, B's writes in the same database
   succeed, A's reads succeed (the generated list of `hosting.test.ts`, eight at a time; the reads that also
   write answer as the table in `autobuild/steps/TS6DS10c.md` says).
4. Before the switch, an app request routed to the target by a forged route is refused.
5. After the switch, client and admin are refused for A in the source, read and write; a process with a stale
   route reaches the target through the retry.
6. After an abort no row of A is in the target and C is untouched; cleaning removes A from the source only,
   keeps the `moved` row, and the live copy and B are unchanged. After A moved back, `emptyTenant` for the first
   move deletes nothing and throws. B has a generated table (`rt_m_…`) in the source: not read, not changed.
7. `hosting.notice` answers for the caller's tenant; ids of another tenant beside the call change nothing.
8. `tenant job on.hosting.move_scheduled` has its generated case (TS6DS10a; as every `on.` job it counts as
   `records`); here: the mail names A's window only while B and C have moves of their own.
9. The sweep writes each notice event into its own move's tenant and into no other.
10. The staff matrix holds the four `moves` procedures (TS6DS11a): the report names the cases.

A case whose proof exists in `packages/db/test/copy` at SQL level is still run here through the API or the app
roles, not copied; the report's table names both.

**K1 and the platform's tables.** Every platform table that names a tenant is in the fingerprint (`whole.ts`,
`world.ts`), or has a true reason in `NOT_COMPARED`. `platform.tenant_moves` is in it and stays, for `erp_client` can
write there (`tenant_move_notice_sent`); but no tenant of `world.ts` has a row, so nothing is compared. This step plants
one of B: `scheduled`, its window a year ahead (no sweep, tool or runner takes it). A table a repair adds gets an entry.

If a case reads records back page by page, it takes id order or direct sums.

## Read

- `docs/design/part-30.md` 5.4
- `packages/server/test/isolation/hosting.test.ts` (top 140 lines; slices of 32 procedures),
  `packages/server/test/hosting/notice.test.ts`, `packages/db/test/copy/kit.ts`
- `packages/db/src/copy/index.ts`, `packages/db/test/copy/purge.test.ts`;
  `packages/server/test/isolation/world.ts` (top; the platform rows from line 1082 on), `whole.ts`

## Owns

- `packages/server/test/isolation/hosting-move.test.ts`, inputs in `packages/server/test/isolation-inputs/**`; the
  row of B in `packages/server/test/isolation/world.ts`;
  repairs in this track's code, each with its case; `docs/DECISIONS.md` (lines at the end)

## Do not change

- Existing isolation cases and their files (but for the row of B in `world.ts`), `NOT_COMPARED`, migrations,
  `tools/kpi/**`, frozen files.

## Done when

- `pnpm test packages/server/test/isolation/hosting-move.test.ts packages/server/test/isolation/hosting.test.ts
  packages/server/test/isolation/jobs.test.ts` passes; the new file at most 30 s, no case over 5 s
- `pnpm kpi:k1 --gate` exits 0 (0 leaks, every table, procedure and job covered) and `pnpm kpi:k2 --gate` exits
  0
- a changed row of B in `platform.tenant_moves` is seen by the fingerprint (shown once in the working tree)
- the generated list holds main's newer procedures and jobs (single sign-on, SCIM, webhooks, API keys, stored
  totals, voice, payments, intake)
- each case fails when its protection is taken out in the working tree and put back (the report says what was
  taken out for cases 1, 2, 5 and 6)
- the report has the table of the ten cases with the tests that prove them, and each defect found with its
  repair
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- New behaviour; measuring (TS6DS13a, TS6DS13b).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records'` of `defineJob` (check `job-account`).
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
- After your last change, one full verify, **in parts**: as one command it needs more than the 7,200 s a command may run here (29
  December 2026). The parts are `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `--only test --shard
  <n>/8` for n = 1 to 8, as on GitHub: the shards one after the other in the background, at most four in one command, each with its
  own log and exit code; the three static parts at the same time as the first shards. All eleven exit 0 on the same tree, or the
  verify has not passed; any change afterwards starts it over. Report each part with its exit code and time. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full verify in parts, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
