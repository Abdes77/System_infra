# TS6DS13b · A move of 1,000,000 records meets its targets

Group 2. **What holds now:** this is the second of three briefs of the one step TS6DS13c (13a, 13b, 13c, in this order; order 1031). Its own
agent builds it, after 13a has reported and the coordinator has committed `TS6DS13c: 13a built`, and writes
`autobuild/reports/TS6DS13b.md`, first line `STATUS: DONE`. One independent review (`autobuild/reports/TS6DS13c.review.md`) and one full
verify cover all three, after 13c; the line `Verify: exit 0` is asked of `TS6DS13c.md` only. Everything else in this brief holds in full,
"For the reviewer" too. Where the rules below say "the step", this brief is meant.

## Outcome

KDB5, KDB6 and KDB7 are measured at full size and hold; the engine is repaired until they do (Q30.64).

- `pnpm kpi:move --gate --log` at 1,000,000 records. It takes long: start it in the background, wait for it, and
  stop everything you started. Run it again only after a repair; try a repair first with `--records 100000`.
- When a target is missed, measure where the time goes before changing anything. Allowed: query plans, lanes, batch
  sizes, policies, the window's own throttle (TS6DS07b), when the last rounds and the online pass run. Not allowed:
  fewer rows checked, a weaker check, a changed target, more load on the other tenants than the throttle gives.
- What was moved is proven by the engine's sums, direct sums and reads by id.
- `estimateWindow` against the real window: off by more than a factor of two, repair
  `packages/db/src/copy/plan.ts`.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). A change of the check (`copy/verify.ts`) has two forms to look at: whole (window) and in ranges
  (online pass).

## Read

- `autobuild/reports/TS6DS13a.md`; `tools/kpi/move.mjs`
- `packages/db/src/copy/*.ts`

## Owns

- repairs in `packages/db/src/copy/**` with their cases in `packages/db/test/copy/**`; `docs/KPI_LOG.md`,
  `autobuild/kpi.json` (written by the command)

## Done when

- `pnpm kpi:move --gate --log` exited 0 with 1,000,000 records after the last change of the engine; the report
  has the three readings, the machine, bulk time, rounds, the parts of the window and the estimate beside the
  real window
- `node tools/checks/kpi-log.mjs KDB5`, `KDB6` and `KDB7` pass; `autobuild/kpi.json` holds the full reading (the
  gate checks its size, and that it is newer than the commit `TS6DS13c: 13a built`; run nothing smaller after it that writes the
  file, or put the full reading back from a copy)
- `pnpm test packages/db/test/copy packages/db/test/hosting` passes, no case over 5 s (the cases over every table are tight
  since main brought 22 more; the brief TS6DS13c measures and splits them)
- the report names each repair with the time before and after, or says "none needed"
- typecheck, lint and check pass (the line `Verify: exit 0` is added to `TS6DS13c.md`, for the three briefs)

## Out of scope

- The command's own verdicts (TS6DS13a); the suites (TS6DS13c).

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
  that the step's files touch (here also `packages/db/test/copy`, which holds the policy of every table). A list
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

## For the reviewer

Do not run the full size again unless you changed the engine or what `pnpm kpi:move` measures (`tools/kpi/move.mjs`, its load, its data); read the logged output, and check that each repair
keeps the verification whole: every row, both sides, the same buckets.
