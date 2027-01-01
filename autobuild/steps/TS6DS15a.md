# TS6DS15a · Acceptance: run and record

Group 2.

## Outcome

The commands that say the track is finished were run on the branch and their results are recorded. Nothing is
repaired here: a red command is reported with its output (the KPI table of `autobuild/SPEC.md`).

Track T11F is in `main` and its archive in this branch since 24 December 2026 (`frozen.mjs --reviewed` reads
`autobuild/archive/T11F/reports/T11FS01.review.md`). Should that file be missing, stop at once with `STATUS: BLOCKED`;
do not copy or write it. In a shallow clone `frozen:reviewed` is red for want of old merge commits: run
`git fetch --unshallow origin` first. The suites `copy`, `hosting-move` and `move-kpi` come from
TS6DS13c (its third brief) with a command of their own, outside the acceptance run (order 764); the report says "not in the acceptance run yet".

Run each once, in this order, one at a time (but for the first, which is the coordinator's), and stop every process you started. The gate runs none of them
again: it reads what they recorded, and
takes only what is newer than the last commit: nobody commits between the first of these commands and the gate, the coordinator neither.

1. The full verify, to its end: the coordinator runs it once, on the tree this step leaves, and adds the line `Verify: exit 0` with the
   parts and their times. Do not wait for it (the suite `verify` with its 1,000 s is not in the list below).
2. `pnpm accept:moves`, then `pnpm accept:run --only
   hosting,registry,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k5,kpi:k6,kpi:k7,check:selftest,frozen:reviewed,e2e-gate:reviewed
   --strict`. A K3 reading without a ready record index is "not measured".
3. `pnpm accept:run --only test:e2e,test:a11y --strict`, then `node tools/accept/run.mjs --floor`. No browser
   test was added by this track.
4. `pnpm kpi:move --gate --log` at 1,000,000 records, last, so that `autobuild/kpi.json` holds the full reading.

The report has one row per KPI (K1 to K7, KDB5, KDB6, KDB7, browser, accessibility): target, reading before the
track (the newest row of `docs/KPI_LOG.md` on `main`), reading now, verdict. "Not worse" is judged against the
reading before; a worse one is named, not explained away.

It also has a `Deploy:` line for the merge: every variable a process needs to start (none is expected), every
start-up check, every migration (`3030` to `3033`), that no move may be in `switching` while this version goes out, and that the two grants to
`erp_migrator` are needed only before the first move. And a line `Left to others:` with what the reports of TS6DS14 and
TS6DS14L say they left open for others, for the closing report (the four findings of T11F are in main).

## Read

- `autobuild/reports/TS6DS14L.md`, its `Deploy:` line; the answer times of the other tenants inside the window go into the KPI table
- `autobuild/SPEC.md` "KPIs of this track"; `docs/KPI_LOG.md` (the newest rows)

## Owns

- `docs/acceptance/{suites,moves}.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md` (all written by the commands)

## Do not change

- Any code, test, tool, limit, `minPassed` or contract.

## Done when

- every command above exited 0, or the report names it with its output and says `STATUS: BLOCKED`
- `node tools/checks/kpi-log.mjs KDB5`, `KDB6`, `KDB7` pass
- the report has the KPI table, the `Deploy:` line and the line `Verify: exit 0` (added by the coordinator)

## Out of scope

- Repairs, documents (TS6DS16).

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
  line `Verify: exit 0` to your report. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- **Builder and reviewer, before the report: the tests that hold reviewed lists** (exports, gates, texts, tables, checks). The full
  verify was once red for one of them after 50 minutes. `pnpm test packages/db/test/write-path packages/db/test/contract
  packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test` exits 0, in one run with the others of this kind
  that the step's files touch (no others here). A list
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
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
